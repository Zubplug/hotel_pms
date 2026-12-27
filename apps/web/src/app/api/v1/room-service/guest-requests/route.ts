import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { verifyRoomQrToken } from '@/lib/room-service/qrToken';
import {
  GUEST_QR_PRESETS,
  parseGuestRequestDetails,
  resolveGuestRequestSlaPolicy,
  type GuestRequestMessage,
} from '@/lib/guest-request-sla';

const createQrRequestSchema = z.object({
  token: z.string().min(1),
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

async function resolveActiveStay(propertyId: string, roomId: string) {
  const resRoom = await prisma.reservationRoom.findFirst({
    where: {
      roomId,
      reservation: {
        propertyId,
        status: 'CHECKED_IN',
        deletedAt: null,
      },
    },
    select: {
      reservation: {
        select: {
          id: true,
          propertyId: true,
          primaryGuestId: true,
          primaryGuest: {
            select: { firstName: true, lastName: true },
          },
        },
      },
    },
  });
  return resRoom?.reservation ?? null;
}

// GET /api/v1/room-service/guest-requests?t=<signedToken>
export async function GET(req: NextRequest) {
  try {
    const rawToken = new URL(req.url).searchParams.get('t');
    if (!rawToken) {
      return errorResponse('TOKEN_REQUIRED', 'Room QR token is required.', 401);
    }

    const verified = verifyRoomQrToken(rawToken);
    if (!verified) {
      return errorResponse('INVALID_TOKEN', 'Invalid or tampered QR code.', 401);
    }

    const stay = await resolveActiveStay(verified.propertyId, verified.roomId);
    if (!stay) {
      return successResponse({ isCheckedIn: false, requests: [] });
    }

    const rows = await prisma.guestServiceRequest.findMany({
      where: {
        propertyId: verified.propertyId,
        reservationId: stay.id,
        roomId: verified.roomId,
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
        quickPreset: meta.quickPreset ?? null,
        messages: meta.messages,
      };
    });

    return successResponse({ isCheckedIn: true, requests });
  } catch (err) {
    console.error('[GET /api/v1/room-service/guest-requests]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load guest requests.', 500);
  }
}

// POST /api/v1/room-service/guest-requests
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createQrRequestSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message || 'Invalid request details.',
        400,
      );
    }

    const verified = verifyRoomQrToken(parsed.data.token);
    if (!verified) {
      return errorResponse('INVALID_TOKEN', 'Invalid or tampered QR code.', 401);
    }

    const stay = await resolveActiveStay(verified.propertyId, verified.roomId);
    if (!stay) {
      return errorResponse(
        'NO_ACTIVE_STAY',
        'No active checked-in stay found for this room. Please contact the Front Desk.',
        403,
      );
    }

    // Light duplicate guard: prevent accidental double-tap spam within 10 seconds
    const recentDup = await prisma.guestServiceRequest.findFirst({
      where: {
        reservationId: stay.id,
        roomId: verified.roomId,
        description: parsed.data.description.trim(),
        requestedAt: { gte: new Date(Date.now() - 10_000) },
      },
      select: { id: true },
    });
    if (recentDup) {
      return errorResponse(
        'DUPLICATE_REQUEST',
        'This request was just sent a moment ago. Front Desk has it!',
        409,
      );
    }

    const preset = parsed.data.presetId
      ? GUEST_QR_PRESETS.find((p) => p.id === parsed.data.presetId)
      : undefined;

    const reqType = preset?.type ?? parsed.data.type ?? 'SPECIAL_REQUEST';
    const prop = await prisma.property.findUnique({
      where: { id: verified.propertyId },
      select: { settings: true },
    });
    const propSettings =
      prop?.settings && typeof prop.settings === 'object' && !Array.isArray(prop.settings)
        ? (prop.settings as Record<string, unknown>)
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

    const guestName = stay.primaryGuest
      ? `${stay.primaryGuest.firstName} ${stay.primaryGuest.lastName?.[0] ? `${stay.primaryGuest.lastName[0]}.` : ''}`.trim()
      : 'Guest';

    const initialMessage: GuestRequestMessage = {
      id: randomUUID(),
      sender: 'GUEST',
      senderName: guestName,
      text: parsed.data.description.trim(),
      createdAt: new Date().toISOString(),
    };

    const details = {
      source: 'ROOM_QR',
      slaMinutes,
      categoryLabel: preset?.label ?? undefined,
      quickPreset: preset?.id ?? undefined,
      isLateCheckoutRequest: preset?.isLateCheckout === true,
      messages: [initialMessage],
    };

    const created = await prisma.guestServiceRequest.create({
      data: {
        propertyId: verified.propertyId,
        reservationId: stay.id,
        guestId: stay.primaryGuestId,
        roomId: verified.roomId,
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
        details: true,
      },
    });

    return successResponse(
      {
        id: created.id,
        type: created.type,
        status: created.status,
        description: created.description,
        requestedAt: created.requestedAt,
        scheduledFor: created.scheduledFor,
        source: 'ROOM_QR',
        slaMinutes,
        categoryLabel: preset?.label ?? null,
        messages: [initialMessage],
      },
      201,
    );
  } catch (err) {
    console.error('[POST /api/v1/room-service/guest-requests]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to send request to Front Desk.', 500);
  }
}
