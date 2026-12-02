import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { verifyOperatorToken } from '@/lib/pos/operatorAuth';
import { PosOrderStatus, ProductionStation } from '@hotel-pms/db';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { requireOrganizationContext } from "@/lib/organization-access";
import { resolveSelectedModifiers } from '@/lib/pos/modifier-validation';
import { calculatePosTotals } from '@/lib/finance/pos-tax';

// POST /api/v1/pos/orders
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.replace('Bearer ', '');

    const body = await req.json();
    const {
      propertyId, outletId, sessionId, tableId, tableNumber,
      orderType = 'TABLE', displayName, roomId, reservationId,
      guestCount, subtotal, taxAmount, total,
      items = [], payments = [],
    } = body;

    let serverStaffId: string | null = null;
    let firedByStaffId: string | null = null;
    if (token) {
      const payload = await verifyOperatorToken(token);
      if (!payload) {
        return NextResponse.json({ error: 'Invalid operator token' }, { status: 401 });
      }

      // Context binding validation
      const isPropertyMismatch = payload.propertyId !== propertyId;
      const isSessionMismatch = payload.sessionId !== sessionId;
      const isOutletMismatch = payload.outletId && payload.outletId !== outletId;

      if (isPropertyMismatch || isSessionMismatch || isOutletMismatch) {
        console.error('Context mismatch:', { payload, body: { propertyId, outletId, sessionId } });
        return NextResponse.json({ error: 'Context mismatch: token does not match request context' }, { status: 403 });
      }

      serverStaffId = payload.staffId;
      firedByStaffId = payload.staffId;
    }

    // A submitted, approved, handed-over, or deposited till must not accept
    // new POS transactions. Enforce this on the server because the desktop
    // UI/token may remain open after the cashier submits the shift.
    if (!sessionId) {
      return NextResponse.json({ error: 'An open POS till is required before posting an order.' }, { status: 409 });
    }
    if (await isNightAuditTransactionLocked(propertyId)) {
      return NextResponse.json({ error: 'Night audit is in progress. New POS transactions are temporarily paused.' }, { status: 409 });
    }
    const activePosSession = await prisma.posSession.findFirst({
      where: {
        id: sessionId,
        propertyId,
        ...(outletId ? { outletId } : {}),
        status: 'OPEN',
        controlStatus: 'OPEN',
      },
      select: { id: true, businessDate: true },
    });
    if (!activePosSession) {
      return NextResponse.json(
        { error: 'This POS till is closed or pending approval. Open an active till to continue.' },
        { status: 409 },
      );
    }

    // Fetch products with their categories to resolve productionStation
    const outletPolicy = await prisma.posOutlet.findUnique({
      where: { id: outletId },
      select: { propertyId: true, taxMode: true, serviceChargeRate: true, roomServiceFee: true },
    });
    if (!outletPolicy || outletPolicy.propertyId !== propertyId) {
      return NextResponse.json({ error: 'POS outlet is not available for this property.' }, { status: 409 });
    }

    const productIds = items
      .filter((i: any) => i.productId)
      .map((i: any) => i.productId);

    const products = productIds.length
      ? await prisma.posProduct.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            taxRate: true,
            taxTreatment: true,
            productionStation: true,
            name: true,
            modifiers: {
              where: { isActive: true },
              select: { id: true, name: true, price: true, isActive: true, stockItemId: true, quantity: true, unitOfMeasure: true, groupName: true, groupRequired: true, groupMaxSelect: true },
            },
            category: { select: { productionStation: true } },
          },
        })
      : [];

    const productMap = new Map(products.map((p: any) => [p.id, p]));
    const normalizedItems = items.map((item: any) => {
      const product = item.productId ? productMap.get(item.productId) : null;
      if (!product) return item;
      return {
        ...item,
        taxRate: Number((product as any).taxRate || 0),
        taxTreatment: String((product as any).taxTreatment || 'STANDARD'),
        modifiers: resolveSelectedModifiers(product, item.modifiers),
      };
    });

    const serverTotals = calculatePosTotals(
      normalizedItems.map((item: any) => ({
        quantity: Number(item.quantity || 0),
        unitPrice: Number(item.unitPrice || 0),
        taxRate: Number(item.taxRate || 0),
        taxTreatment: item.taxTreatment,
      })),
      String((outletPolicy as any).taxMode || 'INCLUSIVE').toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE',
      Number((outletPolicy as any).serviceChargeRate || 0),
      String(orderType || '').toUpperCase() === 'ROOM_SERVICE' ? Number((outletPolicy as any).roomServiceFee || 0) : 0,
    );

    const confirmedInitialPayments = payments.filter((payment: any) =>
      ['CONFIRMED', 'PAID'].includes(String(payment.status ?? 'CONFIRMED').toUpperCase()),
    );
    const initialPaidTotal = confirmedInitialPayments.reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0);
    const initialFullyPaid = confirmedInitialPayments.length > 0 && initialPaidTotal >= serverTotals.total - 0.01;

    // Resolve station per item
    function resolveStation(item: any): ProductionStation {
      const product = productMap.get(item.productId);
      if (product?.productionStation) return product.productionStation as ProductionStation;
      if (product?.category?.productionStation) return product.category.productionStation as ProductionStation;
      return 'KITCHEN';
    }

    const order = await prisma.$transaction(async (tx: any) => {
      // Generate human-readable order number
      const count = await tx.posOrder.count({ where: { propertyId } });
      const orderNumber = `ORD-${String(count + 1).padStart(5, '0')}`;

      const newOrder = await tx.posOrder.create({
        data: { propertyId,
          outletId,
          sessionId,
          tableId:       tableId ?? null,
          tableNumber:   tableNumber ?? null,
          orderType:     orderType,
          displayName:   displayName ?? null,
          roomId:        roomId ?? null,
          reservationId: reservationId ?? null,
          guestCount:    guestCount ?? 1,
          serverStaffId: serverStaffId ?? body.serverStaffId ?? null,
          orderNumber,
          status:        initialFullyPaid ? 'CLOSED' as PosOrderStatus : 'SUBMITTED' as PosOrderStatus,
          paymentStatus: initialFullyPaid ? 'PAID' : (initialPaidTotal > 0 ? 'PARTIALLY_PAID' : 'UNPAID'),
          closedAt:      initialFullyPaid ? new Date() : null,
          businessDate:  activePosSession.businessDate || getPropertyBusinessDate(),
          subtotal: serverTotals.subtotal,
          taxAmount: serverTotals.taxAmount,
          total: serverTotals.total,
          serviceCharge: serverTotals.serviceCharge,
          roomServiceFee: String(orderType || '').toUpperCase() === 'ROOM_SERVICE' ? Number((outletPolicy as any).roomServiceFee || 0) : 0,
          items: {
            create: normalizedItems.map((item: any, index: number) => ({
              productId:    item.productId ?? null,
              productName:  item.productName,
              quantity:     item.quantity,
              unitPrice:    item.unitPrice,
              subtotal:     serverTotals.lines[index].subtotal,
              taxRate:      serverTotals.lines[index].taxRate,
              taxAmount:    serverTotals.lines[index].taxAmount,
              total:        serverTotals.lines[index].total,
              course:       item.course ?? null,
              kitchenStatus: item.kitchenStatus ?? 'PENDING',
              modifiers: item.modifiers?.length
                ? {
                    create: item.modifiers.map((m: any) => ({
                      name:  m.name,
                      price: m.price ?? 0,
                      stockItemId: m.stockItemId ?? null,
                      quantity: m.quantity ?? 0,
                      unitOfMeasure: m.unitOfMeasure ?? null,
                    })),
                  }
                : undefined,
            })),
          },
          payments: payments.length
            ? {
                create: payments.map((p: any) => ({
                  method:   p.method,
                  amount:   p.amount,
                  currency: p.currency ?? 'NGN',
                  status:   (p.status ?? 'CONFIRMED') as any,
                  businessDate: activePosSession.businessDate || getPropertyBusinessDate(),
                })),
              }
            : undefined,
        },
        include: {
          items: { include: { modifiers: true } },
          payments: true,
        },
      });

      // Group items by station (excluding DIRECT and NONE)
      const stationGroups = new Map<ProductionStation, Array<{ id: string; item: any }>>();
      for (let i = 0; i < normalizedItems.length; i++) {
        const item = normalizedItems[i];
        const station = resolveStation(item);
        if (station === 'DIRECT' || station === 'NONE') continue;

        if (!stationGroups.has(station)) stationGroups.set(station, []);
        stationGroups.get(station)!.push({ id: newOrder.items[i].id, item });
      }

      // Create production batches (batch #1)
      const batches = [];
      for (const [station, stationItems] of stationGroups) {
        const batch = await tx.posProductionBatch.create({
          data: {
            orderId: newOrder.id,
            batchNumber: 1,
            station,
            status: 'PENDING',
            firedAt: new Date(),
            firedByStaffId: firedByStaffId ?? null,
            items: {
              create: stationItems.map(({ id: orderItemId, item }) => ({
                orderItemId,
                productName: item.productName,
                quantity: item.quantity,
                modifiers: item.modifiers ?? null,
                course: item.course ?? null,
              })),
            },
          },
          include: { items: true },
        });
        batches.push(batch);
      }

      // If a table was selected, mark it as occupied
      if (tableId) {
        await tx.posTable.update({
          where: { id: tableId },
          data:  { currentOrderId: newOrder.id },
        });
      }

      return { ...newOrder, productionBatches: batches };
    });

    return NextResponse.json({ data: order, error: null }, { status: 201 });
  } catch (err: any) {
    console.error('[POST /api/v1/pos/orders]', err);
    return NextResponse.json({ data: null, error: err.message }, { status: 500 });
  }
}

// GET /api/v1/pos/orders?sessionId=...&outletId=...&status=...
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get('sessionId');
    const outletId  = searchParams.get('outletId');
    const status    = searchParams.get('status') as PosOrderStatus | null;

    const orders = await prisma.posOrder.findMany({
      where: {
        ...(sessionId ? { sessionId } : {}),
        ...(outletId  ? { outletId }  : {}),
        ...(status    ? { status }    : {}),
      },
      include: {
        items:    { include: { modifiers: true } },
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const normalizedOrders = orders.map((order: any) => ({
      ...order,
      // The item prices are gross customer prices. VAT and F&B service
      // charge are already embedded; only room-service fee is additive.
      total: order.items.reduce((sum: number, item: any) =>
        sum + Number(item.total || (Number(item.unitPrice || 0) * Number(item.quantity || 0))), 0)
        + Number(order.roomServiceFee || 0),
    }));
    return NextResponse.json({ data: normalizedOrders, error: null });
  } catch (err: any) {
    return NextResponse.json({ data: [], error: err.message }, { status: 500 });
  }
}
