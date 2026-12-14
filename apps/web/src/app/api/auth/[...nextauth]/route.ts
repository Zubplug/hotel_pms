import { NextRequest } from 'next/server';
import { handlers } from '@/lib/auth';
import { resolveTrustedRequestOrigin } from '@/lib/domain-brand';

function withTrustedOrigin(req: NextRequest): NextRequest {
  const origin = resolveTrustedRequestOrigin(req);
  const { pathname, search } = req.nextUrl;
  return new NextRequest(`${origin}${pathname}${search}`, req);
}

export async function GET(req: NextRequest) {
  return handlers.GET(withTrustedOrigin(req));
}

export async function POST(req: NextRequest) {
  return handlers.POST(withTrustedOrigin(req));
}
