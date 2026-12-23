import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { spaResourceKindSchema } from '@hotel-pms/types';

const createStepSchema = z.object({
  variantId: z.string().uuid().nullable().optional(),
  sequence: z.number().int().min(1).max(50).optional(),
  name: z.string().trim().min(1).max(80),
  durationMinutes: z.number().int().min(1).max(480),
  requiresTherapist: z.boolean().optional().default(true),
  holdsTherapist: z.boolean().optional().default(true),
  holdsResource: z.boolean().optional().default(true),
  resourceKind: spaResourceKindSchema.nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

const updateStepSchema = z.object({
  id: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  sequence: z.number().int().min(1).max(50).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  durationMinutes: z.number().int().min(1).max(480).optional(),
  requiresTherapist: z.boolean().optional(),
  holdsTherapist: z.boolean().optional(),
  holdsResource: z.boolean().optional(),
  resourceKind: spaResourceKindSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});

const deleteStepSchema = z.object({
  id: z.string().uuid(),
});

async function loadAuthorizedService(id: string) {
  const service = await prisma.spaService.findUnique({ where: { id } });
  if (!service) return { error: NextResponse.json({ error: 'Spa service not found' }, { status: 404 }) } as const;
  const authResult = await authorizeSpaApi({
    propertyId: service.propertyId,
    permission: { resource: 'spa.services', action: 'manage' },
  });
  if ('error' in authResult) return { error: authResult.error } as const;
  if (service.organizationId !== authResult.ctx.organizationId) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) } as const;
  }
  return { service } as const;
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadAuthorizedService(id);
  if ('error' in loaded) return loaded.error;

  const steps = await prisma.spaServiceStep.findMany({
    where: { spaServiceId: loaded.service.id },
    orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }],
  });
  return NextResponse.json({ steps });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = createStepSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid step payload' }, { status: 400 });
    }
    if (parsed.data.variantId) {
      const variant = await prisma.spaServiceVariant.findFirst({
        where: { id: parsed.data.variantId, spaServiceId: service.id },
        select: { id: true },
      });
      if (!variant) return NextResponse.json({ error: 'Variant does not belong to this service' }, { status: 400 });
    }

    const existingCount = await prisma.spaServiceStep.count({ where: { spaServiceId: service.id } });
    const step = await prisma.spaServiceStep.create({
      data: {
        organizationId: service.organizationId,
        propertyId: service.propertyId,
        spaLocationId: service.spaLocationId,
        spaServiceId: service.id,
        variantId: parsed.data.variantId ?? null,
        sequence: parsed.data.sequence ?? existingCount + 1,
        name: parsed.data.name,
        durationMinutes: parsed.data.durationMinutes,
        requiresTherapist: parsed.data.requiresTherapist,
        holdsTherapist: parsed.data.holdsTherapist,
        holdsResource: parsed.data.holdsResource,
        resourceKind: parsed.data.resourceKind ?? null,
        isActive: parsed.data.isActive,
      },
    });
    return NextResponse.json({ step }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create service step');
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = updateStepSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid step update' }, { status: 400 });
    }
    const existing = await prisma.spaServiceStep.findFirst({
      where: { id: parsed.data.id, spaServiceId: service.id },
    });
    if (!existing) return NextResponse.json({ error: 'Service step not found' }, { status: 404 });

    if (parsed.data.variantId) {
      const variant = await prisma.spaServiceVariant.findFirst({
        where: { id: parsed.data.variantId, spaServiceId: service.id },
        select: { id: true },
      });
      if (!variant) return NextResponse.json({ error: 'Variant does not belong to this service' }, { status: 400 });
    }

    const step = await prisma.spaServiceStep.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.variantId !== undefined ? { variantId: parsed.data.variantId } : {}),
        ...(parsed.data.sequence !== undefined ? { sequence: parsed.data.sequence } : {}),
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.durationMinutes !== undefined ? { durationMinutes: parsed.data.durationMinutes } : {}),
        ...(parsed.data.requiresTherapist !== undefined ? { requiresTherapist: parsed.data.requiresTherapist } : {}),
        ...(parsed.data.holdsTherapist !== undefined ? { holdsTherapist: parsed.data.holdsTherapist } : {}),
        ...(parsed.data.holdsResource !== undefined ? { holdsResource: parsed.data.holdsResource } : {}),
        ...(parsed.data.resourceKind !== undefined ? { resourceKind: parsed.data.resourceKind } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });
    return NextResponse.json({ step });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update service step');
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = deleteStepSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }
    const existing = await prisma.spaServiceStep.findFirst({
      where: { id: parsed.data.id, spaServiceId: service.id },
    });
    if (!existing) return NextResponse.json({ error: 'Service step not found' }, { status: 404 });

    await prisma.spaServiceStep.delete({ where: { id: existing.id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to delete service step');
  }
}
