import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  encodeFulfillmentStatus,
  type SpaFulfillmentStatus,
} from '@/lib/spa/order-fulfillment';
import {
  extractOrderContactFromNotes,
  sendSpaFulfillmentNotifications,
} from '@/lib/email/spa-order-fulfillment-email';

const ALLOWED_STATUSES: SpaFulfillmentStatus[] = [
  'PENDING',
  'PREPARING',
  'READY_FOR_PICKUP',
  'DISPATCHED',
  'PICKED_UP',
  'DELIVERED',
];

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
    const rawStatus = typeof body?.fulfillmentStatus === 'string' ? body.fulfillmentStatus.trim().toUpperCase() : '';
    const note = typeof body?.note === 'string' ? body.note.trim() : '';

    if (!orderId || !ALLOWED_STATUSES.includes(rawStatus as SpaFulfillmentStatus)) {
      return NextResponse.json(
        { error: 'Valid orderId and fulfillmentStatus are required.' },
        { status: 400 },
      );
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

    const existing = await prisma.posOrder.findFirst({
      where: { id: orderId, propertyId: ctx.propertyId },
      select: {
        id: true,
        orderNumber: true,
        notes: true,
        displayName: true,
        property: { select: { name: true, phone: true } },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const nextNotes = encodeFulfillmentStatus(
      existing.notes,
      rawStatus as SpaFulfillmentStatus,
      note || null,
    );

    const updated = await prisma.posOrder.update({
      where: { id: existing.id },
      data: { notes: nextNotes },
      select: { id: true, orderNumber: true, notes: true },
    });

    await prisma.auditLog.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        userId: userId || undefined,
        action: 'SPA_ORDER_FULFILLMENT_UPDATED',
        resource: 'POS_ORDER',
        resourceId: updated.id,
        requestId: crypto.randomUUID(),
        newValue: { fulfillmentStatus: rawStatus, note: note || null },
      },
    });

    // Notify customer by email/SMS (best-effort — never blocks status update)
    const contact = extractOrderContactFromNotes(existing.notes);
    let email = contact.email;
    let phone = contact.phone;
    if ((!email || !phone) && existing.displayName) {
      const matchedGuest = await prisma.guest.findFirst({
        where: {
          propertyId: ctx.propertyId,
          deletedAt: null,
          OR: [
            { email: { equals: email || '__none__', mode: 'insensitive' } },
          ],
        },
        select: { email: true, phone: true },
      });
      if (!email) email = matchedGuest?.email ?? null;
      if (!phone) phone = matchedGuest?.phone ?? null;
    }

    const notification = await sendSpaFulfillmentNotifications({
      email,
      phone,
      customerName: existing.displayName,
      orderNumber: updated.orderNumber,
      propertyName: existing.property?.name || 'Spa & Wellness',
      propertyPhone: existing.property?.phone,
      status: rawStatus,
      deliveryAddress: contact.deliveryAddress,
      note: note || null,
    });

    return NextResponse.json({
      success: true,
      order: {
        ...updated,
        fulfillmentStatus: rawStatus,
      },
      notification,
    });
  } catch (error) {
    return handleSpaApiError(error);
  }
}
