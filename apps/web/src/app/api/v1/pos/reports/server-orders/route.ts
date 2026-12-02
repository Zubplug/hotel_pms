import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { verifyOperatorToken } from '@/lib/pos/operatorAuth';
import { requireOrganizationContext } from "@/lib/organization-access";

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
    const dateRange = searchParams.get('range') || 'today';
    const statusFilter = searchParams.get('status') || 'all';
    const sessionId = searchParams.get('sessionId');

    let dateFilter = {};
    const now = new Date();
    
    if (dateRange === 'today') {
      const today = new Date(now);
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      dateFilter = { businessDate: { gte: today, lt: tomorrow } };
    } else if (dateRange === 'yesterday') {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(0, 0, 0, 0);
      const today = new Date(yesterday);
      today.setDate(today.getDate() + 1);
      dateFilter = { businessDate: { gte: yesterday, lt: today } };
    } else if (dateRange === 'week') {
      const weekAgo = new Date(now);
      weekAgo.setDate(weekAgo.getDate() - 7);
      weekAgo.setHours(0, 0, 0, 0);
      dateFilter = { businessDate: { gte: weekAgo } };
    }

    let statusCondition = {};
    if (statusFilter !== 'all') {
      const statuses = statusFilter.toLowerCase() === 'open'
        ? ['SUBMITTED', 'IN_SERVICE']
        : statusFilter.toLowerCase() === 'paid'
          ? ['PAID', 'COMPLETED', 'CLOSED']
          : statusFilter.toLowerCase() === 'voided'
            ? ['VOIDED', 'CANCELLED']
            : [statusFilter.toUpperCase()];
      statusCondition = { status: { in: statuses } };
    }

    let scopeCondition: Record<string, string> = { serverStaffId: staffId };
    if (sessionId) {
      const session = await prisma.posSession.findFirst({
        where: { id: sessionId, propertyId },
        select: { id: true },
      });
      if (!session) {
        return NextResponse.json({ error: 'Invalid POS session' }, { status: 400 });
      }
      // Shift history belongs to the active shift, not the waiter who
      // originally entered an order. This lets a reassigned waiter see all
      // orders moved into their shift.
      scopeCondition = { sessionId: session.id };
    }

    const orders = await prisma.posOrder.findMany({
      where: {
        propertyId,
        ...scopeCondition,
        ...dateFilter,
        ...statusCondition
      },
      include: {
        payments: true,
        items: true,
        session: true,
        outlet: {
          select: { id: true, name: true }
        },
        serverStaff: {
          select: { id: true, firstName: true, lastName: true }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    const formattedOrders = orders.map((order: any) => ({
      ...order,
      // Item prices are gross and already include VAT/F&B service charge.
      // Keep room-service delivery/convenience fee as the only separate
      // amount included in the order total shown to staff.
      total: order.items.reduce((sum: number, item: any) =>
        sum + Number(item.total || (Number(item.unitPrice || 0) * Number(item.quantity || 0))), 0)
        + Number(order.roomServiceFee || 0),
      sessionOwnerName: order.session?.openedBy ?? 'Unknown',
      verificationToken: `${order.orderNumber}-${Math.random().toString(36).substring(2, 10).toUpperCase()}`
    }));

    return NextResponse.json({ data: formattedOrders });
  } catch (error) {
    console.error('Server Orders Report Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
