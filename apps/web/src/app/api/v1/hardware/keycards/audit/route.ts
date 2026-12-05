import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authenticateSyncRequest } from '@/lib/sync-auth';

/**
 * POST /api/v1/hardware/keycards/audit
 *
 * Idempotent ingest endpoint for LocalKeycardAudit records pushed by the
 * C# SyncEngine. Each record has an OperationId that acts as the idempotency key.
 *
 * The cloud stores these in a dedicated KeycardAuditLog table for forensic
 * analysis, security reporting, and compliance.
 *
 * Authentication: Bearer device token
 * Idempotency:    Idempotency-Key header (= audit.OperationId)
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Missing device token' }, { status: 401 });
    }

    const idempotencyKey = req.headers.get('Idempotency-Key');
    if (!idempotencyKey) {
      return NextResponse.json({ error: 'Idempotency-Key header required' }, { status: 400 });
    }

    const body = await req.json();
    // Desktop clients send { propertyId, audit } so the identity envelope
    // cannot be confused with the locally captured audit record.
    const audit = body?.audit && typeof body.audit === 'object' ? body.audit : body;
    const {
      id, staffId, deviceId, propertyId,
      operationType, roomId, reservationId,
      businessDate, timestamp, success,
      statusReason, cardSnr, operationId,
    } = audit;
    const resolvedPropertyId = propertyId || body?.propertyId;

    // Idempotency check — if this audit was already received, return 200 silently
    const existing = await prisma.auditLog.findFirst({
      where: { requestId: idempotencyKey },
      select: { id: true },
    });

    if (existing) {
      return NextResponse.json({ status: 'ALREADY_RECEIVED', id: existing.id });
    }

    if (!resolvedPropertyId) return NextResponse.json({ error: 'Property is required' }, { status: 400 });
    const authResult = await authenticateSyncRequest(req, resolvedPropertyId);
    if (!authResult.success) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    const property = await prisma.property.findUnique({ where: { id: resolvedPropertyId }, select: { organizationId: true } });
    if (!property) return NextResponse.json({ error: 'Property not found' }, { status: 404 });

    await prisma.auditLog.create({
      data: {
        organizationId: property.organizationId,
        propertyId: resolvedPropertyId,
        action: operationType || 'KEYCARD_AUDIT',
        resource: reservationId ? 'Reservation' : 'Property',
        resourceId: reservationId || resolvedPropertyId,
        requestId: idempotencyKey,
        newValue: { id, staffId, deviceId, roomId, reservationId, businessDate, timestamp, success, statusReason, cardSnr, operationId },
      },
    });

    return NextResponse.json(
      { status: 'ACCEPTED', operationId },
      { status: 202 }
    );
  } catch (error: any) {
    console.error('[keycards/audit] Error:', error);
    return NextResponse.json(
      { error: 'Internal Server Error', details: error.message },
      { status: 500 }
    );
  }
}
