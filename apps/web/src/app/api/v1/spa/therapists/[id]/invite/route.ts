import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import { issueSpaStaffSetPasswordInvite } from '@/lib/spa/staff-invite';
import {
  provisionStaffUserAccountAndRoleInTx,
  resolveSpaRoleMeta,
  syncStaffOutletAccessInTx,
} from '@/lib/spa/staff-role-assignment';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  try {
    const therapist = await prisma.spaTherapist.findUnique({
      where: { id },
      include: {
        spaLocation: { select: { id: true, posOutletId: true } },
        staff: { select: { id: true, userId: true, employeeId: true, propertyAccess: true } },
      },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist not found' }, { status: 404 });
    }

    const authResult = await authorizeSpaApi({
      propertyId: therapist.propertyId,
      permission: { resource: 'spa.therapists', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (therapist.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const normalizedEmail = therapist.email?.trim().toLowerCase() || null;
    if (!normalizedEmail) {
      return NextResponse.json(
        { error: 'Add an email address to this practitioner profile before sending a login invite.' },
        { status: 400 },
      );
    }

    const session = await auth();
    const actorUserId = (session?.user as { id?: string } | undefined)?.id || '';
    const actorRole = (session?.user as { role?: string | null } | undefined)?.role ?? null;
    const actorIsSuperAdmin = Boolean(
      (session?.user as { isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean } | undefined)?.isSuperAdmin ||
      (session?.user as { isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean } | undefined)?.isLodgeCoreAdmin,
    );

    await ensureSpaRolesAndPermissions(therapist.organizationId);
    const roleMeta = resolveSpaRoleMeta('SPA_THERAPIST');

    const provisioned = await prisma.$transaction(async (tx) => {
      let staffId = therapist.staffId;
      let employeeId = therapist.staff?.employeeId ?? null;
      let userId = therapist.staff?.userId ?? null;

      if (staffId && userId) {
        return { staffId, userId, employeeId };
      }

      const existingStaff = staffId
        ? await tx.staff.findUnique({
            where: { id: staffId },
            select: { id: true, organizationId: true, userId: true, employeeId: true, propertyAccess: true },
          })
        : await tx.staff.findFirst({
            where: {
              email: { equals: normalizedEmail, mode: 'insensitive' },
            },
            select: { id: true, organizationId: true, userId: true, employeeId: true, propertyAccess: true },
          });

      if (existingStaff && existingStaff.organizationId !== therapist.organizationId) {
        return {
          conflictError:
            'This email address is already registered to a staff account in another organization. Update this practitioner to a unique email address before sending an invite.',
        } as const;
      }

      if (existingStaff) {
        staffId = existingStaff.id;
        employeeId = existingStaff.employeeId;
        const nextAccess = Array.isArray(existingStaff.propertyAccess)
          ? Array.from(new Set([...existingStaff.propertyAccess, therapist.propertyId]))
          : [therapist.propertyId];
        await tx.staff.update({
          where: { id: existingStaff.id },
          data: { propertyAccess: nextAccess },
        });
        const res = await provisionStaffUserAccountAndRoleInTx(tx, {
          staffId: existingStaff.id,
          organizationId: therapist.organizationId,
          propertyId: therapist.propertyId,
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
        userId = res.userId;
      } else {
        const nameParts = therapist.displayName.trim().split(/\s+/);
        const firstName = nameParts[0] || therapist.displayName;
        const lastName = nameParts.slice(1).join(' ') || 'Specialist';
        employeeId = `EMP-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
        const createdStaff = await tx.staff.create({
          data: {
            organizationId: therapist.organizationId,
            employeeId,
            email: normalizedEmail,
            firstName,
            lastName,
            phone: therapist.phone || null,
            department: roleMeta?.department || 'Spa Therapy',
            position: 'SPA_THERAPIST',
            posPinHash: null,
            propertyAccess: [therapist.propertyId],
          },
        });
        staffId = createdStaff.id;
        const res = await provisionStaffUserAccountAndRoleInTx(tx, {
          staffId: createdStaff.id,
          organizationId: therapist.organizationId,
          propertyId: therapist.propertyId,
          email: normalizedEmail,
          existingEmployeeId: employeeId,
          password: null,
          roleName: 'SPA_THERAPIST',
          actorUserId,
          actorRole,
          actorIsSuperAdmin,
        });
        userId = res.userId;
      }

      if (therapist.staffId !== staffId) {
        await tx.spaTherapist.update({
          where: { id: therapist.id },
          data: { staffId },
        });
      }

      if (therapist.spaLocation?.posOutletId && staffId) {
        await syncStaffOutletAccessInTx(tx, {
          staffId,
          outletIds: [therapist.spaLocation.posOutletId],
          assignedBy: actorUserId,
        });
      }

      return { staffId, userId, employeeId };
    });

    if ('conflictError' in provisioned) {
      return NextResponse.json({ error: provisioned.conflictError }, { status: 409 });
    }

    if (!provisioned.userId) {
      return NextResponse.json({ error: 'Could not provision user account for this therapist.' }, { status: 500 });
    }

    const inviteResult = await issueSpaStaffSetPasswordInvite(request, {
      userId: provisioned.userId,
      email: normalizedEmail,
      employeeName: therapist.displayName,
      employeeId: provisioned.employeeId,
      roleLabel: roleMeta?.label || 'Spa Therapist / Practitioner',
      organizationId: therapist.organizationId,
      hasPosPin: false,
      includePosPin: false,
    });

    return NextResponse.json(inviteResult);
  } catch (error) {
    return handleSpaApiError(error, 'Unable to send therapist login invite');
  }
}
