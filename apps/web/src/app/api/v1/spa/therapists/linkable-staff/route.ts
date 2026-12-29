import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

/**
 * GET /api/v1/spa/therapists/linkable-staff
 * Returns active Staff members on this property who do NOT yet have a SpaTherapist
 * profile, so admins can link a Receptionist / Front Desk / Cashier as a dual-role
 * therapist in one click without creating a second email/login.
 */
export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'propertyId is required' }, { status: 400 });
  }

  try {
    const staff = await prisma.staff.findMany({
      where: {
        organizationId: authRes.ctx.organizationId,
        isActive: true,
        propertyAccess: { has: authRes.ctx.propertyId },
        spaTherapist: { is: null },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        position: true,
        department: true,
        employeeId: true,
        userId: true,
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });

    return NextResponse.json({
      staff: staff.map((s) => ({
        id: s.id,
        fullName: `${s.firstName} ${s.lastName}`.trim(),
        email: s.email,
        phone: s.phone,
        position: s.position,
        department: s.department,
        employeeId: s.employeeId,
        hasLogin: Boolean(s.userId),
      })),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load linkable staff');
  }
}
