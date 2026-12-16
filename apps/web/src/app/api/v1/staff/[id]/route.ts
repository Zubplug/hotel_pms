import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { hash } from 'bcryptjs';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import {
  provisionStaffUserAccountAndRoleInTx,
  syncStaffOutletAccessInTx,
} from '@/lib/spa/staff-role-assignment';

const UPDATE_ALLOWED_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'CEO',
  'HOTEL_MANAGER',
  'GENERAL_MANAGER',
  'MANAGER',
  'DIRECTOR',
  'SPA_MANAGER',
];

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await auth();
    
    if (!session?.user || !UPDATE_ALLOWED_ROLES.includes(String(session.user.role || '').toUpperCase())) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const { firstName, lastName, department, position, posPin, posOutlets, isActive, selfServicePassword, roleId, roleName } = body;

    const existingStaff = await prisma.staff.findUnique({ where: { id } });
    if (!existingStaff) {
      return NextResponse.json({ error: 'Staff not found' }, { status: 404 });
    }
    if (session.user.organizationId && existingStaff.organizationId !== session.user.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const propertyId = (session.user as { propertyId?: string | null }).propertyId || existingStaff.propertyAccess?.[0];
    if (roleName && String(roleName).toUpperCase().startsWith('SPA_')) {
      await ensureSpaRolesAndPermissions(existingStaff.organizationId);
    }

    let posPinHash = existingStaff.posPinHash;
    if (posPin && String(posPin).length === 4) {
      posPinHash = await hash(String(posPin), 10);
    }

    const updatedStaff = await prisma.$transaction(async (tx) => {
      const staff = await tx.staff.update({
        where: { id },
        data: {
          firstName: firstName ? String(firstName).trim() : existingStaff.firstName,
          lastName: lastName ? String(lastName).trim() : existingStaff.lastName,
          department: department !== undefined ? (department ? String(department).trim() : 'General') : existingStaff.department,
          position: position !== undefined ? (position ? String(position).trim() : 'Staff') : existingStaff.position,
          posPinHash,
          isActive: isActive !== undefined ? Boolean(isActive) : existingStaff.isActive
        }
      });

      if (propertyId) {
        await provisionStaffUserAccountAndRoleInTx(tx, {
          staffId: id,
          organizationId: existingStaff.organizationId,
          propertyId,
          email: existingStaff.email,
          existingStaffUserId: existingStaff.userId,
          existingEmployeeId: existingStaff.employeeId,
          password: selfServicePassword ? String(selfServicePassword) : null,
          roleId: roleId ? String(roleId) : null,
          roleName: roleName ? String(roleName) : null,
          actorUserId: session.user.id,
          actorRole: session.user.role,
          actorIsSuperAdmin: Boolean((session.user as { isLodgeCoreAdmin?: boolean }).isLodgeCoreAdmin),
        });
      }

      if (posOutlets && Array.isArray(posOutlets)) {
        await syncStaffOutletAccessInTx(tx, {
          staffId: id,
          outletIds: posOutlets.map(String),
          assignedBy: session.user.id,
        });
      }

      return staff;
    });

    return NextResponse.json({ data: updatedStaff });
  } catch (error) {
    console.error('Failed to update staff:', error);
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: message === 'Internal Server Error' ? 500 : 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await auth();
    
    if (!session?.user || !['SUPER_ADMIN', 'HOTEL_MANAGER', 'DIRECTOR'].includes(String(session.user.role || '').toUpperCase())) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Soft delete by setting isActive to false
    const staff = await prisma.staff.update({
      where: { id },
      data: { isActive: false }
    });

    return NextResponse.json({ data: staff });
  } catch (error) {
    console.error('Failed to delete staff:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
