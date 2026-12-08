import { PrismaClient, Prisma } from '@prisma/client';
import { phase2Plans, phase2Prices, phase2Products, PHASE2_CATALOG_VERSION } from './catalog-phase2';

const prisma = new PrismaClient();

type DesiredPrice = { interval: 'month' | 'year' | 'one_time'; amount: number; currency: string };

async function syncVersionedPrices(tx: Prisma.TransactionClient, productId: string, desired: DesiredPrice[]) {
  const product = await tx.billingProduct.findUniqueOrThrow({ where: { id: productId }, select: { catalogVersion: true } });
  const current = await tx.billingPrice.findMany({
    where: { productId, catalogVersion: product.catalogVersion },
    select: { id: true, interval: true, amount: true, currency: true },
  });
  const changed = desired.some((price) => {
    const existing = current.find((item) => item.interval === price.interval);
    return !existing || existing.amount !== price.amount || existing.currency !== price.currency;
  });
  if (!changed) return;

  const referenced = (await Promise.all(current.map(async (price) => {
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
      await tx.billingPrice.create({ data: { productId, interval: price.interval, amount: price.amount, currency: price.currency, catalogVersion: targetVersion } });
    } else {
      await tx.billingPrice.update({ where: { id: existing.id }, data: { amount: price.amount, currency: price.currency } });
    }
  }
  if (referenced) await tx.billingProduct.update({ where: { id: productId }, data: { catalogVersion: targetVersion } });
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  if (process.env.APPLY_PHASE2_CATALOG !== '1') throw new Error('Refusing to write Phase 2 catalogue. Set APPLY_PHASE2_CATALOG=1 only after approval.');
  if (process.env.PHASE2_CATALOG_CONFIRM !== 'LAUNCH_CATALOG_2026') throw new Error('Set PHASE2_CATALOG_CONFIRM=LAUNCH_CATALOG_2026 to confirm the reviewed Phase 2 sync.');

  await prisma.$transaction(async (tx) => {
    const products = new Map<string, { id: string }>();
    for (const product of phase2Products) {
      const existing = await tx.billingProduct.findUnique({ where: { code: product.code }, select: { catalogVersion: true } });
      products.set(product.code, await tx.billingProduct.upsert({
        where: { code: product.code },
        update: { name: product.name, type: product.type, active: true, catalogVersion: Math.max(existing?.catalogVersion ?? PHASE2_CATALOG_VERSION, PHASE2_CATALOG_VERSION), metadata: product.metadata as Prisma.InputJsonValue },
        create: { code: product.code, name: product.name, type: product.type, active: true, catalogVersion: PHASE2_CATALOG_VERSION, metadata: product.metadata as Prisma.InputJsonValue },
        select: { id: true },
      }));
    }
    const pricesByProduct = new Map<string, DesiredPrice[]>();
    for (const price of phase2Prices) {
      const product = products.get(price.productCode);
      if (!product) throw new Error(`Missing Phase 2 product ${price.productCode}`);
      const list = pricesByProduct.get(price.productCode) ?? [];
      list.push({ interval: price.interval, amount: price.amount, currency: price.currency });
      pricesByProduct.set(price.productCode, list);
    }
    for (const [productCode, prices] of pricesByProduct) {
      await syncVersionedPrices(tx, products.get(productCode)!.id, prices);
    }
    for (const planDefinition of phase2Plans) {
      const plan = await tx.billingPlan.upsert({
        where: { code: planDefinition.code },
        update: { name: planDefinition.name, description: planDefinition.description, displayOrder: planDefinition.displayOrder, active: true, metadata: planDefinition.metadata as Prisma.InputJsonValue },
        create: { code: planDefinition.code, name: planDefinition.name, description: planDefinition.description, displayOrder: planDefinition.displayOrder, active: true, metadata: planDefinition.metadata as Prisma.InputJsonValue },
      });
      for (const item of planDefinition.products) {
        const product = item.code.startsWith('MODULE_') ? await tx.billingProduct.findUnique({ where: { code: item.code }, select: { id: true } }) : products.get(item.code);
        if (!product) throw new Error(`Missing Phase 2 plan product ${item.code}`);
        await tx.billingPlanItem.upsert({ where: { planId_productId: { planId: plan.id, productId: product.id } }, update: { required: item.required, includedQty: item.quantity }, create: { planId: plan.id, productId: product.id, required: item.required, includedQty: item.quantity } });
      }
    }
  }, { maxWait: 30_000, timeout: 120_000 });
  console.log(`Phase 2 catalogue v${PHASE2_CATALOG_VERSION} synchronized. Legacy rows were not modified.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
