import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import {
  FLW_PAYOUT_CURRENCIES,
  detectCurrencyFromCountry,
  extractSpaMobileDispatchConfig,
  extractSpaOperatingMode,
  getLiveFxRates,
  spaCurrencyCodeSchema,
  spaMobilePayoutModeSchema,
} from '@hotel-pms/types';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getMobileDispatchEntitlement } from '@/lib/spa/spa-access';
import {
  isTherapistAutoPayoutEligible,
  reconcileProcessingSpaPayouts,
  recordManualCommissionPayout,
  resolveTherapistPayoutMethod,
  runSpaCommissionPayoutBatch,
} from '@/lib/spa/mobile-payout-service';

const TriggerPayoutSchema = z.object({
  action: z.enum(['RUN_BATCH', 'MANUAL_PAYOUT', 'RECONCILE']).default('RUN_BATCH'),
  schedule: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).optional(),
  minThreshold: z.coerce.number().min(0).optional(),
  transferFee: z.coerce.number().min(0).default(0),
  deductFeeFromPayout: z.boolean().default(false),
  dryRun: z.boolean().default(false),
  // Manual payout fields
  commissionIds: z.array(z.string().uuid()).optional(),
  paymentMethod: z.enum(['BANK_TRANSFER', 'CASH', 'MOBILE_MONEY', 'CRYPTO', 'CHEQUE', 'OTHER']).optional(),
  reference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

const UpdatePayoutSettingsSchema = z.object({
  payoutMode: spaMobilePayoutModeSchema.optional(),
  minPayoutAmount: z.coerce.number().min(0).optional(),
  maxAutoPayoutAmount: z.coerce.number().min(0).optional(),
  dailyAutoPayoutCap: z.coerce.number().min(0).optional(),
  bankChangeCooldownHours: z.coerce.number().int().min(0).max(168).optional(),
  enableMultiCurrency: z.boolean().optional(),
  baseCurrency: spaCurrencyCodeSchema.optional(),
  fxRates: z.record(z.string(), z.coerce.number().positive()).optional(),
});

async function getPrimaryMobileLocation(organizationId: string, propertyId: string | null) {
  const entitlement = await getMobileDispatchEntitlement(organizationId, propertyId);
  if (!entitlement.hasMobileDispatch) {
    return { mobileLocation: null, isMobileOnly: false, hasMobileDispatch: false };
  }
  const locations = await prisma.spaLocation.findMany({
    where: {
      organizationId,
      ...(propertyId ? { propertyId } : {}),
      isActive: true,
    },
    select: { id: true, name: true, deliveryFeeConfig: true },
    orderBy: [{ createdAt: 'asc' }],
  });
  const mobileLocation =
    locations.find((loc) => extractSpaOperatingMode(loc.deliveryFeeConfig) === 'MOBILE_ONLY') ??
    locations[0] ??
    null;
  return {
    mobileLocation,
    isMobileOnly: Boolean(mobileLocation),
    hasMobileDispatch: Boolean(mobileLocation),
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
              bankCode: true,
              bankName: true,
              bankAccountNumber: true,
              bankAccountName: true,
              bankVerifiedAt: true,
              serviceCountry: true,
            },
          },
        },
        orderBy: [{ earnedAt: 'desc' }],
        take: 250,
      }),
    ]);

    const baseCurrency = mobileConfig?.baseCurrency ?? 'NGN';
    const liveFx = mobileConfig?.enableMultiCurrency
      ? await getLiveFxRates(baseCurrency)
      : { rates: {} as Record<string, number>, source: 'UNAVAILABLE' as const };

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
      processingPayoutsCount: payouts.filter(
        (p) => p.status === 'PROCESSING' && !p.flwReference.startsWith('manual:'),
      ).length,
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
      riskControls: {
        minPayoutAmount: mobileConfig?.minPayoutAmount ?? 5000,
        maxAutoPayoutAmount: mobileConfig?.maxAutoPayoutAmount ?? 250000,
        dailyAutoPayoutCap: mobileConfig?.dailyAutoPayoutCap ?? 1000000,
        bankChangeCooldownHours: mobileConfig?.bankChangeCooldownHours ?? 24,
      },
      currencySettings: {
        enableMultiCurrency: Boolean(mobileConfig?.enableMultiCurrency),
        baseCurrency,
        fxSource: liveFx.source,
      },
      payouts,
      commissions: commissions.map((c) => {
        const payoutMethod = resolveTherapistPayoutMethod(c.therapist.bankCode);
        const autoEligible = isTherapistAutoPayoutEligible(c.therapist);
        const therapistCurrency = detectCurrencyFromCountry(c.therapist.serviceCountry, baseCurrency);
        const amt = Number(c.commissionAmount || 0);
        const rate = therapistCurrency === baseCurrency ? 1 : Number(liveFx.rates[therapistCurrency]);
        const hasLiveRate = Number.isFinite(rate) && rate > 0;
        const flwCurrencySupported =
          therapistCurrency === baseCurrency || FLW_PAYOUT_CURRENCIES.includes(therapistCurrency);
        const destSummary = c.therapist.bankAccountNumber
          ? payoutMethod === 'BANK_TRANSFER'
            ? `${c.therapist.bankName || 'Bank'} (****${c.therapist.bankAccountNumber.slice(-4)})`
            : `${c.therapist.bankName || payoutMethod.replace(/_/g, ' ')} (${c.therapist.bankAccountNumber})`
          : null;
        return {
          id: c.id,
          therapistId: c.therapistId,
          therapistName: c.therapist.displayName,
          therapistPayoutMethod: payoutMethod,
          therapistPayoutCurrency: therapistCurrency,
          convertedEstimate:
            therapistCurrency !== baseCurrency && hasLiveRate
              ? Math.round(amt * rate * 100) / 100
              : null,
          therapistHasVerifiedBank: autoEligible && flwCurrencySupported,
          therapistBankSummary: destSummary,
          serviceName: c.serviceNameSnapshot || 'Spa Service',
          commissionAmount: amt,
          eligibleRevenue: Number(c.eligibleRevenue || 0),
          status: c.status,
          earnedAt: c.earnedAt,
          paidAt: c.paidAt,
          payoutId: c.payoutId,
          disputeReason: c.disputeReason,
          notes: c.notes,
        };
      }),
      summary,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load payout ledger');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof UpdatePayoutSettingsSchema>;
  try {
    body = UpdatePayoutSettingsSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid payout settings payload' },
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
      mobileLocation.deliveryFeeConfig &&
      typeof mobileLocation.deliveryFeeConfig === 'object' &&
      !Array.isArray(mobileLocation.deliveryFeeConfig)
        ? { ...(mobileLocation.deliveryFeeConfig as Record<string, unknown>) }
        : {};
    const existingMobile = extractSpaMobileDispatchConfig(existingConfig);
    const nextMobile = {
      ...existingMobile,
      ...(body.payoutMode !== undefined ? { payoutMode: body.payoutMode } : {}),
      ...(body.minPayoutAmount !== undefined ? { minPayoutAmount: body.minPayoutAmount } : {}),
      ...(body.maxAutoPayoutAmount !== undefined ? { maxAutoPayoutAmount: body.maxAutoPayoutAmount } : {}),
      ...(body.dailyAutoPayoutCap !== undefined ? { dailyAutoPayoutCap: body.dailyAutoPayoutCap } : {}),
      ...(body.bankChangeCooldownHours !== undefined
        ? { bankChangeCooldownHours: body.bankChangeCooldownHours }
        : {}),
      ...(body.enableMultiCurrency !== undefined
        ? { enableMultiCurrency: body.enableMultiCurrency }
        : {}),
      ...(body.baseCurrency !== undefined ? { baseCurrency: body.baseCurrency } : {}),
      ...(body.fxRates !== undefined ? { fxRates: body.fxRates } : {}),
    };
    existingConfig.mobileDispatch = nextMobile;

    await prisma.$transaction([
      prisma.spaLocation.update({
        where: { id: mobileLocation.id },
        data: { deliveryFeeConfig: existingConfig as any },
      }),
      prisma.auditLog.create({
        data: {
          organizationId: authRes.ctx.organizationId,
          propertyId: authRes.ctx.propertyId,
          userId: authRes.userId,
          requestId: `spa_pm_cfg_${mobileLocation.id}_${Date.now()}`,
          action: 'SPA_PAYOUT_MODE_CHANGED',
          resource: 'SpaLocation',
          resourceId: mobileLocation.id,
          newValue: {
            payoutMode: nextMobile.payoutMode,
            minPayoutAmount: nextMobile.minPayoutAmount,
            maxAutoPayoutAmount: nextMobile.maxAutoPayoutAmount,
            dailyAutoPayoutCap: nextMobile.dailyAutoPayoutCap,
            bankChangeCooldownHours: nextMobile.bankChangeCooldownHours,
            enableMultiCurrency: nextMobile.enableMultiCurrency,
            baseCurrency: nextMobile.baseCurrency,
            fxRates: nextMobile.fxRates,
          },
        },
      }),
    ]);

    return NextResponse.json({
      payoutMode: nextMobile.payoutMode,
      riskControls: {
        minPayoutAmount: nextMobile.minPayoutAmount,
        maxAutoPayoutAmount: nextMobile.maxAutoPayoutAmount,
        dailyAutoPayoutCap: nextMobile.dailyAutoPayoutCap,
        bankChangeCooldownHours: nextMobile.bankChangeCooldownHours,
      },
      currencySettings: {
        enableMultiCurrency: nextMobile.enableMultiCurrency,
        baseCurrency: nextMobile.baseCurrency,
        fxRates: nextMobile.fxRates,
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update payout settings');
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
    const { mobileLocation, isMobileOnly } = await getPrimaryMobileLocation(
      authRes.ctx.organizationId,
      authRes.ctx.propertyId,
    );
    if (!isMobileOnly || !mobileLocation) {
      return NextResponse.json(
        { error: 'Mobile Spa payouts and reconciliation are only available for Mobile Spa properties.' },
        { status: 403 },
      );
    }

    if (body.action === 'RECONCILE') {
      if (!authRes.ctx.propertyId) {
        return NextResponse.json({ error: 'Property context is required for reconciliation' }, { status: 400 });
      }
      const result = await reconcileProcessingSpaPayouts({
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        actorUserId: authRes.userId,
      });
      return NextResponse.json(result);
    }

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

    const payoutMode = extractSpaMobileDispatchConfig(mobileLocation.deliveryFeeConfig).payoutMode;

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
      actorUserId: authRes.userId,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleSpaApiError(error, 'Unable to execute payout batch');
  }
}
