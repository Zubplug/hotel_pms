import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { requireOrganizationContext } from "@/lib/organization-access";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;

    const order = await prisma.posOrder.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { modifiers: true } },
        checks: {
          include: { items: { include: { modifiers: true } } },
          orderBy: { createdAt: 'asc' }
        },
        payments: true,
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const itemTotal = order.items.reduce((sum: number, item: any) =>
      sum + Number(item.total || (Number(item.unitPrice || 0) * Number(item.quantity || 0))), 0);
    return NextResponse.json({
      data: {
        ...order,
        // VAT and F&B service charge are embedded in item prices. The
        // room-service fee is the only separate amount added to the total.
        total: itemTotal + Number((order as any).roomServiceFee || 0) - Number((order as any).discount || 0),
      },
      error: null,
    });
  } catch (err: any) {
    return NextResponse.json({ data: null, error: err.message }, { status: 500 });
  }
}
