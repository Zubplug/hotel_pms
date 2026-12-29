import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { getMobileDispatchEntitlement } from '@/lib/spa/spa-access';
import { extractTherapistDispatchZones } from '@hotel-pms/types';
import {
  isTherapistAutoPayoutEligible,
  resolveTherapistPayoutMethod,
} from '@/lib/spa/mobile-payout-service';

const UpdateMobileSettingsSchema = z.object({
  assignedZoneIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  serviceCountry: z.string().trim().min(2).max(80).nullable().optional(),
  serviceState: z.string().trim().min(2).max(80).nullable().optional(),
  payoutSchedule: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).optional(),
  // Optional non-bank payout method update (Bank Transfer uses /bank-account verification)
  manualPayoutMethod: z
    .object({
      method: z.enum(['MOBILE_MONEY', 'CRYPTO', 'CASH', 'OTHER']),
      providerOrNetwork: z.string().trim().min(1).max(80).optional().nullable(),
      destination: z.string().trim().min(1).max(160).optional().nullable(),
      accountLabel: z.string().trim().min(1).max(120).optional().nullable(),
    })
    .optional(),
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
    const ent = await getMobileDispatchEntitlement(authRes.ctx.organizationId, authRes.ctx.propertyId);
    if (!ent.hasMobileDispatch) {
      return NextResponse.json({ isMobileOnly: false });
    }
    const availableZones = extractTherapistDispatchZones(therapist.spaLocation?.deliveryFeeConfig).filter(
      (z) => z.isActive !== false,
    );
    const payoutMethod = resolveTherapistPayoutMethod(therapist.bankCode);
    const autoPayoutEligible = isTherapistAutoPayoutEligible(therapist);
    const maskedDestination = therapist.bankAccountNumber
      ? payoutMethod === 'BANK_TRANSFER'
        ? `****${therapist.bankAccountNumber.slice(-4)}`
        : therapist.bankAccountNumber
      : null;

    return NextResponse.json({
      isMobileOnly: true,
      assignedZoneIds: therapist.assignedZoneIds,
      serviceCountry: therapist.serviceCountry,
      serviceState: therapist.serviceState,
      payoutSchedule: therapist.payoutSchedule,
      payoutMethod,
      autoPayoutEligible,
      bank: {
        bankCode: therapist.bankCode,
        bankName: therapist.bankName,
        bankAccountNumber: maskedDestination,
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
        propertyId: true,
        displayName: true,
        spaLocation: { select: { deliveryFeeConfig: true } },
      },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found' }, { status: 404 });
    }
    const ent = await getMobileDispatchEntitlement(authRes.ctx.organizationId, therapist.propertyId);
    if (!ent.hasMobileDispatch) {
      return NextResponse.json(
        { error: 'Mobile zones and payout settings require the Mobile Spa plan or Mobile Dispatch Add-on.' },
        { status: 403 },
      );
    }

    let sanitizedZones = body.assignedZoneIds;
    if (sanitizedZones !== undefined) {
      const validIds = new Set(
        extractTherapistDispatchZones(therapist.spaLocation?.deliveryFeeConfig)
          .filter((z) => z.isActive !== false)
          .map((z) => z.id),
      );
      if (validIds.size > 0) {
        sanitizedZones = Array.from(new Set(sanitizedZones.filter((id) => validIds.has(id))));
      } else {
        sanitizedZones = Array.from(new Set(sanitizedZones));
      }
    }

    const manualUpdate = body.manualPayoutMethod
      ? {
          bankCode: body.manualPayoutMethod.method,
          bankName:
            body.manualPayoutMethod.providerOrNetwork?.trim() ||
            body.manualPayoutMethod.method.replace(/_/g, ' '),
          bankAccountNumber:
            body.manualPayoutMethod.method === 'CASH'
              ? 'CASH'
              : body.manualPayoutMethod.destination?.trim() || 'MANUAL',
          bankAccountName:
            body.manualPayoutMethod.accountLabel?.trim() || therapist.displayName,
          // Non-bank methods are NEVER eligible for Flutterwave automatic transfers.
          bankVerifiedAt: null,
        }
      : {};

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.spaTherapist.update({
        where: { id: therapist.id },
        data: {
          ...(sanitizedZones !== undefined ? { assignedZoneIds: sanitizedZones } : {}),
          ...(body.serviceCountry !== undefined ? { serviceCountry: body.serviceCountry } : {}),
          ...(body.serviceState !== undefined ? { serviceState: body.serviceState } : {}),
          ...(body.payoutSchedule !== undefined ? { payoutSchedule: body.payoutSchedule } : {}),
          ...manualUpdate,
        },
        select: {
          id: true,
          assignedZoneIds: true,
          serviceCountry: true,
          serviceState: true,
          payoutSchedule: true,
          bankCode: true,
          bankName: true,
          bankAccountNumber: true,
          bankAccountName: true,
          bankVerifiedAt: true,
        },
      });

      if (body.manualPayoutMethod) {
        await tx.auditLog.create({
          data: {
            organizationId: authRes.ctx.organizationId,
            propertyId: therapist.propertyId,
            userId: authRes.ctx.userId,
            requestId: `spa_pm_${therapist.id}_${Date.now()}`,
            action: 'SPA_THERAPIST_PAYOUT_METHOD_UPDATED',
            resource: 'SpaTherapist',
            resourceId: therapist.id,
            newValue: {
              method: body.manualPayoutMethod.method,
              providerOrNetwork: body.manualPayoutMethod.providerOrNetwork || null,
            },
          },
        });
      }
      return row;
    });

    const payoutMethod = resolveTherapistPayoutMethod(updated.bankCode);
    return NextResponse.json({
      settings: updated,
      payoutMethod,
      autoPayoutEligible: isTherapistAutoPayoutEligible(updated),
      bank: {
        bankCode: updated.bankCode,
        bankName: updated.bankName,
        bankAccountNumber: updated.bankAccountNumber,
        bankAccountName: updated.bankAccountName,
        verified: Boolean(updated.bankVerifiedAt),
        verifiedAt: updated.bankVerifiedAt,
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update mobile settings');
  }
}
