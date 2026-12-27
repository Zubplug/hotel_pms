import { NextRequest, NextResponse } from 'next/server';

const LC_ORIGIN = (process.env.LC_API_URL ?? 'https://pms.zubplug.com.ng/api/v1/public').replace(
  /\/api\/v1\/public\/?$/,
  '',
);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const res = await fetch(`${LC_ORIGIN}/api/v1/guest-portal/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json(
      { error: { message: 'Could not reach guest messaging service.' } },
      { status: 502 },
    );
  }
}
