import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { hash } from 'bcryptjs';
import { requirePlanLimit } from '@/lib/auth/entitlement';
import { requireModuleAccess } from '@/lib/auth/module-access';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import {
  loadUsersRoleMapForStaff,
  provisionStaffUserAccountAndRoleInTx,
  syncStaffOutletAccessInTx,
} from '@/lib/spa/staff-role-assignment';

const STAFF_MANAGER_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'CEO',
  'HOTEL_MANAGER',
  'GENERAL_MANAGER',
  'MANAGER',
  'DIRECTOR',
  'SPA_MANAGER',
];

const OPERATIONS_POSITIONS = new Set([
  'WAITER', 'WAITRESS', 'CASHIER', 'POS', 'POS_OPERATOR', 'POS_CASHIER',
  'FNB_MANAGER', 'F&B_MANAGER', 'FB_MANAGER', 'RESTAURANT_MANAGER', 'BANQUET_MANAGER', 'EVENT_MANAGER',
  'HOUSEKEEPER', 'HOUSEKEEPING', 'MAINTENANCE', 'MAINTENANCE_MANAGER',
  'INVENTORY_MANAGER', 'STOCK_MANAGER', 'STOCK_KEEPER', 'PROCUREMENT_MANAGER',
  'OUTLET_HEAD', 'LAUNDRY', 'LAUNDRY_MANAGER',
]);

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const propertyId = searchParams.get('propertyId') || (session.user as { propertyId?: string | null }).propertyId;

    if (!propertyId) {
      return NextResponse.json({ error: 'Property ID required' }, { status: 400 });
    }

    const staffList = await prisma.staff.findMany({
      where: {
        organizationId: session.user.organizationId ?? undefined,
        propertyAccess: { has: propertyId },
        deletedAt: null,
      },
      include: {
        outletAccess: {
          include: {
            outlet: {
              select: { id: true, name: true }
            }
          }
        },
      },
      orderBy: { createdAt: 'desc' }
    });

    const userRoleMap = await loadUsersRoleMapForStaff(
      propertyId,
      staffList.map((s) => s.userId),
    );

    return NextResponse.json({
      data: staffList.map((s) => {
        const userInfo = s.userId ? userRoleMap.get(s.userId) : undefined;
        return {
          ...s,
          assignedRoleId: userInfo?.roleId ?? null,
          assignedRoleName: userInfo?.roleName ?? null,
        };
      }),
    });
  } catch (error) {
    console.error('Failed to fetch staff:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user || !STAFF_MANAGER_ROLES.includes(String(session.user.role || '').toUpperCase())) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const propertyId = (session.user as { propertyId?: string | null }).propertyId;
    if (!propertyId) {
      return NextResponse.json({ error: 'Property ID required' }, { status: 400 });
    }

    const body = await req.json();
    const { firstName, lastName, email, department, position, posPin, posOutlets, selfServicePassword, roleId, roleName } = body;

    if (!firstName || !lastName || !email) {
      return NextResponse.json({ error: 'First name, last name, and email are required' }, { status: 400 });
    }

    const organizationId = (session.user as { organizationId?: string | null }).organizationId;
    if (!organizationId) {
      return NextResponse.json({ error: 'Session is missing organizationId' }, { status: 403 });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existingByEmail = await prisma.staff.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
    if (existingByEmail) {
      return NextResponse.json({ error: 'A staff profile with this email address already exists' }, { status: 400 });
    }

    const resolvedPosition = String(position || roleName || 'Staff').trim();
    const normalizedPosition = resolvedPosition.toUpperCase().replace(/[ -]+/g, '_');
    if (OPERATIONS_POSITIONS.has(normalizedPosition)) {
      try {
        await requireModuleAccess(session.user.id, 'MODULE_OPERATIONS', propertyId);
      } catch {
        return NextResponse.json({ error: `${normalizedPosition.replaceAll('_', ' ')} staff require the Professional plan or higher` }, { status: 402 });
      }
    }

    const currentStaffCount = await prisma.staff.count({ where: { organizationId, isActive: true, deletedAt: null } });
    await requirePlanLimit(organizationId, 'maxUsers', currentStaffCount);

    if (roleName && String(roleName).toUpperCase().startsWith('SPA_')) {
      await ensureSpaRolesAndPermissions(organizationId);
    }

    let posPinHash = null;
    if (posPin && String(posPin).length === 4) {
      posPinHash = await hash(String(posPin), 10);
    }

    const newStaff = await prisma.$transaction(async (tx) => {
      const staff = await tx.staff.create({
        data: {
          organizationId,
          employeeId: `EMP-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`,
          email: normalizedEmail,
          firstName: String(firstName).trim(),
          lastName: String(lastName).trim(),
          department: department ? String(department).trim() : 'General',
          position: resolvedPosition,
          posPinHash,
          propertyAccess: [propertyId],
        }
      });

      await provisionStaffUserAccountAndRoleInTx(tx, {
        staffId: staff.id,
        organizationId,
        propertyId,
        email: normalizedEmail,
        existingEmployeeId: staff.employeeId,
        password: selfServicePassword ? String(selfServicePassword) : null,
        roleId: roleId ? String(roleId) : null,
        roleName: roleName ? String(roleName) : null,
        actorUserId: session.user.id,
        actorRole: session.user.role,
        actorIsSuperAdmin: Boolean((session.user as { isLodgeCoreAdmin?: boolean }).isLodgeCoreAdmin),
      });

      if (posOutlets && Array.isArray(posOutlets) && posOutlets.length > 0) {
        await syncStaffOutletAccessInTx(tx, {
          staffId: staff.id,
          outletIds: posOutlets.map(String),
          assignedBy: session.user.id,
        });
      }

      return staff;
    });

    return NextResponse.json({ data: newStaff }, { status: 201 });
  } catch (error) {
    console.error('Failed to create staff:', error);
    if (error instanceof Error && /limit exceeded|active subscription/i.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 402 });
    }
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: message === 'Internal Server Error' ? 500 : 400 });
  }
}
