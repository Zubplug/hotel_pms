import prisma, { AdjustmentReason, StockItemType, StockTransactionSource, UnitOfMeasure } from '@hotel-pms/db';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { generateEan13Barcode, generateSpaSku } from '@/lib/spa/code-gen';
import { allocateFefoBatches, resolveSpaUnitConversion } from '@/lib/spa/inventory-utils';
export type { FefoAllocation, FefoBatchCandidate } from '@/lib/spa/inventory-utils';
export { allocateFefoBatches, resolveSpaUnitConversion };

async function resolveLocationAndWarehouse(organizationId: string, propertyId: string, spaLocationId?: string | null) {
  let loc = spaLocationId
    ? await prisma.spaLocation.findFirst({
        where: { id: spaLocationId, organizationId, propertyId },
        include: { posOutlet: true, warehouse: true },
      })
    : null;

  if (!loc) {
    loc = await ensureDefaultSpaLocation(organizationId, propertyId) as any;
  }
  if (!loc) throw new Error('Spa location not found');

  if (!loc.warehouseId) {
    const wh = await prisma.warehouse.create({
      data: {
        propertyId,
        name: `${loc.name} Store`,
        location: loc.name,
        posOutletId: loc.posOutletId ?? undefined,
        isActive: true,
      },
    });
    loc = await prisma.spaLocation.update({
      where: { id: loc.id },
      data: { warehouseId: wh.id },
      include: { posOutlet: true, warehouse: true },
    });
  }
  return loc;
}

async function ensureReorderAlert(tx: any, propertyId: string, stockItem: { id: string; name: string; quantityOnHand: any; reorderLevel: any }) {
  const onHand = Number(stockItem.quantityOnHand);
  const reorder = stockItem.reorderLevel == null ? null : Number(stockItem.reorderLevel);

  if (onHand < 0 || (reorder != null && onHand <= reorder)) {
    const alertType = onHand < 0 ? 'NEGATIVE_STOCK' : 'REORDER_LEVEL';
    const existing = await tx.inventoryAlert.findFirst({
      where: { propertyId, stockItemId: stockItem.id, status: 'OPEN' },
    });
    if (!existing) {
      await tx.inventoryAlert.create({
        data: {
          propertyId,
          stockItemId: stockItem.id,
          type: alertType,
          message:
            alertType === 'NEGATIVE_STOCK'
              ? `${stockItem.name} dropped below zero (${onHand.toFixed(2)}).`
              : `${stockItem.name} is at/below reorder level (${onHand.toFixed(2)} <= ${reorder}).`,
          status: 'OPEN',
        },
      });
    }
  } else {
    await tx.inventoryAlert.updateMany({
      where: { propertyId, stockItemId: stockItem.id, status: 'OPEN' },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
  }
}

/**
 * Backfills missing SKU and/or EAN-13 barcode values for active Spa StockItems
 * in a property warehouse without ever overwriting existing valid codes.
 */
export async function backfillMissingSpaCodes(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  actorId?: string | null;
}) {
  const loc = await resolveLocationAndWarehouse(params.organizationId, params.propertyId, params.spaLocationId);
  const warehouseId = loc.warehouseId!;

  const [allPropertyCodes, candidates] = await Promise.all([
    prisma.stockItem.findMany({
      where: { propertyId: params.propertyId },
      select: { id: true, sku: true, barcode: true },
    }),
    prisma.stockItem.findMany({
      where: {
        propertyId: params.propertyId,
        warehouseId,
        isActive: true,
        OR: [{ sku: null }, { sku: '' }, { barcode: null }, { barcode: '' }],
      },
      include: {
        spaRetailProducts: {
          where: { isActive: true },
          select: { id: true, posProductId: true, barcode: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const usedSkus = new Set<string>();
  const usedBarcodes = new Set<string>();
  for (const row of allPropertyCodes) {
    if (row.sku?.trim()) usedSkus.add(row.sku.trim().toUpperCase());
    if (row.barcode?.trim()) usedBarcodes.add(row.barcode.trim());
  }

  // Pre-compute unique SKU/barcode assignments in memory first so database
  // updates can run safely in small parallel batches without holding open a
  // long-lived interactive transaction (which times out on large catalogs).
  const pendingUpdates = candidates.map((item) => {
    const retail = item.spaRetailProducts[0];
    const existingSku = item.sku?.trim() || '';
    const existingBarcode = item.barcode?.trim() || retail?.barcode?.trim() || '';

    const nextSku = existingSku || generateSpaSku(item.name, item.stockType, usedSkus);
    const nextBarcode = existingBarcode || generateEan13Barcode(usedBarcodes, item.id);

    usedSkus.add(nextSku.toUpperCase());
    usedBarcodes.add(nextBarcode);

    return { item, nextSku, nextBarcode };
  });

  let updatedCount = 0;
  const BATCH_SIZE = 10;
  for (let i = 0; i < pendingUpdates.length; i += BATCH_SIZE) {
    const chunk = pendingUpdates.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      chunk.map(async ({ item, nextSku, nextBarcode }) => {
        const ops: any[] = [];
        const changedStock = nextSku !== (item.sku ?? '') || nextBarcode !== (item.barcode ?? '');
        if (changedStock) {
          ops.push(
            prisma.stockItem.update({
              where: { id: item.id },
              data: {
                sku: nextSku,
                barcode: nextBarcode,
                ...(params.actorId ? { updatedBy: params.actorId } : {}),
              },
            }),
          );
        }

        for (const rp of item.spaRetailProducts) {
          if (rp.barcode !== nextBarcode) {
            ops.push(
              prisma.spaRetailProduct.update({
                where: { id: rp.id },
                data: { barcode: nextBarcode },
              }),
            );
            ops.push(
              prisma.posProduct.update({
                where: { id: rp.posProductId },
                data: { itemCode: nextBarcode },
              }),
            );
          }
        }

        if (ops.length > 0) {
          await prisma.$transaction(ops);
        }
        return changedStock ? 1 : 0;
      }),
    );
    updatedCount += results.reduce<number>((sum, n) => sum + n, 0);
  }

  return { updatedCount, scannedCount: candidates.length };
}

export async function archiveSpaInventoryItem(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  stockItemId: string;
  actorId?: string | null;
}) {
  const loc = await resolveLocationAndWarehouse(params.organizationId, params.propertyId, params.spaLocationId);
  const warehouseId = loc.warehouseId!;

  return prisma.$transaction(async (tx) => {
    const stockItem = await tx.stockItem.findFirst({
      where: { id: params.stockItemId, propertyId: params.propertyId, warehouseId },
      include: { spaRetailProducts: { select: { id: true, posProductId: true } } },
    });
    if (!stockItem) throw new Error('Inventory item not found in Spa store');

    await tx.stockItem.update({
      where: { id: stockItem.id },
      data: { isActive: false, updatedBy: params.actorId ?? null },
    });

    if (stockItem.spaRetailProducts.length > 0) {
      await tx.spaRetailProduct.updateMany({
        where: { stockItemId: stockItem.id },
        data: { isActive: false, isSellableOnline: false },
      });
      await tx.posProduct.updateMany({
        where: { id: { in: stockItem.spaRetailProducts.map((rp) => rp.posProductId) } },
        data: { isActive: false },
      });
    }

    await tx.inventoryAlert.updateMany({
      where: { propertyId: params.propertyId, stockItemId: stockItem.id, status: 'OPEN' },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });

    return { archived: true, stockItemId: stockItem.id };
  });
}

export async function getSpaInventoryOverview(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
}) {
  const loc = await resolveLocationAndWarehouse(params.organizationId, params.propertyId, params.spaLocationId);
  const warehouseId = loc.warehouseId!;

  // Automatically populate missing SKU / EAN-13 barcode for legacy items on load.
  const missingCodeCount = await prisma.stockItem.count({
    where: {
      propertyId: params.propertyId,
      warehouseId,
      isActive: true,
      OR: [{ sku: null }, { sku: '' }, { barcode: null }, { barcode: '' }],
    },
  });
  let autoBackfilledCount = 0;
  if (missingCodeCount > 0) {
    const backfill = await backfillMissingSpaCodes({
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      spaLocationId: loc.id,
    });
    autoBackfilledCount = backfill.updatedCount;
  }

  const [stockItems, retailProducts, batches, services, transactions, alerts, warehouses] = await Promise.all([
    prisma.stockItem.findMany({
      where: { propertyId: params.propertyId, warehouseId, isActive: true },
      include: {
        inventoryCategory: { select: { id: true, name: true } },
        batches: {
          where: { quantityRemaining: { gt: 0 } },
          orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }],
        },
        spaRetailProducts: { where: { isActive: true }, take: 1 },
      },
      orderBy: [{ name: 'asc' }],
    }),
    prisma.spaRetailProduct.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, isActive: true },
      include: {
        posProduct: { select: { id: true, name: true, itemCode: true, price: true, taxRate: true, image: true } },
        stockItem: { select: { id: true, name: true, baseUnit: true, quantityOnHand: true, costPrice: true, reorderLevel: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    }),
    prisma.stockBatch.findMany({
      where: { propertyId: params.propertyId, warehouseId },
      include: { stockItem: { select: { id: true, name: true, baseUnit: true, stockType: true } } },
      orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'desc' }],
      take: 150,
    }),
    prisma.spaService.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, isActive: true },
      include: {
        consumables: {
          include: { stockItem: { select: { id: true, name: true, baseUnit: true, costPrice: true, quantityOnHand: true } } },
        },
        scopedConsumables: {
          include: { stockItem: { select: { id: true, name: true, baseUnit: true, costPrice: true, quantityOnHand: true } } },
        },
        variants: {
          where: { isActive: true },
          orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
          select: { id: true, name: true, code: true, isDefault: true, price: true, durationMinutes: true },
        },
        addonLinks: {
          include: { addon: { select: { id: true, name: true, code: true, price: true, durationMinutes: true, isActive: true } } },
          orderBy: { sortOrder: 'asc' },
        },
        productRecommendations: {
          where: { isActive: true },
          include: { posProduct: { select: { id: true, name: true, price: true, itemCode: true } } },
          orderBy: { priority: 'asc' },
        },
      },
      orderBy: [{ name: 'asc' }],
    }),
    prisma.stockTransaction.findMany({
      where: { propertyId: params.propertyId, warehouseId },
      include: {
        stockItem: { select: { id: true, name: true, baseUnit: true } },
        stockBatch: { select: { id: true, batchNumber: true } },
      },
      orderBy: [{ timestamp: 'desc' }],
      take: 60,
    }),
    prisma.inventoryAlert.findMany({
      where: { propertyId: params.propertyId, status: 'OPEN', stockItem: { warehouseId } },
      include: { stockItem: { select: { id: true, name: true, quantityOnHand: true, reorderLevel: true, baseUnit: true } } },
      orderBy: [{ createdAt: 'desc' }],
    }),
    prisma.warehouse.findMany({
      where: { propertyId: params.propertyId, isActive: true },
      select: { id: true, name: true, location: true },
      orderBy: [{ name: 'asc' }],
    }),
  ]);

  return {
    location: { id: loc.id, name: loc.name, warehouseId, posOutletId: loc.posOutletId },
    stockItems,
    retailProducts,
    batches,
    services,
    transactions,
    alerts,
    warehouses,
    autoBackfilledCount,
  };
}

export async function upsertSpaInventoryItem(input: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  stockItemId?: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  baseUnit: UnitOfMeasure;
  stockType: StockItemType;
  costPrice: number;
  reorderLevel?: number | null;
  trackBatches?: boolean;
  sellInPos?: boolean;
  isSellableOnline?: boolean;
  retailPrice?: number | null;
  brand?: string | null;
  variantLabel?: string | null;
  imageUrl?: string | null;
  initialQuantity?: number;
  initialBatchNumber?: string | null;
  initialExpiryDate?: string | null;
  actorId?: string | null;
}) {
  const loc = await resolveLocationAndWarehouse(input.organizationId, input.propertyId, input.spaLocationId);
  const warehouseId = loc.warehouseId!;

  return prisma.$transaction(async (tx) => {
    let stockItem = input.stockItemId
      ? await tx.stockItem.findFirst({ where: { id: input.stockItemId, propertyId: input.propertyId, warehouseId } })
      : null;

    if (input.stockItemId && !stockItem) {
      throw new Error('Inventory item not found in Spa store');
    }

    const existingPropertyCodes = await tx.stockItem.findMany({
      where: { propertyId: input.propertyId },
      select: { id: true, sku: true, barcode: true },
    });
    const usedSkus = new Set<string>();
    const usedBarcodes = new Set<string>();
    for (const row of existingPropertyCodes) {
      if (stockItem && row.id === stockItem.id) continue;
      if (row.sku?.trim()) usedSkus.add(row.sku.trim().toUpperCase());
      if (row.barcode?.trim()) usedBarcodes.add(row.barcode.trim());
    }

    const requestedSku = input.sku?.trim() || '';
    const requestedBarcode = input.barcode?.trim() || '';

    if (requestedBarcode && usedBarcodes.has(requestedBarcode)) {
      throw new Error(`Barcode "${requestedBarcode}" is already assigned to another item.`);
    }

    const finalSku =
      requestedSku ||
      stockItem?.sku?.trim() ||
      generateSpaSku(input.name, input.stockType, usedSkus, input.variantLabel);

    const finalBarcode =
      requestedBarcode ||
      stockItem?.barcode?.trim() ||
      generateEan13Barcode(usedBarcodes, `${input.propertyId}:${input.name}`);

    if (!stockItem) {
      stockItem = await tx.stockItem.create({
        data: {
          propertyId: input.propertyId,
          warehouseId,
          name: input.name.trim(),
          sku: finalSku,
          barcode: finalBarcode,
          baseUnit: input.baseUnit,
          stockType: input.stockType,
          costPrice: input.costPrice,
          quantityOnHand: input.initialQuantity && input.initialQuantity > 0 ? input.initialQuantity : 0,
          reorderLevel: input.reorderLevel ?? null,
          trackBatches: input.trackBatches ?? true,
          createdBy: input.actorId ?? null,
        },
      });
    } else {
      stockItem = await tx.stockItem.update({
        where: { id: stockItem.id },
        data: {
          name: input.name.trim(),
          sku: finalSku,
          barcode: finalBarcode,
          baseUnit: input.baseUnit,
          stockType: input.stockType,
          costPrice: input.costPrice,
          reorderLevel: input.reorderLevel !== undefined ? input.reorderLevel : stockItem.reorderLevel,
          trackBatches: input.trackBatches ?? stockItem.trackBatches,
          updatedBy: input.actorId ?? null,
        },
      });
    }

    // Opening stock batch + transaction if provided on creation
    if (!input.stockItemId && input.initialQuantity && input.initialQuantity > 0) {
      const batchNo = input.initialBatchNumber?.trim() || `OPEN-${Date.now().toString().slice(-6)}`;
      const batch = await tx.stockBatch.create({
        data: {
          propertyId: input.propertyId,
          warehouseId,
          stockItemId: stockItem.id,
          batchNumber: batchNo,
          expiryDate: input.initialExpiryDate ? new Date(input.initialExpiryDate) : null,
          quantityReceived: input.initialQuantity,
          quantityRemaining: input.initialQuantity,
          unitCost: input.costPrice,
          notes: 'Opening Spa stock',
        },
      });
      await tx.stockTransaction.create({
        data: {
          propertyId: input.propertyId,
          stockItemId: stockItem.id,
          stockBatchId: batch.id,
          warehouseId,
          source: StockTransactionSource.RECEIPT,
          quantity: input.initialQuantity,
          unitCost: input.costPrice,
          quantityBefore: 0,
          quantityAfter: input.initialQuantity,
          totalValue: Number((input.initialQuantity * input.costPrice).toFixed(4)),
          reference: batchNo,
          notes: 'Opening stock balance',
          businessDate: new Date(),
          operationId: `spa-open-${stockItem.id}-${batch.id}`,
          userId: input.actorId ?? null,
        },
      });
    }

    // Link retail POS product if sellable on Spa POS or published to the online storefront
    let retailProduct = null;
    const existingRetail = await tx.spaRetailProduct.findFirst({
      where: { stockItemId: stockItem.id, spaLocationId: loc.id },
    });
    const wantsRetailListing =
      input.sellInPos !== undefined
        ? Boolean(input.sellInPos) || Boolean(input.isSellableOnline)
        : Boolean(input.isSellableOnline) || input.stockType === 'SELLABLE';

    if (wantsRetailListing && input.retailPrice != null) {
      let posOutletId = loc.posOutletId ?? null;
      if (!posOutletId) {
        // Never create a POS outlet here. Outlet count is a plan limit and is
        // managed by the licensed spa location flow. Reuse an active SPA outlet
        // that is not linked to another spa location, if one exists.
        const unlinkedOutlet = await tx.posOutlet.findFirst({
          where: {
            propertyId: input.propertyId,
            type: 'SPA',
            isActive: true,
            spaLocation: null,
          },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (!unlinkedOutlet) {
          throw new Error(
            'This spa location is not linked to a POS outlet. Open Spa Settings, link an existing SPA outlet, or create a new spa location so its outlet is created under your plan limit.',
          );
        }
        posOutletId = unlinkedOutlet.id;
        await tx.spaLocation.update({ where: { id: loc.id }, data: { posOutletId } });
      }
      if (existingRetail) {
        const cleanImageUrl = input.imageUrl !== undefined ? (input.imageUrl?.trim() || null) : undefined;
        await tx.posProduct.update({
          where: { id: existingRetail.posProductId },
          data: {
            name: input.name.trim(),
            price: input.retailPrice,
            itemCode: finalBarcode,
            isActive: true,
            ...(cleanImageUrl !== undefined ? { image: cleanImageUrl } : {}),
          },
        });
        retailProduct = await tx.spaRetailProduct.update({
          where: { id: existingRetail.id },
          data: {
            retailPrice: input.retailPrice,
            barcode: finalBarcode,
            brand: input.brand?.trim() || null,
            variantLabel: input.variantLabel?.trim() || null,
            isActive: true,
            ...(cleanImageUrl !== undefined ? { imageUrl: cleanImageUrl } : {}),
            ...(input.isSellableOnline !== undefined ? { isSellableOnline: input.isSellableOnline } : {}),
          },
        });
      } else {
        let retailCategory = await tx.productCategory.findFirst({
          where: { outletId: posOutletId, name: 'Spa Retail' },
        });
        if (!retailCategory) {
          retailCategory = await tx.productCategory.create({
            data: {
              outletId: posOutletId,
              name: 'Spa Retail',
              sortOrder: 50,
              fnbClass: 'OTHER',
              isActive: true,
            },
          });
        }
        const cleanImageUrl = input.imageUrl?.trim() || null;
        const posProduct = await tx.posProduct.create({
          data: {
            propertyId: input.propertyId,
            categoryId: retailCategory.id,
            name: input.name.trim(),
            itemCode: finalBarcode,
            price: input.retailPrice,
            image: cleanImageUrl,
            inventoryMode: 'STOCK',
            isActive: true,
            createdBy: input.actorId ?? null,
          },
        });
        const recipe = await tx.recipe.create({
          data: {
            propertyId: input.propertyId,
            posProductId: posProduct.id,
            targetMargin: 60,
            isActive: true,
          },
        });
        const version = await tx.recipeVersion.create({
          data: {
            recipeId: recipe.id,
            versionName: 'v1',
            isActive: true,
          },
        });
        await tx.recipeIngredient.create({
          data: {
            recipeVersionId: version.id,
            stockItemId: stockItem.id,
            quantity: 1,
            unitOfMeasure: input.baseUnit,
          },
        });
        retailProduct = await tx.spaRetailProduct.create({
          data: {
            organizationId: input.organizationId,
            propertyId: input.propertyId,
            spaLocationId: loc.id,
            posProductId: posProduct.id,
            stockItemId: stockItem.id,
            brand: input.brand?.trim() || null,
            variantLabel: input.variantLabel?.trim() || null,
            barcode: finalBarcode,
            imageUrl: cleanImageUrl,
            retailPrice: input.retailPrice,
            isSellableOnline: input.isSellableOnline ?? false,
            isActive: true,
          },
        });
      }
    } else if (existingRetail && input.sellInPos === false) {
      // Unlisted from POS/online — deactivate linked retail listing cleanly while keeping stock ledger intact
      await tx.spaRetailProduct.update({
        where: { id: existingRetail.id },
        data: { isActive: false, isSellableOnline: false, barcode: finalBarcode },
      });
      await tx.posProduct.update({
        where: { id: existingRetail.posProductId },
        data: { isActive: false, itemCode: finalBarcode },
      });
    }

    await ensureReorderAlert(tx, input.propertyId, stockItem);
    return { stockItem, retailProduct };
  });
}

export async function receiveSpaStockBatch(input: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  stockItemId: string;
  batchNumber: string;
  expiryDate?: string | null;
  quantity: number;
  unitCost: number;
  supplierName?: string | null;
  notes?: string | null;
  operationId?: string | null;
  actorId?: string | null;
}) {
  if (input.quantity <= 0) throw new Error('Receipt quantity must be positive');
  const loc = await resolveLocationAndWarehouse(input.organizationId, input.propertyId, input.spaLocationId);
  const warehouseId = loc.warehouseId!;

  return prisma.$transaction(async (tx) => {
    if (input.operationId) {
      const existingTx = await tx.stockTransaction.findUnique({ where: { operationId: input.operationId } });
      if (existingTx) return { stockTransaction: existingTx, idempotent: true };
    }

    const stockItem = await tx.stockItem.findFirst({
      where: { id: input.stockItemId, propertyId: input.propertyId, warehouseId },
    });
    if (!stockItem) throw new Error('Stock item not found in Spa store');

    const beforeQty = Number(stockItem.quantityOnHand);
    const updatedItem = await tx.stockItem.update({
      where: { id: stockItem.id },
      data: {
        quantityOnHand: { increment: input.quantity },
        costPrice: input.unitCost > 0 ? input.unitCost : stockItem.costPrice,
        trackBatches: true,
      },
    });

    const batch = await tx.stockBatch.upsert({
      where: { stockItemId_batchNumber: { stockItemId: stockItem.id, batchNumber: input.batchNumber.trim() } },
      update: {
        quantityReceived: { increment: input.quantity },
        quantityRemaining: { increment: input.quantity },
        unitCost: input.unitCost,
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : undefined,
        supplierName: input.supplierName?.trim() || undefined,
      },
      create: {
        propertyId: input.propertyId,
        warehouseId,
        stockItemId: stockItem.id,
        batchNumber: input.batchNumber.trim(),
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
        quantityReceived: input.quantity,
        quantityRemaining: input.quantity,
        unitCost: input.unitCost,
        supplierName: input.supplierName?.trim() || null,
        notes: input.notes?.trim() || null,
      },
    });

    const stockTx = await tx.stockTransaction.create({
      data: {
        propertyId: input.propertyId,
        stockItemId: stockItem.id,
        stockBatchId: batch.id,
        warehouseId,
        source: StockTransactionSource.RECEIPT,
        quantity: input.quantity,
        unitCost: input.unitCost,
        quantityBefore: beforeQty,
        quantityAfter: updatedItem.quantityOnHand,
        totalValue: Number((input.quantity * input.unitCost).toFixed(4)),
        reference: batch.batchNumber,
        notes: input.notes?.trim() || `Received Spa stock batch ${batch.batchNumber}`,
        businessDate: new Date(),
        operationId: input.operationId ?? `spa-rcpt-${batch.id}-${Date.now()}`,
        userId: input.actorId ?? null,
      },
    });

    await ensureReorderAlert(tx, input.propertyId, updatedItem);
    return { batch, stockItem: updatedItem, stockTransaction: stockTx };
  });
}

export async function adjustSpaStock(input: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  stockItemId: string;
  stockBatchId?: string | null;
  quantityDelta: number; // negative for wastage/damage/expiry, positive for surplus adjustment
  reason: AdjustmentReason;
  notes?: string | null;
  operationId?: string | null;
  actorId?: string | null;
}) {
  if (input.quantityDelta === 0) throw new Error('Adjustment quantity cannot be zero');
  const loc = await resolveLocationAndWarehouse(input.organizationId, input.propertyId, input.spaLocationId);
  const warehouseId = loc.warehouseId!;

  return prisma.$transaction(async (tx) => {
    if (input.operationId) {
      const existingTx = await tx.stockTransaction.findUnique({ where: { operationId: input.operationId } });
      if (existingTx) return { stockTransaction: existingTx, idempotent: true };
    }

    const stockItem = await tx.stockItem.findFirst({
      where: { id: input.stockItemId, propertyId: input.propertyId, warehouseId },
    });
    if (!stockItem) throw new Error('Stock item not found in Spa store');

    if (input.stockBatchId) {
      const batch = await tx.stockBatch.findUnique({ where: { id: input.stockBatchId } });
      if (batch) {
        const nextRem = Math.max(0, Number(batch.quantityRemaining) + input.quantityDelta);
        await tx.stockBatch.update({
          where: { id: batch.id },
          data: {
            quantityRemaining: nextRem,
            isExpired: input.reason === 'EXPIRY' ? true : batch.isExpired,
          },
        });
      }
    } else if (input.quantityDelta < 0) {
      const openBatches = await tx.stockBatch.findMany({
        where: { stockItemId: stockItem.id, quantityRemaining: { gt: 0 } },
        orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }],
      });
      const { allocations } = allocateFefoBatches(
        openBatches.map((b) => ({
          id: b.id,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          receivedAt: b.receivedAt,
          quantityRemaining: Number(b.quantityRemaining),
          unitCost: Number(b.unitCost),
          isExpired: b.isExpired,
        })),
        Math.abs(input.quantityDelta),
      );
      for (const alloc of allocations) {
        await tx.stockBatch.update({
          where: { id: alloc.batchId },
          data: { quantityRemaining: { decrement: alloc.allocatedQty } },
        });
      }
    }

    const beforeQty = Number(stockItem.quantityOnHand);
    const updatedItem = await tx.stockItem.update({
      where: { id: stockItem.id },
      data: { quantityOnHand: { increment: input.quantityDelta } },
    });

    const isWaste = input.reason === 'DAMAGE' || input.reason === 'EXPIRY' || input.reason === 'WASTE' || input.reason === 'SPOILAGE';
    const stockTx = await tx.stockTransaction.create({
      data: {
        propertyId: input.propertyId,
        stockItemId: stockItem.id,
        stockBatchId: input.stockBatchId ?? null,
        warehouseId,
        source: isWaste && input.quantityDelta < 0 ? StockTransactionSource.WASTE : StockTransactionSource.ADJUSTMENT,
        reason: input.reason,
        quantity: input.quantityDelta,
        unitCost: stockItem.costPrice,
        quantityBefore: beforeQty,
        quantityAfter: updatedItem.quantityOnHand,
        totalValue: Number((Math.abs(input.quantityDelta) * Number(stockItem.costPrice)).toFixed(4)),
        notes: input.notes?.trim() || `${input.reason} stock adjustment`,
        businessDate: new Date(),
        operationId: input.operationId ?? `spa-adj-${stockItem.id}-${Date.now()}`,
        userId: input.actorId ?? null,
      },
    });

    await ensureReorderAlert(tx, input.propertyId, updatedItem);
    return { stockItem: updatedItem, stockTransaction: stockTx };
  });
}

export async function saveSpaServiceBom(input: {
  organizationId: string;
  propertyId: string;
  spaServiceId: string;
  consumables: Array<{
    stockItemId: string;
    quantity: number;
    unitOfMeasure: UnitOfMeasure;
    consumptionType: 'CONSUMABLE' | 'DISPOSABLE' | 'LAUNDRY_ALLOCATION';
    autoDeductOnComplete: boolean;
  }>;
  scopedConsumables?: Array<{
    variantId?: string | null;
    addonId?: string | null;
    stockItemId: string;
    quantity: number;
    unitOfMeasure: UnitOfMeasure;
    consumptionType: 'CONSUMABLE' | 'DISPOSABLE' | 'LAUNDRY_ALLOCATION';
    autoDeductOnComplete: boolean;
  }>;
  recommendations: Array<{
    posProductId: string;
    reasonNote?: string | null;
    priority?: number;
  }>;
}) {
  return prisma.$transaction(async (tx) => {
    const svc = await tx.spaService.findFirst({
      where: { id: input.spaServiceId, organizationId: input.organizationId, propertyId: input.propertyId },
    });
    if (!svc) throw new Error('Spa service not found');

    await tx.spaServiceConsumable.deleteMany({ where: { spaServiceId: svc.id } });
    for (const c of input.consumables) {
      if (c.quantity <= 0) continue;
      await tx.spaServiceConsumable.create({
        data: {
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          spaServiceId: svc.id,
          stockItemId: c.stockItemId,
          quantity: c.quantity,
          unitOfMeasure: c.unitOfMeasure,
          consumptionType: c.consumptionType,
          autoDeductOnComplete: c.autoDeductOnComplete,
        },
      });
    }

    await tx.spaServiceScopedConsumable.deleteMany({ where: { spaServiceId: svc.id } });
    for (const c of input.scopedConsumables ?? []) {
      if (c.quantity <= 0 || (!c.variantId && !c.addonId)) continue;
      await tx.spaServiceScopedConsumable.create({
        data: {
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          spaServiceId: svc.id,
          variantId: c.variantId || null,
          addonId: c.addonId || null,
          stockItemId: c.stockItemId,
          quantity: c.quantity,
          unitOfMeasure: c.unitOfMeasure,
          consumptionType: c.consumptionType,
          autoDeductOnComplete: c.autoDeductOnComplete,
        },
      });
    }

    await tx.spaProductRecommendation.deleteMany({ where: { spaServiceId: svc.id } });
    for (let i = 0; i < input.recommendations.length; i++) {
      const rec = input.recommendations[i];
      await tx.spaProductRecommendation.create({
        data: {
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          spaServiceId: svc.id,
          posProductId: rec.posProductId,
          reasonNote: rec.reasonNote?.trim() || null,
          priority: rec.priority ?? i,
          isActive: true,
        },
      });
    }

    return tx.spaService.findUnique({
      where: { id: svc.id },
      include: {
        consumables: { include: { stockItem: true } },
        scopedConsumables: { include: { stockItem: true } },
        productRecommendations: { include: { posProduct: true }, orderBy: { priority: 'asc' } },
      },
    });
  });
}

/**
 * Deducts configured service consumables inside the session-completion transaction using FEFO batches.
 * Reusable LAUNDRY_ALLOCATION items are omitted from permanent stock depletion.
 */
export async function deductSpaSessionConsumablesInTx(
  tx: any,
  params: {
    sessionId: string;
    spaServiceId: string;
    propertyId: string;
    warehouseId?: string | null;
    actorId?: string | null;
  },
) {
  const session = await tx.spaTreatmentSession.findUnique({
    where: { id: params.sessionId },
    select: {
      id: true,
      consumablesDeductedAt: true,
      appointmentItem: { select: { variantId: true, addonsSnapshot: true } },
    },
  });
  if (!session || session.consumablesDeductedAt) {
    return { deductedCount: 0, totalCost: 0 };
  }

  const stockItemInclude = {
    stockItem: {
      include: {
        stockUnits: true,
        batches: {
          where: { quantityRemaining: { gt: 0 }, isExpired: false },
          orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }],
        },
      },
    },
  };

  const bomRows = await tx.spaServiceConsumable.findMany({
    where: { spaServiceId: params.spaServiceId, autoDeductOnComplete: true },
    include: stockItemInclude,
  });

  const variantId = session.appointmentItem?.variantId ?? null;
  const addonIds = Array.isArray(session.appointmentItem?.addonsSnapshot)
    ? session.appointmentItem.addonsSnapshot
        .map((addon: any) => (addon && typeof addon === 'object' ? addon.id : null))
        .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const scopeFilters = [
    ...(variantId ? [{ variantId }] : []),
    ...(addonIds.length > 0 ? [{ addonId: { in: addonIds } }] : []),
  ];
  const scopedRows =
    scopeFilters.length > 0
      ? await tx.spaServiceScopedConsumable.findMany({
          where: { spaServiceId: params.spaServiceId, autoDeductOnComplete: true, OR: scopeFilters },
          include: stockItemInclude,
        })
      : [];
  const allRows = [...bomRows, ...scopedRows];

  if (!allRows.length) {
    return { deductedCount: 0, totalCost: 0 };
  }

  let totalCost = 0;
  let deductedCount = 0;

  for (const row of allRows) {
    if (row.consumptionType === 'LAUNDRY_ALLOCATION') {
      continue;
    }

    const conversion = resolveSpaUnitConversion(row.unitOfMeasure, row.stockItem.baseUnit, row.stockItem.stockUnits || []);
    const baseQty = Number((Number(row.quantity) * conversion).toFixed(4));
    if (baseQty <= 0) continue;

    const { allocations, remainingUnallocated } = allocateFefoBatches(
      row.stockItem.batches.map((b: any) => ({
        id: b.id,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        receivedAt: b.receivedAt,
        quantityRemaining: Number(b.quantityRemaining),
        unitCost: Number(b.unitCost),
        isExpired: b.isExpired,
      })),
      baseQty,
    );

    let runningOnHand = Number(row.stockItem.quantityOnHand);
    const defaultCost = Number(row.stockItem.costPrice ?? 0);

    for (const alloc of allocations) {
      await tx.stockBatch.update({
        where: { id: alloc.batchId },
        data: { quantityRemaining: { decrement: alloc.allocatedQty } },
      });
      const updated = await tx.stockItem.update({
        where: { id: row.stockItemId },
        data: { quantityOnHand: { decrement: alloc.allocatedQty } },
      });
      const unitCost = alloc.unitCost > 0 ? alloc.unitCost : defaultCost;
      const lineCost = Number((alloc.allocatedQty * unitCost).toFixed(4));
      totalCost += lineCost;
      deductedCount++;

      await tx.stockTransaction.create({
        data: {
          propertyId: params.propertyId,
          stockItemId: row.stockItemId,
          stockBatchId: alloc.batchId,
          spaTreatmentSessionId: params.sessionId,
          warehouseId: params.warehouseId ?? row.stockItem.warehouseId,
          source: StockTransactionSource.SPA_CONSUMPTION,
          quantity: -alloc.allocatedQty,
          unitCost,
          quantityBefore: runningOnHand,
          quantityAfter: updated.quantityOnHand,
          totalValue: lineCost,
          reference: alloc.batchNumber,
          notes: `Treatment consumable (${row.consumptionType}) for session ${params.sessionId}`,
          businessDate: new Date(),
          operationId: `spa-cons-${params.sessionId}-${row.stockItemId}-${row.id}-${alloc.batchId}`,
          userId: params.actorId ?? null,
        },
      });
      runningOnHand = Number(updated.quantityOnHand);
    }

    if (remainingUnallocated > 0) {
      const updated = await tx.stockItem.update({
        where: { id: row.stockItemId },
        data: { quantityOnHand: { decrement: remainingUnallocated } },
      });
      const lineCost = Number((remainingUnallocated * defaultCost).toFixed(4));
      totalCost += lineCost;
      deductedCount++;

      await tx.stockTransaction.create({
        data: {
          propertyId: params.propertyId,
          stockItemId: row.stockItemId,
          spaTreatmentSessionId: params.sessionId,
          warehouseId: params.warehouseId ?? row.stockItem.warehouseId,
          source: StockTransactionSource.SPA_CONSUMPTION,
          quantity: -remainingUnallocated,
          unitCost: defaultCost,
          quantityBefore: runningOnHand,
          quantityAfter: updated.quantityOnHand,
          totalValue: lineCost,
          notes: `Treatment consumable (${row.consumptionType}, unbatched) for session ${params.sessionId}`,
          businessDate: new Date(),
          operationId: `spa-cons-${params.sessionId}-${row.stockItemId}-${row.id}-unbatched`,
          userId: params.actorId ?? null,
        },
      });
    }

    const latestItem = await tx.stockItem.findUnique({ where: { id: row.stockItemId } });
    if (latestItem) {
      await ensureReorderAlert(tx, params.propertyId, latestItem);
    }
  }

  return { deductedCount, totalCost: Number(totalCost.toFixed(4)) };
}

export async function transferSpaStock(input: {
  organizationId: string;
  propertyId: string;
  stockItemId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  notes?: string | null;
  actorId: string;
  operationId: string;
}) {
  if (input.fromWarehouseId === input.toWarehouseId) {
    throw new Error('Source and destination warehouses must be different');
  }
  const qty = Number(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Transfer quantity must be greater than zero');
  }

  return prisma.$transaction(async (tx) => {
    const existingTx = await tx.stockTransaction.findUnique({ where: { operationId: `${input.operationId}-out` } });
    if (existingTx) return { idempotent: true, transferId: existingTx.transferId };

    const [sourceItem, destWarehouse] = await Promise.all([
      tx.stockItem.findFirst({
        where: { id: input.stockItemId, propertyId: input.propertyId, warehouseId: input.fromWarehouseId, isActive: true },
        include: { batches: { where: { quantityRemaining: { gt: 0 } }, orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }] } },
      }),
      tx.warehouse.findFirst({
        where: { id: input.toWarehouseId, propertyId: input.propertyId, isActive: true },
      }),
    ]);
    if (!sourceItem) throw new Error('Source stock item not found in selected store');
    if (!destWarehouse) throw new Error('Destination store/warehouse not found');

    const beforeSrc = Number(sourceItem.quantityOnHand);
    if (beforeSrc < qty) {
      throw new Error(`Insufficient stock in source store (${beforeSrc} ${sourceItem.baseUnit} available)`);
    }

    const transferRef = `SPA-TRF-${Date.now().toString().slice(-6)}`;
    const transfer = await tx.stockTransfer.create({
      data: {
        propertyId: input.propertyId,
        fromWarehouseId: input.fromWarehouseId,
        toWarehouseId: input.toWarehouseId,
        transferRef,
        status: 'COMPLETED',
        notes: input.notes || null,
        requestedBy: input.actorId,
        approvedBy: input.actorId,
        postedBy: input.actorId,
        approvedAt: new Date(),
        postedAt: new Date(),
        items: {
          create: {
            stockItemId: sourceItem.id,
            quantity: qty,
            unitOfMeasure: sourceItem.baseUnit,
            baseQuantity: qty,
            notes: input.notes || null,
          },
        },
      },
    });

    const updatedSrc = await tx.stockItem.update({
      where: { id: sourceItem.id },
      data: { quantityOnHand: { decrement: qty } },
    });

    const fefo = allocateFefoBatches(
      sourceItem.batches.map((b: any) => ({
        id: b.id,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        receivedAt: b.receivedAt,
        quantityRemaining: Number(b.quantityRemaining),
        unitCost: Number(b.unitCost ?? sourceItem.costPrice),
        isExpired: b.isExpired,
      })),
      qty,
    );

    let destItem = await tx.stockItem.findFirst({
      where: {
        propertyId: input.propertyId,
        warehouseId: destWarehouse.id,
        OR: [
          ...(sourceItem.sku ? [{ sku: sourceItem.sku }] : []),
          { name: sourceItem.name },
        ],
      },
    });
    const beforeDest = destItem ? Number(destItem.quantityOnHand) : 0;
    if (destItem) {
      destItem = await tx.stockItem.update({
        where: { id: destItem.id },
        data: { quantityOnHand: { increment: qty } },
      });
    } else {
      destItem = await tx.stockItem.create({
        data: {
          propertyId: input.propertyId,
          warehouseId: destWarehouse.id,
          name: sourceItem.name,
          sku: sourceItem.sku ? `${sourceItem.sku}-${destWarehouse.name.slice(0, 4).toUpperCase()}` : null,
          barcode: sourceItem.barcode,
          stockType: sourceItem.stockType,
          baseUnit: sourceItem.baseUnit,
          quantityOnHand: qty,
          costPrice: sourceItem.costPrice,
          reorderLevel: sourceItem.reorderLevel,
          trackBatches: sourceItem.trackBatches,
          isActive: true,
        },
      });
    }

    for (const alloc of fefo.allocations) {
      await tx.stockBatch.update({
        where: { id: alloc.batchId },
        data: { quantityRemaining: { decrement: alloc.allocatedQty } },
      });
      const srcBatch = sourceItem.batches.find((b: any) => b.id === alloc.batchId);
      await tx.stockBatch.create({
        data: {
          propertyId: input.propertyId,
          warehouseId: destWarehouse.id,
          stockItemId: destItem.id,
          batchNumber: `${alloc.batchNumber}-TRF`,
          expiryDate: srcBatch?.expiryDate ?? null,
          quantityReceived: alloc.allocatedQty,
          quantityRemaining: alloc.allocatedQty,
          unitCost: alloc.unitCost,
          supplierName: `Transfer from ${input.fromWarehouseId.slice(0, 8)}`,
        },
      });
    }

    const unitCost = Number(sourceItem.costPrice);
    const totalValue = Number((qty * unitCost).toFixed(4));
    await tx.stockTransaction.createMany({
      data: [
        {
          propertyId: input.propertyId,
          stockItemId: sourceItem.id,
          warehouseId: input.fromWarehouseId,
          transferId: transfer.id,
          source: StockTransactionSource.TRANSFER,
          quantity: -qty,
          unitCost,
          quantityBefore: beforeSrc,
          quantityAfter: updatedSrc.quantityOnHand,
          totalValue,
          reference: transferRef,
          notes: input.notes || `Transferred out to ${destWarehouse.name}`,
          businessDate: new Date(),
          operationId: `${input.operationId}-out`,
          userId: input.actorId,
        },
        {
          propertyId: input.propertyId,
          stockItemId: destItem.id,
          warehouseId: destWarehouse.id,
          transferId: transfer.id,
          source: StockTransactionSource.TRANSFER,
          quantity: qty,
          unitCost,
          quantityBefore: beforeDest,
          quantityAfter: destItem.quantityOnHand,
          totalValue,
          reference: transferRef,
          notes: input.notes || `Transferred in from Spa store`,
          businessDate: new Date(),
          operationId: `${input.operationId}-in`,
          userId: input.actorId,
        },
      ],
    });

    await ensureReorderAlert(tx, input.propertyId, updatedSrc);
    return { transfer, transferRef };
  });
}
