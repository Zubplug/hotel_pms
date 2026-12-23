import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { Prisma } from '@hotel-pms/db';

const fieldTypeSchema = z.enum(['TEXT', 'TEXTAREA', 'SELECT', 'CHECKBOX', 'DATE', 'NUMBER']);

const createFieldSchema = z.object({
  kind: z.literal('FIELD'),
  variantId: z.string().uuid().nullable().optional(),
  fieldKey: z.string().trim().min(1).max(60).regex(/^[a-zA-Z0-9_-]+$/, 'Field key can use letters, numbers, _ and -'),
  label: z.string().trim().min(1).max(160),
  fieldType: fieldTypeSchema.default('TEXT'),
  options: z.array(z.string().trim().min(1).max(120)).max(30).nullable().optional(),
  required: z.boolean().optional().default(false),
  isSafety: z.boolean().optional().default(false),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional().default(true),
});

const createConsentSchema = z.object({
  kind: z.literal('CONSENT'),
  variantId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(8000),
  version: z.string().trim().min(1).max(20).default('1.0'),
  requiresSignature: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

const createFormSchema = z.discriminatedUnion('kind', [createFieldSchema, createConsentSchema]);

const updateFieldSchema = z.object({
  kind: z.literal('FIELD'),
  id: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  fieldKey: z.string().trim().min(1).max(60).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  label: z.string().trim().min(1).max(160).optional(),
  fieldType: fieldTypeSchema.optional(),
  options: z.array(z.string().trim().min(1).max(120)).max(30).nullable().optional(),
  required: z.boolean().optional(),
  isSafety: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
});

const updateConsentSchema = z.object({
  kind: z.literal('CONSENT'),
  id: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160).optional(),
  body: z.string().trim().min(2).max(8000).optional(),
  version: z.string().trim().min(1).max(20).optional(),
  requiresSignature: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const updateFormSchema = z.discriminatedUnion('kind', [updateFieldSchema, updateConsentSchema]);

const deleteFormSchema = z.object({
  kind: z.enum(['FIELD', 'CONSENT']),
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

async function variantBelongsToService(variantId: string | null | undefined, serviceId: string) {
  if (!variantId) return true;
  const variant = await prisma.spaServiceVariant.findFirst({
    where: { id: variantId, spaServiceId: serviceId },
    select: { id: true },
  });
  return Boolean(variant);
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadAuthorizedService(id);
  if ('error' in loaded) return loaded.error;

  const [formFields, consentTemplates] = await Promise.all([
    prisma.spaServiceFormField.findMany({
      where: { spaServiceId: loaded.service.id },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.spaServiceConsentTemplate.findMany({
      where: { spaServiceId: loaded.service.id },
      orderBy: [{ createdAt: 'asc' }],
    }),
  ]);
  return NextResponse.json({ formFields, consentTemplates });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = createFormSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid form payload' }, { status: 400 });
    }
    if (!(await variantBelongsToService(parsed.data.variantId, service.id))) {
      return NextResponse.json({ error: 'Variant does not belong to this service' }, { status: 400 });
    }

    if (parsed.data.kind === 'FIELD') {
      const existingCount = await prisma.spaServiceFormField.count({ where: { spaServiceId: service.id } });
      const field = await prisma.spaServiceFormField.create({
        data: {
          organizationId: service.organizationId,
          propertyId: service.propertyId,
          spaLocationId: service.spaLocationId,
          spaServiceId: service.id,
          variantId: parsed.data.variantId ?? null,
          fieldKey: parsed.data.fieldKey,
          label: parsed.data.label,
          fieldType: parsed.data.fieldType,
          options:
            parsed.data.options === null
              ? Prisma.JsonNull
              : (parsed.data.options as Prisma.InputJsonValue | undefined),
          required: parsed.data.required,
          isSafety: parsed.data.isSafety,
          sortOrder: parsed.data.sortOrder ?? existingCount,
          isActive: parsed.data.isActive,
        },
      });
      return NextResponse.json({ field }, { status: 201 });
    }

    const template = await prisma.spaServiceConsentTemplate.create({
      data: {
        organizationId: service.organizationId,
        propertyId: service.propertyId,
        spaLocationId: service.spaLocationId,
        spaServiceId: service.id,
        variantId: parsed.data.variantId ?? null,
        title: parsed.data.title,
        body: parsed.data.body,
        version: parsed.data.version,
        requiresSignature: parsed.data.requiresSignature,
        isActive: parsed.data.isActive,
      },
    });
    return NextResponse.json({ template }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create service form item');
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = updateFormSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid form update' }, { status: 400 });
    }
    if (!(await variantBelongsToService(parsed.data.variantId, service.id))) {
      return NextResponse.json({ error: 'Variant does not belong to this service' }, { status: 400 });
    }

    if (parsed.data.kind === 'FIELD') {
      const existing = await prisma.spaServiceFormField.findFirst({
        where: { id: parsed.data.id, spaServiceId: service.id },
      });
      if (!existing) return NextResponse.json({ error: 'Form field not found' }, { status: 404 });
      const field = await prisma.spaServiceFormField.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.variantId !== undefined ? { variantId: parsed.data.variantId } : {}),
          ...(parsed.data.fieldKey !== undefined ? { fieldKey: parsed.data.fieldKey } : {}),
          ...(parsed.data.label !== undefined ? { label: parsed.data.label } : {}),
          ...(parsed.data.fieldType !== undefined ? { fieldType: parsed.data.fieldType } : {}),
          ...(parsed.data.options !== undefined
            ? {
                options:
                  parsed.data.options === null
                    ? Prisma.JsonNull
                    : (parsed.data.options as Prisma.InputJsonValue | undefined),
              }
            : {}),
          ...(parsed.data.required !== undefined ? { required: parsed.data.required } : {}),
          ...(parsed.data.isSafety !== undefined ? { isSafety: parsed.data.isSafety } : {}),
          ...(parsed.data.sortOrder !== undefined ? { sortOrder: parsed.data.sortOrder } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        } as any,
      });
      return NextResponse.json({ field });
    }

    const existing = await prisma.spaServiceConsentTemplate.findFirst({
      where: { id: parsed.data.id, spaServiceId: service.id },
    });
    if (!existing) return NextResponse.json({ error: 'Consent template not found' }, { status: 404 });
    const template = await prisma.spaServiceConsentTemplate.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.variantId !== undefined ? { variantId: parsed.data.variantId } : {}),
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.body !== undefined ? { body: parsed.data.body } : {}),
        ...(parsed.data.version !== undefined ? { version: parsed.data.version } : {}),
        ...(parsed.data.requiresSignature !== undefined ? { requiresSignature: parsed.data.requiresSignature } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });
    return NextResponse.json({ template });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update service form item');
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedService(id);
    if ('error' in loaded) return loaded.error;
    const { service } = loaded;

    const parsed = deleteFormSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'id and kind are required' }, { status: 400 });
    }
    if (parsed.data.kind === 'FIELD') {
      const existing = await prisma.spaServiceFormField.findFirst({
        where: { id: parsed.data.id, spaServiceId: service.id },
      });
      if (!existing) return NextResponse.json({ error: 'Form field not found' }, { status: 404 });
      await prisma.spaServiceFormField.delete({ where: { id: existing.id } });
      return NextResponse.json({ success: true });
    }
    const existing = await prisma.spaServiceConsentTemplate.findFirst({
      where: { id: parsed.data.id, spaServiceId: service.id },
    });
    if (!existing) return NextResponse.json({ error: 'Consent template not found' }, { status: 404 });
    await prisma.spaServiceConsentTemplate.delete({ where: { id: existing.id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to delete service form item');
  }
}
