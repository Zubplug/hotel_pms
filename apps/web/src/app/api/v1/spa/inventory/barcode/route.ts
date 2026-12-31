import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const retailProductId = typeof body?.retailProductId === 'string' ? body.retailProductId.trim() : '';
    const stockItemId = typeof body?.stockItemId === 'string' ? body.stockItemId.trim() : '';
    const posProductId = typeof body?.posProductId === 'string' ? body.posProductId.trim() : '';
    const barcode = typeof body?.barcode === 'string' ? body.barcode.trim() : '';

    if (!barcode) {
      return NextResponse.json({ error: 'Barcode is required' }, { status: 400 });
    }
    if (!retailProductId && !stockItemId && !posProductId) {
      return NextResponse.json({ error: 'Target product identifier is required' }, { status: 400 });
    }

    const authResult = await authorizeSpaApi({
      propertyId: typeof body?.propertyId === 'string' ? body.propertyId : undefined,
      permission: { resource: 'spa.pos', action: 'operate' },
      requireExplicitPosPermission: 'operate',
    });
    if ('error' in authResult && authResult.error) return authResult.error;
    const { ctx, userId } = authResult;
    if (!ctx?.propertyId) {
      return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });
    }
    const { organizationId, propertyId } = ctx;

    await prisma.$transaction(async (tx) => {
      const retail = retailProductId
        ? await tx.spaRetailProduct.findFirst({
            where: { id: retailProductId, propertyId, organizationId },
            select: { id: true, stockItemId: true, posProductId: true },
          })
        : await tx.spaRetailProduct.findFirst({
            where: {
              propertyId,
              organizationId,
              ...(stockItemId ? { stockItemId } : {}),
              ...(posProductId ? { posProductId } : {}),
            },
            select: { id: true, stockItemId: true, posProductId: true },
          });

      if (!retail) {
        throw new Error('Retail product not found');
      }

      await tx.spaRetailProduct.update({
        where: { id: retail.id },
        data: { barcode },
      });

      const resolvedStockId = stockItemId || retail.stockItemId;
      if (resolvedStockId) {
        await tx.stockItem.updateMany({
          where: { id: resolvedStockId, propertyId },
          data: { barcode },
        });
      }

      const resolvedPosId = posProductId || retail.posProductId;
      if (resolvedPosId) {
        await tx.posProduct.updateMany({
          where: { id: resolvedPosId, propertyId },
          data: { itemCode: barcode },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          propertyId,
          userId: userId || undefined,
          action: 'SPA_RETAIL_BARCODE_UPDATED',
          resource: 'SPA_RETAIL_PRODUCT',
          resourceId: retail.id,
          requestId: crypto.randomUUID(),
          newValue: { barcode, stockItemId: resolvedStockId, posProductId: resolvedPosId },
        },
      });
    });

    return NextResponse.json({ success: true, barcode });
  } catch (error) {
    return handleSpaApiError(error);
  }
}
