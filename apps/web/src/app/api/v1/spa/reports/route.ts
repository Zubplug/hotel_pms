import { NextRequest, NextResponse } from 'next/server';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getSpaFinancialReport } from '@/lib/spa/reports-service';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');
  const spaLocationId = searchParams.get('spaLocationId');
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const rawDays = Number(searchParams.get('days') || '30');
  const days = Number.isFinite(rawDays) && rawDays > 0 ? rawDays : 30;

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.reports', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    const report = await getSpaFinancialReport({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      spaLocationId,
      days,
      from,
      to,
    });
    return NextResponse.json(report);
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load spa financial report');
  }
}
