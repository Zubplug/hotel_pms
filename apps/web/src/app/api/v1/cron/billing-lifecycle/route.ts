import { NextResponse } from 'next/server';
import prisma, { runBillingLifecycle } from '@hotel-pms/db';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const configured = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');
  if (!configured || authorization !== `Bearer ${configured}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const result = await runBillingLifecycle(prisma);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[billing lifecycle] scheduler failed', error);
    return NextResponse.json({ error: 'Billing lifecycle processing failed' }, { status: 500 });
  }
}
