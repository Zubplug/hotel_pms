import type { PrismaClient } from '@prisma/client';
import { reconcileOrganizationEntitlements } from './billing';
import { cancelFlutterwavePaymentPlan, cancelFlutterwaveSubscription } from './flutterwave';

type Db = PrismaClient | any;

const LIVE = ['ACTIVE', 'TRIALING', 'PAST_DUE'];

function rank(code: string | null | undefined) {
  return ({ ESSENTIAL: 1, STARTER: 1, PROFESSIONAL: 2, BUSINESS: 3, ENTERPRISE: 4, ENTERPRISE_PLUS: 5 } as Record<string, number>)[String(code || '').toUpperCase()] ?? 0;
}

function requestId(prefix: string, key: string) {
  return `${prefix}:${key}`;
}

export type AnnualRecognitionPeriod = {
  recognitionDate: Date;
  amount: number;
  month: string;
};

/**
 * Builds the deterministic monthly schedule for an annual invoice. The first
 * period begins on the invoice period start and the twelfth period receives
 * the integer rounding remainder. This keeps the schedule exactly equal to
 * the paid amount, including amounts that are not divisible by twelve.
 */
export function calculateAnnualRecognitionSchedule(
  total: number,
  periodStart: Date,
  periodEnd: Date,
  asOf: Date,
): AnnualRecognitionPeriod[] {
  if (!Number.isInteger(total) || total < 0 || periodEnd <= periodStart) return [];
  const monthly = Math.floor(total / 12);
  const result: AnnualRecognitionPeriod[] = [];
  for (let index = 0; index < 12; index += 1) {
    const recognitionDate = new Date(periodStart);
    recognitionDate.setUTCMonth(periodStart.getUTCMonth() + index);
    if (recognitionDate >= periodEnd || recognitionDate > asOf) break;
    const amount = index === 11 ? total - monthly * 11 : monthly;
    result.push({
      recognitionDate,
      amount,
      month: recognitionDate.toISOString().slice(0, 7),
    });
  }
  return result;
}

type UsageCounts = {
  maxProperties: number;
  maxRooms: number;
  maxUsers: number;
  maxOutlets: number;
  maxTerminals: number;
};

export type ScheduledDowngradeDecision = 'APPLY' | 'FUTURE' | 'CANCELLED' | 'REJECTED';

export function evaluateScheduledDowngrade(input: {
  requestStatus: string;
  effectiveAt: Date | null;
  now: Date;
  subscriptionStatus: string;
  scheduledPlanId: string | null;
  targetPlanId: string | null;
  targetPlanActive: boolean;
  exceeded: string[];
}): ScheduledDowngradeDecision {
  if (input.requestStatus !== 'SCHEDULED' || input.subscriptionStatus === 'CANCELED' || !input.targetPlanActive || input.scheduledPlanId !== input.targetPlanId) return 'CANCELLED';
  if (!input.effectiveAt || input.effectiveAt > input.now) return 'FUTURE';
  if (input.exceeded.length) return 'REJECTED';
  return 'APPLY';
}

async function getOrganizationUsage(tx: any, organizationId: string): Promise<UsageCounts> {
  const [properties, rooms, users, outlets, terminals] = await Promise.all([
    tx.property.count({ where: { organizationId, isActive: true, deletedAt: null } }),
    tx.room.count({ where: { property: { organizationId }, isActive: true, deletedAt: null } }),
    tx.organizationMembership.count({ where: { organizationId, status: 'ACTIVE' } }),
    tx.posOutlet.count({ where: { property: { organizationId }, isActive: true } }),
    tx.posTerminal.count({ where: { organisationId: organizationId, registrationState: { not: 'REVOKED' } } }),
  ]);
  return { maxProperties: properties, maxRooms: rooms, maxUsers: users, maxOutlets: outlets, maxTerminals: terminals };
}

function planLimit(metadata: unknown, key: keyof UsageCounts): number | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const value = (metadata as Record<string, unknown>)[key];
  if (value === null || value === undefined || String(value).toLowerCase() === 'unlimited') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function exceededLimits(metadata: unknown, usage: UsageCounts) {
  return (Object.keys(usage) as Array<keyof UsageCounts>)
    .filter((key) => {
      const limit = planLimit(metadata, key);
      return limit !== null && usage[key] > limit;
    })
    .map((key) => `${key}:${usage[key]}>${planLimit(metadata, key)}`);
}

export async function requestSubscriptionCancellation(db: Db, input: {
  organizationId: string;
  subscriptionId: string;
  requestedByUserId?: string | null;
  reason?: string | null;
  policy?: 'PERIOD_END' | 'IMMEDIATE';
  idempotencyKey: string;
}) {
  const policy = input.policy ?? 'PERIOD_END';
  return db.$transaction(async (tx: any) => {
    const existing = await tx.subscriptionChangeRequest.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return existing;
    const subscription = await tx.subscription.findFirst({
      where: { id: input.subscriptionId, organizationId: input.organizationId, status: { in: LIVE } },
      select: { id: true, status: true, currentPeriodEnd: true },
    });
    if (!subscription) throw new Error('An active subscription was not found.');
    const now = new Date();
    const immediate = policy === 'IMMEDIATE';
    const effectiveAt = immediate ? now : subscription.currentPeriodEnd;
    const request = await tx.subscriptionChangeRequest.create({
      data: {
        organizationId: input.organizationId,
        subscriptionId: subscription.id,
        type: 'CANCEL',
        status: immediate ? 'APPLIED' : 'SCHEDULED',
        effectiveAt,
        reason: input.reason?.trim() || null,
        requestedByUserId: input.requestedByUserId || null,
        idempotencyKey: input.idempotencyKey,
        metadata: { policy },
      },
    });
    await tx.subscription.update({
      where: { id: subscription.id },
      data: immediate
        ? { status: 'CANCELED', canceledAt: now, cancelAtPeriodEnd: false, cancellationRequestedAt: now, cancellationReason: input.reason?.trim() || null }
        : { cancelAtPeriodEnd: true, cancellationRequestedAt: now, cancellationReason: input.reason?.trim() || null },
    });
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        userId: input.requestedByUserId || null,
        action: immediate ? 'BILLING_SUBSCRIPTION_CANCELLED' : 'BILLING_SUBSCRIPTION_CANCELLATION_SCHEDULED',
        resource: 'Subscription',
        resourceId: subscription.id,
        requestId: requestId('billing-cancellation', input.idempotencyKey),
        newValue: { policy, effectiveAt: effectiveAt.toISOString(), reason: input.reason || null },
      },
    });
    if (immediate) await reconcileOrganizationEntitlements(tx, input.organizationId, now);
    return request;
  });
}

export async function scheduleSubscriptionDowngrade(db: Db, input: {
  organizationId: string;
  subscriptionId: string;
  targetPlanId: string;
  requestedByUserId?: string | null;
  reason?: string | null;
  idempotencyKey: string;
}) {
  return db.$transaction(async (tx: any) => {
    const existing = await tx.subscriptionChangeRequest.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return existing;
    const subscription = await tx.subscription.findFirst({ where: { id: input.subscriptionId, organizationId: input.organizationId, status: { in: LIVE } }, include: { plan: { select: { code: true } } } });
    const target = await tx.billingPlan.findFirst({ where: { id: input.targetPlanId, active: true }, select: { id: true, code: true } });
    if (!subscription || !target) throw new Error('The subscription or target plan was not found.');
    if (rank(target.code) >= rank(subscription.plan?.code)) throw new Error('Only a lower plan can be scheduled as a downgrade.');
    const effectiveAt = subscription.currentPeriodEnd;
    const request = await tx.subscriptionChangeRequest.create({ data: { organizationId: input.organizationId, subscriptionId: subscription.id, targetPlanId: target.id, type: 'DOWNGRADE', status: 'SCHEDULED', effectiveAt, reason: input.reason?.trim() || null, requestedByUserId: input.requestedByUserId || null, idempotencyKey: input.idempotencyKey, metadata: { fromPlan: subscription.plan?.code, toPlan: target.code } } });
    await tx.subscription.update({ where: { id: subscription.id }, data: { scheduledPlanId: target.id, scheduledPlanEffectiveAt: effectiveAt } });
    await tx.auditLog.create({ data: { organizationId: input.organizationId, userId: input.requestedByUserId || null, action: 'BILLING_SUBSCRIPTION_DOWNGRADE_SCHEDULED', resource: 'Subscription', resourceId: subscription.id, requestId: requestId('billing-downgrade', input.idempotencyKey), newValue: { fromPlan: subscription.plan?.code, toPlan: target.code, effectiveAt: effectiveAt.toISOString() } } });
    return request;
  });
}

export async function requestBillingPaymentMethodUpdate(db: Db, input: {
  organizationId: string;
  subscriptionId?: string | null;
  requestedByUserId?: string | null;
  notes?: string | null;
  idempotencyKey: string;
}) {
  const existing = await db.billingPaymentMethodRequest.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return existing;
  const result = await db.billingPaymentMethodRequest.create({ data: { organizationId: input.organizationId, subscriptionId: input.subscriptionId || null, requestedByUserId: input.requestedByUserId || null, notes: input.notes?.trim() || null, idempotencyKey: input.idempotencyKey } });
  await db.auditLog.create({ data: { organizationId: input.organizationId, userId: input.requestedByUserId || null, action: 'BILLING_PAYMENT_METHOD_UPDATE_REQUESTED', resource: 'BillingPaymentMethodRequest', resourceId: result.id, requestId: requestId('billing-payment-method', input.idempotencyKey), newValue: { provider: 'FLUTTERWAVE' } } });
  return result;
}

export async function createBillingReminder(db: Db, input: { organizationId: string; subject: string; body: string; groupKey: string; action?: string }) {
  const existing = await db.notification.findFirst({ where: { organizationId: input.organizationId, groupKey: input.groupKey } });
  if (existing) return existing;
  return db.notification.create({ data: { organizationId: input.organizationId, recipientType: 'staff', channel: 'in_app', status: 'sent', subject: input.subject, body: input.body, category: 'FINANCE', priority: 'P1', groupKey: input.groupKey, action: input.action || '/portal/subscription', sentAt: new Date() } });
}

/** Applies period-end downgrades exactly once. A request is claimed by its
 * status transition inside the transaction; a retry therefore cannot apply
 * the same plan change twice. Requests that no longer fit the target plan are
 * rejected without changing the customer's current subscription. */
export async function applyDueSubscriptionDowngrades(db: Db, now = new Date()) {
  const due = await db.subscriptionChangeRequest.findMany({
    where: { type: 'DOWNGRADE', status: 'SCHEDULED', effectiveAt: { lte: now } },
    select: { id: true },
  });
  let applied = 0;
  let rejected = 0;
  for (const candidate of due) {
    const outcome = await db.$transaction(async (tx: any) => {
      const claimed = await tx.subscriptionChangeRequest.updateMany({
        where: { id: candidate.id, type: 'DOWNGRADE', status: 'SCHEDULED', effectiveAt: { lte: now } },
        data: { status: 'APPLIED', updatedAt: now },
      });
      if (claimed.count !== 1) return 'SKIPPED';
      const request = await tx.subscriptionChangeRequest.findUnique({
        where: { id: candidate.id },
        include: { subscription: { select: { id: true, organizationId: true, planId: true, scheduledPlanId: true, scheduledPlanEffectiveAt: true, status: true } }, targetPlan: { select: { id: true, code: true, active: true, metadata: true } } },
      });
      const decision = evaluateScheduledDowngrade({
        // The request was atomically claimed from SCHEDULED immediately
        // before this read; Prisma now returns its in-transaction APPLIED
        // status, so use the claimed state for the decision.
        requestStatus: request ? 'SCHEDULED' : 'CANCELLED',
        effectiveAt: request?.subscription?.scheduledPlanEffectiveAt ?? null,
        now,
        subscriptionStatus: request?.subscription?.status ?? 'CANCELED',
        scheduledPlanId: request?.subscription?.scheduledPlanId ?? null,
        targetPlanId: request?.targetPlan?.id ?? null,
        targetPlanActive: Boolean(request?.targetPlan?.active),
        exceeded: [],
      });
      if (!request?.subscription || !request.targetPlan || decision === 'CANCELLED' || decision === 'FUTURE' || !LIVE.includes(request.subscription.status)) {
        await tx.subscriptionChangeRequest.update({ where: { id: candidate.id }, data: { status: 'REJECTED', metadata: { reason: 'Subscription or target plan is no longer eligible' } } });
        return 'REJECTED';
      }
      const usage = await getOrganizationUsage(tx, request.subscription.organizationId);
      const exceeded = exceededLimits(request.targetPlan.metadata, usage);
      if (exceeded.length) {
        await tx.subscriptionChangeRequest.update({ where: { id: candidate.id }, data: { status: 'REJECTED', metadata: { reason: 'Current usage exceeds destination plan', exceeded, usage } } });
        await tx.subscription.update({ where: { id: request.subscription.id }, data: { scheduledPlanId: null, scheduledPlanEffectiveAt: null } });
        await tx.auditLog.create({ data: { organizationId: request.subscription.organizationId, action: 'BILLING_SUBSCRIPTION_DOWNGRADE_REJECTED', resource: 'Subscription', resourceId: request.subscription.id, requestId: `billing-downgrade-rejected:${candidate.id}`, newValue: { targetPlan: request.targetPlan.code, exceeded, usage } } });
        return 'REJECTED';
      }
      await tx.subscription.update({ where: { id: request.subscription.id }, data: { planId: request.targetPlan.id, scheduledPlanId: null, scheduledPlanEffectiveAt: null } });
      await reconcileOrganizationEntitlements(tx, request.subscription.organizationId, now);
      await tx.auditLog.create({ data: { organizationId: request.subscription.organizationId, action: 'BILLING_SUBSCRIPTION_DOWNGRADE_APPLIED', resource: 'Subscription', resourceId: request.subscription.id, requestId: `billing-downgrade-applied:${candidate.id}`, newValue: { targetPlan: request.targetPlan.code, effectiveAt: now.toISOString(), usage } } });
      return 'APPLIED';
    });
    if (outcome === 'APPLIED') applied += 1;
    if (outcome === 'REJECTED') rejected += 1;
  }
  return { considered: due.length, applied, rejected };
}

/** Run from a protected scheduler. It only applies already-authorized period-end
 * cancellations and emits idempotent reminders; it never changes plan prices. */
export async function runBillingLifecycle(db: Db, now = new Date()) {
  const downgrades = await applyDueSubscriptionDowngrades(db, now);
  const expired = await expireDueRecurringSubscriptions(db, now);
  const due = await db.subscription.findMany({
    where: { status: { in: LIVE }, OR: [
      { cancelAtPeriodEnd: true, currentPeriodEnd: { lte: now } },
      { cancellationRequestedAt: { not: null }, currentPeriodEnd: { lte: now } },
    ] },
    select: { id: true, organizationId: true, currentPeriodEnd: true },
  });
  for (const subscription of due) {
    await db.$transaction(async (tx: any) => {
      const current = await tx.subscription.findUnique({ where: { id: subscription.id }, select: { status: true, cancelAtPeriodEnd: true } });
      if (!current || !LIVE.includes(current.status) || !current.cancelAtPeriodEnd) return;
      await tx.subscription.update({ where: { id: subscription.id }, data: { status: 'CANCELED', canceledAt: now, cancelAtPeriodEnd: false } });
      await tx.subscriptionChangeRequest.updateMany({ where: { subscriptionId: subscription.id, type: 'CANCEL', status: 'SCHEDULED' }, data: { status: 'APPLIED' } });
      await tx.auditLog.create({ data: { organizationId: subscription.organizationId, action: 'BILLING_SUBSCRIPTION_CANCELLATION_APPLIED', resource: 'Subscription', resourceId: subscription.id, requestId: `billing-cancellation-applied:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}`, newValue: { effectiveAt: now.toISOString() } } });
      await reconcileOrganizationEntitlements(tx, subscription.organizationId, now);
    });
  }
  const reminderWindow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const upcoming = await db.subscription.findMany({ where: { status: { in: LIVE }, currentPeriodEnd: { gt: now, lte: reminderWindow } }, select: { organizationId: true, currentPeriodEnd: true } });
  for (const subscription of upcoming) await createBillingReminder(db, { organizationId: subscription.organizationId, subject: 'Subscription renewal upcoming', body: `Your LodgeCore subscription renews on ${subscription.currentPeriodEnd.toISOString().slice(0, 10)}.`, groupKey: `billing-renewal:${subscription.organizationId}:${subscription.currentPeriodEnd.toISOString().slice(0, 10)}` });
  const serviceCancellations = await applyDueCommercialServiceCancellations(db, now);
  const recognitions = await recognizeDueAnnualRevenue(db, now);
  return { cancellationsApplied: due.length, expiredSubscriptions: expired, serviceCancellations, remindersCreated: upcoming.length, annualRecognitions: recognitions, downgrades };
}

/**
 * Marks recurring subscriptions expired after the payment grace window.
 * One-time purchases are deliberately excluded: their entitlement is durable
 * and their provider-facing subscription row may contain a synthetic period.
 */
async function expireDueRecurringSubscriptions(db: Db, now: Date) {
  const candidates = await db.subscription.findMany({
    where: {
      status: { in: ['ACTIVE', 'PAST_DUE'] },
      currentPeriodEnd: { lte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
    },
    include: { items: { include: { price: { select: { interval: true } } } } },
  });
  let expired = 0;
  for (const subscription of candidates) {
    if (!subscription.items.length || subscription.items.some((item: any) => item.price.interval === 'one_time')) continue;
    await db.$transaction(async (tx: any) => {
      const result = await tx.subscription.updateMany({
        where: { id: subscription.id, status: { in: ['ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { lte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) } },
        data: { status: 'EXPIRED', canceledAt: now, cancelAtPeriodEnd: false, cancellationReason: 'BILLING_PERIOD_ENDED_WITHOUT_RENEWAL' },
      });
      if (result.count !== 1) return;
      await tx.auditLog.create({
        data: {
          organizationId: subscription.organizationId,
          action: 'BILLING_SUBSCRIPTION_EXPIRED',
          resource: 'Subscription',
          resourceId: subscription.id,
          requestId: `billing-expired:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}`,
          newValue: { effectiveAt: now.toISOString(), reason: 'BILLING_PERIOD_ENDED_WITHOUT_RENEWAL' },
        },
      });
      await reconcileOrganizationEntitlements(tx, subscription.organizationId, now);
      expired += 1;
    });
  }
  return expired;
}

/** Stop provider billing only after the paid recurring-service period ends. */
async function applyDueCommercialServiceCancellations(db: Db, now: Date) {
  const due = await db.commercialServiceSubscription.findMany({
    where: { cancelAtPeriodEnd: true, currentPeriodEnd: { lte: now }, status: { in: ['ACTIVE', 'PAST_DUE', 'PENDING'] } },
    select: { id: true, providerSubscriptionId: true, providerPaymentPlanId: true },
  });
  let applied = 0;
  for (const service of due) {
    try {
      if (service.providerSubscriptionId) await cancelFlutterwaveSubscription(Number(service.providerSubscriptionId));
      else await cancelFlutterwavePaymentPlan(Number(service.providerPaymentPlanId));
      const result = await db.commercialServiceSubscription.updateMany({ where: { id: service.id, cancelAtPeriodEnd: true, status: { in: ['ACTIVE', 'PAST_DUE', 'PENDING'] } }, data: { status: 'CANCELED', canceledAt: now, cancelAtPeriodEnd: false } });
      if (result.count === 1) applied += 1;
    } catch (error) {
      console.error(`[billing lifecycle] recurring service cancellation failed for ${service.id}`, error);
    }
  }
  return { considered: due.length, applied };
}

async function recognizeDueAnnualRevenue(db: Db, now: Date) {
  const payments = await db.billingAccountingEntry.findMany({ where: { entryType: 'PAYMENT', status: 'POSTED' }, include: { invoice: true } });
  let created = 0;
  for (const payment of payments) {
    const metadata = payment.metadata && typeof payment.metadata === 'object' && !Array.isArray(payment.metadata) ? payment.metadata as Record<string, unknown> : {};
    if (metadata.interval !== 'year' || !payment.invoice?.periodStart || !payment.invoice.periodEnd) continue;
    const start = payment.invoice.periodStart;
    const end = payment.invoice.periodEnd < now ? payment.invoice.periodEnd : now;
    for (const scheduleItem of calculateAnnualRecognitionSchedule(payment.totalCredit, start, payment.invoice.periodEnd, end)) {
      const recognitionDate = scheduleItem.recognitionDate;
      const reference = `billing-recognition:${payment.id}:${recognitionDate.toISOString().slice(0, 7)}`;
      const exists = await db.billingAccountingEntry.findUnique({ where: { reference }, select: { id: true } });
      if (exists) continue;
      const amount = scheduleItem.amount;
      await db.billingAccountingEntry.create({ data: { organizationId: payment.organizationId, invoiceId: payment.invoiceId, entryType: 'RECOGNITION', entryDate: recognitionDate, currency: payment.currency, reference, totalDebit: amount, totalCredit: amount, metadata: { sourcePaymentEntryId: payment.id, recognitionMonth: recognitionDate.toISOString().slice(0, 7) }, lines: { create: [{ accountCode: '2300_DEFERRED_SUBSCRIPTION_REVENUE', debit: amount, credit: 0, description: 'Annual subscription revenue recognized from deferred balance' }, { accountCode: '4100_SUBSCRIPTION_REVENUE', debit: 0, credit: amount, description: 'Annual subscription revenue recognized' }] } } });
      created += 1;
    }
  }
  return created;
}
