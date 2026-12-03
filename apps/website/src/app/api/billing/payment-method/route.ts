import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { auth } from '@/auth';
import prisma, { requestBillingPaymentMethodUpdate } from '@hotel-pms/db';

export async function POST(request: NextRequest) {
  const session = await auth();
  const user = session?.user as { organizationId?: string; id?: string } | undefined;
  if (!user?.organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const result = await requestBillingPaymentMethodUpdate(prisma, { organizationId: user.organizationId, subscriptionId: typeof body.subscriptionId === 'string' ? body.subscriptionId : null, requestedByUserId: user.id, notes: typeof body.notes === 'string' ? body.notes : null, idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : randomUUID() });
  return NextResponse.json({ request: result, message: 'LodgeCore billing will contact you to update the payment method securely.' });
}
