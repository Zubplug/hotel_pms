import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { verifyRoomQrToken } from '@/lib/room-service/qrToken';
import { parseGuestRequestDetails, type GuestRequestMessage } from '@/lib/guest-request-sla';

type Params = { params: Promise<{ id: string }> };

const replySchema = z.object({
  token: z.string().min(1),
  text: z.string().min(1).max(500),
});

// POST /api/v1/room-service/guest-requests/[id]/reply
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const body = await req.json();
    const parsed = replySchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message || 'Message cannot be empty.',
        400,
      );
    }

    const verified = verifyRoomQrToken(parsed.data.token);
    if (!verified) {
      return errorResponse('INVALID_TOKEN', 'Invalid or tampered QR code.', 401);
    }

    const existing = await prisma.guestServiceRequest.findFirst({
      where: {
        id,
        propertyId: verified.propertyId,
        roomId: verified.roomId,
        isActive: true,
        reservation: {
          status: 'CHECKED_IN',
          deletedAt: null,
        },
      },
      include: {
        guest: { select: { firstName: true, lastName: true } },
      },
    });

    if (!existing) {
      return errorResponse('NOT_FOUND', 'Request not found for this active stay.', 404);
    }

    const rawDetails =
      existing.details && typeof existing.details === 'object' && !Array.isArray(existing.details)
        ? (existing.details as Record<string, unknown>)
        : {};
    const meta = parseGuestRequestDetails(rawDetails, existing.type);

    if (meta.messages.length >= 40) {
      return errorResponse('MESSAGE_LIMIT', 'Maximum replies reached for this ticket.', 400);
    }

    const guestName = existing.guest
      ? `${existing.guest.firstName} ${existing.guest.lastName?.[0] ? `${existing.guest.lastName[0]}.` : ''}`.trim()
      : 'Guest';

    const nextMsg: GuestRequestMessage = {
      id: randomUUID(),
      sender: 'GUEST',
      senderName: guestName,
      text: parsed.data.text.trim(),
      createdAt: new Date().toISOString(),
    };

    const nextDetails = {
      ...rawDetails,
      messages: [...meta.messages, nextMsg],
    };

    const updated = await prisma.guestServiceRequest.update({
      where: { id: existing.id },
      data: {
        details: nextDetails as unknown as Prisma.InputJsonValue,
      },
      select: { id: true, status: true, details: true },
    });

    return successResponse({
      id: updated.id,
      status: updated.status,
      messages: nextDetails.messages,
    });
  } catch (err) {
    console.error('[POST /api/v1/room-service/guest-requests/[id]/reply]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to send reply.', 500);
  }
}
