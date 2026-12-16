import crypto from 'node:crypto';
import { hash } from 'bcryptjs';
import prisma, { type Prisma } from '@hotel-pms/db';

export type SpaStaffRoleCode =
  | 'SPA_RECEPTIONIST'
  | 'SPA_CASHIER'
  | 'SPA_FRONT_DESK'
  | 'SPA_STOCK_KEEPER'
  | 'SPA_THERAPIST'
  | 'SPA_MANAGER';

export type SpaStaffRoleOption = {
  code: SpaStaffRoleCode;
  label: string;
  department: string;
  description: string;
  landingPath: string;
  supportsPosPin: boolean;
};

export const SPA_STAFF_ROLE_OPTIONS: readonly SpaStaffRoleOption[] = [
  {
    code: 'SPA_RECEPTIONIST',
    label: 'Spa Receptionist',
    department: 'Spa Reception',
    description: 'Walk-in & online bookings, customer check-in, treatment calendar, room & therapist assignment.',
    landingPath: '/spa/calendar',
    supportsPosPin: true,
  },
  {
    code: 'SPA_CASHIER',
    label: 'Spa Cashier (POS)',
    department: 'Spa POS',
    description: 'Spa POS billing for treatments & retail, split payments, discounts, vouchers & room folio handoff.',
    landingPath: '/spa/pos',
    supportsPosPin: true,
  },
  {
    code: 'SPA_FRONT_DESK',
    label: 'Spa Front Desk (Reception + Cashier)',
    department: 'Spa Reception',
    description: 'Combined role for one person managing both bookings/check-in and Spa POS checkout.',
    landingPath: '/spa/calendar',
    supportsPosPin: true,
  },
  {
    code: 'SPA_STOCK_KEEPER',
    label: 'Spa Inventory & Stock Keeper',
    department: 'Spa Inventory',
    description: 'Retail SKUs, massage oils/consumables, batch expiry, stock adjustments & reorders.',
    landingPath: '/spa/inventory',
    supportsPosPin: false,
  },
  {
    code: 'SPA_THERAPIST',
    label: 'Spa Therapist / Practitioner',
    department: 'Spa Therapy',
    description: 'Personal treatment queue, live session start/pause/completion timer & commission tracker.',
    landingPath: '/spa/my-schedule',
    supportsPosPin: false,
  },
  {
    code: 'SPA_MANAGER',
    label: 'Spa Manager',
    department: 'Spa Management',
    description: 'Full Spa command center, catalog pricing, staff & therapist setup, payouts, reports & settings.',
    landingPath: '/spa',
    supportsPosPin: true,
  },
];

const RESTRICTED_ADMIN_ROLES = new Set(['SUPER_ADMIN', 'CEO', 'OWNER']);

export function resolveSpaRoleMeta(roleCode: string | null | undefined): SpaStaffRoleOption | null {
  if (!roleCode) return null;
  const upper = roleCode.trim().toUpperCase();
  return SPA_STAFF_ROLE_OPTIONS.find((opt) => opt.code === upper) ?? null;
}

export async function provisionStaffUserAccountAndRoleInTx(
  tx: Prisma.TransactionClient,
  params: {
    staffId: string;
    organizationId: string;
    propertyId: string;
    email: string;
    existingStaffUserId?: string | null;
    existingEmployeeId?: string | null;
    password?: string | null;
    roleId?: string | null;
    roleName?: string | null;
    actorUserId: string;
    actorRole?: string | null;
    actorIsSuperAdmin?: boolean;
    replacePropertyRoles?: boolean;
  },
): Promise<{ userId: string | null; assignedRoleName: string | null; employeeId: string }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const wantsRole = Boolean(params.roleId || params.roleName);
  const wantsPassword = Boolean(params.password && params.password.length > 0);

  const employeeId =
    params.existingEmployeeId || `EMP-${params.staffId.replace(/-/g, '').slice(0, 12).toUpperCase()}`;

  if (!wantsRole && !wantsPassword && !params.existingStaffUserId) {
    return { userId: null, assignedRoleName: null, employeeId };
  }

  if (wantsPassword && String(params.password).length < 8) {
    throw new Error('Login password must be at least 8 characters');
  }

  let user = params.existingStaffUserId
    ? await tx.user.findUnique({ where: { id: params.existingStaffUserId } })
    : await tx.user.findUnique({ where: { email: normalizedEmail } });

  if (user?.staffId && user.staffId !== params.staffId) {
    throw new Error('A web account already belongs to another employee with this email address');
  }

  if (user) {
    const updateData: Prisma.UserUpdateInput = {
      staffId: params.staffId,
    };
    if (wantsPassword) {
      updateData.passwordHash = await hash(String(params.password), 12);
    }
    user = await tx.user.update({
      where: { id: user.id },
      data: updateData,
    });
  } else {
    const initialHash = wantsPassword
      ? await hash(String(params.password), 12)
      : await hash(crypto.randomBytes(24).toString('hex'), 10);
    user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash: initialHash,
        staffId: params.staffId,
      },
    });
  }

  await tx.staff.update({
    where: { id: params.staffId },
    data: { userId: user.id, employeeId },
  });

  await tx.organizationMembership.upsert({
    where: { userId: user.id },
    update: { organizationId: params.organizationId, status: 'ACTIVE', role: 'MEMBER' },
    create: {
      userId: user.id,
      organizationId: params.organizationId,
      status: 'ACTIVE',
      role: 'MEMBER',
    },
  });

  let assignedRoleName: string | null = null;
  if (wantsRole) {
    const roleRecord = params.roleId
      ? await tx.role.findFirst({
          where: { id: params.roleId, organizationId: params.organizationId },
        })
      : await tx.role.findFirst({
          where: {
            organizationId: params.organizationId,
            name: String(params.roleName).trim().toUpperCase(),
          },
        });

    if (!roleRecord) {
      throw new Error(`Role "${params.roleName || params.roleId}" was not found for this organization`);
    }

    const actorRoleUpper = String(params.actorRole || '').toUpperCase();
    const canAssignRestricted = Boolean(
      params.actorIsSuperAdmin || RESTRICTED_ADMIN_ROLES.has(actorRoleUpper),
    );
    if (RESTRICTED_ADMIN_ROLES.has(roleRecord.name.toUpperCase()) && !canAssignRestricted) {
      throw new Error('Only Owners or Super Admins can assign executive-level roles');
    }

    if (params.replacePropertyRoles !== false) {
      await tx.userRole.deleteMany({
        where: {
          userId: user.id,
          propertyId: params.propertyId,
          roleId: { not: roleRecord.id },
        },
      });
    }

    const existingAssignment = await tx.userRole.findFirst({
      where: {
        userId: user.id,
        roleId: roleRecord.id,
        propertyId: params.propertyId,
      },
    });
    if (!existingAssignment) {
      await tx.userRole.create({
        data: {
          userId: user.id,
          roleId: roleRecord.id,
          propertyId: params.propertyId,
          grantedBy: params.actorUserId,
        },
      });
    }
    assignedRoleName = roleRecord.name;
  }

  return { userId: user.id, assignedRoleName, employeeId };
}

export async function syncStaffOutletAccessInTx(
  tx: Prisma.TransactionClient,
  params: {
    staffId: string;
    outletIds: string[];
    assignedBy: string;
  },
) {
  await tx.staffPosOutletAccess.deleteMany({ where: { staffId: params.staffId } });
  const uniqueIds = Array.from(new Set(params.outletIds.filter(Boolean)));
  if (uniqueIds.length > 0) {
    await tx.staffPosOutletAccess.createMany({
      data: uniqueIds.map((outletId) => ({
        staffId: params.staffId,
        outletId,
        assignedBy: params.assignedBy,
      })),
    });
  }
}

export async function loadUsersRoleMapForStaff(
  propertyId: string,
  userIds: Array<string | null | undefined>,
): Promise<Map<string, { roleId: string | null; roleName: string | null; hasPassword: boolean }>> {
  const uniqueIds = Array.from(new Set(userIds.filter((id): id is string => Boolean(id))));
  const map = new Map<string, { roleId: string | null; roleName: string | null; hasPassword: boolean }>();
  if (uniqueIds.length === 0) return map;

  const users = await prisma.user.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      passwordHash: true,
      roles: {
        where: { OR: [{ propertyId }, { propertyId: null }] },
        include: { role: { select: { id: true, name: true } } },
        orderBy: [{ grantedAt: 'desc' }],
      },
    },
  });

  for (const u of users) {
    const primary = u.roles[0]?.role ?? null;
    map.set(u.id, {
      roleId: primary?.id ?? null,
      roleName: primary?.name ?? null,
      hasPassword: Boolean(u.passwordHash),
    });
  }
  return map;
}
