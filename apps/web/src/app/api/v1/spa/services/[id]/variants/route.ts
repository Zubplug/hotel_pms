import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const createVariantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(40),
  description: z.string().trim().max(500).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480).default(60),
  bufferMinutes: z.number().int().min(0).max(120).default(15),
  price: z.number().min(0),
  taxRate: z.number().min(0).max(100).nullable().optional(),
  attributes: z.record(z.any()).nullable().optional(),
  patchTestRequiredHours: z.number().int().min(0).max(720).nullable().optional(),
  isDefault: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).optional().default(0),
});

const updateVariantSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  code: z.string().trim().min(1).max(40).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  bufferMinutes: z.number().int().min(0).max(120).optional(),
  price: z.number().min(0).optional(),
  taxRate: z.number().min(0).max(100).nullable().optional(),
  attributes: z.record(z.any()).nullable().optional(),
  patchTestRequiredHours: z.number().int().min(0).max(720).nullable().optional(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
}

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

  const variants = await prisma.spaServiceVariant.findMany({
    where: { spaServiceId: loaded.service.id },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
  return NextResponse.json({ variants });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = createVariantSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid variant payload' }, { status: 400 });
    }
    const code = normalizeCode(parsed.data.code);

    const duplicate = await prisma.spaServiceVariant.findFirst({
      where: { spaServiceId: service.id, code },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json({ error: `Variant code ${code} already exists for this service` }, { status: 409 });
    }

    const variant = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.spaServiceVariant.count({ where: { spaServiceId: service.id } });
      const shouldBeDefault = parsed.data.isDefault || existingCount === 0;
      if (shouldBeDefault) {
        await tx.spaServiceVariant.updateMany({
          where: { spaServiceId: service.id, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.spaServiceVariant.create({
        data: {
          organizationId: service.organizationId,
          propertyId: service.propertyId,
          spaLocationId: service.spaLocationId,
          spaServiceId: service.id,
          name: parsed.data.name,
          code,
          description: parsed.data.description ?? null,
          durationMinutes: parsed.data.durationMinutes,
          bufferMinutes: parsed.data.bufferMinutes,
          price: parsed.data.price,
          taxRate: parsed.data.taxRate ?? null,
          attributes: parsed.data.attributes ?? undefined,
          patchTestRequiredHours: parsed.data.patchTestRequiredHours ?? null,
          isDefault: shouldBeDefault,
          isActive: parsed.data.isActive,
          sortOrder: parsed.data.sortOrder,
        },
      });
    });

    return NextResponse.json({ variant }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create service variant');
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = updateVariantSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid variant update' }, { status: 400 });
    }

    const existing = await prisma.spaServiceVariant.findFirst({
      where: { id: parsed.data.id, spaServiceId: service.id },
    });
    if (!existing) return NextResponse.json({ error: 'Service variant not found' }, { status: 404 });

    const nextCode = parsed.data.code !== undefined ? normalizeCode(parsed.data.code) : undefined;
    if (nextCode && nextCode !== existing.code) {
      const duplicate = await prisma.spaServiceVariant.findFirst({
        where: { spaServiceId: service.id, code: nextCode, id: { not: existing.id } },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json({ error: `Variant code ${nextCode} already exists for this service` }, { status: 409 });
      }
    }

    const variant = await prisma.$transaction(async (tx) => {
      if (parsed.data.isDefault === true) {
        await tx.spaServiceVariant.updateMany({
          where: { spaServiceId: service.id, isDefault: true, id: { not: existing.id } },
          data: { isDefault: false },
        });
      }
      return tx.spaServiceVariant.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(nextCode !== undefined ? { code: nextCode } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
          ...(parsed.data.durationMinutes !== undefined ? { durationMinutes: parsed.data.durationMinutes } : {}),
          ...(parsed.data.bufferMinutes !== undefined ? { bufferMinutes: parsed.data.bufferMinutes } : {}),
          ...(parsed.data.price !== undefined ? { price: parsed.data.price } : {}),
          ...(parsed.data.taxRate !== undefined ? { taxRate: parsed.data.taxRate } : {}),
          ...(parsed.data.attributes !== undefined ? { attributes: parsed.data.attributes ?? undefined } : {}),
          ...(parsed.data.patchTestRequiredHours !== undefined ? { patchTestRequiredHours: parsed.data.patchTestRequiredHours } : {}),
          ...(parsed.data.isDefault !== undefined ? { isDefault: parsed.data.isDefault } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          ...(parsed.data.sortOrder !== undefined ? { sortOrder: parsed.data.sortOrder } : {}),
        },
      });
    });

    return NextResponse.json({ variant });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update service variant');
  }
}
