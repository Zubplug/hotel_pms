import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requirePlanLimit } from '@/lib/auth/entitlement';
import { resolveTrustedRequestOrigin } from '@/lib/domain-brand';
import { sendEmployeeInvitationEmail } from '@/lib/email/send-employee-invitation';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import {
  loadUsersRoleMapForStaff,
  provisionStaffUserAccountAndRoleInTx,
  resolveSpaRoleMeta,
  SPA_STAFF_ROLE_OPTIONS,
  syncStaffOutletAccessInTx,
} from '@/lib/spa/staff-role-assignment';

async function issueSpaStaffSetPasswordInvite(
  request: NextRequest,
  params: {
    userId: string;
    email: string;
    employeeName: string;
    employeeId?: string | null;
    roleLabel?: string | null;
    organizationId: string;
    hasPosPin?: boolean;
  },
): Promise<{ inviteSent: boolean; inviteWarning?: string; inviteExpiresAt: string }> {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId: params.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.passwordResetToken.create({
      data: { userId: params.userId, tokenHash, expiresAt },
    });
  });

  const org = await prisma.organization.findUnique({
    where: { id: params.organizationId },
    select: { name: true },
  });
  const origin = resolveTrustedRequestOrigin(request);
  const inviteUrl = `${origin}/reset-password/${rawToken}`;

  try {
    await sendEmployeeInvitationEmail({
      to: params.email,
      inviteUrl,
      expiresAt,
      employeeName: params.employeeName,
      organizationName: org?.name || 'LodgeCore Spa',
      brand: 'SPA',
      employeeId: params.employeeId,
      roleLabel: params.roleLabel,
      hasPosPin: params.hasPosPin,
    });
    return { inviteSent: true, inviteExpiresAt: expiresAt.toISOString() };
  } catch (err) {
    console.error('[spa.team] welcome/set-password email failed:', err);
    return {
      inviteSent: false,
      inviteWarning: err instanceof Error ? err.message : 'Unable to send welcome email',
      inviteExpiresAt: expiresAt.toISOString(),
    };
  }
}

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
          deletedAt: null,
        },
        include: {
          outletAccess: {
            include: { outlet: { select: { id: true, name: true } } },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
      }),
      prisma.spaTherapist.findMany({
        where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, staffId: { not: null } },
        select: { id: true, staffId: true, displayName: true, compensationType: true },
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
        therapistProfile: therapistByStaffId.get(s.id) ?? null,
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
            compensationType: parsed.data.compensationType ?? 'COMMISSION_ONLY',
            monthlySalary: parsed.data.monthlySalary ?? 0,
            defaultCommissionPercent: parsed.data.defaultCommissionPercent ?? null,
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
