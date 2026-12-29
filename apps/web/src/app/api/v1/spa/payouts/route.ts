import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import {
  extractSpaMobileDispatchConfig,
  extractSpaOperatingMode,
  spaMobilePayoutModeSchema,
} from '@hotel-pms/types';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  recordManualCommissionPayout,
  runSpaCommissionPayoutBatch,
} from '@/lib/spa/mobile-payout-service';

const TriggerPayoutSchema = z.object({
  action: z.enum(['RUN_BATCH', 'MANUAL_PAYOUT']).default('RUN_BATCH'),
  schedule: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).optional(),
  minThreshold: z.coerce.number().min(0).default(5000),
  transferFee: z.coerce.number().min(0).default(0),
  deductFeeFromPayout: z.boolean().default(false),
  dryRun: z.boolean().default(false),
  // Manual payout fields
  commissionIds: z.array(z.string().uuid()).optional(),
  paymentMethod: z.enum(['BANK_TRANSFER', 'CASH', 'MOBILE_MONEY', 'CHEQUE', 'OTHER']).optional(),
  reference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

const UpdatePayoutModeSchema = z.object({
  payoutMode: spaMobilePayoutModeSchema,
});

async function getPrimaryMobileLocation(organizationId: string, propertyId: string | null) {
  const locations = await prisma.spaLocation.findMany({
    where: {
      organizationId,
      ...(propertyId ? { propertyId } : {}),
      isActive: true,
    },
    select: { id: true, name: true, deliveryFeeConfig: true },
    orderBy: [{ createdAt: 'asc' }],
  });
  const mobileLocation = locations.find(
    (loc) => extractSpaOperatingMode(loc.deliveryFeeConfig) === 'MOBILE_ONLY',
  );
  return {
    mobileLocation: mobileLocation ?? null,
    isMobileOnly: Boolean(mobileLocation),
  };
}

export async function GET(req: NextRequest) {
  const authRes = await authorizeSpaApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    capability: 'MODULE_SPA_COMMISSIONS',
    permission: { resource: 'spa.commissions', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const { mobileLocation, isMobileOnly } = await getPrimaryMobileLocation(
      authRes.ctx.organizationId,
      authRes.ctx.propertyId,
    );
    const mobileConfig = mobileLocation
      ? extractSpaMobileDispatchConfig(mobileLocation.deliveryFeeConfig)
      : null;

    const baseWhere = {
      organizationId: authRes.ctx.organizationId,
      ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
    };

    const [payouts, commissions] = await Promise.all([
      prisma.spaCommissionPayout.findMany({
        where: baseWhere,
        include: {
          therapist: { select: { id: true, displayName: true, payoutSchedule: true } },
          _count: { select: { commissions: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 100,
      }),
      prisma.spaCommission.findMany({
        where: baseWhere,
        include: {
          therapist: {
            select: {
              id: true,
              displayName: true,
              payoutSchedule: true,
              bankName: true,
              bankAccountNumber: true,
              bankVerifiedAt: true,
            },
          },
        },
        orderBy: [{ earnedAt: 'desc' }],
        take: 250,
      }),
    ]);

    const summary = {
      pendingAmount: 0,
      pendingCount: 0,
      awaitingConfirmationAmount: 0,
      awaitingConfirmationCount: 0,
      releasedAmount: 0,
      releasedCount: 0,
      onHoldAmount: 0,
      onHoldCount: 0,
      paidAmount: 0,
      paidCount: 0,
    };

    for (const c of commissions) {
      const amt = Number(c.commissionAmount || 0);
      if (c.status === 'ACCRUED') {
        summary.pendingAmount += amt;
        summary.pendingCount += 1;
      } else if (c.status === 'AWAITING_CLIENT_CONFIRMATION') {
        summary.awaitingConfirmationAmount += amt;
        summary.awaitingConfirmationCount += 1;
      } else if (c.status === 'RELEASED' || c.status === 'APPROVED') {
        summary.releasedAmount += amt;
        summary.releasedCount += 1;
      } else if (c.status === 'ON_HOLD') {
        summary.onHoldAmount += amt;
        summary.onHoldCount += 1;
      } else if (c.status === 'PAID') {
        summary.paidAmount += amt;
        summary.paidCount += 1;
      }
    }

    return NextResponse.json({
      isMobileOnly,
      payoutMode: mobileConfig?.payoutMode ?? 'MANUAL',
      payouts,
      commissions: commissions.map((c) => ({
        id: c.id,
        therapistId: c.therapistId,
        therapistName: c.therapist.displayName,
        therapistHasVerifiedBank: Boolean(c.therapist.bankVerifiedAt && c.therapist.bankAccountNumber),
        therapistBankSummary: c.therapist.bankAccountNumber
          ? `${c.therapist.bankName || 'Bank'} (****${c.therapist.bankAccountNumber.slice(-4)})`
          : null,
        serviceName: c.serviceNameSnapshot || 'Spa Service',
        commissionAmount: Number(c.commissionAmount || 0),
        eligibleRevenue: Number(c.eligibleRevenue || 0),
        status: c.status,
        earnedAt: c.earnedAt,
        paidAt: c.paidAt,
        payoutId: c.payoutId,
        disputeReason: c.disputeReason,
        notes: c.notes,
      })),
      summary,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load payout ledger');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof UpdatePayoutModeSchema>;
  try {
    body = UpdatePayoutModeSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid payout mode payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    capability: 'MODULE_SPA_COMMISSIONS',
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const { mobileLocation, isMobileOnly } = await getPrimaryMobileLocation(
      authRes.ctx.organizationId,
      authRes.ctx.propertyId,
    );
    if (!isMobileOnly || !mobileLocation) {
      return NextResponse.json(
        { error: 'Mobile Spa payout mode is only available for Mobile Spa properties.' },
        { status: 403 },
      );
    }

    const existingConfig =
      mobileLocation.deliveryFeeConfig && typeof mobileLocation.deliveryFeeConfig === 'object' && !Array.isArray(mobileLocation.deliveryFeeConfig)
        ? { ...(mobileLocation.deliveryFeeConfig as Record<string, unknown>) }
        : {};
    const existingMobile = extractSpaMobileDispatchConfig(existingConfig);
    existingConfig.mobileDispatch = {
      ...existingMobile,
      payoutMode: body.payoutMode,
    };

    await prisma.spaLocation.update({
      where: { id: mobileLocation.id },
      data: { deliveryFeeConfig: existingConfig as any },
    });

    return NextResponse.json({ payoutMode: body.payoutMode });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update payout mode');
  }
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof TriggerPayoutSchema>;
  try {
    body = TriggerPayoutSchema.parse(await req.json().catch(() => ({})));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid payout request' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    capability: 'MODULE_SPA_COMMISSIONS',
    permission: { resource: 'spa.commissions', action: 'approve' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    if (body.action === 'MANUAL_PAYOUT') {
      if (!authRes.ctx.propertyId) {
        return NextResponse.json({ error: 'Property context is required for manual payout' }, { status: 400 });
      }
      const result = await recordManualCommissionPayout({
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        commissionIds: body.commissionIds ?? [],
        paymentMethod: body.paymentMethod ?? 'CASH',
        reference: body.reference,
        notes: body.notes,
        processedByUserId: authRes.userId,
      });
      return NextResponse.json(result);
    }

    const { mobileLocation } = await getPrimaryMobileLocation(
      authRes.ctx.organizationId,
      authRes.ctx.propertyId,
    );
    const payoutMode = mobileLocation
      ? extractSpaMobileDispatchConfig(mobileLocation.deliveryFeeConfig).payoutMode
      : 'MANUAL';

    if (!body.dryRun && payoutMode !== 'AUTO') {
      return NextResponse.json(
        {
          error:
            'Automatic Flutterwave payouts are currently set to Manual mode. Switch to Auto Payouts or process commissions manually.',
        },
        { status: 409 },
      );
    }

    const result = await runSpaCommissionPayoutBatch({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId ?? undefined,
      schedule: body.schedule,
      minThreshold: body.minThreshold,
      transferFee: body.transferFee,
      deductFeeFromPayout: body.deductFeeFromPayout,
      dryRun: body.dryRun,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleSpaApiError(error, 'Unable to execute payout batch');
  }
}
