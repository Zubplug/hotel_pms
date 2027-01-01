import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  approveSpaCommissions,
  createSpaCommissionRule,
  getSpaCommissionsOverview,
  voidSpaCommissions,
} from '@/lib/spa/commission-service';
import { hasPermission } from '@/lib/rbac';

const CreateRuleSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  spaLocationId: z.string().uuid().optional().nullable(),
  therapistId: z.string().uuid().optional().nullable(),
  spaServiceId: z.string().uuid().optional().nullable(),
  variantId: z.string().uuid().optional().nullable(),
  department: z.string().trim().max(40).optional().nullable(),
  serviceType: z.string().trim().max(40).optional().nullable(),
  name: z.string().min(2).max(120),
  ruleType: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
  rate: z.number().positive(),
  eligibleBasis: z.enum(['NET_SERVICE_ONLY', 'GROSS_SERVICE']).default('NET_SERVICE_ONLY'),
});

const ApproveCommissionsSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  ids: z.array(z.string().uuid()).min(1),
  action: z.enum(['APPROVE', 'VOID']).default('APPROVE'),
  reason: z.string().trim().max(240).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');
  const spaLocationId = searchParams.get('spaLocationId');

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.commissions', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    const canManage =
      authRes.ctx.isLodgeCoreAdmin ||
      (await hasPermission(authRes.userId, 'spa.commissions', 'approve', authRes.ctx.propertyId));

    const data = await getSpaCommissionsOverview({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      spaLocationId,
      onlyTherapistUserId: canManage ? null : authRes.userId,
    });

    return NextResponse.json({ ...data, canManage });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load spa commissions');
  }
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof CreateRuleSchema>;
  try {
    body = CreateRuleSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid commission rule payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    capability: 'MODULE_SPA_COMMISSIONS',
    permission: { resource: 'spa.commissions', action: 'approve' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    const rule = await createSpaCommissionRule({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      spaLocationId: body.spaLocationId,
      therapistId: body.therapistId,
      spaServiceId: body.spaServiceId,
      variantId: body.variantId,
      department: body.department,
      serviceType: body.serviceType,
      name: body.name,
      ruleType: body.ruleType,
      rate: body.rate,
      eligibleBasis: body.eligibleBasis,
    });
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to create commission rule');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof ApproveCommissionsSchema>;
  try {
    body = ApproveCommissionsSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid approval payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    capability: 'MODULE_SPA_COMMISSIONS',
    permission: { resource: 'spa.commissions', action: 'approve' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    if (body.action === 'VOID') {
      const result = await voidSpaCommissions({
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        ids: body.ids,
        reason: body.reason,
      });
      return NextResponse.json(result);
    }
    const result = await approveSpaCommissions({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      ids: body.ids,
      actorId: authRes.userId,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleSpaApiError(error, body.action === 'VOID' ? 'Failed to void spa commissions' : 'Failed to approve spa commissions');
  }
}
