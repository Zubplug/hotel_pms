import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { requireSpaAccess } from '@/lib/spa/spa-access';
import type { SpaModuleCode } from '@hotel-pms/db';

export async function authorizeSpaApi(options?: {
  propertyId?: string | null;
  capability?: SpaModuleCode;
  permission?: { resource: string; action: string };
}) {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }

  const sessionPropertyId = (session?.user as { propertyId?: string | null } | undefined)?.propertyId ?? null;
  try {
    const ctx = await requireSpaAccess(userId, {
      propertyId: options?.propertyId ?? sessionPropertyId,
      capability: options?.capability,
      permission: options?.permission,
    });
    return { userId, ctx };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Spa access denied';
    const status = message.startsWith('Payment Required')
      ? 402
      : message.startsWith('Forbidden')
        ? 403
        : 400;
    return { error: NextResponse.json({ error: message }, { status }) };
  }
}

export function handleSpaApiError(error: unknown, fallback = 'Operation failed') {
  const message = error instanceof Error ? error.message : fallback;
  const status = message.includes('limit exceeded') || message.includes('Payment Required')
    ? 402
    : message.startsWith('Forbidden')
      ? 403
      : 400;
  return NextResponse.json({ error: message }, { status });
}
