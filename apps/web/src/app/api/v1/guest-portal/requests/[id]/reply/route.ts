import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { verifyGuestPortalToken } from '@/lib/guest-portal-token';
import { parseGuestRequestDetails, type GuestRequestMessage } from '@/lib/guest-request-sla';

type Params = { params: Promise<{ id: string }> };

const replySchema = z.object({
  text: z.string().min(1).max(500),
});

// POST /api/v1/guest-portal/requests/[id]/reply
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const rawToken = req.headers.get('x-guest-portal-token') || '';
    const session = verifyGuestPortalToken(rawToken);
    if (!session) {
      return errorResponse('UNAUTHORIZED', 'Your guest session expired. Please sign in again.', 401);
    }

    const { id } = await params;
    const body = await req.json();
    const parsed = replySchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Reply cannot be empty.', 400);
    }

    const existing = await prisma.guestServiceRequest.findFirst({
      where: {
        id,
        propertyId: session.propertyId,
        reservationId: session.reservationId,
        guestId: session.guestId,
        isActive: true,
      },
      include: {
        guest: { select: { firstName: true, lastName: true } },
      },
    });
    if (!existing) {
      return errorResponse('NOT_FOUND', 'Request not found.', 404);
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

    await prisma.guestServiceRequest.update({
      where: { id: existing.id },
      data: { details: nextDetails as unknown as Prisma.InputJsonValue },
    });

    return successResponse({ id: existing.id, messages: nextDetails.messages });
  } catch (err) {
    console.error('[POST /api/v1/guest-portal/requests/[id]/reply]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to send reply.', 500);
  }
}
