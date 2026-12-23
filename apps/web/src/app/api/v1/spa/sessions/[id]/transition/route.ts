import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { transitionSpaTreatmentSession } from '@/lib/spa/appointment-service';

const transitionSchema = z.object({
  action: z.enum(['START', 'PAUSE', 'RESUME', 'COMPLETE', 'STEP_COMPLETE']),
  therapistNotes: z.string().trim().max(600).nullable().optional(),
  recommendedProductNote: z.string().trim().max(300).nullable().optional(),
  operationId: z.string().trim().max(120).nullable().optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const parsed = transitionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid session transition' }, { status: 400 });
    }

    const existing = await prisma.spaTreatmentSession.findUnique({
      where: { id },
      select: { id: true, propertyId: true, organizationId: true },
    });
    if (!existing) return NextResponse.json({ error: 'Treatment session not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.sessions', action: 'execute' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const session = await transitionSpaTreatmentSession({
      sessionId: existing.id,
      organizationId: existing.organizationId,
      action: parsed.data.action,
      therapistNotes: parsed.data.therapistNotes,
      recommendedProductNote: parsed.data.recommendedProductNote,
      operationId: parsed.data.operationId,
    });

    return NextResponse.json({ session });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update treatment session');
  }
}
