import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { verifyGuestPortalToken } from '@/lib/guest-portal-token';
import {
  GUEST_QR_PRESETS,
  parseGuestRequestDetails,
  resolveGuestRequestSlaPolicy,
  type GuestRequestMessage,
} from '@/lib/guest-request-sla';

const createPortalRequestSchema = z.object({
  presetId: z.string().max(40).optional(),
  type: z
    .enum([
      'WAKE_UP_CALL',
      'EXTRA_BED',
      'AIRPORT_TRANSFER',
      'LAUNDRY',
      'ROOM_SERVICE',
      'SPECIAL_REQUEST',
      'OTHER',
    ])
    .optional(),
  description: z.string().min(1).max(600),
  scheduledFor: z.string().optional().nullable(),
});

function readToken(req: NextRequest): string {
  const header = req.headers.get('x-guest-portal-token');
  if (header) return header;
  return new URL(req.url).searchParams.get('pt') || '';
}

// GET /api/v1/guest-portal/requests
export async function GET(req: NextRequest) {
  try {
    const rawToken = readToken(req);
    const session = verifyGuestPortalToken(rawToken);
    if (!session) {
      return errorResponse('UNAUTHORIZED', 'Your guest session expired. Please sign in again.', 401);
    }

    const rows = await prisma.guestServiceRequest.findMany({
      where: {
        propertyId: session.propertyId,
        reservationId: session.reservationId,
        guestId: session.guestId,
        isActive: true,
      },
      orderBy: { requestedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        type: true,
        status: true,
        description: true,
        requestedAt: true,
        scheduledFor: true,
        completedAt: true,
        details: true,
      },
    });

    const requests = rows.map((r) => {
      const meta = parseGuestRequestDetails(r.details, r.type);
      return {
        id: r.id,
        type: r.type,
        status: r.status,
        description: r.description,
        requestedAt: r.requestedAt,
        scheduledFor: r.scheduledFor,
        completedAt: r.completedAt,
        source: meta.source,
        slaMinutes: meta.slaMinutes,
        categoryLabel: meta.categoryLabel ?? null,
        messages: meta.messages,
      };
    });

    return successResponse({ requests });
  } catch (err) {
    console.error('[GET /api/v1/guest-portal/requests]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load your requests.', 500);
  }
}

// POST /api/v1/guest-portal/requests
export async function POST(req: NextRequest) {
  try {
    const rawToken = readToken(req);
    const session = verifyGuestPortalToken(rawToken);
    if (!session) {
      return errorResponse('UNAUTHORIZED', 'Your guest session expired. Please sign in again.', 401);
    }

    const body = await req.json();
    const parsed = createPortalRequestSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message || 'Invalid request details.',
        400,
      );
    }

    const reservation = await prisma.reservation.findFirst({
      where: {
        id: session.reservationId,
        propertyId: session.propertyId,
        primaryGuestId: session.guestId,
        deletedAt: null,
        status: { in: ['CONFIRMED', 'CHECKED_IN'] },
      },
      select: {
        id: true,
        property: { select: { settings: true } },
        primaryGuest: { select: { firstName: true, lastName: true } },
        reservationRooms: {
          where: { status: 'ACTIVE' },
          take: 1,
          select: { roomId: true },
        },
      },
    });

    if (!reservation) {
      return errorResponse('NOT_FOUND', 'Active booking not found.', 404);
    }

    // Light duplicate guard (10s window)
    const dup = await prisma.guestServiceRequest.findFirst({
      where: {
        reservationId: reservation.id,
        description: parsed.data.description.trim(),
        requestedAt: { gte: new Date(Date.now() - 10_000) },
      },
      select: { id: true },
    });
    if (dup) {
      return errorResponse('DUPLICATE_REQUEST', 'This request was just sent a moment ago.', 409);
    }

    const preset = parsed.data.presetId
      ? GUEST_QR_PRESETS.find((p) => p.id === parsed.data.presetId)
      : undefined;
    const reqType = preset?.type ?? parsed.data.type ?? 'SPECIAL_REQUEST';

    const propSettings =
      reservation.property.settings &&
      typeof reservation.property.settings === 'object' &&
      !Array.isArray(reservation.property.settings)
        ? (reservation.property.settings as Record<string, unknown>)
        : null;
    const slaPolicy = resolveGuestRequestSlaPolicy(propSettings);
    const hasCustomSla = Boolean(
      propSettings?.guestRequestSla &&
      typeof propSettings.guestRequestSla === 'object' &&
      !Array.isArray(propSettings.guestRequestSla) &&
      (propSettings.guestRequestSla as Record<string, unknown>)[reqType] !== undefined,
    );
    const slaMinutes = hasCustomSla
      ? slaPolicy[reqType]
      : (preset?.slaMinutes ?? slaPolicy[reqType] ?? 15);

    let scheduledDate: Date | null = null;
    if (parsed.data.scheduledFor) {
      scheduledDate = new Date(parsed.data.scheduledFor);
      if (Number.isNaN(scheduledDate.getTime())) {
        return errorResponse('VALIDATION_ERROR', 'Invalid scheduled time.', 400);
      }
    }

    const guestName = reservation.primaryGuest
      ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName?.[0] ? `${reservation.primaryGuest.lastName[0]}.` : ''}`.trim()
      : 'Guest';

    const initialMessage: GuestRequestMessage = {
      id: randomUUID(),
      sender: 'GUEST',
      senderName: guestName,
      text: parsed.data.description.trim(),
      createdAt: new Date().toISOString(),
    };

    const details = {
      source: 'PORTAL',
      slaMinutes,
      categoryLabel: preset?.label ?? undefined,
      quickPreset: preset?.id ?? undefined,
      isLateCheckoutRequest: preset?.isLateCheckout === true,
      messages: [initialMessage],
    };

    const created = await prisma.guestServiceRequest.create({
      data: {
        propertyId: session.propertyId,
        reservationId: session.reservationId,
        guestId: session.guestId,
        roomId: reservation.reservationRooms[0]?.roomId ?? null,
        type: reqType,
        status: 'PENDING',
        description: parsed.data.description.trim(),
        scheduledFor: scheduledDate,
        details: details as unknown as Prisma.InputJsonValue,
        isActive: true,
      },
      select: {
        id: true,
        type: true,
        status: true,
        description: true,
        requestedAt: true,
        scheduledFor: true,
      },
    });

    return successResponse(
      {
        ...created,
        source: 'PORTAL',
        slaMinutes,
        categoryLabel: preset?.label ?? null,
        messages: [initialMessage],
      },
      201,
    );
  } catch (err) {
    console.error('[POST /api/v1/guest-portal/requests]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to send request to Front Desk.', 500);
  }
}
