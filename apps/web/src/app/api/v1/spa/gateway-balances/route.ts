import { NextRequest, NextResponse } from 'next/server';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getPropertyGatewayBalances } from '@/lib/spa/gateway-balance-service';

export const dynamic = 'force-dynamic';

const FINANCE_ROLES = new Set([
  'CEO',
  'OWNER',
  'SUPER_ADMIN',
  'ORG_ADMIN',
  'ADMIN',
  'DIRECTOR',
  'GENERAL_MANAGER',
  'PROPERTY_ADMIN',
  'MANAGER',
  'SPA_ADMIN',
  'SPA_MANAGER',
  'ACCOUNTANT',
  'FINANCE_MANAGER',
]);

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');
  const forceRefresh = searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  const ctx = authRes.ctx;
  if (!ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  const role = (ctx.role || '').toUpperCase();
  const allowed =
    ctx.isLodgeCoreAdmin ||
    FINANCE_ROLES.has(role) ||
    ctx.permissions.includes('spa.reports.view') ||
    ctx.permissions.includes('ACCESS_ACCOUNTING');

  if (!allowed) {
    return NextResponse.json({ configured: false, cached: false, fetchedAt: new Date().toISOString(), accounts: [] });
  }

  try {
    const result = await getPropertyGatewayBalances({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      forceRefresh,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load payment gateway balances');
  }
}
