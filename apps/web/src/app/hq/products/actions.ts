'use server';

import prisma from '@hotel-pms/db';
import { revalidatePath } from 'next/cache';
import { requireHQAdmin } from '@/lib/auth/hq';

type ActionResult = { ok: true } | { ok: false; error: string };

function actionError(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return 'A catalogue record with these details already exists.';
  return error instanceof Error ? error.message : 'The catalogue action could not be completed.';
}

export async function createBillingProduct(formData: FormData): Promise<ActionResult> {
  try {
    const admin = await requireHQAdmin();
    const code = String(formData.get('code') || '').trim().toUpperCase();
    const name = String(formData.get('name') || '').trim();
    const type = String(formData.get('type') || 'ADDON');
    if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(code) || !name || !['BASE', 'ADDON'].includes(type)) throw new Error('Invalid billing product');
    if (code === 'ADDON_SMART_ACCESS' || code === 'SMART_ACCESS') {
      throw new Error('Smart Access is included in MODULE_PMS and cannot be sold as a separate product.');
    }
    const product = await prisma.billingProduct.create({ data: { code, name, type } });
    await prisma.billingCatalogAudit.create({ data: { actorUserId: admin.id, entityType: 'BillingProduct', entityId: product.id, action: 'CREATED', requestId: `hq-product-${product.id}-${Date.now()}`, after: { code, name, type } } });
    revalidatePath('/hq/products');
    return { ok: true };
  } catch (error) {
    console.error('[HQ products] product save failed', error);
    return { ok: false, error: actionError(error) };
  }
}

export async function createBillingPrice(formData: FormData): Promise<ActionResult> {
  try {
    const admin = await requireHQAdmin();
    const productId = String(formData.get('productId') || '');
    const priceId = String(formData.get('priceId') || '').trim();
    const amountMajor = Number(formData.get('amount'));
    const currency = String(formData.get('currency') || '').trim().toLowerCase();
    const interval = String(formData.get('interval') || 'month');
    if (!productId || !Number.isFinite(amountMajor) || amountMajor <= 0 || !Number.isInteger(amountMajor) || !/^[a-z]{3}$/.test(currency) || !['month', 'year', 'one_time'].includes(interval)) throw new Error('Enter a valid amount and interval.');
    const amount = amountMajor * 100;
    const product = await prisma.billingProduct.findUniqueOrThrow({ where: { id: productId }, select: { active: true, code: true, catalogVersion: true } });
    if (!product.active) throw new Error('Prices can only be added to active catalogue products.');
    if (product.code === 'ADDON_SMART_ACCESS' || product.code === 'SMART_ACCESS') {
      throw new Error('Smart Access is included in MODULE_PMS and cannot have a separate price.');
    }
    await prisma.$transaction(async (tx) => {
      const existing = priceId
        ? await tx.billingPrice.findFirst({ where: { id: priceId, productId }, select: { id: true, amount: true, currency: true, interval: true, catalogVersion: true } })
        : await tx.billingPrice.findFirst({ where: { productId, interval, catalogVersion: product.catalogVersion }, select: { id: true, amount: true, currency: true, interval: true, catalogVersion: true } });
      if (priceId && !existing) throw new Error('Price not found for this product.');
      if (existing) {
        const references = await tx.subscriptionItem.count({ where: { priceId: existing.id } });
        if (references > 0 || existing.catalogVersion !== product.catalogVersion) {
          const nextVersion = product.catalogVersion + 1;
          const currentPrices = await tx.billingPrice.findMany({ where: { productId, catalogVersion: product.catalogVersion }, select: { amount: true, currency: true, interval: true } });
          for (const current of currentPrices) {
            const replacement = current.interval === interval ? { amount, currency } : { amount: current.amount, currency: current.currency };
            await tx.billingPrice.create({ data: { productId, amount: replacement.amount, currency: replacement.currency, interval: current.interval, catalogVersion: nextVersion } });
          }
          if (!currentPrices.some((current) => current.interval === interval)) await tx.billingPrice.create({ data: { productId, amount, currency, interval, catalogVersion: nextVersion } });
          await tx.billingProduct.update({ where: { id: productId }, data: { catalogVersion: nextVersion } });
        } else {
          await tx.billingPrice.update({ where: { id: existing.id }, data: { amount, currency, interval } });
        }
      } else {
        await tx.billingPrice.create({ data: { productId, amount, currency, interval, catalogVersion: product.catalogVersion } });
      }
    });
    await prisma.billingCatalogAudit.create({ data: { actorUserId: admin.id, entityType: 'BillingProduct', entityId: productId, action: priceId ? 'PRICE_UPDATED_OR_VERSIONED' : 'PRICE_CREATED', requestId: `hq-price-${productId}-${interval}-${Date.now()}`, after: { amount, currency, interval, priceId: priceId || null } } });
    revalidatePath('/hq/products');
    return { ok: true };
  } catch (error) {
    console.error('[HQ products] price save failed', error);
    return { ok: false, error: actionError(error) };
  }
}

export async function updateBillingPlan(formData: FormData): Promise<ActionResult> {
  try {
    const admin = await requireHQAdmin();
    const planId = String(formData.get('planId') || '');
    const description = String(formData.get('description') || '').trim();
    const productCodes = Array.from(new Set(String(formData.get('productCodes') || '').split(',').map((value) => value.trim().toUpperCase()).filter(Boolean)));
    const limitKeys = ['maxProperties', 'maxRooms', 'maxUsers', 'maxOutlets', 'maxIntegrations', 'maxTerminals'];
    const limits = Object.fromEntries(limitKeys.map((key) => {
      const raw = String(formData.get(key) || '').trim();
      return [key, raw === '' || raw.toLowerCase() === 'unlimited' ? null : Math.max(0, Number(raw))];
    }));
    if (!planId || !productCodes.length || Object.values(limits).some((value) => value !== null && (!Number.isInteger(value) || value < 0))) throw new Error('Enter a valid plan composition and limits.');
    await prisma.$transaction(async (tx) => {
      const plan = await tx.billingPlan.findUnique({ where: { id: planId }, select: { id: true, metadata: true } });
      if (!plan) throw new Error('Billing plan not found.');
      const activeSubscriptions = await tx.subscription.count({ where: { planId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } } });
      if (activeSubscriptions > 0) throw new Error('This plan has active customers. Create a new catalog version instead of changing their agreement.');
      const products = await tx.billingProduct.findMany({ where: { code: { in: productCodes }, active: true }, select: { id: true, code: true } });
      if (products.length !== productCodes.length) throw new Error('Every selected plan product must be active.');
      await tx.billingPlan.update({ where: { id: planId }, data: { description, metadata: { ...(plan.metadata && typeof plan.metadata === 'object' && !Array.isArray(plan.metadata) ? plan.metadata : {}), ...limits, governanceVersion: new Date().toISOString() } } });
      await tx.billingPlanItem.deleteMany({ where: { planId } });
      await tx.billingPlanItem.createMany({ data: products.map((product) => ({ planId, productId: product.id, required: true })) });
      await tx.billingCatalogAudit.create({ data: { actorUserId: admin.id, entityType: 'BillingPlan', entityId: planId, action: 'CONFIGURED', requestId: `hq-plan-${planId}-${Date.now()}`, after: { description, productCodes, limits } } });
    });
    revalidatePath('/hq/products');
    return { ok: true };
  } catch (error) {
    console.error('[HQ products] plan save failed', error);
    return { ok: false, error: actionError(error) };
  }
}
