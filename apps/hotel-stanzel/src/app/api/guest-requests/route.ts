import { NextRequest, NextResponse } from 'next/server';

const LC_ORIGIN = (process.env.LC_API_URL ?? 'https://pms.zubplug.com.ng/api/v1/public').replace(
  /\/api\/v1\/public\/?$/,
  '',
);

export async function GET(req: NextRequest) {
  try {
    const token = req.headers.get('x-guest-portal-token') ?? '';
    const res = await fetch(`${LC_ORIGIN}/api/v1/guest-portal/requests`, {
      headers: { 'x-guest-portal-token': token },
      cache: 'no-store',
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json(
      { error: { message: 'Could not load guest requests.' } },
      { status: 502 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const token = req.headers.get('x-guest-portal-token') ?? '';
    const body = await req.json();
    const res = await fetch(`${LC_ORIGIN}/api/v1/guest-portal/requests`, {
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
      { error: { message: 'Could not send request to Front Desk.' } },
      { status: 502 },
    );
  }
}
