import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { updateSpaAppointmentStatus } from '@/lib/spa/appointment-service';

const patchSchema = z.object({
  action: z.enum(['CHECK_IN', 'CANCEL', 'NO_SHOW']),
  reason: z.string().trim().max(300).nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid status update' }, { status: 400 });
    }

    const existing = await prisma.spaAppointment.findUnique({
      where: { id },
      select: { id: true, propertyId: true, organizationId: true },
    });
    if (!existing) return NextResponse.json({ error: 'Appointment not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.appointments', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const appointment = await updateSpaAppointmentStatus({
      appointmentId: existing.id,
      organizationId: existing.organizationId,
      action: parsed.data.action,
      reason: parsed.data.reason,
    });

    return NextResponse.json({ appointment });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa appointment');
  }
}
