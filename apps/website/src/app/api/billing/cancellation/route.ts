import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { auth } from '@/auth';
import prisma, { requestSubscriptionCancellation } from '@hotel-pms/db';

export async function POST(request: NextRequest) {
  const session = await auth();
  const user = session?.user as { organizationId?: string; id?: string } | undefined;
  if (!user?.organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const subscriptionId = typeof body.subscriptionId === 'string' ? body.subscriptionId : '';
  const policy = body.policy === 'IMMEDIATE' ? 'IMMEDIATE' : 'PERIOD_END';
  if (!subscriptionId) return NextResponse.json({ error: 'Missing subscriptionId' }, { status: 400 });
  try {
    const result = await requestSubscriptionCancellation(prisma, { organizationId: user.organizationId, subscriptionId, requestedByUserId: user.id, reason: typeof body.reason === 'string' ? body.reason : null, policy, idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : randomUUID() });
    return NextResponse.json({ request: result });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Cancellation could not be completed' }, { status: 409 });
  }
}
