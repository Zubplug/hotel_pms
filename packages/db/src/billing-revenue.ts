import { ADDON_ELIGIBLE_SUBSCRIPTION_STATUSES } from './billing';

type RevenueMetricsInput = { from?: Date; to?: Date };

/**
 * Commercial reporting deliberately reads the SaaS ledger only. It never
 * touches hotel folios or departmental journals.
 */
export async function getBillingRevenueMetrics(db: any, input: RevenueMetricsInput = {}) {
  const now = new Date();
  const from = input.from ?? new Date(now.getFullYear(), now.getMonth(), 1);
  const to = input.to ?? now;
  const [subscriptions, invoices, entries] = await Promise.all([
    db.subscription.findMany({
      where: { status: { in: [...ADDON_ELIGIBLE_SUBSCRIPTION_STATUSES] } },
      include: { plan: { include: { items: { include: { product: { include: { prices: true } } } } } }, items: { include: { price: true } } },
    }),
    db.billingInvoice.findMany({ where: { createdAt: { gte: from, lte: to } }, select: { total: true, amountPaid: true, amountDue: true, status: true, createdAt: true } }),
    db.billingAccountingEntry.findMany({ where: { entryDate: { gte: from, lte: to }, status: 'POSTED' }, select: { entryType: true, totalDebit: true, totalCredit: true, metadata: true } }),
  ]);

  const monthlyValue = (amount: number, interval: string) => interval === 'year' ? Math.round(amount / 12) : amount;
  const mrr = subscriptions.reduce((sum: number, subscription: any) => {
    if (subscription.items.length) return sum + subscription.items.reduce((itemSum: number, item: any) => itemSum + monthlyValue(item.price.amount * item.quantity, item.price.interval), 0);
    const planPrices = subscription.plan?.items.flatMap((item: any) => item.product.prices.filter((price: any) => price.catalogVersion === item.product.catalogVersion)) ?? [];
    const price = planPrices.find((item: any) => item.interval === 'month') ?? planPrices.find((item: any) => item.interval === 'year');
    return sum + (price ? monthlyValue(price.amount, price.interval) : 0);
  }, 0);
  const paid = invoices.reduce((sum: number, invoice: any) => sum + invoice.amountPaid, 0);
  const outstanding = invoices.reduce((sum: number, invoice: any) => sum + invoice.amountDue, 0);
  const recognizedRevenue = entries.filter((entry: any) => entry.entryType === 'RECOGNITION').reduce((sum: number, entry: any) => sum + entry.totalCredit, 0);
  const deferredRevenue = entries.filter((entry: any) => entry.entryType === 'PAYMENT').reduce((sum: number, entry: any) => sum + entry.totalCredit, 0) - recognizedRevenue;
  const activeCustomers = new Set(subscriptions.map((subscription: any) => subscription.organizationId)).size;
  return {
    mrr,
    arr: mrr * 12,
    arpa: activeCustomers ? Math.round(mrr / activeCustomers) : 0,
    activeCustomers,
    collected: paid,
    outstanding,
    recognizedRevenue: Math.max(0, recognizedRevenue),
    deferredRevenue: Math.max(0, deferredRevenue),
    invoices: invoices.length,
    failedRenewals: invoices.filter((invoice: any) => ['failed', 'uncollectible', 'past_due'].includes(String(invoice.status).toLowerCase())).length,
  };
}
