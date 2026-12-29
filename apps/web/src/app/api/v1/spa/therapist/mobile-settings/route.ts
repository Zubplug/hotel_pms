import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { extractSpaDeliveryZones } from '@hotel-pms/types';

const UpdateMobileSettingsSchema = z.object({
  assignedZoneIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  serviceCountry: z.string().trim().min(2).max(80).nullable().optional(),
  serviceState: z.string().trim().min(2).max(80).nullable().optional(),
  payoutSchedule: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).optional(),
});

export async function GET(req: NextRequest) {
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.profile', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account' }, { status: 403 });
  }

  try {
    const therapist = await prisma.spaTherapist.findFirst({
      where: {
        id: authRes.ctx.therapistId,
        organizationId: authRes.ctx.organizationId,
      },
      select: {
        id: true,
        displayName: true,
        assignedZoneIds: true,
        serviceCountry: true,
        serviceState: true,
        payoutSchedule: true,
        bankCode: true,
        bankName: true,
        bankAccountNumber: true,
        bankAccountName: true,
        bankVerifiedAt: true,
        spaLocation: {
          select: { deliveryFeeConfig: true },
        },
      },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found' }, { status: 404 });
    }
    const availableZones = extractSpaDeliveryZones(therapist.spaLocation?.deliveryFeeConfig).filter(
      (z) => z.isActive !== false,
    );
    return NextResponse.json({
      assignedZoneIds: therapist.assignedZoneIds,
      serviceCountry: therapist.serviceCountry,
      serviceState: therapist.serviceState,
      payoutSchedule: therapist.payoutSchedule,
      bank: {
        bankCode: therapist.bankCode,
        bankName: therapist.bankName,
        bankAccountNumber: therapist.bankAccountNumber
          ? `****${therapist.bankAccountNumber.slice(-4)}`
          : null,
        bankAccountName: therapist.bankAccountName,
        verified: Boolean(therapist.bankVerifiedAt),
        verifiedAt: therapist.bankVerifiedAt,
      },
      availableZones,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load mobile settings');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof UpdateMobileSettingsSchema>;
  try {
    body = UpdateMobileSettingsSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid mobile settings' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.profile', action: 'update' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account' }, { status: 403 });
  }

  try {
    const therapist = await prisma.spaTherapist.findFirst({
      where: {
        id: authRes.ctx.therapistId,
        organizationId: authRes.ctx.organizationId,
      },
      select: {
        id: true,
        spaLocation: { select: { deliveryFeeConfig: true } },
      },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found' }, { status: 404 });
    }

    let sanitizedZones = body.assignedZoneIds;
    if (sanitizedZones !== undefined) {
      const validIds = new Set(
        extractSpaDeliveryZones(therapist.spaLocation?.deliveryFeeConfig)
          .filter((z) => z.isActive !== false)
          .map((z) => z.id),
      );
      if (validIds.size > 0) {
        sanitizedZones = Array.from(new Set(sanitizedZones.filter((id) => validIds.has(id))));
      } else {
        sanitizedZones = Array.from(new Set(sanitizedZones));
      }
    }

    const updated = await prisma.spaTherapist.update({
      where: { id: therapist.id },
      data: {
        ...(sanitizedZones !== undefined ? { assignedZoneIds: sanitizedZones } : {}),
        ...(body.serviceCountry !== undefined ? { serviceCountry: body.serviceCountry } : {}),
        ...(body.serviceState !== undefined ? { serviceState: body.serviceState } : {}),
        ...(body.payoutSchedule !== undefined ? { payoutSchedule: body.payoutSchedule } : {}),
      },
      select: {
        id: true,
        assignedZoneIds: true,
        serviceCountry: true,
        serviceState: true,
        payoutSchedule: true,
      },
    });

    return NextResponse.json({ settings: updated });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update mobile settings');
  }
}
