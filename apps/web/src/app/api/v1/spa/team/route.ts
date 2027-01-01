import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requirePlanLimit } from '@/lib/auth/entitlement';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import { issueSpaStaffSetPasswordInvite } from '@/lib/spa/staff-invite';
import {
  loadUsersRoleMapForStaff,
  provisionStaffUserAccountAndRoleInTx,
  resolveSpaRoleMeta,
  SPA_STAFF_ROLE_OPTIONS,
  syncStaffOutletAccessInTx,
} from '@/lib/spa/staff-role-assignment';

const createSpaTeamMemberSchema = z.object({
  propertyId: z.string().uuid().optional(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().email(),
  phone: z.string().trim().max(40).nullable().optional(),
  roleName: z.enum([
    'SPA_RECEPTIONIST',
    'SPA_CASHIER',
    'SPA_FRONT_DESK',
    'SPA_STOCK_KEEPER',
    'SPA_THERAPIST',
    'SPA_MANAGER',
  ]),
  sendInviteEmail: z.boolean().optional().default(true),
  spaLocationIds: z.array(z.string().uuid()).optional(),
  createTherapistProfile: z.boolean().optional(),
  specialties: z.array(z.string().trim()).optional(),
  compensationType: z.enum(['COMMISSION_ONLY', 'SALARY_ONLY', 'SALARY_PLUS_COMMISSION']).optional(),
  monthlySalary: z.coerce.number().min(0).optional(),
  housingAllowance: z.coerce.number().min(0).optional(),
  transportAllowance: z.coerce.number().min(0).optional(),
  otherAllowances: z.coerce.number().min(0).optional(),
  pensionFundAdmin: z.string().trim().max(120).nullable().optional(),
  pensionNumber: z.string().trim().max(80).nullable().optional(),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).nullable().optional(),
}).strict();

const updateSpaTeamMemberSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  roleName: z
    .enum([
      'SPA_RECEPTIONIST',
      'SPA_CASHIER',
      'SPA_FRONT_DESK',
      'SPA_STOCK_KEEPER',
      'SPA_THERAPIST',
      'SPA_MANAGER',
    ])
    .optional(),
  resendInvite: z.boolean().optional(),
  spaLocationIds: z.array(z.string().uuid()).optional(),
  isActive: z.boolean().optional(),
  compensationType: z.enum(['COMMISSION_ONLY', 'SALARY_ONLY', 'SALARY_PLUS_COMMISSION']).optional(),
  monthlySalary: z.coerce.number().min(0).optional(),
  housingAllowance: z.coerce.number().min(0).optional(),
  transportAllowance: z.coerce.number().min(0).optional(),
  otherAllowances: z.coerce.number().min(0).optional(),
  pensionFundAdmin: z.string().trim().max(120).nullable().optional(),
  pensionNumber: z.string().trim().max(80).nullable().optional(),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).nullable().optional(),
}).strict();

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authResult = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;
  if (!ctx.propertyId) {
    return NextResponse.json({ error: 'Property ID required' }, { status: 400 });
  }

  try {
    await ensureSpaRolesAndPermissions(ctx.organizationId);
    await ensureDefaultSpaLocation(ctx.organizationId, ctx.propertyId);

    const [locations, staffRows, therapists] = await Promise.all([
      prisma.spaLocation.findMany({
        where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, isActive: true },
        select: {
          id: true,
          name: true,
          code: true,
          posOutletId: true,
          posOutlet: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: 'asc' }],
      }),
      prisma.staff.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyAccess: { has: ctx.propertyId },
          isActive: true,
          deletedAt: null,
        },
        include: {
          outletAccess: {
            include: { outlet: { select: { id: true, name: true } } },
          },
          salaryStructure: {
            select: {
              basicSalary: true,
              housingAllowance: true,
              transportAllowance: true,
              otherAllowances: true,
              pensionFundAdmin: true,
              pensionNumber: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
      }),
      prisma.spaTherapist.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          isActive: true,
          staffId: { not: null },
        },
        select: {
          id: true,
          staffId: true,
          displayName: true,
          compensationType: true,
          monthlySalary: true,
          defaultCommissionPercent: true,
        },
      }),
    ]);

    const userRoleMap = await loadUsersRoleMapForStaff(
      ctx.propertyId,
      staffRows.map((s) => s.userId),
    );
    const therapistByStaffId = new Map(
      therapists.filter((t) => t.staffId).map((t) => [t.staffId as string, t]),
    );

    const staff = staffRows.map((s) => {
      const userInfo = s.userId ? userRoleMap.get(s.userId) : undefined;
      const primaryRole = userInfo?.roleName || s.position;
      const linkedTherapist = therapistByStaffId.get(s.id) ?? null;
      const structureSalary = s.salaryStructure ? Number(s.salaryStructure.basicSalary ?? 0) : 0;
      const therapistSalary = linkedTherapist ? Number(linkedTherapist.monthlySalary ?? 0) : 0;
      return {
        id: s.id,
        employeeId: s.employeeId,
        firstName: s.firstName,
        lastName: s.lastName,
        email: s.email,
        phone: s.phone,
        department: s.department,
        position: s.position,
        roleName: primaryRole,
        isActive: s.isActive,
        hasLoginPassword: Boolean(userInfo?.hasPassword),
        hasPosPin: Boolean(s.posPinHash),
        outlets: s.outletAccess.map((oa) => ({ id: oa.outlet.id, name: oa.outlet.name })),
        therapistProfile: linkedTherapist,
        compensationType: linkedTherapist?.compensationType ?? 'SALARY_ONLY',
        monthlySalary: linkedTherapist ? therapistSalary || structureSalary : structureSalary,
        housingAllowance: s.salaryStructure ? Number(s.salaryStructure.housingAllowance ?? 0) : 0,
        transportAllowance: s.salaryStructure ? Number(s.salaryStructure.transportAllowance ?? 0) : 0,
        otherAllowances: s.salaryStructure ? Number(s.salaryStructure.otherAllowances ?? 0) : 0,
        pensionFundAdmin: s.salaryStructure?.pensionFundAdmin ?? null,
        pensionNumber: s.salaryStructure?.pensionNumber ?? null,
        defaultCommissionPercent:
          linkedTherapist?.defaultCommissionPercent != null
            ? Number(linkedTherapist.defaultCommissionPercent)
            : null,
        createdAt: s.createdAt,
      };
    });

    return NextResponse.json({
      staff,
      locations,
      roleOptions: SPA_STAFF_ROLE_OPTIONS,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load Spa team directory');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createSpaTeamMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid staff details' },
        { status: 400 },
      );
    }

    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId ?? null,
      permission: { resource: 'spa.settings', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx, userId: actorUserId } = authResult;
    if (!ctx.propertyId) {
      return NextResponse.json({ error: 'Property ID required' }, { status: 400 });
    }
    const propertyId = ctx.propertyId;

    const session = await auth();
    const actorRole = (session?.user as { role?: string } | undefined)?.role ?? null;
    const actorIsSuperAdmin = Boolean(
      (session?.user as { isLodgeCoreAdmin?: boolean } | undefined)?.isLodgeCoreAdmin,
    );

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const existingByEmail = await prisma.staff.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existingByEmail) {
      return NextResponse.json(
        { error: 'A staff account with this email address already exists' },
        { status: 400 },
      );
    }

    const currentStaffCount = await prisma.staff.count({
      where: { organizationId: ctx.organizationId, isActive: true, deletedAt: null },
    });
    await requirePlanLimit(ctx.organizationId, 'maxUsers', currentStaffCount);

    const wantsTherapistProfile =
      Boolean(parsed.data.createTherapistProfile) && parsed.data.roleName === 'SPA_THERAPIST';
    if (wantsTherapistProfile) {
      const activeTherapists = await prisma.spaTherapist.count({
        where: { organizationId: ctx.organizationId, isActive: true },
      });
      await requirePlanLimit(ctx.organizationId, 'maxTherapists', activeTherapists);
    }

    await ensureSpaRolesAndPermissions(ctx.organizationId);
    const defaultLoc = await ensureDefaultSpaLocation(ctx.organizationId, propertyId);

    const allLocations = await prisma.spaLocation.findMany({
      where: { organizationId: ctx.organizationId, propertyId, isActive: true },
      select: { id: true, posOutletId: true },
    });
    const selectedLocs =
      parsed.data.spaLocationIds && parsed.data.spaLocationIds.length > 0
        ? allLocations.filter((l) => parsed.data.spaLocationIds!.includes(l.id))
        : allLocations;
    const outletIds = selectedLocs
      .map((l) => l.posOutletId)
      .filter((id): id is string => Boolean(id));

    const roleMeta = resolveSpaRoleMeta(parsed.data.roleName);

    const created = await prisma.$transaction(async (tx) => {
      const employeeId = `EMP-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
      const staff = await tx.staff.create({
        data: {
          organizationId: ctx.organizationId,
          employeeId,
          email: normalizedEmail,
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          phone: parsed.data.phone || null,
          department: roleMeta?.department || 'Spa & Wellness',
          position: parsed.data.roleName,
          posPinHash: null,
          propertyAccess: [propertyId],
        },
      });

      const provisioned = await provisionStaffUserAccountAndRoleInTx(tx, {
        staffId: staff.id,
        organizationId: ctx.organizationId,
        propertyId,
        email: normalizedEmail,
        existingEmployeeId: employeeId,
        password: null,
        roleName: parsed.data.roleName,
        actorUserId,
        actorRole,
        actorIsSuperAdmin,
      });

      if (outletIds.length > 0) {
        await syncStaffOutletAccessInTx(tx, {
          staffId: staff.id,
          outletIds,
          assignedBy: actorUserId,
        });
      }

      const effectiveCompType =
        parsed.data.compensationType ??
        (wantsTherapistProfile ? 'COMMISSION_ONLY' : 'SALARY_ONLY');
      const effectiveSalary =
        effectiveCompType === 'COMMISSION_ONLY' ? 0 : Number(parsed.data.monthlySalary ?? 0);
      const effectiveHousing =
        effectiveCompType === 'COMMISSION_ONLY' ? 0 : Number(parsed.data.housingAllowance ?? 0);
      const effectiveTransport =
        effectiveCompType === 'COMMISSION_ONLY' ? 0 : Number(parsed.data.transportAllowance ?? 0);
      const effectiveOther =
        effectiveCompType === 'COMMISSION_ONLY' ? 0 : Number(parsed.data.otherAllowances ?? 0);
      const effectivePfa = parsed.data.pensionFundAdmin?.trim() || null;
      const effectiveRsa = parsed.data.pensionNumber?.trim() || null;

      if (
        effectiveSalary > 0 ||
        effectiveHousing > 0 ||
        effectiveTransport > 0 ||
        effectiveOther > 0 ||
        effectivePfa ||
        effectiveRsa ||
        wantsTherapistProfile
      ) {
        await tx.salaryStructure.upsert({
          where: { staffId: staff.id },
          create: {
            organizationId: ctx.organizationId,
            propertyId,
            staffId: staff.id,
            basicSalary: effectiveSalary,
            housingAllowance: effectiveHousing,
            transportAllowance: effectiveTransport,
            otherAllowances: effectiveOther,
            pensionFundAdmin: effectivePfa,
            pensionNumber: effectiveRsa,
            currency: 'NGN',
            effectiveFrom: new Date(),
            isActive: true,
            createdBy: actorUserId,
          },
          update: {
            basicSalary: effectiveSalary,
            housingAllowance: effectiveHousing,
            transportAllowance: effectiveTransport,
            otherAllowances: effectiveOther,
            pensionFundAdmin: effectivePfa,
            pensionNumber: effectiveRsa,
            isActive: true,
          },
        });
      }

      if (wantsTherapistProfile) {
        const primaryLocationId = selectedLocs[0]?.id || defaultLoc.id;
        await tx.spaTherapist.create({
          data: {
            organizationId: ctx.organizationId,
            propertyId,
            spaLocationId: primaryLocationId,
            staffId: staff.id,
            displayName: `${parsed.data.firstName} ${parsed.data.lastName}`.trim(),
            email: normalizedEmail,
            phone: parsed.data.phone || null,
            specialties: parsed.data.specialties ?? [],
            compensationType: effectiveCompType,
            monthlySalary: effectiveSalary,
            defaultCommissionPercent:
              effectiveCompType === 'SALARY_ONLY'
                ? null
                : parsed.data.defaultCommissionPercent ?? null,
            acceptingWalkIns: true,
          },
        });
      }

      return {
        ...staff,
        userId: provisioned.userId,
        employeeId: provisioned.employeeId,
        roleName: provisioned.assignedRoleName || parsed.data.roleName,
      };
    });

    let inviteResult: { inviteSent: boolean; inviteWarning?: string; inviteExpiresAt?: string } = {
      inviteSent: false,
    };
    const shouldSendInvite =
      parsed.data.sendInviteEmail !== false && Boolean(created.userId);
    if (shouldSendInvite && created.userId) {
      inviteResult = await issueSpaStaffSetPasswordInvite(request, {
        userId: created.userId,
        email: created.email,
        employeeName: `${created.firstName} ${created.lastName}`.trim(),
        employeeId: created.employeeId,
        roleLabel: roleMeta?.label || created.roleName,
        organizationId: ctx.organizationId,
        hasPosPin: false,
      });
    }

    return NextResponse.json(
      {
        staff: created,
        inviteSent: inviteResult.inviteSent,
        inviteWarning: inviteResult.inviteWarning,
        inviteExpiresAt: inviteResult.inviteExpiresAt,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create Spa team member');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = updateSpaTeamMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid staff update payload' },
        { status: 400 },
      );
    }

    const existing = await prisma.staff.findUnique({ where: { id: parsed.data.id } });
    if (!existing || existing.deletedAt) {
      return NextResponse.json({ error: 'Staff member not found' }, { status: 404 });
    }

    const propertyId = existing.propertyAccess?.[0] ?? null;
    const authResult = await authorizeSpaApi({
      propertyId,
      permission: { resource: 'spa.settings', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx, userId: actorUserId } = authResult;
    if (existing.organizationId !== ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const targetPropertyId = ctx.propertyId || propertyId;
    if (!targetPropertyId) {
      return NextResponse.json({ error: 'Property ID required' }, { status: 400 });
    }

    const session = await auth();
    const actorRole = (session?.user as { role?: string } | undefined)?.role ?? null;
    const actorIsSuperAdmin = Boolean(
      (session?.user as { isLodgeCoreAdmin?: boolean } | undefined)?.isLodgeCoreAdmin,
    );

    await ensureSpaRolesAndPermissions(ctx.organizationId);
    const roleMeta = parsed.data.roleName ? resolveSpaRoleMeta(parsed.data.roleName) : null;

    let outletIdsToSync: string[] | null = null;
    if (parsed.data.spaLocationIds) {
      const locs = await prisma.spaLocation.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: targetPropertyId,
          id: { in: parsed.data.spaLocationIds },
        },
        select: { posOutletId: true },
      });
      outletIdsToSync = locs.map((l) => l.posOutletId).filter((id): id is string => Boolean(id));
    }

    const updated = await prisma.$transaction(async (tx) => {
      const staff = await tx.staff.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.firstName !== undefined ? { firstName: parsed.data.firstName } : {}),
          ...(parsed.data.lastName !== undefined ? { lastName: parsed.data.lastName } : {}),
          ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
          ...(parsed.data.roleName !== undefined
            ? {
                position: parsed.data.roleName,
                department: roleMeta?.department || existing.department,
              }
            : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          posPinHash: existing.posPinHash,
        },
      });

      const provisioned = await provisionStaffUserAccountAndRoleInTx(tx, {
        staffId: existing.id,
        organizationId: existing.organizationId,
        propertyId: targetPropertyId,
        email: existing.email,
        existingStaffUserId: existing.userId,
        existingEmployeeId: existing.employeeId,
        password: null,
        roleName: parsed.data.roleName ?? null,
        actorUserId,
        actorRole,
        actorIsSuperAdmin,
      });

      if (outletIdsToSync !== null) {
        await syncStaffOutletAccessInTx(tx, {
          staffId: existing.id,
          outletIds: outletIdsToSync,
          assignedBy: actorUserId,
        });
      }

      const hasCompUpdate =
        parsed.data.compensationType !== undefined ||
        parsed.data.monthlySalary !== undefined ||
        parsed.data.housingAllowance !== undefined ||
        parsed.data.transportAllowance !== undefined ||
        parsed.data.otherAllowances !== undefined ||
        parsed.data.pensionFundAdmin !== undefined ||
        parsed.data.pensionNumber !== undefined ||
        parsed.data.defaultCommissionPercent !== undefined;

      if (hasCompUpdate) {
        const [linkedTh, existingSal] = await Promise.all([
          tx.spaTherapist.findFirst({
            where: { staffId: existing.id, organizationId: existing.organizationId },
            select: { id: true, compensationType: true, monthlySalary: true, defaultCommissionPercent: true },
          }),
          tx.salaryStructure.findUnique({
            where: { staffId: existing.id },
            select: {
              basicSalary: true,
              housingAllowance: true,
              transportAllowance: true,
              otherAllowances: true,
              pensionFundAdmin: true,
              pensionNumber: true,
            },
          }),
        ]);
        const nextCompType =
          parsed.data.compensationType ??
          (linkedTh?.compensationType as 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION' | undefined) ??
          'SALARY_ONLY';
        const nextSalary =
          nextCompType === 'COMMISSION_ONLY'
            ? 0
            : parsed.data.monthlySalary !== undefined
              ? Number(parsed.data.monthlySalary)
              : Number(linkedTh?.monthlySalary ?? existingSal?.basicSalary ?? 0);
        const nextHousing =
          nextCompType === 'COMMISSION_ONLY'
            ? 0
            : parsed.data.housingAllowance !== undefined
              ? Number(parsed.data.housingAllowance)
              : Number(existingSal?.housingAllowance ?? 0);
        const nextTransport =
          nextCompType === 'COMMISSION_ONLY'
            ? 0
            : parsed.data.transportAllowance !== undefined
              ? Number(parsed.data.transportAllowance)
              : Number(existingSal?.transportAllowance ?? 0);
        const nextOther =
          nextCompType === 'COMMISSION_ONLY'
            ? 0
            : parsed.data.otherAllowances !== undefined
              ? Number(parsed.data.otherAllowances)
              : Number(existingSal?.otherAllowances ?? 0);
        const nextPfa =
          parsed.data.pensionFundAdmin !== undefined
            ? parsed.data.pensionFundAdmin?.trim() || null
            : existingSal?.pensionFundAdmin ?? null;
        const nextRsa =
          parsed.data.pensionNumber !== undefined
            ? parsed.data.pensionNumber?.trim() || null
            : existingSal?.pensionNumber ?? null;

        await tx.salaryStructure.upsert({
          where: { staffId: existing.id },
          create: {
            organizationId: existing.organizationId,
            propertyId: targetPropertyId,
            staffId: existing.id,
            basicSalary: nextSalary,
            housingAllowance: nextHousing,
            transportAllowance: nextTransport,
            otherAllowances: nextOther,
            pensionFundAdmin: nextPfa,
            pensionNumber: nextRsa,
            currency: 'NGN',
            effectiveFrom: new Date(),
            isActive: true,
            createdBy: actorUserId,
          },
          update: {
            basicSalary: nextSalary,
            housingAllowance: nextHousing,
            transportAllowance: nextTransport,
            otherAllowances: nextOther,
            pensionFundAdmin: nextPfa,
            pensionNumber: nextRsa,
            isActive: true,
          },
        });

        if (linkedTh) {
          await tx.spaTherapist.update({
            where: { id: linkedTh.id },
            data: {
              compensationType: nextCompType,
              monthlySalary: nextSalary,
              ...(parsed.data.defaultCommissionPercent !== undefined || nextCompType === 'SALARY_ONLY'
                ? {
                    defaultCommissionPercent:
                      nextCompType === 'SALARY_ONLY'
                        ? null
                        : parsed.data.defaultCommissionPercent ?? null,
                  }
                : {}),
            },
          });
        }
      }

      return {
        ...staff,
        userId: provisioned.userId || existing.userId,
        employeeId: provisioned.employeeId || existing.employeeId,
        roleName: provisioned.assignedRoleName || parsed.data.roleName || existing.position,
      };
    });

    if (parsed.data.resendInvite) {
      if (!updated.userId) {
        return NextResponse.json(
          { error: 'This staff member does not have a linked web login account yet.' },
          { status: 400 },
        );
      }
      const resolvedMeta = resolveSpaRoleMeta(updated.roleName);
      const inviteResult = await issueSpaStaffSetPasswordInvite(request, {
        userId: updated.userId,
        email: updated.email,
        employeeName: `${updated.firstName} ${updated.lastName}`.trim(),
        employeeId: updated.employeeId,
        roleLabel: resolvedMeta?.label || updated.roleName,
        organizationId: existing.organizationId,
        hasPosPin: Boolean(updated.posPinHash),
      });
      return NextResponse.json({
        staff: updated,
        inviteSent: inviteResult.inviteSent,
        inviteWarning: inviteResult.inviteWarning,
        inviteExpiresAt: inviteResult.inviteExpiresAt,
      });
    }

    return NextResponse.json({ staff: updated });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa team member');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Staff ID is required' }, { status: 400 });
    }

    const existing = await prisma.staff.findFirst({
      where: { id, deletedAt: null },
      include: {
        spaTherapist: {
          include: {
            _count: {
              select: {
                appointmentItems: true,
                consultationRooms: true,
                appointmentRatings: true,
              },
            },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Staff member not found' }, { status: 404 });
    }

    const targetPropertyId = existing.propertyAccess[0] || '';
    const authResult = await authorizeSpaApi({
      propertyId: targetPropertyId || undefined,
      permission: { resource: 'spa.settings', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;

    if (existing.organizationId !== ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const activePropertyId = ctx.propertyId || targetPropertyId;
    const session = await auth();
    const actorUserId = (session?.user as { id?: string } | undefined)?.id || '';

    if (existing.userId && existing.userId === actorUserId) {
      return NextResponse.json(
        { error: 'You cannot sack your own account.' },
        { status: 400 },
      );
    }

    if (existing.userId) {
      const membership = await prisma.organizationMembership.findFirst({
        where: { userId: existing.userId, organizationId: existing.organizationId },
        select: { role: true },
      });
      if (membership?.role?.toUpperCase() === 'OWNER') {
        return NextResponse.json(
          { error: 'The Organization Owner cannot be sacked from Staff & Roles.' },
          { status: 400 },
        );
      }
    }

    const fullName = `${existing.firstName} ${existing.lastName}`.trim() || existing.email;

    const outcome = await prisma.$transaction(async (tx) => {
      // 1. Remove property access & outlet access at this property.
      const remainingAccess = (existing.propertyAccess ?? []).filter((pid) => pid !== activePropertyId);
      const noRemainingProperties = remainingAccess.length === 0;

      if (activePropertyId && existing.userId) {
        await tx.userRole.deleteMany({
          where: { userId: existing.userId, propertyId: activePropertyId },
        });
      }

      if (activePropertyId) {
        const propertyOutlets = await tx.posOutlet.findMany({
          where: { propertyId: activePropertyId },
          select: { id: true },
        });
        if (propertyOutlets.length > 0) {
          await tx.staffPosOutletAccess.deleteMany({
            where: {
              staffId: existing.id,
              outletId: { in: propertyOutlets.map((o) => o.id) },
            },
          });
        }
      }

      await tx.staff.update({
        where: { id: existing.id },
        data: {
          propertyAccess: remainingAccess,
          ...(noRemainingProperties
            ? {
                isActive: false,
                deletedAt: new Date(),
                posPinHash: null,
                posTokenVersion: { increment: 1 },
              }
            : {}),
        },
      });

      let removedFromOrg = false;
      if (noRemainingProperties && existing.userId) {
        await tx.organizationMembership.deleteMany({
          where: { userId: existing.userId, organizationId: existing.organizationId },
        });
        await tx.userRole.deleteMany({
          where: { userId: existing.userId, propertyId: null },
        });
        removedFromOrg = true;
      }

      // 2. If linked to a SpaTherapist profile at this property, unassign upcoming bookings & delete/archive it.
      let therapistDeleted = false;
      let therapistArchived = false;
      let unassignedCount = 0;

      if (existing.spaTherapist && (!activePropertyId || existing.spaTherapist.propertyId === activePropertyId)) {
        const th = existing.spaTherapist;
        const futureItems = await tx.spaAppointmentItem.findMany({
          where: {
            therapistId: th.id,
            appointment: {
              propertyId: th.propertyId,
              status: { in: ['PENDING', 'BOOKED', 'CONFIRMED'] },
            },
          },
          select: { id: true },
        });
        const futureItemIds = futureItems.map((i) => i.id);
        unassignedCount = futureItemIds.length;

        if (futureItemIds.length > 0) {
          await tx.spaAppointmentItem.updateMany({
            where: { id: { in: futureItemIds } },
            data: { therapistId: null },
          });
          await tx.spaAppointmentItemTherapist.deleteMany({
            where: { appointmentItemId: { in: futureItemIds }, therapistId: th.id },
          });
          await tx.spaTreatmentSession.updateMany({
            where: { appointmentItemId: { in: futureItemIds }, therapistId: th.id },
            data: { therapistId: null },
          });
        }

        const remainingHistory = await tx.spaAppointmentItem.count({
          where: { therapistId: th.id },
        });
        const hasHistory =
          remainingHistory > 0 ||
          th._count.consultationRooms > 0 ||
          th._count.appointmentRatings > 0;

        if (hasHistory) {
          await tx.spaTherapistService.deleteMany({ where: { therapistId: th.id } });
          await tx.spaTherapist.update({
            where: { id: th.id },
            data: {
              isActive: false,
              acceptingWalkIns: false,
              isConsultant: false,
              staffId: null,
            },
          });
          therapistArchived = true;
        } else {
          await tx.spaTherapist.delete({ where: { id: th.id } });
          therapistDeleted = true;
        }
      }

      return { removedFromOrg, therapistDeleted, therapistArchived, unassignedCount };
    });

    const parts: string[] = [`${fullName} has been sacked and removed from this property.`];
    if (outcome.removedFromOrg) parts.push('Organization access revoked.');
    if (outcome.therapistDeleted) parts.push('Linked therapist profile deleted.');
    if (outcome.therapistArchived) parts.push('Linked therapist profile archived to preserve past history.');
    if (outcome.unassignedCount > 0) {
      parts.push(`${outcome.unassignedCount} upcoming appointment(s) marked Unassigned for Reception.`);
    }

    return NextResponse.json({
      success: true,
      id: existing.id,
      ...outcome,
      message: parts.join(' '),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to sack Spa team member');
  }
}
