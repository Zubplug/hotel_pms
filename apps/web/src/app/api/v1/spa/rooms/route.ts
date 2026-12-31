import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { requirePlanLimit } from '@/lib/auth/entitlement';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { spaRoomTypeSchema } from '@hotel-pms/types';

const createRoomSchema = z.object({
  kind: z.literal('ROOM').optional().default('ROOM'),
  spaLocationId: z.string().uuid(),
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(1).max(32),
  roomType: spaRoomTypeSchema.default('SINGLE'),
  capacity: z.number().int().min(1).max(20).default(1),
  turnaroundMinutes: z.number().int().min(0).max(120).default(15),
  notes: z.string().trim().max(300).nullable().optional(),
});

const createEquipmentSchema = z.object({
  kind: z.literal('EQUIPMENT'),
  spaLocationId: z.string().uuid(),
  name: z.string().trim().min(2).max(100),
  serialCode: z.string().trim().max(60).nullable().optional(),
  quantity: z.number().int().min(1).max(500).default(1),
  extraFee: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(300).nullable().optional(),
});

const updateRoomOrEquipmentSchema = z.object({
  kind: z.enum(['ROOM', 'EQUIPMENT']).default('ROOM'),
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(100).optional(),
  status: z.enum(['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE', 'IN_USE', 'RETIRED']).optional(),
  roomType: spaRoomTypeSchema.optional(),
  capacity: z.number().int().min(1).max(20).optional(),
  turnaroundMinutes: z.number().int().min(0).max(120).optional(),
  quantity: z.number().int().min(1).max(500).optional(),
  extraFee: z.coerce.number().min(0).optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const locationId = request.nextUrl.searchParams.get('spaLocationId');
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;

  const whereScope = {
    organizationId: ctx.organizationId,
    ...(ctx.propertyId ? { propertyId: ctx.propertyId } : {}),
    ...(locationId ? { spaLocationId: locationId } : {}),
  };

  const [rooms, equipment, resources] = await Promise.all([
    prisma.spaRoom.findMany({ where: whereScope, orderBy: [{ code: 'asc' }, { name: 'asc' }] }),
    prisma.spaEquipment.findMany({ where: whereScope, orderBy: [{ name: 'asc' }] }),
    prisma.spaResource.findMany({
      where: { ...whereScope, legacyRoomId: { not: null } },
      select: { id: true, name: true, code: true, kind: true, status: true, legacyRoomId: true, isActive: true },
    }),
  ]);
  const resourceByRoomId = new Map(resources.map((res) => [res.legacyRoomId as string, res]));

  return NextResponse.json({
    rooms: rooms.map((room) => ({ ...room, resource: resourceByRoomId.get(room.id) ?? null })),
    equipment,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (body?.kind === 'EQUIPMENT') {
      const parsed = createEquipmentSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid equipment payload' }, { status: 400 });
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

      const equipment = await prisma.spaEquipment.create({
        data: {
          organizationId: location.organizationId,
          propertyId: location.propertyId,
          spaLocationId: location.id,
          name: parsed.data.name,
          serialCode: parsed.data.serialCode || null,
          quantity: parsed.data.quantity,
          extraFee: parsed.data.extraFee,
          notes: parsed.data.notes || null,
        },
      });
      return NextResponse.json({ equipment }, { status: 201 });
    }

    const parsed = createRoomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid room payload' }, { status: 400 });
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

    const activeRooms = await prisma.spaRoom.count({
      where: { organizationId: location.organizationId, isActive: true },
    });
    await requirePlanLimit(location.organizationId, 'maxTreatmentRooms', activeRooms);

    const room = await prisma.spaRoom.create({
      data: {
        organizationId: location.organizationId,
        propertyId: location.propertyId,
        spaLocationId: location.id,
        name: parsed.data.name,
        code: parsed.data.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '-'),
        roomType: parsed.data.roomType,
        capacity: parsed.data.capacity,
        turnaroundMinutes: parsed.data.turnaroundMinutes,
        notes: parsed.data.notes || null,
      },
    });
    return NextResponse.json({ room }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create Spa room or equipment');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = updateRoomOrEquipmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid update payload' }, { status: 400 });
    }

    if (parsed.data.kind === 'EQUIPMENT') {
      const existing = await prisma.spaEquipment.findUnique({ where: { id: parsed.data.id } });
      if (!existing) return NextResponse.json({ error: 'Equipment not found' }, { status: 404 });

      const authResult = await authorizeSpaApi({
        propertyId: existing.propertyId,
        permission: { resource: 'spa.rooms', action: 'manage' },
      });
      if ('error' in authResult) return authResult.error;
      if (existing.organizationId !== authResult.ctx.organizationId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const equipment = await prisma.spaEquipment.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
          ...(parsed.data.quantity !== undefined ? { quantity: parsed.data.quantity } : {}),
          ...(parsed.data.extraFee !== undefined ? { extraFee: parsed.data.extraFee } : {}),
          ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        },
      });
      return NextResponse.json({ equipment });
    }

    const existing = await prisma.spaRoom.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return NextResponse.json({ error: 'Treatment room not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.rooms', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const room = await prisma.spaRoom.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.roomType !== undefined ? { roomType: parsed.data.roomType } : {}),
        ...(parsed.data.capacity !== undefined ? { capacity: parsed.data.capacity } : {}),
        ...(parsed.data.turnaroundMinutes !== undefined ? { turnaroundMinutes: parsed.data.turnaroundMinutes } : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });
    const linkedResource = await prisma.spaResource.findFirst({
      where: { legacyRoomId: existing.id, organizationId: existing.organizationId },
      select: { id: true },
    });
    if (linkedResource) {
      await prisma.spaResource.update({
        where: { id: linkedResource.id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
          ...(parsed.data.capacity !== undefined ? { capacity: parsed.data.capacity } : {}),
          ...(parsed.data.turnaroundMinutes !== undefined ? { turnaroundMinutes: parsed.data.turnaroundMinutes } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        },
      });
    }
    return NextResponse.json({ room });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa room or equipment');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const kind = body?.kind === 'EQUIPMENT' ? 'EQUIPMENT' : 'ROOM';
    if (!id) return NextResponse.json({ error: 'ID is required' }, { status: 400 });

    if (kind === 'EQUIPMENT') {
      const existing = await prisma.spaEquipment.findUnique({ where: { id } });
      if (!existing) return NextResponse.json({ error: 'Equipment not found' }, { status: 404 });

      const authResult = await authorizeSpaApi({
        propertyId: existing.propertyId,
        permission: { resource: 'spa.rooms', action: 'manage' },
      });
      if ('error' in authResult) return authResult.error;
      if (existing.organizationId !== authResult.ctx.organizationId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const usedCount = await prisma.spaAppointmentItem.count({
        where: { equipmentId: existing.id },
      });
      if (usedCount > 0) {
        await prisma.spaEquipment.update({
          where: { id: existing.id },
          data: { isActive: false, status: 'RETIRED' },
        });
        return NextResponse.json({
          deleted: false,
          deactivated: true,
          id: existing.id,
          message: `${existing.name} has ${usedCount} past booking(s), so it was safely deactivated instead of deleted.`,
        });
      }

      await prisma.spaEquipment.delete({ where: { id: existing.id } });
      return NextResponse.json({
        deleted: true,
        deactivated: false,
        id: existing.id,
        message: `${existing.name} deleted.`,
      });
    }

    const existing = await prisma.spaRoom.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: 'Treatment room not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.rooms', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [itemCount, sessionCount] = await Promise.all([
      prisma.spaAppointmentItem.count({ where: { roomId: existing.id } }),
      prisma.spaTreatmentSession.count({ where: { roomId: existing.id } }),
    ]);

    if (itemCount > 0 || sessionCount > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.spaRoom.update({
          where: { id: existing.id },
          data: { isActive: false, status: 'MAINTENANCE' },
        });
        await tx.spaResource.updateMany({
          where: { legacyRoomId: existing.id, organizationId: existing.organizationId },
          data: { isActive: false, status: 'MAINTENANCE' },
        });
      });
      return NextResponse.json({
        deleted: false,
        deactivated: true,
        id: existing.id,
        message: `${existing.name} has past booking history, so it was safely deactivated instead of deleted.`,
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.spaResource.deleteMany({
        where: { legacyRoomId: existing.id, organizationId: existing.organizationId },
      });
      await tx.spaRoom.delete({ where: { id: existing.id } });
    });

    return NextResponse.json({
      deleted: true,
      deactivated: false,
      id: existing.id,
      message: `${existing.name} deleted.`,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to delete Spa room or equipment');
  }
}
