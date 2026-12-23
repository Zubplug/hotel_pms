import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  checkSpaPatchTestWarning,
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  validateSpaIntakeAndConsents,
} from '@hotel-pms/types';

const intakeSchema = z.object({
  appointmentItemId: z.string().uuid().nullable().optional(),
  fieldKey: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(160),
  value: z.string().max(2000).nullable().optional(),
});

const consentSchema = z.object({
  appointmentItemId: z.string().uuid().nullable().optional(),
  templateId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  body: z.string().max(8000),
  version: z.string().trim().min(1).max(20).default('1.0'),
  signedName: z.string().max(160).nullable().optional(),
});

const saveIntakeSchema = z.object({
  intakes: z.array(intakeSchema).max(100).optional(),
  consents: z.array(consentSchema).max(40).optional(),
  patchTestDate: z.string().trim().max(40).nullable().optional(),
  enforce: z.boolean().optional().default(true),
});

async function loadAuthorizedAppointment(id: string) {
  const appointment = await prisma.spaAppointment.findUnique({
    where: { id },
    include: {
      intakes: { orderBy: { createdAt: 'asc' } },
      consents: { orderBy: { createdAt: 'asc' } },
      items: {
        include: {
          service: { include: { formFields: true, consentTemplates: true } },
          variant: { include: { formFields: true, consentTemplates: true } },
        },
      },
    },
  });
  if (!appointment) {
    return { error: NextResponse.json({ error: 'Spa appointment not found' }, { status: 404 }) } as const;
  }
  const authResult = await authorizeSpaApi({
    propertyId: appointment.propertyId,
    permission: { resource: 'spa.appointments', action: 'manage' },
  });
  if ('error' in authResult) return { error: authResult.error } as const;
  if (appointment.organizationId !== authResult.ctx.organizationId) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) } as const;
  }
  return { appointment, userId: authResult.userId ?? null } as const;
}

type LoadedAppointment = NonNullable<Awaited<ReturnType<typeof loadAuthorizedAppointment>>['appointment']>;

function collectExpected(appointment: LoadedAppointment) {
  const fields = appointment.items.flatMap((item) => {
    const variantId = item.variantId ?? null;
    const pool = variantId && item.variant?.formFields?.length
      ? item.variant.formFields
      : item.service?.formFields ?? [];
    return selectSpaFormFieldsForVariant(pool as any, variantId);
  });
  const templates = appointment.items.flatMap((item) => {
    const variantId = item.variantId ?? null;
    const pool = variantId && item.variant?.consentTemplates?.length
      ? item.variant.consentTemplates
      : item.service?.consentTemplates ?? [];
    return selectSpaConsentTemplatesForVariant(pool as any, variantId);
  });
  return { fields, templates };
}

function buildWarnings(appointment: LoadedAppointment, intakes: Array<{ fieldKey: string; value?: string | null }>) {
  const patchTestDate = intakes.find((row) => row.fieldKey === 'patch_test_date')?.value ?? null;
  const warnings: Array<{ itemId: string; serviceName: string; status: string; message: string }> = [];
  for (const item of appointment.items) {
    const hours = item.variant?.patchTestRequiredHours ?? item.service?.patchTestRequiredHours ?? null;
    const result = checkSpaPatchTestWarning({ patchTestRequiredHours: hours, patchTestDate });
    if (result.message) {
      warnings.push({
        itemId: item.id,
        serviceName: item.serviceNameSnapshot || item.service?.name || 'Treatment',
        status: result.status,
        message: result.message,
      });
    }
  }
  return warnings;
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedAppointment(id);
    if ('error' in loaded) return loaded.error;
    const { appointment } = loaded;
    return NextResponse.json({
      appointmentId: appointment.id,
      status: appointment.status,
      intakes: appointment.intakes,
      consents: appointment.consents,
      warnings: buildWarnings(appointment, appointment.intakes),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load appointment intake');
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const loaded = await loadAuthorizedAppointment(id);
    if ('error' in loaded) return loaded.error;
    const { appointment, userId } = loaded;

    const parsed = saveIntakeSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid intake payload' }, { status: 400 });
    }

    const intakes = [...(parsed.data.intakes ?? [])];
    if (parsed.data.patchTestDate !== undefined) {
      const patchDate = (parsed.data.patchTestDate || '').trim();
      const other = intakes.filter((row) => row.fieldKey !== 'patch_test_date');
      if (patchDate) {
        other.push({ fieldKey: 'patch_test_date', label: 'Patch test date', value: patchDate, appointmentItemId: null });
      }
      intakes.length = 0;
      intakes.push(...other);
    }
    const consents = parsed.data.consents ?? [];

    if (parsed.data.enforce) {
      const { fields, templates } = collectExpected(appointment);
      const errors = validateSpaIntakeAndConsents({
        fields,
        consentTemplates: templates,
        intakes: intakes.map((row) => ({ fieldKey: row.fieldKey, value: row.value ?? '' })),
        consents: consents.map((row) => ({ templateId: row.templateId ?? null, title: row.title, signedName: row.signedName ?? null })),
      });
      if (errors.length > 0) {
        return NextResponse.json({ error: errors[0], errors }, { status: 400 });
      }
    }

    const now = new Date();
    const saved = await prisma.$transaction(async (tx) => {
      await tx.spaAppointmentIntake.deleteMany({ where: { appointmentId: appointment.id } });
      await tx.spaAppointmentConsent.deleteMany({ where: { appointmentId: appointment.id } });
      if (intakes.length > 0) {
        await tx.spaAppointmentIntake.createMany({
          data: intakes.map((row) => ({
            organizationId: appointment.organizationId,
            propertyId: appointment.propertyId,
            appointmentId: appointment.id,
            appointmentItemId: row.appointmentItemId ?? null,
            fieldKey: row.fieldKey,
            labelSnapshot: row.label,
            value: row.value ?? null,
            capturedAt: now,
            capturedBy: userId,
          })),
        });
      }
      if (consents.length > 0) {
        await tx.spaAppointmentConsent.createMany({
          data: consents.map((row) => ({
            organizationId: appointment.organizationId,
            propertyId: appointment.propertyId,
            appointmentId: appointment.id,
            appointmentItemId: row.appointmentItemId ?? null,
            templateId: row.templateId ?? null,
            titleSnapshot: row.title,
            bodySnapshot: row.body,
            version: row.version,
            signedName: row.signedName?.trim() || null,
            signedAt: row.signedName?.trim() ? now : null,
            capturedBy: userId,
          })),
        });
      }
      const [savedIntakes, savedConsents] = await Promise.all([
        tx.spaAppointmentIntake.findMany({ where: { appointmentId: appointment.id }, orderBy: { createdAt: 'asc' } }),
        tx.spaAppointmentConsent.findMany({ where: { appointmentId: appointment.id }, orderBy: { createdAt: 'asc' } }),
      ]);
      return { savedIntakes, savedConsents };
    });

    return NextResponse.json({
      intakes: saved.savedIntakes,
      consents: saved.savedConsents,
      warnings: buildWarnings(appointment, saved.savedIntakes),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to save appointment intake');
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return POST(request, context);
}
