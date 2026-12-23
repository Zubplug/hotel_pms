import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const createAddonSchema = z.object({
  addonId: z.string().uuid().optional(),
  variantId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  code: z.string().trim().min(1).max(40).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  price: z.number().min(0).optional(),
  durationMinutes: z.number().int().min(0).max(480).optional().default(0),
  bufferMinutes: z.number().int().min(0).max(120).optional().default(0),
  attributes: z.record(z.any()).nullable().optional(),
  isDefault: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).optional().default(0),
});

const updateAddonSchema = z.object({
  addonId: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  price: z.number().min(0).optional(),
  durationMinutes: z.number().int().min(0).max(480).optional(),
  bufferMinutes: z.number().int().min(0).max(120).optional(),
  attributes: z.record(z.any()).nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const unlinkSchema = z.object({
  linkId: z.string().uuid(),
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

  const links = await prisma.spaServiceAddonLink.findMany({
    where: { spaServiceId: loaded.service.id },
    include: { addon: true, variant: { select: { id: true, name: true, code: true } } },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return NextResponse.json({ links });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = createAddonSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid add-on payload' }, { status: 400 });
    }
    const data = parsed.data;

    if (data.variantId) {
      const variant = await prisma.spaServiceVariant.findFirst({
        where: { id: data.variantId, spaServiceId: service.id },
        select: { id: true },
      });
      if (!variant) {
        return NextResponse.json({ error: 'Variant does not belong to this service' }, { status: 400 });
      }
    }

    let addonId = data.addonId ?? null;
    if (addonId) {
      const existing = await prisma.spaServiceAddon.findFirst({
        where: { id: addonId, spaLocationId: service.spaLocationId },
        select: { id: true },
      });
      if (!existing) return NextResponse.json({ error: 'Add-on not found in this Spa location' }, { status: 404 });
    } else {
      if (!data.name || data.price === undefined) {
        return NextResponse.json({ error: 'Add-on name and price are required' }, { status: 400 });
      }
      if (!data.code) {
        return NextResponse.json({ error: 'Add-on code is required' }, { status: 400 });
      }
      const code = normalizeCode(data.code);
      const duplicate = await prisma.spaServiceAddon.findFirst({
        where: { spaLocationId: service.spaLocationId, code },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json({ error: `Add-on code ${code} already exists in this location` }, { status: 409 });
      }
      const addon = await prisma.spaServiceAddon.create({
        data: {
          organizationId: service.organizationId,
          propertyId: service.propertyId,
          spaLocationId: service.spaLocationId,
          name: data.name,
          code,
          description: data.description ?? null,
          price: data.price,
          durationMinutes: data.durationMinutes,
          bufferMinutes: data.bufferMinutes,
          attributes: data.attributes ?? undefined,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
      addonId = addon.id;
    }

    const existingLink = await prisma.spaServiceAddonLink.findFirst({
      where: {
        spaServiceId: service.id,
        addonId,
        variantId: data.variantId ?? null,
      },
    });
    if (existingLink) {
      return NextResponse.json({ link: existingLink, idempotent: true });
    }

    const link = await prisma.spaServiceAddonLink.create({
      data: {
        spaServiceId: service.id,
        addonId,
        variantId: data.variantId ?? null,
        isDefault: data.isDefault,
        sortOrder: data.sortOrder,
      },
      include: { addon: true },
    });
    return NextResponse.json({ link }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create or link add-on');
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = updateAddonSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid add-on update' }, { status: 400 });
    }

    const addon = await prisma.spaServiceAddon.findFirst({
      where: { id: parsed.data.addonId, spaLocationId: service.spaLocationId },
    });
    if (!addon) return NextResponse.json({ error: 'Add-on not found in this Spa location' }, { status: 404 });

    const updated = await prisma.spaServiceAddon.update({
      where: { id: addon.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        ...(parsed.data.price !== undefined ? { price: parsed.data.price } : {}),
        ...(parsed.data.durationMinutes !== undefined ? { durationMinutes: parsed.data.durationMinutes } : {}),
        ...(parsed.data.bufferMinutes !== undefined ? { bufferMinutes: parsed.data.bufferMinutes } : {}),
        ...(parsed.data.attributes !== undefined ? { attributes: parsed.data.attributes ?? undefined } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        ...(parsed.data.sortOrder !== undefined ? { sortOrder: parsed.data.sortOrder } : {}),
      },
    });
    return NextResponse.json({ addon: updated });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update add-on');
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = unlinkSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'linkId is required' }, { status: 400 });
    }

    const link = await prisma.spaServiceAddonLink.findFirst({
      where: { id: parsed.data.linkId, spaServiceId: service.id },
    });
    if (!link) return NextResponse.json({ error: 'Add-on link not found' }, { status: 404 });

    await prisma.spaServiceAddonLink.delete({ where: { id: link.id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to unlink add-on');
  }
}
