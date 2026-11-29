import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { requireOrganizationContext } from "@/lib/organization-access";

// POST /api/v1/pos/orders/[orderId]/split
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    const { itemIds, userId } = await req.json() as { itemIds: string[]; userId: string };

    if (!itemIds?.length) {
      return NextResponse.json({ error: 'itemIds must be a non-empty array' }, { status: 400 });
    }

    // Load order + items separately (PosCheck not an include key on PosOrder in older schema)
    const order = await prisma.posOrder.findUnique({ where: { id: orderId } });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    if (await isNightAuditTransactionLocked(order.propertyId, order.businessDate)) {
      return NextResponse.json({ error: 'POS order changes are temporarily paused while Night Audit is posting', code: 'NIGHT_AUDIT_IN_PROGRESS' }, { status: 409 });
    }

    const matchingItems = await prisma.posOrderItem.findMany({
      where: { id: { in: itemIds }, orderId },
    });

    if (!matchingItems.length) {
      return NextResponse.json({ error: 'No matching items found on this order' }, { status: 400 });
    }

    if (matchingItems.length !== itemIds.length) {
      return NextResponse.json({ error: 'One or more selected items do not belong to this order' }, { status: 400 });
    }

    const activePayments = await prisma.posPayment.findMany({
      where: { orderId, amount: { gt: 0 }, status: { notIn: ['REFUNDED', 'CANCELLED', 'VOIDED'] } },
      select: { status: true },
    });
    if (activePayments.some(payment => ['PENDING', 'PENDING_APPROVAL', 'PENDING_NIGHT_AUDIT'].includes(payment.status))) {
      return NextResponse.json({ error: 'The order has a payment awaiting confirmation. Resolve it before changing bills.' }, { status: 409 });
    }

    const selectedCheckIds = matchingItems.map(item => item.checkId).filter(Boolean) as string[];
    if (selectedCheckIds.length < matchingItems.length && activePayments.some(payment => ['CONFIRMED', 'PAID', 'COMPLETED'].includes(payment.status))) {
      return NextResponse.json({ error: 'Items without check ownership cannot be moved after payment has started.' }, { status: 409 });
    }
    if (selectedCheckIds.length) {
      const paidCheck = await prisma.posCheck.findFirst({ where: { id: { in: selectedCheckIds }, status: 'PAID' }, select: { id: true } });
      if (paidCheck) return NextResponse.json({ error: 'Paid-check items cannot be moved to another bill.' }, { status: 409 });
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const existingChecks = await tx.posCheck.count({ where: { orderId } });
      const checkNumber = `${order.orderNumber}-CHK${existingChecks + 1}`;
      const checkTotal  = matchingItems.reduce((sum: number, item: any) => sum + Number(item.total), 0);

      const newCheck = await tx.posCheck.create({
        data: {
          orderId,
          checkNumber,
          total:  checkTotal,
          status: 'OPEN',
          businessDate: order.businessDate,
          operationId: `op_chk_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        },
      });

      // Link items to this check
      await tx.posOrderItem.updateMany({
        where: { id: { in: itemIds }, orderId },
        data:  { checkId: newCheck.id },
      });

      return newCheck;
    });

    return NextResponse.json({ data: result, error: null }, { status: 201 });
  } catch (err: any) {
    console.error('[POST /api/v1/pos/orders/[orderId]/split]', err);
    return NextResponse.json({ data: null, error: err.message }, { status: 500 });
  }
}

// GET /api/v1/pos/orders/[orderId]/split — all checks on this order
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;

    const checks = await prisma.posCheck.findMany({
      where:   { orderId },
      include: { items: { include: { modifiers: true } } },
      orderBy: { createdAt: 'asc' },
    });

    return NextResponse.json({ data: checks, error: null });
  } catch (err: any) {
    return NextResponse.json({ data: [], error: err.message }, { status: 500 });
  }
}

// DELETE /api/v1/pos/orders/[orderId]/split — recombine all open unpaid checks
// Settled or in-flight payments are intentionally immutable.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    const { userId } = await req.json().catch(() => ({})) as { userId?: string };
    const order = await prisma.posOrder.findUnique({ where: { id: orderId }, select: { id: true, propertyId: true } });
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    if (await isNightAuditTransactionLocked(order.propertyId, (await prisma.posOrder.findUnique({ where: { id: orderId }, select: { businessDate: true } }))!.businessDate)) {
      return NextResponse.json({ error: 'POS order changes are temporarily paused while Night Audit is posting', code: 'NIGHT_AUDIT_IN_PROGRESS' }, { status: 409 });
    }

    const [checks, payments] = await Promise.all([
      prisma.posCheck.findMany({ where: { orderId }, select: { id: true, status: true } }),
      prisma.posPayment.findMany({ where: { orderId, amount: { gt: 0 }, status: { notIn: ['REFUNDED', 'CANCELLED', 'VOIDED'] } }, select: { status: true } }),
    ]);
    if (payments.some(payment => ['PENDING', 'PENDING_APPROVAL', 'PENDING_NIGHT_AUDIT', 'PENDING_GATEWAY'].includes(payment.status))) {
      return NextResponse.json({ error: 'A payment is awaiting confirmation. Resolve it before recombining bills.' }, { status: 409 });
    }
    if (checks.some(check => check.status === 'PAID') || payments.some(payment => ['CONFIRMED', 'PAID', 'COMPLETED', 'SETTLED'].includes(payment.status))) {
      return NextResponse.json({ error: 'Paid bills cannot be recombined. Use payment correction or refund controls.' }, { status: 409 });
    }

    const openChecks = checks.filter(check => check.status === 'OPEN');
    if (openChecks.length === 0) return NextResponse.json({ data: { orderId, mergedChecks: 0 }, error: null });

    const result = await prisma.$transaction(async (tx: any) => {
      await tx.posOrderItem.updateMany({ where: { orderId }, data: { checkId: null } });
      await tx.posCheck.updateMany({ where: { id: { in: openChecks.map(check => check.id) }, status: 'OPEN' }, data: { status: 'MERGED' } });
      return { orderId, mergedChecks: openChecks.length, requestedBy: userId || null };
    });
    return NextResponse.json({ data: result, error: null });
  } catch (err: any) {
    console.error('[DELETE /api/v1/pos/orders/[orderId]/split]', err);
    return NextResponse.json({ data: null, error: err.message }, { status: 500 });
  }
}
