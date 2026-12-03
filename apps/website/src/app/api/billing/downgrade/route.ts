import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { auth } from '@/auth';
import prisma, { scheduleSubscriptionDowngrade } from '@hotel-pms/db';

export async function POST(request: NextRequest) {
  const session = await auth();
  const user = session?.user as { organizationId?: string; id?: string } | undefined;
  if (!user?.organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (typeof body.subscriptionId !== 'string' || typeof body.targetPlanId !== 'string') return NextResponse.json({ error: 'Missing subscription or target plan' }, { status: 400 });
  try {
    const result = await scheduleSubscriptionDowngrade(prisma, { organizationId: user.organizationId, subscriptionId: body.subscriptionId, targetPlanId: body.targetPlanId, requestedByUserId: user.id, reason: typeof body.reason === 'string' ? body.reason : null, idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : randomUUID() });
    return NextResponse.json({ request: result });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Downgrade could not be scheduled' }, { status: 409 });
  }
}
