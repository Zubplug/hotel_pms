import { NextRequest, NextResponse } from 'next/server';

const LC_API = process.env.LC_API_URL ?? 'https://pms.zubplug.com.ng/api/v1/public';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const holdToken = typeof body?.holdToken === 'string' ? body.holdToken : '';
    const promotionCode = typeof body?.promotionCode === 'string' ? body.promotionCode : '';
    if (!holdToken || !promotionCode.trim()) return NextResponse.json({ error: 'A booking hold and promotion code are required' }, { status: 400 });

    const response = await fetch(`${LC_API}/promotion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Publishable-Key': process.env.LC_PUBLISHABLE_KEY ?? '' },
      body: JSON.stringify({ holdToken, promotionCode }),
      cache: 'no-store',
    });
    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error('[/api/promotion]', error);
    return NextResponse.json({ error: 'INTERNAL_ERROR', message: 'Could not apply promotion' }, { status: 500 });
  }
}

export async function GET() {
  try {
    const response = await fetch(`${LC_API}/promotion`, {
      headers: { 'X-Publishable-Key': process.env.LC_PUBLISHABLE_KEY ?? '' },
      cache: 'no-store',
    });
    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error('[/api/promotion GET]', error);
    return NextResponse.json({ error: 'INTERNAL_ERROR', message: 'Could not load current offers' }, { status: 500 });
  }
}
