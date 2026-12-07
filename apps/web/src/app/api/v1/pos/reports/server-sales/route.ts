import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { verifyOperatorToken } from '@/lib/pos/operatorAuth';
import { resolveBusinessDateRangeFilter } from '@/lib/date-utils';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Missing or invalid authorization header' }, { status: 401 });
    }

    const token = authHeader.split(' ')[1];
    const payload = await verifyOperatorToken(token);
    
    if (!payload) {
      return NextResponse.json({ error: 'Invalid or expired operator token' }, { status: 401 });
    }

    const staffId = payload.staffId as string;
    const propertyId = payload.propertyId as string;

    const { searchParams } = new URL(req.url);
    const businessDateParam = searchParams.get('businessDate');
    const rangeParam = searchParams.get('range') || 'today';
    const sessionId = searchParams.get('sessionId');

    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { businessDate: true, timezone: true },
    });

    const businessDateRange = resolveBusinessDateRangeFilter({
      businessDate: property?.businessDate,
      timezone: property?.timezone,
      explicitDate: businessDateParam,
      range: rangeParam,
    });
    const dateFilter = businessDateRange ? { businessDate: businessDateRange } : {};

    let scopeCondition: Record<string, string> = { serverStaffId: staffId };
    if (sessionId) {
      const session = await prisma.posSession.findFirst({
        where: { id: sessionId, propertyId },
        select: { id: true },
      });
      if (!session) {
        return NextResponse.json({ error: 'Invalid POS session' }, { status: 400 });
      }
      scopeCondition = { sessionId: session.id };
    }

    const orders = await prisma.posOrder.findMany({
      where: {
        propertyId,
        ...scopeCondition,
        ...dateFilter,
      },
      include: {
        payments: true,
      }
    });

    let grossSales = 0;
    let totalDiscounts = 0;
    let netSales = 0;
    let cashSales = 0;
    let cardSales = 0;
    let roomCharges = 0;
    let complimentarySales = 0;
    let complimentaryOrders = 0;

    orders.forEach((order: any) => {
      if (order.status !== 'VOIDED') {
        const orderTotal = Number(order.total);
        const orderDiscount = Number(order.discount);

        // Complimentary/FOC is a control category, not revenue. Keep its
        // value visible for audit, but exclude it from gross/net sales and
        // tender totals (otherwise it appears as an "other sale").
        const complimentaryAmount = order.payments
          .filter((payment: any) => String(payment.method).toUpperCase() === 'COMPLIMENTARY')
          .reduce((sum: number, payment: any) => sum + Number(payment.amount), 0);
        if (complimentaryAmount > 0) complimentaryOrders += 1;
        complimentarySales += complimentaryAmount;
        const revenueTotal = Math.max(0, orderTotal - complimentaryAmount);

        grossSales += (revenueTotal + orderDiscount);
        totalDiscounts += orderDiscount;
        netSales += revenueTotal;

        order.payments.forEach((payment: any) => {
          const amount = Number(payment.amount);
          if (String(payment.method).toUpperCase() === 'COMPLIMENTARY') return;
          if (payment.method === 'CASH') cashSales += amount;
          else if (payment.method === 'CARD') cardSales += amount;
          else if (payment.method === 'ROOM_CHARGE') roomCharges += amount;
        });
      }
    });

    return NextResponse.json({ 
      data: {
        staffId,
        ordersCount: orders.length,
        complimentaryOrders,
        complimentarySales,
        grossSales,
        totalDiscounts,
        netSales,
        cashSales,
        cardSales,
        roomCharges,
        currency: 'NGN',
      } 
    });
  } catch (error) {
    console.error('Server Sales Report Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
