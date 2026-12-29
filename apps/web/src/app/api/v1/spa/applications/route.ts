import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getMobileDispatchEntitlement } from '@/lib/spa/spa-access';
import {
  extractApplicationKyc,
  serializeTherapistPhotoMeta,
} from '@hotel-pms/types';

async function isMobileOnlyProperty(organizationId: string, propertyId: string | null) {
  const ent = await getMobileDispatchEntitlement(organizationId, propertyId);
  return ent.hasMobileDispatch;
}

const ReviewSchema = z.object({
  id: z.string().uuid(),
  decision: z.enum(['APPROVE', 'REJECT']),
  assignedZoneIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).optional(),
  rejectionReason: z.string().trim().max(400).optional(),
});

export async function GET(req: NextRequest) {
  const authRes = await authorizeSpaApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;

  const statusFilter = req.nextUrl.searchParams.get('status')?.toUpperCase();
  try {
    const mobileOnly = await isMobileOnlyProperty(authRes.ctx.organizationId, authRes.ctx.propertyId);
    if (!mobileOnly) {
      return NextResponse.json({ isMobileOnly: false, applications: [] });
    }
    const applications = await prisma.spaTherapistApplication.findMany({
      where: {
        organizationId: authRes.ctx.organizationId,
        ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
        ...(statusFilter && ['PENDING', 'APPROVED', 'REJECTED'].includes(statusFilter)
          ? { status: statusFilter }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
    });
    return NextResponse.json({ isMobileOnly: true, applications });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load specialist applications');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof ReviewSchema>;
  try {
    body = ReviewSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid application review payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const mobileOnly = await isMobileOnlyProperty(authRes.ctx.organizationId, authRes.ctx.propertyId);
    if (!mobileOnly) {
      return NextResponse.json(
        { error: 'Specialist applications are only available for Mobile Spa properties.' },
        { status: 403 },
      );
    }
    const application = await prisma.spaTherapistApplication.findFirst({
      where: {
        id: body.id,
        organizationId: authRes.ctx.organizationId,
        ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
      },
    });
    if (!application) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }
    if (application.status !== 'PENDING') {
      return NextResponse.json({ error: `Application is already ${application.status}` }, { status: 409 });
    }

    if (body.decision === 'REJECT') {
      const rejected = await prisma.spaTherapistApplication.update({
        where: { id: application.id },
        data: {
          status: 'REJECTED',
          reviewedBy: authRes.ctx.userId,
          reviewedAt: new Date(),
          rejectionReason: body.rejectionReason || null,
        },
      });
      return NextResponse.json({ application: rejected });
    }

    const { cleanBio, kyc } = extractApplicationKyc(application.bio);
    const approvedPhotos = (kyc?.photos ?? []).slice(0, 5);
    const therapistBio =
      approvedPhotos.length > 0
        ? serializeTherapistPhotoMeta(cleanBio, {
            approved: approvedPhotos,
            pending: null,
            pendingSubmittedAt: null,
          })
        : cleanBio || null;

    const result = await prisma.$transaction(async (tx) => {
      const therapist = await tx.spaTherapist.create({
        data: {
          organizationId: application.organizationId,
          propertyId: application.propertyId,
          spaLocationId: application.spaLocationId,
          displayName: application.fullName,
          email: application.email,
          phone: application.phone,
          bio: therapistBio,
          consultantPhotoUrl: approvedPhotos[0] ?? null,
          specialties: application.specialties,
          compensationType: 'COMMISSION_ONLY',
          defaultCommissionPercent: body.defaultCommissionPercent ?? 50,
          acceptingWalkIns: false,
          isActive: true,
          assignedZoneIds: body.assignedZoneIds ?? application.requestedZoneIds,
          serviceCountry: application.country,
          serviceState: application.state,
          payoutSchedule: application.payoutSchedule,
        },
      });

      const approved = await tx.spaTherapistApplication.update({
        where: { id: application.id },
        data: {
          status: 'APPROVED',
          reviewedBy: authRes.ctx.userId,
          reviewedAt: new Date(),
          createdTherapistId: therapist.id,
        },
      });
      return { application: approved, therapist };
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleSpaApiError(error, 'Unable to review application');
  }
}
