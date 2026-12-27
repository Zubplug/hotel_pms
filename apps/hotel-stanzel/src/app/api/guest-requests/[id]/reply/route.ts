import { NextRequest, NextResponse } from 'next/server';

const LC_ORIGIN = (process.env.LC_API_URL ?? 'https://pms.zubplug.com.ng/api/v1/public').replace(
  /\/api\/v1\/public\/?$/,
  '',
);

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const token = req.headers.get('x-guest-portal-token') ?? '';
    const body = await req.json();
    const res = await fetch(`${LC_ORIGIN}/api/v1/guest-portal/requests/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-guest-portal-token': token,
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json(
      { error: { message: 'Could not send reply.' } },
      { status: 502 },
    );
  }
}
