import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  extractTherapistPhotoMeta,
  serializeTherapistPhotoMeta,
} from '@hotel-pms/types';

const ReviewPhotoSchema = z.object({
  therapistId: z.string().uuid(),
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().trim().max(300).optional(),
});

/**
 * GET /api/v1/spa/mobile-dispatch/photo-approvals
 * Lists all therapists in the property who have pending profile photo updates awaiting admin approval.
 */
export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeSpaApi({ propertyId });
  if ('error' in authRes) return authRes.error;

  try {
    const therapists = await prisma.spaTherapist.findMany({
      where: {
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        isActive: true,
      },
      select: {
        id: true,
        displayName: true,
        email: true,
        bio: true,
        consultantPhotoUrl: true,
      },
      orderBy: { displayName: 'asc' },
    });

    const pendingRequests = therapists
      .map((t) => {
        const { meta } = extractTherapistPhotoMeta(t.bio, t.consultantPhotoUrl);
        if (!meta.pending || meta.pending.length === 0) return null;
        return {
          therapistId: t.id,
          displayName: t.displayName,
          email: t.email,
          approvedPhotos: meta.approved,
          pendingPhotos: meta.pending,
          pendingSubmittedAt: meta.pendingSubmittedAt,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return NextResponse.json({ requests: pendingRequests });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load pending photo approvals');
  }
}

/**
 * POST /api/v1/spa/mobile-dispatch/photo-approvals
 * Admin approves or rejects a therapist's submitted profile photo update.
 */
export async function POST(request: NextRequest) {
  const authRes = await authorizeSpaApi();
  if ('error' in authRes) return authRes.error;

  let body: z.infer<typeof ReviewPhotoSchema>;
  try {
    body = ReviewPhotoSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: 'Invalid photo approval payload.' }, { status: 400 });
  }

  try {
    const therapist = await prisma.spaTherapist.findFirst({
      where: {
        id: body.therapistId,
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
      },
      select: { id: true, displayName: true, bio: true, consultantPhotoUrl: true },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist not found.' }, { status: 404 });
    }

    const { cleanBio, meta } = extractTherapistPhotoMeta(
      therapist.bio,
      therapist.consultantPhotoUrl,
    );
    if (!meta.pending || meta.pending.length === 0) {
      return NextResponse.json(
        { error: 'No pending photo update found for this therapist.' },
        { status: 409 },
      );
    }

    if (body.decision === 'APPROVE') {
      const nextApproved = meta.pending.slice(0, 5);
      const nextBio = serializeTherapistPhotoMeta(cleanBio, {
        approved: nextApproved,
        pending: null,
        pendingSubmittedAt: null,
        pendingRejectedReason: null,
      });
      await prisma.$transaction(async (tx) => {
        await tx.spaTherapist.update({
          where: { id: therapist.id },
          data: {
            bio: nextBio,
            consultantPhotoUrl: nextApproved[0] ?? therapist.consultantPhotoUrl,
          },
        });
        await tx.auditLog.create({
          data: {
            requestId: crypto.randomUUID(),
            organizationId: authRes.ctx.organizationId,
            userId: authRes.ctx.userId,
            action: 'SPA_THERAPIST_PHOTOS_APPROVED',
            resource: 'SpaTherapist',
            resourceId: therapist.id,
            newValue: { photoCount: nextApproved.length, photos: nextApproved },
          },
        });
      });
      return NextResponse.json({ status: 'APPROVED', approvedPhotos: nextApproved });
    }

    const nextBio = serializeTherapistPhotoMeta(cleanBio, {
      approved: meta.approved,
      pending: null,
      pendingSubmittedAt: null,
      pendingRejectedReason: body.reason || 'Rejected by admin. Please upload clear, professional photos.',
    });
    await prisma.$transaction(async (tx) => {
      await tx.spaTherapist.update({
        where: { id: therapist.id },
        data: { bio: nextBio },
      });
      await tx.auditLog.create({
        data: {
          requestId: crypto.randomUUID(),
          organizationId: authRes.ctx.organizationId,
          userId: authRes.ctx.userId,
          action: 'SPA_THERAPIST_PHOTOS_REJECTED',
          resource: 'SpaTherapist',
          resourceId: therapist.id,
          newValue: { reason: body.reason || null },
        },
      });
    });
    return NextResponse.json({ status: 'REJECTED' });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to review therapist photos');
  }
}
