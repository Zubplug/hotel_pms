import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { uploadObject } from '@hotel-pms/storage';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import {
  extractTherapistPhotoMeta,
  serializeTherapistPhotoMeta,
} from '@hotel-pms/types';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const SubmitPhotosSchema = z.object({
  photos: z
    .array(z.string().trim().min(5).max(600))
    .min(1, 'Please keep at least 1 photo.')
    .max(5, 'You can upload a maximum of 5 photos.'),
});

/**
 * GET /api/v1/spa/therapist/photos
 * Returns the authenticated therapist's approved (live) photos and any pending submission.
 */
export async function GET() {
  const authRes = await authorizeTherapistApi();
  if ('error' in authRes) return authRes.error;
  const therapistId = authRes.ctx.therapistId;
  if (!therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account.' }, { status: 403 });
  }

  try {
    const therapist = await prisma.spaTherapist.findUnique({
      where: { id: therapistId },
      select: { id: true, bio: true, consultantPhotoUrl: true },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found.' }, { status: 404 });
    }
    const { meta } = extractTherapistPhotoMeta(therapist.bio, therapist.consultantPhotoUrl);
    return NextResponse.json({
      approved: meta.approved,
      pending: meta.pending,
      pendingSubmittedAt: meta.pendingSubmittedAt,
      pendingRejectedReason: meta.pendingRejectedReason ?? null,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load therapist photos');
  }
}

/**
 * POST /api/v1/spa/therapist/photos
 * Uploads a single photo image file to storage and returns its URL (does NOT publish yet).
 */
export async function POST(req: NextRequest) {
  const authRes = await authorizeTherapistApi();
  if ('error' in authRes) return authRes.error;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Choose an image file to upload.' }, { status: 400 });
    }
    if (!ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: 'Photos must be JPG, PNG, or WebP images.' },
        { status: 400 },
      );
    }
    if (file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { error: 'Each photo must be 5 MB or smaller.' },
        { status: 400 },
      );
    }
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const key = `spa-therapists/${authRes.ctx.propertyId}/${authRes.ctx.therapistId}-${crypto.randomUUID()}.${ext}`;
    const uploaded = await uploadObject({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType: file.type,
      visibility: 'public',
    });
    return NextResponse.json({ url: uploaded.url, key });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to upload photo');
  }
}

/**
 * PUT /api/v1/spa/therapist/photos
 * Submits a new set of 1–5 profile photos for ADMIN APPROVAL.
 * Never overwrites approved/live photos or consultantPhotoUrl until an admin approves.
 */
export async function PUT(req: NextRequest) {
  const authRes = await authorizeTherapistApi();
  if ('error' in authRes) return authRes.error;
  const therapistId = authRes.ctx.therapistId;
  if (!therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account.' }, { status: 403 });
  }

  let body: z.infer<typeof SubmitPhotosSchema>;
  try {
    body = SubmitPhotosSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof z.ZodError
            ? error.issues[0]?.message || 'Please provide between 1 and 5 valid photos.'
            : 'Invalid photo submission.',
      },
      { status: 400 },
    );
  }

  try {
    const therapist = await prisma.spaTherapist.findUnique({
      where: { id: therapistId },
      select: { id: true, bio: true, consultantPhotoUrl: true },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found.' }, { status: 404 });
    }
    const { cleanBio, meta } = extractTherapistPhotoMeta(
      therapist.bio,
      therapist.consultantPhotoUrl,
    );
    const pendingSubmittedAt = new Date().toISOString();
    const nextBio = serializeTherapistPhotoMeta(cleanBio, {
      approved: meta.approved,
      pending: body.photos.slice(0, 5),
      pendingSubmittedAt,
      pendingRejectedReason: null,
    });

    await prisma.spaTherapist.update({
      where: { id: therapist.id },
      data: { bio: nextBio },
    });

    return NextResponse.json({
      approved: meta.approved,
      pending: body.photos.slice(0, 5),
      pendingSubmittedAt,
      message: 'Photos submitted for admin approval. Your live profile stays unchanged until approved.',
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to submit photos for approval');
  }
}
