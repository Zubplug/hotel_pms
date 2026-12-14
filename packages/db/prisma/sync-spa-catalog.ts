import { PrismaClient, Prisma } from '@prisma/client';
import { SPA_CATALOG_VERSION, spaPlans, spaPrices, spaProducts } from './catalog-spa';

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
  if (process.env.APPLY_SPA_CATALOG !== '1') {
    throw new Error('Refusing to write Spa catalogue. Set APPLY_SPA_CATALOG=1 after review.');
  }

  await prisma.$transaction(async (tx) => {
    const products = new Map<string, { id: string }>();
    for (const product of spaProducts) {
      const existing = await tx.billingProduct.findUnique({ where: { code: product.code }, select: { catalogVersion: true } });
      products.set(
        product.code,
        await tx.billingProduct.upsert({
          where: { code: product.code },
          update: {
            name: product.name,
            type: product.type,
            active: true,
            catalogVersion: Math.max(existing?.catalogVersion ?? SPA_CATALOG_VERSION, SPA_CATALOG_VERSION),
            metadata: product.metadata as Prisma.InputJsonValue,
          },
          create: {
            code: product.code,
            name: product.name,
            type: product.type,
            active: true,
            catalogVersion: SPA_CATALOG_VERSION,
            metadata: product.metadata as Prisma.InputJsonValue,
          },
          select: { id: true },
        }),
      );
    }

    const pricesByProduct = new Map<string, DesiredPrice[]>();
    for (const price of spaPrices) {
      if (!products.has(price.productCode)) throw new Error(`Missing Spa product ${price.productCode}`);
      const list = pricesByProduct.get(price.productCode) ?? [];
      list.push({ interval: price.interval, amount: price.amount, currency: price.currency });
      pricesByProduct.set(price.productCode, list);
    }
    for (const [productCode, prices] of pricesByProduct) {
      await syncVersionedPrices(tx, products.get(productCode)!.id, prices);
    }

    for (const planDef of spaPlans) {
      const plan = await tx.billingPlan.upsert({
        where: { code: planDef.code },
        update: {
          name: planDef.name,
          description: planDef.description,
          displayOrder: planDef.displayOrder,
          active: true,
          metadata: planDef.metadata as Prisma.InputJsonValue,
        },
        create: {
          code: planDef.code,
          name: planDef.name,
          description: planDef.description,
          displayOrder: planDef.displayOrder,
          active: true,
          metadata: planDef.metadata as Prisma.InputJsonValue,
        },
      });
      for (const item of planDef.products) {
        const product = products.get(item.code) ?? await tx.billingProduct.findUnique({ where: { code: item.code }, select: { id: true } });
        if (!product) throw new Error(`Missing Spa plan product ${item.code}`);
        await tx.billingPlanItem.upsert({
          where: { planId_productId: { planId: plan.id, productId: product.id } },
          update: { required: item.required, includedQty: item.quantity },
          create: { planId: plan.id, productId: product.id, required: item.required, includedQty: item.quantity },
        });
      }
    }
  }, { maxWait: 30_000, timeout: 120_000 });

  console.log(`Spa & Wellness catalogue v${SPA_CATALOG_VERSION} synchronized.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
