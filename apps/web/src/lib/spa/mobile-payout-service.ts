import prisma from '@hotel-pms/db';
import {
  FLW_PAYOUT_CURRENCIES,
  convertWithLiveFx,
  detectCurrencyFromCountry,
  extractSpaMobileDispatchConfig,
  formatSpaMoney,
  type SpaCurrencyCode,
} from '@hotel-pms/types';
import { getPropertyPaymentAccount } from '@/lib/payment-providers/property-account';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';

const FLW_API_URL = 'https://api.flutterwave.com/v3';
export const DEFAULT_MIN_PAYOUT_AMOUNT = 5000;
export const DEFAULT_MAX_AUTO_PAYOUT_AMOUNT = 250000;
export const DEFAULT_DAILY_AUTO_PAYOUT_CAP = 1000000;
export const DEFAULT_BANK_CHANGE_COOLDOWN_HOURS = 24;
export const DEFAULT_ESCROW_AUTO_RELEASE_HOURS = 48;

export type PayoutSchedule = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type TherapistPayoutMethod = 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'CRYPTO' | 'CASH' | 'OTHER';
export type ManualPayoutMethod = 'BANK_TRANSFER' | 'CASH' | 'MOBILE_MONEY' | 'CHEQUE' | 'CRYPTO' | 'OTHER';

const NON_BANK_CODES = new Set(['MOBILE_MONEY', 'CRYPTO', 'CASH', 'OTHER']);

/** Classifies a therapist's configured payout destination strictly using zero-migration fields. */
export function resolveTherapistPayoutMethod(bankCode?: string | null): TherapistPayoutMethod {
  const code = String(bankCode || '').trim().toUpperCase();
  if (code === 'MOBILE_MONEY') return 'MOBILE_MONEY';
  if (code === 'CRYPTO') return 'CRYPTO';
  if (code === 'CASH') return 'CASH';
  if (code === 'OTHER') return 'OTHER';
  if (code.length > 0) return 'BANK_TRANSFER';
  return 'CASH';
}

/**
 * Only Flutterwave-verified bank transfers are eligible for automated payouts.
 * Mobile Money, Crypto, Cash, Other, and unverified accounts must be paid manually by admin.
 */
export function isTherapistAutoPayoutEligible(params: {
  bankCode?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  bankVerifiedAt?: Date | string | null;
}): boolean {
  const method = resolveTherapistPayoutMethod(params.bankCode);
  return (
    method === 'BANK_TRANSFER' &&
    Boolean(params.bankCode && !NON_BANK_CODES.has(params.bankCode.toUpperCase())) &&
    Boolean(params.bankAccountNumber && params.bankAccountName && params.bankVerifiedAt)
  );
}

/** Returns true if a therapist's bank verification timestamp is still inside the fraud cooldown window. */
export function isWithinBankChangeCooldown(
  bankVerifiedAt: Date | string | null | undefined,
  cooldownHours: number,
  now: Date = new Date(),
): boolean {
  if (!bankVerifiedAt || cooldownHours <= 0) return false;
  const verifiedMs = new Date(bankVerifiedAt).getTime();
  if (!Number.isFinite(verifiedMs)) return false;
  return now.getTime() - verifiedMs < cooldownHours * 3600 * 1000;
}

export async function getFlutterwaveSecretKeyForProperty(propertyId?: string | null): Promise<string | null> {
  if (!propertyId) return null;
  const account = await getPropertyPaymentAccount(propertyId, 'BOOKING_ENGINE');
  if (!account || account.provider !== 'FLUTTERWAVE') return null;
  if (account.secret) return account.secret;
  if (account.secretRef?.trim()) {
    const refName = account.secretRef.trim();
    if (!/^[A-Z][A-Z0-9_]*$/.test(refName)) return null;
    return process.env[refName] || null;
  }
  return null;
}

function mapMethodToGlMethod(method: string): string {
  const upper = method.toUpperCase();
  if (upper === 'CASH') return 'CASH';
  if (upper === 'MOBILE_MONEY') return 'TRANSFER';
  return 'TRANSFER';
}

/**
 * Posts a balanced GL journal entry when a Spa commission payout settles as PAID:
 *   Dr 2155 Spa Commission Payable
 *   Cr Asset Account (Bank Transfer / Cash)
 * Errors are caught and returned as a warning so settled payout state is never rolled back.
 */
export async function postSpaPayoutSettlementJournal(params: {
  organizationId: string;
  propertyId: string;
  payoutId: string;
  amount: number;
  method: string;
  reference: string;
  therapistName: string;
  actorUserId?: string | null;
}): Promise<{ posted: boolean; journalId?: string; warning?: string }> {
  try {
    if (params.amount <= 0) return { posted: false };
    const [{ payableId }, assetAccountId] = await Promise.all([
      GLMappingService.getSpaCommissionAccounts(params.propertyId),
      GLMappingService.getAssetAccountForMethod(params.propertyId, mapMethodToGlMethod(params.method)),
    ]);
    const isUuid = (v?: string | null) =>
      Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
    const journalActorId = isUuid(params.actorUserId)
      ? params.actorUserId!
      : (
          await prisma.staff.findFirst({
            where: { organizationId: params.organizationId, userId: { not: null } },
            select: { userId: true },
          })
        )?.userId || params.organizationId;

    const journal = await GeneralLedgerService.postJournal(
      {
        userId: journalActorId,
        propertyIds: [params.propertyId],
        organizationId: params.organizationId,
        role: 'SYSTEM',
        permissions: [],
        outletIds: [],
      } as any,
      {
        propertyId: params.propertyId,
        entryDate: new Date(),
        reference: `SPA-PAY-${params.payoutId.slice(0, 8)}`,
        description: `Spa commission payout (${params.therapistName} • ${params.reference})`,
        sourceModule: 'HR',
        lines: [
          {
            accountId: payableId,
            debit: params.amount,
            credit: 0,
            description: `Settle spa commission payable (2155)`,
            sourceType: 'SPA_COMMISSION_PAYOUT',
            sourceId: params.payoutId,
          },
          {
            accountId: assetAccountId,
            debit: 0,
            credit: params.amount,
            description: `Payout disbursed via ${params.method}`,
            sourceType: 'SPA_COMMISSION_PAYOUT',
            sourceId: params.payoutId,
          },
        ],
      },
    );
    return { posted: true, journalId: journal?.id };
  } catch (err) {
    return {
      posted: false,
      warning: err instanceof Error ? err.message : 'Unable to post payout GL journal entry',
    };
  }
}

/** Deterministic idempotent period key for DAILY, WEEKLY (ISO week), and MONTHLY payout batches. */
export function buildPayoutPeriodKey(schedule: PayoutSchedule, now: Date = new Date()): string {
  const iso = now.toISOString();
  if (schedule === 'DAILY') return `daily:${iso.slice(0, 10)}`;
  if (schedule === 'MONTHLY') return `monthly:${iso.slice(0, 7)}`;
  const tmp = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `weekly:${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Resolves a Nigerian/supported bank account holder name via the property's Flutterwave credentials. */
export async function resolveBankAccountWithFlutterwave(params: {
  propertyId?: string | null;
  accountNumber: string;
  bankCode: string;
}): Promise<{ ok: boolean; accountName?: string; error?: string }> {
  const secret = await getFlutterwaveSecretKeyForProperty(params.propertyId);
  if (!secret) {
    return { ok: false, error: 'Flutterwave payment account is not configured for this Spa property.' };
  }
  const res = await fetch(`${FLW_API_URL}/accounts/resolve`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      account_number: params.accountNumber.trim(),
      account_bank: params.bankCode.trim(),
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    status?: string;
    message?: string;
    data?: { account_name?: string };
  };
  if (!res.ok || json.status !== 'success' || !json.data?.account_name) {
    return { ok: false, error: json.message || `Bank verification failed (HTTP ${res.status})` };
  }
  return { ok: true, accountName: json.data.account_name };
}

/** Promotes AWAITING_CLIENT_CONFIRMATION commissions past autoReleaseAt (48h default) to RELEASED. */
export async function autoReleaseExpiredCommissions(propertyId?: string): Promise<number> {
  const result = await prisma.spaCommission.updateMany({
    where: {
      ...(propertyId ? { propertyId } : {}),
      status: 'AWAITING_CLIENT_CONFIRMATION',
      disputedAt: null,
      autoReleaseAt: { lte: new Date() },
    },
    data: {
      status: 'RELEASED',
      approvedAt: new Date(),
    },
  });
  return result.count;
}

export interface PayoutBatchResult {
  autoReleasedCount: number;
  eligibleTherapists: number;
  initiatedCount: number;
  failedCount: number;
  skippedBelowThreshold: number;
  skippedRiskControl: number;
  payouts: Array<{
    therapistId: string;
    therapistName: string;
    amount: number;
    status: string;
    flwReference?: string;
    error?: string;
  }>;
}

/**
 * Runs scheduled or admin-triggered commission payouts via Flutterwave Transfers API.
 * Enforces:
 * - Per-property Flutterwave credentials only (zero global fallback).
 * - Only verified BANK_TRANSFER therapists are eligible.
 * - Per-transfer cap, daily property cap, and bank-change cooldown.
 * - Idempotent `flwReference` + atomic retry lock against concurrent clicks.
 */
export async function runSpaCommissionPayoutBatch(params: {
  organizationId?: string;
  propertyId?: string;
  schedule?: PayoutSchedule;
  minThreshold?: number;
  transferFee?: number;
  deductFeeFromPayout?: boolean;
  dryRun?: boolean;
  actorUserId?: string | null;
}): Promise<PayoutBatchResult> {
  const configuredFee = Math.max(0, params.transferFee ?? 0);
  const autoReleasedCount = await autoReleaseExpiredCommissions(params.propertyId);

  const therapists = await prisma.spaTherapist.findMany({
    where: {
      isActive: true,
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      ...(params.propertyId ? { propertyId: params.propertyId } : {}),
      ...(params.schedule ? { payoutSchedule: params.schedule } : {}),
      bankVerifiedAt: { not: null },
      bankCode: { not: null, notIn: Array.from(NON_BANK_CODES) },
      bankAccountNumber: { not: null },
      bankAccountName: { not: null },
    },
    select: {
      id: true,
      displayName: true,
      organizationId: true,
      propertyId: true,
      spaLocationId: true,
      payoutSchedule: true,
      bankCode: true,
      bankName: true,
      bankAccountNumber: true,
      bankAccountName: true,
      bankVerifiedAt: true,
      serviceCountry: true,
      spaLocation: { select: { deliveryFeeConfig: true } },
      commissions: {
        where: {
          status: { in: ['RELEASED', 'APPROVED'] },
          payoutId: null,
          disputedAt: null,
        },
        select: { id: true, commissionAmount: true },
      },
    },
  });

  const secretCache = new Map<string, string | null>();
  const dailyDisbursedCache = new Map<string, number>();
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  let initiatedCount = 0;
  let failedCount = 0;
  let skippedBelowThreshold = 0;
  let skippedRiskControl = 0;
  const payouts: PayoutBatchResult['payouts'] = [];

  for (const therapist of therapists) {
    if (!isTherapistAutoPayoutEligible(therapist)) continue;

    const mobileConfig = extractSpaMobileDispatchConfig(therapist.spaLocation?.deliveryFeeConfig);
    const baseCurrency = mobileConfig.baseCurrency || 'NGN';
    const therapistCurrency = detectCurrencyFromCountry(therapist.serviceCountry, baseCurrency);
    const minThreshold = params.minThreshold ?? mobileConfig.minPayoutAmount ?? DEFAULT_MIN_PAYOUT_AMOUNT;
    const maxSingle = mobileConfig.maxAutoPayoutAmount ?? DEFAULT_MAX_AUTO_PAYOUT_AMOUNT;
    const dailyCap = mobileConfig.dailyAutoPayoutCap ?? DEFAULT_DAILY_AUTO_PAYOUT_CAP;
    const cooldownHours = mobileConfig.bankChangeCooldownHours ?? DEFAULT_BANK_CHANGE_COOLDOWN_HOURS;

    const grossAmount = therapist.commissions.reduce(
      (sum, row) => sum + Number(row.commissionAmount || 0),
      0,
    );
    if (grossAmount <= 0) continue;
    if (grossAmount < minThreshold) {
      skippedBelowThreshold += 1;
      continue;
    }

    const schedule = (['DAILY', 'WEEKLY', 'MONTHLY'].includes(therapist.payoutSchedule)
      ? therapist.payoutSchedule
      : 'MONTHLY') as PayoutSchedule;
    const periodKey = buildPayoutPeriodKey(schedule);
    const flwReference = `spa_payout:${therapist.id}:${periodKey}`;
    const fee = params.deductFeeFromPayout ? configuredFee : 0;
    const netAmount = Math.max(0, Math.round((grossAmount - fee) * 100) / 100);

    let payoutCurrency: SpaCurrencyCode = baseCurrency;
    let payoutAmount = netAmount;
    let payoutGrossAmount = grossAmount;

    if (therapistCurrency !== baseCurrency) {
      if (!FLW_PAYOUT_CURRENCIES.includes(therapistCurrency)) {
        skippedRiskControl += 1;
        payouts.push({
          therapistId: therapist.id,
          therapistName: therapist.displayName,
          amount: netAmount,
          status: 'HELD_CURRENCY',
          flwReference,
          error: `${therapistCurrency} is not supported for automated Flutterwave transfers. Process manually.`,
        });
        continue;
      }
      const fx = await convertWithLiveFx({
        amount: netAmount,
        fromCurrency: baseCurrency,
        toCurrency: therapistCurrency,
        baseCurrency,
      });
      if (!fx.converted) {
        skippedRiskControl += 1;
        payouts.push({
          therapistId: therapist.id,
          therapistName: therapist.displayName,
          amount: netAmount,
          status: 'HELD_CURRENCY',
          flwReference,
          error: `Live FX rate unavailable for ${baseCurrency} → ${therapistCurrency}. Retry later or pay manually.`,
        });
        continue;
      }
      payoutCurrency = fx.currency as SpaCurrencyCode;
      payoutAmount = fx.amount;
      payoutGrossAmount = Math.round(grossAmount * fx.rate * 100) / 100;
    }

    // Risk controls: bank change cooldown, per-transfer cap, daily property cap
    if (isWithinBankChangeCooldown(therapist.bankVerifiedAt, cooldownHours)) {
      skippedRiskControl += 1;
      payouts.push({
        therapistId: therapist.id,
        therapistName: therapist.displayName,
        amount: netAmount,
        status: 'HELD_COOLDOWN',
        flwReference,
        error: `Held for ${cooldownHours}h security cooldown after recent bank account change.`,
      });
      continue;
    }

    if (maxSingle > 0 && netAmount > maxSingle) {
      skippedRiskControl += 1;
      payouts.push({
        therapistId: therapist.id,
        therapistName: therapist.displayName,
        amount: netAmount,
        status: 'HELD_LIMIT',
        flwReference,
        error: `Exceeds single auto-payout limit (₦${maxSingle.toLocaleString('en-NG')}). Process manually.`,
      });
      continue;
    }

    if (!dailyDisbursedCache.has(therapist.propertyId)) {
      const sumAgg = await prisma.spaCommissionPayout.aggregate({
        where: {
          propertyId: therapist.propertyId,
          createdAt: { gte: todayStart },
          status: { in: ['PENDING', 'PROCESSING', 'PAID'] },
          NOT: { flwReference: { startsWith: 'manual:' } },
        },
        _sum: { netAmount: true },
      });
      dailyDisbursedCache.set(therapist.propertyId, Number(sumAgg._sum.netAmount || 0));
    }
    const alreadyToday = dailyDisbursedCache.get(therapist.propertyId) ?? 0;
    if (dailyCap > 0 && alreadyToday + netAmount > dailyCap) {
      skippedRiskControl += 1;
      payouts.push({
        therapistId: therapist.id,
        therapistName: therapist.displayName,
        amount: netAmount,
        status: 'HELD_DAILY_CAP',
        flwReference,
        error: `Exceeds daily auto-payout cap (₦${dailyCap.toLocaleString('en-NG')}). Process manually or retry tomorrow.`,
      });
      continue;
    }

    if (params.dryRun) {
      payouts.push({
        therapistId: therapist.id,
        therapistName: therapist.displayName,
        amount: netAmount,
        status: 'DRY_RUN',
        flwReference,
      });
      continue;
    }

    if (!secretCache.has(therapist.propertyId)) {
      secretCache.set(therapist.propertyId, await getFlutterwaveSecretKeyForProperty(therapist.propertyId));
    }
    const secret = secretCache.get(therapist.propertyId) ?? null;

    if (!secret) {
      failedCount += 1;
      payouts.push({
        therapistId: therapist.id,
        therapistName: therapist.displayName,
        amount: netAmount,
        status: 'FAILED',
        flwReference,
        error: 'Flutterwave payment account is not configured for this Spa property.',
      });
      continue;
    }

    const commissionIds = therapist.commissions.map((c) => c.id);
    const existing = await prisma.spaCommissionPayout.findUnique({
      where: { flwReference },
      select: { id: true, status: true },
    });
    if (existing && ['PENDING', 'PROCESSING', 'PAID'].includes(existing.status)) {
      continue;
    }

    // Atomic retry lock when retrying a FAILED payout so concurrent triggers cannot double-send
    let payoutId: string;
    if (existing) {
      const locked = await prisma.spaCommissionPayout.updateMany({
        where: { id: existing.id, status: 'FAILED' },
        data: { status: 'PENDING', failureReason: null },
      });
      if (locked.count === 0) continue;
      await prisma.spaCommission.updateMany({
        where: { id: { in: commissionIds }, payoutId: null },
        data: { payoutId: existing.id },
      });
      payoutId = existing.id;
    } else {
      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.spaCommissionPayout.create({
          data: {
            organizationId: therapist.organizationId,
            propertyId: therapist.propertyId,
            spaLocationId: therapist.spaLocationId,
            therapistId: therapist.id,
            schedule,
            periodKey,
            currency: payoutCurrency,
            grossAmount: payoutGrossAmount,
            transferFee: configuredFee,
            netAmount: payoutAmount,
            bankCode: therapist.bankCode!,
            bankName: therapist.bankName,
            bankAccountNumber: therapist.bankAccountNumber!,
            bankAccountName: therapist.bankAccountName!,
            status: 'PENDING',
            flwReference,
          },
        });
        await tx.spaCommission.updateMany({
          where: { id: { in: commissionIds }, payoutId: null },
          data: { payoutId: row.id },
        });
        return row;
      });
      payoutId = created.id;
    }

    try {
      const res = await fetch(`${FLW_API_URL}/transfers`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          account_bank: therapist.bankCode,
          account_number: therapist.bankAccountNumber,
          amount: payoutAmount,
          narration: `LodgeCore Spa payout (${periodKey})`,
          currency: payoutCurrency,
          reference: flwReference,
          debit_currency: baseCurrency,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        data?: { id?: number | string; status?: string };
      };
      if (!res.ok || json.status !== 'success') {
        throw new Error(json.message || `Flutterwave transfer HTTP ${res.status}`);
      }
      await prisma.$transaction([
        prisma.spaCommissionPayout.update({
          where: { id: payoutId },
          data: {
            status: 'PROCESSING',
            flwTransferId: json.data?.id ? String(json.data.id) : null,
            processedAt: new Date(),
          },
        }),
        prisma.auditLog.create({
          data: {
            organizationId: therapist.organizationId,
            propertyId: therapist.propertyId,
            userId: params.actorUserId || null,
            requestId: `spa_auto_${payoutId}`,
            action: 'SPA_PAYOUT_AUTO_INITIATED',
            resource: 'SpaCommissionPayout',
            resourceId: payoutId,
            newValue: { flwReference, amount: netAmount, therapistId: therapist.id },
          },
        }),
      ]);
      dailyDisbursedCache.set(therapist.propertyId, alreadyToday + netAmount);
      initiatedCount += 1;
      payouts.push({
        therapistId: therapist.id,
        therapistName: therapist.displayName,
        amount: netAmount,
        status: 'PROCESSING',
        flwReference,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Flutterwave transfer failed';
      await prisma.$transaction([
        prisma.spaCommissionPayout.update({
          where: { id: payoutId },
          data: { status: 'FAILED', failureReason: msg },
        }),
        prisma.spaCommission.updateMany({
          where: { payoutId },
          data: { payoutId: null },
        }),
        prisma.auditLog.create({
          data: {
            organizationId: therapist.organizationId,
            propertyId: therapist.propertyId,
            userId: params.actorUserId || null,
            requestId: `spa_auto_fail_${payoutId}`,
            action: 'SPA_PAYOUT_AUTO_FAILED',
            resource: 'SpaCommissionPayout',
            resourceId: payoutId,
            newValue: { flwReference, amount: netAmount, error: msg },
          },
        }),
      ]);
      failedCount += 1;
      payouts.push({
        therapistId: therapist.id,
        therapistName: therapist.displayName,
        amount: netAmount,
        status: 'FAILED',
        flwReference,
        error: msg,
      });
    }
  }

  return {
    autoReleasedCount,
    eligibleTherapists: therapists.length,
    initiatedCount,
    failedCount,
    skippedBelowThreshold,
    skippedRiskControl,
    payouts,
  };
}

/**
 * Reconciles PROCESSING Flutterwave transfers against Flutterwave's live API using
 * each property's own secret key, verifying amount & currency before settling.
 */
export async function reconcileProcessingSpaPayouts(params: {
  organizationId: string;
  propertyId: string;
  actorUserId?: string | null;
}) {
  const secret = await getFlutterwaveSecretKeyForProperty(params.propertyId);
  if (!secret) {
    throw new Error('Flutterwave payment account is not configured for this Spa property.');
  }

  const pending = await prisma.spaCommissionPayout.findMany({
    where: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      status: 'PROCESSING',
      NOT: { flwReference: { startsWith: 'manual:' } },
    },
    include: {
      therapist: { select: { displayName: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });

  let settledPaid = 0;
  let settledFailed = 0;
  let stillProcessing = 0;
  const warnings: string[] = [];

  for (const payout of pending) {
    try {
      const url = payout.flwTransferId
        ? `${FLW_API_URL}/transfers/${encodeURIComponent(payout.flwTransferId)}`
        : `${FLW_API_URL}/transfers?reference=${encodeURIComponent(payout.flwReference)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${secret}` },
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => ({}))) as {
        status?: string;
        data?: any;
      };
      if (!res.ok || json.status !== 'success') {
        warnings.push(`${payout.flwReference}: HTTP ${res.status}`);
        stillProcessing += 1;
        continue;
      }
      const transfer = Array.isArray(json.data) ? json.data[0] : json.data;
      if (!transfer) {
        stillProcessing += 1;
        continue;
      }

      if (
        Math.abs(Number(transfer.amount) - Number(payout.netAmount)) > 0.01 ||
        String(transfer.currency || '').toUpperCase() !== payout.currency.toUpperCase()
      ) {
        warnings.push(`${payout.flwReference}: amount/currency mismatch on Flutterwave`);
        continue;
      }

      const flwStatus = String(transfer.status || '').toUpperCase();
      if (flwStatus === 'SUCCESSFUL') {
        const now = new Date();
        let didSettle = false;
        await prisma.$transaction(async (tx) => {
          const locked = await tx.spaCommissionPayout.updateMany({
            where: { id: payout.id, status: { not: 'PAID' } },
            data: { status: 'PAID', paidAt: now, failureReason: null },
          });
          if (locked.count === 0) return;
          didSettle = true;
          await tx.spaCommission.updateMany({
            where: { payoutId: payout.id },
            data: { status: 'PAID', paidAt: now },
          });
          await tx.auditLog.create({
            data: {
              organizationId: payout.organizationId,
              propertyId: payout.propertyId,
              userId: params.actorUserId || null,
              requestId: `spa_reconcile_${payout.id}`,
              action: 'SPA_PAYOUT_RECONCILED_PAID',
              resource: 'SpaCommissionPayout',
              resourceId: payout.id,
              newValue: { flwReference: payout.flwReference, amount: Number(payout.netAmount) },
            },
          });
        });
        if (didSettle) {
          settledPaid += 1;
          const gl = await postSpaPayoutSettlementJournal({
            organizationId: payout.organizationId,
            propertyId: payout.propertyId,
            payoutId: payout.id,
            amount: Number(payout.netAmount),
            method: 'BANK_TRANSFER',
            reference: payout.flwReference,
            therapistName: payout.therapist.displayName,
            actorUserId: params.actorUserId,
          });
          if (gl.warning) warnings.push(`GL (${payout.flwReference}): ${gl.warning}`);
        }
      } else if (flwStatus === 'FAILED') {
        const reason = String(transfer.complete_message || `Flutterwave status: ${flwStatus}`).slice(0, 500);
        await prisma.$transaction(async (tx) => {
          const locked = await tx.spaCommissionPayout.updateMany({
            where: { id: payout.id, status: { not: 'PAID' } },
            data: { status: 'FAILED', failureReason: reason },
          });
          if (locked.count === 0) return;
          await tx.spaCommission.updateMany({
            where: { payoutId: payout.id },
            data: { payoutId: null },
          });
          await tx.auditLog.create({
            data: {
              organizationId: payout.organizationId,
              propertyId: payout.propertyId,
              userId: params.actorUserId || null,
              requestId: `spa_reconcile_fail_${payout.id}`,
              action: 'SPA_PAYOUT_RECONCILED_FAILED',
              resource: 'SpaCommissionPayout',
              resourceId: payout.id,
              newValue: { flwReference: payout.flwReference, failureReason: reason },
            },
          });
        });
        settledFailed += 1;
      } else {
        stillProcessing += 1;
      }
    } catch (err) {
      warnings.push(`${payout.flwReference}: ${err instanceof Error ? err.message : 'check failed'}`);
      stillProcessing += 1;
    }
  }

  return { checked: pending.length, settledPaid, settledFailed, stillProcessing, warnings };
}

/**
 * Manually marks released/approved/accrued unpaid commissions as PAID.
 * Works when the property is in MANUAL payout mode or when a therapist is paid outside
 * Flutterwave bank transfer (e.g. cash, mobile money, crypto, cheque, manual bank transfer).
 * Posts balanced GL settlement journal and writes an AuditLog entry.
 */
export async function recordManualCommissionPayout(params: {
  organizationId: string;
  propertyId: string;
  commissionIds: string[];
  paymentMethod: ManualPayoutMethod;
  reference?: string | null;
  notes?: string | null;
  processedByUserId: string;
}) {
  const uniqueIds = Array.from(new Set(params.commissionIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('Select at least one unpaid commission to mark as paid.');
  }

  const commissions = await prisma.spaCommission.findMany({
    where: {
      id: { in: uniqueIds },
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      status: { in: ['ACCRUED', 'AWAITING_CLIENT_CONFIRMATION', 'RELEASED', 'APPROVED'] },
      payoutId: null,
    },
    include: {
      therapist: {
        select: {
          id: true,
          displayName: true,
          spaLocationId: true,
          payoutSchedule: true,
          bankCode: true,
          bankName: true,
          bankAccountNumber: true,
          bankAccountName: true,
        },
      },
    },
  });

  if (commissions.length === 0) {
    throw new Error('No eligible unpaid commissions found for manual payout.');
  }

  const byTherapist = new Map<string, typeof commissions>();
  for (const row of commissions) {
    const existing = byTherapist.get(row.therapistId) ?? [];
    existing.push(row);
    byTherapist.set(row.therapistId, existing);
  }

  const now = new Date();
  const createdPayouts = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const [therapistId, rows] of byTherapist.entries()) {
      const therapist = rows[0].therapist;
      const grossAmount = rows.reduce((sum, r) => sum + Number(r.commissionAmount || 0), 0);
      const schedule = (['DAILY', 'WEEKLY', 'MONTHLY'].includes(therapist.payoutSchedule)
        ? therapist.payoutSchedule
        : 'MONTHLY') as PayoutSchedule;
      const periodKey = `manual:${params.paymentMethod.toLowerCase()}:${now.toISOString().slice(0, 10)}`;
      const uniqueRef = `manual:${therapistId}:${now.getTime()}:${Math.random().toString(36).slice(2, 8)}`;
      const refLabel = params.reference?.trim() || params.paymentMethod;
      const noteText = [
        `Manual payout (${params.paymentMethod})`,
        params.reference?.trim() ? `Ref: ${params.reference.trim()}` : null,
        params.notes?.trim() || null,
      ]
        .filter(Boolean)
        .join(' · ');

      const payout = await tx.spaCommissionPayout.create({
        data: {
          organizationId: params.organizationId,
          propertyId: params.propertyId,
          spaLocationId: therapist.spaLocationId,
          therapistId,
          schedule,
          periodKey,
          currency: 'NGN',
          grossAmount,
          transferFee: 0,
          netAmount: grossAmount,
          bankCode: therapist.bankCode || params.paymentMethod,
          bankName: therapist.bankName || params.paymentMethod.replace(/_/g, ' '),
          bankAccountNumber: therapist.bankAccountNumber || 'MANUAL',
          bankAccountName: therapist.bankAccountName || therapist.displayName,
          status: 'PAID',
          flwReference: uniqueRef,
          flwTransferId: refLabel,
          processedAt: now,
          paidAt: now,
        },
      });

      await tx.spaCommission.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, payoutId: null },
        data: {
          status: 'PAID',
          payoutId: payout.id,
          approvedAt: now,
          paidAt: now,
          notes: noteText,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: params.organizationId,
          propertyId: params.propertyId,
          userId: params.processedByUserId,
          requestId: `spa_manual_${payout.id}`,
          action: 'SPA_PAYOUT_MANUAL_PAID',
          resource: 'SpaCommissionPayout',
          resourceId: payout.id,
          newValue: {
            therapistId,
            commissionIds: rows.map((r) => r.id),
            paymentMethod: params.paymentMethod,
            reference: refLabel,
            amount: grossAmount,
          },
        },
      });

      results.push({
        payoutId: payout.id,
        therapistId,
        therapistName: therapist.displayName,
        commissionCount: rows.length,
        amount: grossAmount,
        paymentMethod: params.paymentMethod,
        reference: uniqueRef,
      });
    }
    return results;
  });

  const glWarnings: string[] = [];
  for (const p of createdPayouts) {
    const gl = await postSpaPayoutSettlementJournal({
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      payoutId: p.payoutId,
      amount: p.amount,
      method: params.paymentMethod,
      reference: p.reference,
      therapistName: p.therapistName,
      actorUserId: params.processedByUserId,
    });
    if (gl.warning) glWarnings.push(`${p.therapistName}: ${gl.warning}`);
  }

  return {
    paidCount: commissions.length,
    payouts: createdPayouts,
    glWarnings,
  };
}
