import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { canonicalizeCatalogUrl, signPublicCatalogUrl } from '@hotel-pms/storage';
import { auth } from '@/lib/auth';
import { requirePlanLimit } from '@/lib/auth/entitlement';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import { issueSpaStaffSetPasswordInvite } from '@/lib/spa/staff-invite';
import {
  provisionStaffUserAccountAndRoleInTx,
  resolveSpaRoleMeta,
  syncStaffOutletAccessInTx,
} from '@/lib/spa/staff-role-assignment';

const compensationEnum = z.enum(['COMMISSION_ONLY', 'SALARY_ONLY', 'SALARY_PLUS_COMMISSION']);

const consultantPhotoUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => (val.startsWith('data:image/') ? val.length <= 2_000_000 : val.length <= 4000),
    { message: 'Photo URL is too long (max 4,000 characters, or a compressed image data URL).' },
  )
  .nullable()
  .optional();

const createTherapistSchema = z.object({
  spaLocationId: z.string().uuid(),
  staffId: z.string().uuid().nullable().optional(),
  displayName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  phone: z.string().trim().max(30).nullable().optional(),
  bio: z.string().trim().max(500).nullable().optional(),
  specialties: z.array(z.string().trim().min(1).max(60)).default([]),
  compensationType: compensationEnum.default('COMMISSION_ONLY'),
  monthlySalary: z.coerce.number().min(0).default(0),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).nullable().optional(),
  qualifiedServiceIds: z.array(z.string().uuid()).default([]),
  acceptingWalkIns: z.boolean().default(true),
  isConsultant: z.boolean().optional().default(false),
  consultationChannels: z.array(z.enum(['CHAT', 'VOICE', 'VIDEO'])).optional(),
  languages: z.array(z.string().trim().min(1).max(40)).optional(),
  consultantBio: z.string().trim().max(1000).nullable().optional(),
  consultantPhotoUrl: consultantPhotoUrlSchema,
});

const updateTherapistSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  phone: z.string().trim().max(30).nullable().optional(),
  bio: z.string().trim().max(500).nullable().optional(),
  specialties: z.array(z.string().trim().min(1).max(60)).optional(),
  compensationType: compensationEnum.optional(),
  monthlySalary: z.coerce.number().min(0).optional(),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).nullable().optional(),
  qualifiedServiceIds: z.array(z.string().uuid()).optional(),
  acceptingWalkIns: z.boolean().optional(),
  isActive: z.boolean().optional(),
  isConsultant: z.boolean().optional(),
  consultationChannels: z.array(z.enum(['CHAT', 'VOICE', 'VIDEO'])).optional(),
  languages: z.array(z.string().trim().min(1).max(40)).optional(),
  consultantBio: z.string().trim().max(1000).nullable().optional(),
  consultantPhotoUrl: consultantPhotoUrlSchema,
});

export async function GET(request: NextRequest) {
  const locationId = request.nextUrl.searchParams.get('spaLocationId');
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;

  const therapists = await prisma.spaTherapist.findMany({
    where: {
      organizationId: ctx.organizationId,
      isActive: true,
      ...(ctx.propertyId ? { propertyId: ctx.propertyId } : {}),
      ...(locationId ? { spaLocationId: locationId } : {}),
    },
    include: {
      staff: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      qualifiedServices: {
        include: { service: { select: { id: true, name: true, code: true } } },
      },
      schedules: { orderBy: [{ dayOfWeek: 'asc' }] },
      leaves: { where: { status: { in: ['PENDING', 'APPROVED'] }, endsAt: { gte: new Date(Date.now() - 24 * 60 * 60_000) } }, orderBy: [{ startsAt: 'asc' }] },
    },
    orderBy: [{ displayName: 'asc' }],
  });

  const signedTherapists = await Promise.all(
    therapists.map(async (t) => ({
      ...t,
      consultantPhotoUrl: await signPublicCatalogUrl(t.consultantPhotoUrl),
    })),
  );

  return NextResponse.json({ therapists: signedTherapists });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createTherapistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid therapist payload' }, { status: 400 });
    }

    const location = await prisma.spaLocation.findUnique({ where: { id: parsed.data.spaLocationId } });
    if (!location) return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: location.propertyId,
      permission: { resource: 'spa.therapists', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (location.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const activeTherapists = await prisma.spaTherapist.count({
      where: { organizationId: location.organizationId, isActive: true },
    });
    await requirePlanLimit(location.organizationId, 'maxTherapists', activeTherapists);

    const normalizedEmail = parsed.data.email?.trim().toLowerCase() || null;
    const session = await auth();
    const actorUserId = (session?.user as { id?: string } | undefined)?.id || '';
    const actorRole = (session?.user as { role?: string | null } | undefined)?.role ?? null;
    const actorIsSuperAdmin = Boolean(
      (session?.user as { isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean } | undefined)?.isSuperAdmin ||
      (session?.user as { isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean } | undefined)?.isLodgeCoreAdmin,
    );

    if (normalizedEmail || parsed.data.staffId) {
      await ensureSpaRolesAndPermissions(location.organizationId);
    }

    const roleMeta = resolveSpaRoleMeta('SPA_THERAPIST');

    const result = await prisma.$transaction(async (tx) => {
      let linkedStaffId: string | null = parsed.data.staffId ?? null;
      let provisionedUserId: string | null = null;
      let provisionedEmployeeId: string | null = null;
      let hadExistingUser = false;

      if (linkedStaffId && actorUserId) {
        const targetStaff = await tx.staff.findFirst({
          where: { id: linkedStaffId, organizationId: location.organizationId },
          select: {
            id: true,
            organizationId: true,
            userId: true,
            email: true,
            employeeId: true,
            propertyAccess: true,
            spaTherapist: { select: { id: true } },
          },
        });
        if (!targetStaff) {
          return { conflictError: 'Selected staff member was not found in this organization.' } as const;
        }
        if (targetStaff.spaTherapist) {
          return { conflictError: 'This staff member is already linked to a therapist profile.' } as const;
        }
        hadExistingUser = Boolean(targetStaff.userId);
        provisionedEmployeeId = targetStaff.employeeId;
        const nextAccess = Array.isArray(targetStaff.propertyAccess)
          ? Array.from(new Set([...targetStaff.propertyAccess, location.propertyId]))
          : [location.propertyId];
        await tx.staff.update({
          where: { id: targetStaff.id },
          data: { propertyAccess: nextAccess },
        });
        const staffEmail = (normalizedEmail || targetStaff.email || '').trim().toLowerCase();
        if (staffEmail) {
          const provisioned = await provisionStaffUserAccountAndRoleInTx(tx, {
            staffId: targetStaff.id,
            organizationId: location.organizationId,
            propertyId: location.propertyId,
            email: staffEmail,
            existingStaffUserId: targetStaff.userId,
            existingEmployeeId: targetStaff.employeeId,
            password: null,
            roleName: 'SPA_THERAPIST',
            actorUserId,
            actorRole,
            actorIsSuperAdmin,
            replacePropertyRoles: false, // Dual-role: preserve Receptionist / Front Desk / Cashier role!
          });
          provisionedUserId = provisioned.userId;
        }
        if (location.posOutletId) {
          await syncStaffOutletAccessInTx(tx, {
            staffId: targetStaff.id,
            outletIds: [location.posOutletId],
            assignedBy: actorUserId,
          });
        }
      } else if (normalizedEmail && !linkedStaffId && actorUserId) {
        const existingStaff = await tx.staff.findFirst({
          where: {
            email: { equals: normalizedEmail, mode: 'insensitive' },
          },
          select: {
            id: true,
            organizationId: true,
            userId: true,
            employeeId: true,
            posPinHash: true,
            propertyAccess: true,
            spaTherapist: { select: { id: true } },
          },
        });

        if (existingStaff && existingStaff.organizationId !== location.organizationId) {
          return {
            conflictError:
              'This email address is already registered to a staff account in another organization. Please use a unique email address for this practitioner.',
          } as const;
        }
        if (existingStaff?.spaTherapist) {
          return {
            conflictError: 'This staff member is already linked to a therapist profile.',
          } as const;
        }

        const nameParts = parsed.data.displayName.trim().split(/\s+/);
        const firstName = nameParts[0] || parsed.data.displayName;
        const lastName = nameParts.slice(1).join(' ') || 'Specialist';

        if (existingStaff) {
          linkedStaffId = existingStaff.id;
          hadExistingUser = Boolean(existingStaff.userId);
          provisionedEmployeeId = existingStaff.employeeId;
          const nextAccess = Array.isArray(existingStaff.propertyAccess)
            ? Array.from(new Set([...existingStaff.propertyAccess, location.propertyId]))
            : [location.propertyId];
          await tx.staff.update({
            where: { id: existingStaff.id },
            data: { propertyAccess: nextAccess },
          });
          const provisioned = await provisionStaffUserAccountAndRoleInTx(tx, {
            staffId: existingStaff.id,
            organizationId: location.organizationId,
            propertyId: location.propertyId,
            email: normalizedEmail,
            existingStaffUserId: existingStaff.userId,
            existingEmployeeId: existingStaff.employeeId,
            password: null,
            roleName: 'SPA_THERAPIST',
            actorUserId,
            actorRole,
            actorIsSuperAdmin,
            replacePropertyRoles: false,
          });
          provisionedUserId = provisioned.userId;
        } else {
          const employeeId = `EMP-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
          const staff = await tx.staff.create({
            data: {
              organizationId: location.organizationId,
              employeeId,
              email: normalizedEmail,
              firstName,
              lastName,
              phone: parsed.data.phone || null,
              department: roleMeta?.department || 'Spa Therapy',
              position: 'SPA_THERAPIST',
              posPinHash: null,
              propertyAccess: [location.propertyId],
            },
          });
          linkedStaffId = staff.id;
          provisionedEmployeeId = employeeId;
          const provisioned = await provisionStaffUserAccountAndRoleInTx(tx, {
            staffId: staff.id,
            organizationId: location.organizationId,
            propertyId: location.propertyId,
            email: normalizedEmail,
            existingEmployeeId: employeeId,
            password: null,
            roleName: 'SPA_THERAPIST',
            actorUserId,
            actorRole,
            actorIsSuperAdmin,
          });
          provisionedUserId = provisioned.userId;
        }

        if (location.posOutletId && linkedStaffId) {
          await syncStaffOutletAccessInTx(tx, {
            staffId: linkedStaffId,
            outletIds: [location.posOutletId],
            assignedBy: actorUserId,
          });
        }
      }

      const created = await tx.spaTherapist.create({
        data: {
          organizationId: location.organizationId,
          propertyId: location.propertyId,
          spaLocationId: location.id,
          staffId: linkedStaffId,
          displayName: parsed.data.displayName,
          email: normalizedEmail,
          phone: parsed.data.phone || null,
          bio: parsed.data.bio || null,
          specialties: parsed.data.specialties,
          compensationType: parsed.data.compensationType,
          monthlySalary: parsed.data.monthlySalary,
          defaultCommissionPercent: parsed.data.defaultCommissionPercent ?? null,
          acceptingWalkIns: parsed.data.acceptingWalkIns,
          isConsultant: parsed.data.isConsultant ?? false,
          consultationChannels: parsed.data.consultationChannels ?? [],
          languages: parsed.data.languages ?? [],
          consultantBio: parsed.data.consultantBio ?? null,
          consultantPhotoUrl: canonicalizeCatalogUrl(parsed.data.consultantPhotoUrl),
        },
      });

      if (parsed.data.qualifiedServiceIds.length) {
        const validServices = await tx.spaService.findMany({
          where: { id: { in: parsed.data.qualifiedServiceIds }, spaLocationId: location.id },
          select: { id: true },
        });
        for (const svc of validServices) {
          await tx.spaTherapistService.create({
            data: { therapistId: created.id, serviceId: svc.id },
          });
        }
      }

      const therapist = await tx.spaTherapist.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          staff: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
          qualifiedServices: {
            include: { service: { select: { id: true, name: true, code: true } } },
          },
        },
      });

      return { therapist, provisionedUserId, provisionedEmployeeId, hadExistingUser };
    });

    if ('conflictError' in result) {
      return NextResponse.json({ error: result.conflictError }, { status: 409 });
    }

    let inviteResult: { inviteSent: boolean; inviteWarning?: string; inviteExpiresAt?: string } = {
      inviteSent: false,
    };
    if (normalizedEmail && result.provisionedUserId && !result.hadExistingUser) {
      inviteResult = await issueSpaStaffSetPasswordInvite(request, {
        userId: result.provisionedUserId,
        email: normalizedEmail,
        employeeName: result.therapist.displayName,
        employeeId: result.provisionedEmployeeId,
        roleLabel: roleMeta?.label || 'Spa Therapist / Practitioner',
        organizationId: location.organizationId,
        hasPosPin: false,
        includePosPin: false,
      });
    }

    return NextResponse.json(
      {
        therapist: {
          ...result.therapist,
          consultantPhotoUrl: await signPublicCatalogUrl(result.therapist.consultantPhotoUrl),
        },
        dualRoleLinked: Boolean(result.hadExistingUser),
        inviteSent: inviteResult.inviteSent,
        inviteWarning: inviteResult.inviteWarning,
        inviteExpiresAt: inviteResult.inviteExpiresAt,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create therapist');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = updateTherapistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid therapist update' }, { status: 400 });
    }

    const existing = await prisma.spaTherapist.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return NextResponse.json({ error: 'Therapist not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.therapists', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const therapist = await prisma.$transaction(async (tx) => {
      await tx.spaTherapist.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.displayName !== undefined ? { displayName: parsed.data.displayName } : {}),
          ...(parsed.data.email !== undefined ? { email: parsed.data.email || null } : {}),
          ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone || null } : {}),
          ...(parsed.data.bio !== undefined ? { bio: parsed.data.bio || null } : {}),
          ...(parsed.data.specialties !== undefined ? { specialties: parsed.data.specialties } : {}),
          ...(parsed.data.compensationType !== undefined ? { compensationType: parsed.data.compensationType } : {}),
          ...(parsed.data.monthlySalary !== undefined ? { monthlySalary: parsed.data.monthlySalary } : {}),
          ...(parsed.data.defaultCommissionPercent !== undefined ? { defaultCommissionPercent: parsed.data.defaultCommissionPercent } : {}),
          ...(parsed.data.acceptingWalkIns !== undefined ? { acceptingWalkIns: parsed.data.acceptingWalkIns } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          ...(parsed.data.isConsultant !== undefined ? { isConsultant: parsed.data.isConsultant } : {}),
          ...(parsed.data.consultationChannels !== undefined ? { consultationChannels: parsed.data.consultationChannels } : {}),
          ...(parsed.data.languages !== undefined ? { languages: parsed.data.languages } : {}),
          ...(parsed.data.consultantBio !== undefined ? { consultantBio: parsed.data.consultantBio } : {}),
          ...(parsed.data.consultantPhotoUrl !== undefined
            ? { consultantPhotoUrl: canonicalizeCatalogUrl(parsed.data.consultantPhotoUrl) }
            : {}),
        },
      });

      if (parsed.data.qualifiedServiceIds !== undefined) {
        await tx.spaTherapistService.deleteMany({ where: { therapistId: existing.id } });
        const validServices = await tx.spaService.findMany({
          where: { id: { in: parsed.data.qualifiedServiceIds }, spaLocationId: existing.spaLocationId },
          select: { id: true },
        });
        for (const svc of validServices) {
          await tx.spaTherapistService.create({
            data: { therapistId: existing.id, serviceId: svc.id },
          });
        }
      }

      return tx.spaTherapist.findUniqueOrThrow({
        where: { id: existing.id },
        include: {
          staff: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
          qualifiedServices: {
            include: { service: { select: { id: true, name: true, code: true } } },
          },
        },
      });
    });

    return NextResponse.json({
      therapist: {
        ...therapist,
        consultantPhotoUrl: await signPublicCatalogUrl(therapist.consultantPhotoUrl),
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update therapist');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Therapist ID is required' }, { status: 400 });
    }

    const existing = await prisma.spaTherapist.findUnique({
      where: { id },
      include: {
        staff: {
          select: {
            id: true,
            userId: true,
            propertyAccess: true,
            posTokenVersion: true,
          },
        },
        _count: {
          select: {
            appointmentItems: true,
            consultationRooms: true,
            appointmentRatings: true,
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Therapist not found' }, { status: 404 });
    }

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.therapists', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const session = await auth();
    const actorUserId = (session?.user as { id?: string } | undefined)?.id || '';

    if (existing.staff?.userId && existing.staff.userId === actorUserId) {
      return NextResponse.json(
        { error: 'You cannot sack your own account.' },
        { status: 400 },
      );
    }

    if (existing.staff?.userId) {
      const membership = await prisma.organizationMembership.findFirst({
        where: {
          userId: existing.staff.userId,
          organizationId: existing.organizationId,
        },
        select: { role: true },
      });
      if (membership?.role?.toUpperCase() === 'OWNER') {
        return NextResponse.json(
          { error: 'The Organization Owner cannot be sacked from the therapists screen.' },
          { status: 400 },
        );
      }
    }

    const outcome = await prisma.$transaction(async (tx) => {
      // 1. Revoke access on the linked Staff / User account for this property & organization.
      let accessRevoked = false;
      let removedFromOrg = false;
      if (existing.staff) {
        const currentAccess = Array.isArray(existing.staff.propertyAccess)
          ? existing.staff.propertyAccess
          : [];
        const remainingAccess = currentAccess.filter((pid) => pid !== existing.propertyId);

        if (existing.staff.userId) {
          await tx.userRole.deleteMany({
            where: {
              userId: existing.staff.userId,
              propertyId: existing.propertyId,
            },
          });
          accessRevoked = true;
        }

        const noRemainingProperties = remainingAccess.length === 0;
        await tx.staff.update({
          where: { id: existing.staff.id },
          data: {
            propertyAccess: remainingAccess,
            ...(noRemainingProperties
              ? {
                  posPinHash: null,
                  posTokenVersion: { increment: 1 },
                }
              : {}),
          },
        });

        if (noRemainingProperties && existing.staff.userId) {
          await tx.organizationMembership.deleteMany({
            where: {
              userId: existing.staff.userId,
              organizationId: existing.organizationId,
            },
          });
          await tx.userRole.deleteMany({
            where: {
              userId: existing.staff.userId,
              propertyId: null,
            },
          });
          removedFromOrg = true;
        }
      }

      // 2. Unassign from upcoming PENDING/BOOKED/CONFIRMED items so Reception gets alerted to reassign.
      const futureItems = await tx.spaAppointmentItem.findMany({
        where: {
          therapistId: existing.id,
          appointment: {
            propertyId: existing.propertyId,
            status: { in: ['PENDING', 'BOOKED', 'CONFIRMED'] },
          },
        },
        select: { id: true },
      });
      const futureItemIds = futureItems.map((i) => i.id);
      if (futureItemIds.length > 0) {
        await tx.spaAppointmentItem.updateMany({
          where: { id: { in: futureItemIds } },
          data: { therapistId: null },
        });
        await tx.spaAppointmentItemTherapist.deleteMany({
          where: { appointmentItemId: { in: futureItemIds }, therapistId: existing.id },
        });
        await tx.spaTreatmentSession.updateMany({
          where: { appointmentItemId: { in: futureItemIds }, therapistId: existing.id },
          data: { therapistId: null },
        });
      }

      // 3. Delete therapist profile completely if no historical bookings/consults remain,
      //    or safely archive & unlink if history exists so payroll/reports stay intact.
      const remainingHistoryCount = await tx.spaAppointmentItem.count({
        where: { therapistId: existing.id },
      });
      const hasHistory =
        remainingHistoryCount > 0 ||
        existing._count.consultationRooms > 0 ||
        existing._count.appointmentRatings > 0;

      if (hasHistory) {
        await tx.spaTherapistService.deleteMany({ where: { therapistId: existing.id } });
        await tx.spaTherapist.update({
          where: { id: existing.id },
          data: {
            isActive: false,
            acceptingWalkIns: false,
            isConsultant: false,
            staffId: null,
          },
        });
        return {
          deleted: false,
          archived: true,
          accessRevoked,
          removedFromOrg,
          unassignedCount: futureItemIds.length,
        };
      }

      await tx.spaTherapist.delete({ where: { id: existing.id } });
      return {
        deleted: true,
        archived: false,
        accessRevoked,
        removedFromOrg,
        unassignedCount: futureItemIds.length,
      };
    });

    const parts: string[] = [
      outcome.deleted
        ? `${existing.displayName} has been sacked and deleted.`
        : `${existing.displayName} has been sacked, removed from the organization/property, and archived to protect past booking records.`,
    ];
    if (outcome.removedFromOrg) parts.push('Organization access revoked.');
    if (outcome.unassignedCount > 0) {
      parts.push(`${outcome.unassignedCount} upcoming appointment(s) marked Unassigned for Reception.`);
    }

    return NextResponse.json({
      ...outcome,
      id: existing.id,
      message: parts.join(' '),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to sack therapist');
  }
}
