import { Prisma, PrismaClient } from '@prisma/client';
import { addOnPrices, catalogPlans, catalogProducts, CATALOG_VERSION, legacyProductCodes, legacyToCanonical, oneTimePrices, planPrices } from './catalog';

const prisma = new PrismaClient();

type DesiredPrice = { interval: 'month' | 'year' | 'one_time'; amount: number; currency: string };

/**
 * Prices are immutable once they participate in a customer agreement or
 * professional-service request. A changed price receives a new product
 * catalogue version; historical invoices and subscriptions keep their
 * original BillingPrice row.
 */
async function syncVersionedPrices(
  tx: Prisma.TransactionClient,
  productId: string,
  desired: DesiredPrice[],
) {
  const product = await tx.billingProduct.findUniqueOrThrow({
    where: { id: productId },
    select: { catalogVersion: true },
  });
  const current = await tx.billingPrice.findMany({
    where: { productId, catalogVersion: product.catalogVersion },
    select: { id: true, interval: true, amount: true, currency: true },
  });
  const changed = desired.some((price) => {
    const existing = current.find((item) => item.interval === price.interval);
    return !existing || existing.amount !== price.amount || existing.currency !== price.currency;
  });
  if (!changed) return;

  const referenced = current.length > 0 && (await Promise.all(current.map(async (price) => {
    const [subscriptions, serviceRequests, serviceSubscriptions] = await Promise.all([
      tx.subscriptionItem.count({ where: { priceId: price.id } }),
      tx.commercialServiceRequest.count({ where: { priceId: price.id } }),
      tx.commercialServiceSubscription.count({ where: { priceId: price.id } }),
    ]);
    return subscriptions + serviceRequests + serviceSubscriptions > 0;
  }))).some(Boolean);

  const targetVersion = referenced ? product.catalogVersion + 1 : product.catalogVersion;
  for (const price of desired) {
    const existing = current.find((item) => item.interval === price.interval);
    if (targetVersion !== product.catalogVersion || !existing) {
      await tx.billingPrice.create({
        data: { productId, interval: price.interval, amount: price.amount, currency: price.currency, catalogVersion: targetVersion },
      });
    } else {
      await tx.billingPrice.update({ where: { id: existing.id }, data: { amount: price.amount, currency: price.currency } });
    }
  }
  if (referenced) await tx.billingProduct.update({ where: { id: productId }, data: { catalogVersion: targetVersion } });
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  if (process.env.APPLY_PRICING_CATALOG !== '1') throw new Error('Refusing to write catalogue. Set APPLY_PRICING_CATALOG=1 for the reviewed production sync.');
  console.log(`Syncing versioned pricing catalogue v${CATALOG_VERSION} on ${new URL(process.env.DATABASE_URL).hostname}`);

  await prisma.$transaction(async (tx) => {
    const products = new Map<string, { id: string }>();
    for (const item of catalogProducts) {
      const existing = await tx.billingProduct.findUnique({ where: { code: item.code }, select: { catalogVersion: true } });
      products.set(item.code, await tx.billingProduct.upsert({
        where: { code: item.code },
        update: { name: item.name, type: item.type, active: item.active, catalogVersion: Math.max(existing?.catalogVersion ?? CATALOG_VERSION, CATALOG_VERSION), metadata: item.metadata as Prisma.InputJsonValue },
        create: { code: item.code, name: item.name, type: item.type, active: item.active, catalogVersion: CATALOG_VERSION, metadata: item.metadata as Prisma.InputJsonValue },
        select: { id: true },
      }));
    }

    for (const price of planPrices) {
      const product = products.get(price.code)!;
      await syncVersionedPrices(tx, product.id, [
        { interval: 'month', amount: price.month, currency: 'ngn' },
        { interval: 'year', amount: price.year, currency: 'ngn' },
      ]);
    }

    for (const price of oneTimePrices) {
      const product = products.get(price.code)!;
      await syncVersionedPrices(tx, product.id, [{ interval: 'one_time', amount: price.amount, currency: price.currency }]);
    }
    for (const price of addOnPrices) {
      const product = products.get(price.code)!;
      await syncVersionedPrices(tx, product.id, [
        { interval: 'month', amount: price.month, currency: price.currency },
        { interval: 'year', amount: price.year, currency: price.currency },
      ]);
    }

    for (const definition of catalogPlans) {
      const plan = await tx.billingPlan.upsert({
        where: { code: definition.code },
        update: { name: definition.name, description: definition.description, displayOrder: definition.displayOrder, metadata: definition.metadata as Prisma.InputJsonValue, active: true },
        create: { code: definition.code, name: definition.name, description: definition.description, displayOrder: definition.displayOrder, metadata: definition.metadata as Prisma.InputJsonValue, active: true },
      });
      for (const item of definition.products) {
        const product = products.get(item.code);
        if (!product) throw new Error(`Missing catalogue product ${item.code}`);
        await tx.billingPlanItem.upsert({
          where: { planId_productId: { planId: plan.id, productId: product.id } },
          update: { required: item.required, includedQty: item.quantity },
          create: { planId: plan.id, productId: product.id, required: item.required, includedQty: item.quantity },
        });
      }
    }

    for (const legacyCode of legacyProductCodes) {
      const legacyProduct = await tx.billingProduct.findUnique({ where: { code: legacyCode }, select: { id: true } });
      if (!legacyProduct) continue;
      await tx.billingPlanItem.deleteMany({ where: { productId: legacyProduct.id } });
      const canonicalCode = legacyToCanonical[legacyCode];
      const legacyEntitlements = await tx.entitlement.findMany({ where: { productCode: legacyCode } });
      for (const entitlement of legacyEntitlements) {
        const scopeKey = `${entitlement.organizationId}:${entitlement.propertyId ?? '*'}:${canonicalCode}`;
        const existing = await tx.entitlement.findUnique({ where: { scopeKey } });
        if (existing) {
          await tx.entitlement.update({ where: { id: entitlement.id }, data: { status: 'SUSPENDED', suspendedAt: entitlement.suspendedAt ?? new Date(), suspensionReason: `Migrated to ${canonicalCode}` } });
        } else {
          await tx.entitlement.update({ where: { id: entitlement.id }, data: { productCode: canonicalCode, scopeKey, metadata: { ...(typeof entitlement.metadata === 'object' && entitlement.metadata ? entitlement.metadata : {}), migratedFrom: legacyCode } as Prisma.InputJsonValue } });
        }
      }
      await tx.billingProduct.update({ where: { id: legacyProduct.id }, data: { active: false } });
    }
  }, { maxWait: 30000, timeout: 120000 });
  console.log('Pricing catalogue synchronized. Existing subscription IDs and invoices were preserved.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
