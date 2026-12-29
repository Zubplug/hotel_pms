import prisma from '@hotel-pms/db';
import { getPropertyPaymentAccount } from '@/lib/payment-providers/property-account';

const FLW_API_URL = 'https://api.flutterwave.com/v3';
export const DEFAULT_MIN_PAYOUT_AMOUNT = 5000;
export const DEFAULT_ESCROW_AUTO_RELEASE_HOURS = 48;

export type PayoutSchedule = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type ManualPayoutMethod = 'BANK_TRANSFER' | 'CASH' | 'MOBILE_MONEY' | 'CHEQUE' | 'OTHER';

async function getFlutterwaveSecretKeyForProperty(propertyId?: string | null): Promise<string | null> {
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
 * - Uses idempotent `flwReference` (`spa_payout:<therapistId>:<periodKey>`) to prevent double payment.
 * - Only pays therapists with a verified bank account and released/approved unpaid commissions >= minThreshold.
 */
export async function runSpaCommissionPayoutBatch(params: {
  organizationId?: string;
  propertyId?: string;
  schedule?: PayoutSchedule;
  minThreshold?: number;
  transferFee?: number;
  deductFeeFromPayout?: boolean;
  dryRun?: boolean;
}): Promise<PayoutBatchResult> {
  const minThreshold = params.minThreshold ?? DEFAULT_MIN_PAYOUT_AMOUNT;
  const configuredFee = Math.max(0, params.transferFee ?? 0);
  const autoReleasedCount = await autoReleaseExpiredCommissions(params.propertyId);

  const therapists = await prisma.spaTherapist.findMany({
    where: {
      isActive: true,
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      ...(params.propertyId ? { propertyId: params.propertyId } : {}),
      ...(params.schedule ? { payoutSchedule: params.schedule } : {}),
      bankVerifiedAt: { not: null },
      bankCode: { not: null },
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
  let initiatedCount = 0;
  let failedCount = 0;
  let skippedBelowThreshold = 0;
  const payouts: PayoutBatchResult['payouts'] = [];

  for (const therapist of therapists) {
    if (!secretCache.has(therapist.propertyId)) {
      secretCache.set(therapist.propertyId, await getFlutterwaveSecretKeyForProperty(therapist.propertyId));
    }
    const secret = secretCache.get(therapist.propertyId) ?? null;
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

    const existing = await prisma.spaCommissionPayout.findUnique({
      where: { flwReference },
      select: { id: true, status: true },
    });
    if (existing && ['PROCESSING', 'PAID'].includes(existing.status)) {
      continue;
    }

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
    const payout = existing
      ? await prisma.spaCommissionPayout.update({
          where: { id: existing.id },
          data: { status: 'PENDING', failureReason: null },
        })
      : await prisma.$transaction(async (tx) => {
          const created = await tx.spaCommissionPayout.create({
            data: {
              organizationId: therapist.organizationId,
              propertyId: therapist.propertyId,
              spaLocationId: therapist.spaLocationId,
              therapistId: therapist.id,
              schedule,
              periodKey,
              currency: 'NGN',
              grossAmount,
              transferFee: configuredFee,
              netAmount,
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
            data: { payoutId: created.id },
          });
          return created;
        });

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
          amount: netAmount,
          narration: `LodgeCore Spa payout (${periodKey})`,
          currency: 'NGN',
          reference: flwReference,
          debit_currency: 'NGN',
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
      await prisma.spaCommissionPayout.update({
        where: { id: payout.id },
        data: {
          status: 'PROCESSING',
          flwTransferId: json.data?.id ? String(json.data.id) : null,
          processedAt: new Date(),
        },
      });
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
          where: { id: payout.id },
          data: { status: 'FAILED', failureReason: msg },
        }),
        prisma.spaCommission.updateMany({
          where: { payoutId: payout.id },
          data: { payoutId: null },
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
    payouts,
  };
}

/**
 * Manually marks released/approved/accrued unpaid commissions as PAID.
 * Works when the property is in MANUAL payout mode or when a therapist is paid outside
 * Flutterwave bank transfer (e.g. cash, mobile money, cheque, manual bank transfer).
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

  return {
    paidCount: commissions.length,
    payouts: createdPayouts,
  };
}

