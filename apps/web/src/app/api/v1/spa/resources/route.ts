import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { requirePlanLimit } from '@/lib/auth/entitlement';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  SPA_RESOURCE_KIND_LEGACY_ROOM_TYPE,
  spaResourceKindSchema,
  spaResourceStatusSchema,
} from '@hotel-pms/types';

const createResourceSchema = z.object({
  spaLocationId: z.string().uuid(),
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(1).max(32),
  kind: spaResourceKindSchema.default('TREATMENT_ROOM'),
  capacity: z.number().int().min(1).max(20).default(1),
  turnaroundMinutes: z.number().int().min(0).max(120).default(15),
  status: spaResourceStatusSchema.default('AVAILABLE'),
  notes: z.string().trim().max(300).nullable().optional(),
  legacyRoomId: z.string().uuid().nullable().optional(),
});

const updateResourceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(100).optional(),
  code: z.string().trim().min(1).max(32).optional(),
  kind: spaResourceKindSchema.optional(),
  capacity: z.number().int().min(1).max(20).optional(),
  turnaroundMinutes: z.number().int().min(0).max(120).optional(),
  status: spaResourceStatusSchema.optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const locationId = request.nextUrl.searchParams.get('spaLocationId');
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const kind = request.nextUrl.searchParams.get('kind');
  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;

  const resources = await prisma.spaResource.findMany({
    where: {
      organizationId: ctx.organizationId,
      ...(ctx.propertyId ? { propertyId: ctx.propertyId } : {}),
      ...(locationId ? { spaLocationId: locationId } : {}),
      ...(kind ? { kind } : {}),
    },
    orderBy: [{ kind: 'asc' }, { code: 'asc' }, { name: 'asc' }],
  });
  return NextResponse.json({ resources });
}

export async function POST(request: NextRequest) {
  try {
    const parsed = createResourceSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid resource payload' }, { status: 400 });
    }

    const location = await prisma.spaLocation.findUnique({ where: { id: parsed.data.spaLocationId } });
    if (!location) return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: location.propertyId,
      permission: { resource: 'spa.rooms', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (location.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const normalizedCode = parsed.data.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
    const duplicate = await prisma.spaResource.findFirst({
      where: { spaLocationId: location.id, code: normalizedCode },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json({ error: `Resource code ${normalizedCode} already exists in this location` }, { status: 409 });
    }

    let legacyRoomId = parsed.data.legacyRoomId ?? null;
    if (legacyRoomId) {
      const room = await prisma.spaRoom.findFirst({
        where: { id: legacyRoomId, spaLocationId: location.id },
        select: { id: true },
      });
      if (!room) {
        return NextResponse.json({ error: 'Linked room does not belong to this Spa location' }, { status: 400 });
      }
    }

    const resource = await prisma.$transaction(async (tx) => {
      if (!legacyRoomId) {
        const mappedRoomType = SPA_RESOURCE_KIND_LEGACY_ROOM_TYPE[parsed.data.kind];
        if (mappedRoomType) {
          const activeRooms = await tx.spaRoom.count({
            where: { organizationId: location.organizationId, isActive: true },
          });
          await requirePlanLimit(location.organizationId, 'maxTreatmentRooms', activeRooms);

          const roomCode = normalizedCode;
          const duplicateRoom = await tx.spaRoom.findFirst({
            where: { spaLocationId: location.id, code: roomCode },
            select: { id: true },
          });
          if (duplicateRoom) {
            throw new Error(`Room code ${roomCode} already exists in this location`);
          }
          const room = await tx.spaRoom.create({
            data: {
              organizationId: location.organizationId,
              propertyId: location.propertyId,
              spaLocationId: location.id,
              name: parsed.data.name,
              code: roomCode,
              roomType: mappedRoomType,
              capacity: parsed.data.capacity,
              turnaroundMinutes: parsed.data.turnaroundMinutes,
              status: parsed.data.status,
              notes: parsed.data.notes || null,
            },
            select: { id: true },
          });
          legacyRoomId = room.id;
        }
      }

      return tx.spaResource.create({
        data: {
          organizationId: location.organizationId,
          propertyId: location.propertyId,
          spaLocationId: location.id,
          legacyRoomId,
          name: parsed.data.name,
          code: normalizedCode,
          kind: parsed.data.kind,
          capacity: parsed.data.capacity,
          turnaroundMinutes: parsed.data.turnaroundMinutes,
          status: parsed.data.status,
          notes: parsed.data.notes || null,
        },
      });
    });

    return NextResponse.json({ resource }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create Spa resource');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const parsed = updateResourceSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid resource update' }, { status: 400 });
    }

    const existing = await prisma.spaResource.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return NextResponse.json({ error: 'Spa resource not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.rooms', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const nextCode = parsed.data.code !== undefined
      ? parsed.data.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '-')
      : undefined;
    if (nextCode && nextCode !== existing.code) {
      const duplicate = await prisma.spaResource.findFirst({
        where: { spaLocationId: existing.spaLocationId, code: nextCode, id: { not: existing.id } },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json({ error: `Resource code ${nextCode} already exists in this location` }, { status: 409 });
      }
    }

    const resource = await prisma.spaResource.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(nextCode !== undefined ? { code: nextCode } : {}),
        ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
        ...(parsed.data.capacity !== undefined ? { capacity: parsed.data.capacity } : {}),
        ...(parsed.data.turnaroundMinutes !== undefined ? { turnaroundMinutes: parsed.data.turnaroundMinutes } : {}),
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });

    if (existing.legacyRoomId) {
      await prisma.spaRoom.updateMany({
        where: { id: existing.legacyRoomId },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.capacity !== undefined ? { capacity: parsed.data.capacity } : {}),
          ...(parsed.data.turnaroundMinutes !== undefined ? { turnaroundMinutes: parsed.data.turnaroundMinutes } : {}),
          ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        },
      });
    }

    return NextResponse.json({ resource });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa resource');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) return NextResponse.json({ error: 'Resource ID is required' }, { status: 400 });

    const existing = await prisma.spaResource.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: 'Station / resource not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.rooms', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [bookingCount, itemCount] = await Promise.all([
      prisma.spaResourceBooking.count({ where: { resourceId: existing.id } }),
      prisma.spaAppointmentItem.count({ where: { resourceId: existing.id } }),
    ]);

    if (bookingCount > 0 || itemCount > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.spaResource.update({
          where: { id: existing.id },
          data: { isActive: false, status: 'MAINTENANCE' },
        });
        if (existing.legacyRoomId) {
          await tx.spaRoom.updateMany({
            where: { id: existing.legacyRoomId },
            data: { isActive: false, status: 'MAINTENANCE' },
          });
        }
      });
      return NextResponse.json({
        deleted: false,
        deactivated: true,
        id: existing.id,
        message: `${existing.name} has past booking history, so it was safely deactivated instead of deleted.`,
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.spaResource.delete({ where: { id: existing.id } });
      if (existing.legacyRoomId) {
        const roomUsed = await tx.spaAppointmentItem.count({ where: { roomId: existing.legacyRoomId } });
        if (roomUsed === 0) {
          await tx.spaRoom.deleteMany({ where: { id: existing.legacyRoomId } });
        }
      }
    });

    return NextResponse.json({
      deleted: true,
      deactivated: false,
      id: existing.id,
      message: `${existing.name} deleted.`,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to delete Spa resource');
  }
}
