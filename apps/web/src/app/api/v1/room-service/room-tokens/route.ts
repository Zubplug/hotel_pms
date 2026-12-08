import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import { verifyOperatorToken } from '@/lib/pos/operatorAuth';
import prisma from '@hotel-pms/db';
import { signRoomQrToken } from '@/lib/room-service/qrToken';
import { successResponse, errorResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { hasCommercialModuleAccess } from '@/lib/auth/module-access';

/**
 * POST /api/v1/room-service/room-tokens
 *
 * Generates HMAC-signed QR tokens for a list of room IDs.
 * Requires staff authentication (session cookie OR operator Bearer token).
 *
 * Body: { roomIds: string[] }
 * Returns: { tokens: { roomId: string; token: string }[] }
 */
export async function POST(req: NextRequest) {
  try {
    let propertyId: string | null = null;
    let sessionUserId: string | null = null;

    // Prefer operator token (desktop POS context), fall back to web session
    const authHeader = req.headers.get('Authorization');
    const bearerToken = authHeader?.replace('Bearer ', '').trim();

    if (bearerToken) {
      const payload = await verifyOperatorToken(bearerToken);
      if (!payload) {
        return errorResponse('UNAUTHORIZED', 'Invalid or expired operator token', 401);
      }
      propertyId = payload.propertyId;
    } else {
      const session = await auth();
      if (!session?.user) {
        return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
      }
      propertyId = (session.user as any).propertyId ?? null;
      sessionUserId = session.user.id;
    }

    const body = await req.json();
    // A staff member may be working in a selected property that differs from
    // the default property on the session. Resolve that selection only after
    // checking organization-level property access. Operator-token requests
    // remain pinned to the property embedded in the operator token.
    if (!bearerToken && body?.propertyId && sessionUserId) {
      const ctx = await requireOrganizationContext(sessionUserId);
      if (!ctx.propertyIds.includes(String(body.propertyId))) {
        return errorResponse('FORBIDDEN', 'No access to the selected property', 403);
      }
      propertyId = String(body.propertyId);
    }
    if (!propertyId) {
      return errorResponse('BAD_REQUEST', 'Could not determine property from credentials', 400);
    }
    const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { organizationId: true } });
    if (!property || !(await hasCommercialModuleAccess(property.organizationId, 'MODULE_ADVANCED_FNB', propertyId))) {
      return errorResponse('PAYMENT_REQUIRED', 'Advanced F&B entitlement is required for QR Room Service.', 402);
    }
    const roomIds: string[] = Array.isArray(body?.roomIds) ? body.roomIds : [];

    if (roomIds.length === 0) {
      return errorResponse('BAD_REQUEST', 'roomIds array is required and must not be empty', 400);
    }
    if (roomIds.length > 500) {
      return errorResponse('BAD_REQUEST', 'Cannot generate more than 500 tokens per request', 400);
    }

    // Verify all requested rooms belong to this property (prevents cross-property token forgery)
    const validRooms = await prisma.room.findMany({
      where: { id: { in: roomIds }, propertyId },
      select: { id: true },
    });
    const validRoomIds = new Set(validRooms.map(r => r.id));

    const tokens = roomIds
      .filter(id => validRoomIds.has(id))
      .map(roomId => ({
        roomId,
        token: signRoomQrToken(propertyId!, roomId),
      }));

    return successResponse({ tokens });
  } catch (err: any) {
    console.error('[POST /api/v1/room-service/room-tokens]', err);
    return errorResponse('INTERNAL_ERROR', err?.message || 'Failed to generate tokens', 500);
  }
}
