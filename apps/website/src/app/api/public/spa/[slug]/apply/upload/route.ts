import { NextRequest, NextResponse } from 'next/server';
import { uploadObject } from '@hotel-pms/storage';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { hasPublicMobileDispatch } from '@/lib/spa-mobile-entitlements';

const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DOC_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_DOC_BYTES = 8 * 1024 * 1024;

function extForMime(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'application/pdf') return 'pdf';
  return 'jpg';
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }
    const { organization, property } = target;
    const allowed = await hasPublicMobileDispatch(organization.id, property.id);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Uploads are only available for Mobile Spa properties.' },
        { status: 403 },
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    const rawKind = String(formData.get('kind') || 'PHOTO').toUpperCase();
    const kind =
      rawKind === 'ID_DOCUMENT' || rawKind === 'CERTIFICATION' ? rawKind : 'PHOTO';

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Please select a file to upload.' }, { status: 400 });
    }

    const allowedTypes = kind === 'PHOTO' ? PHOTO_TYPES : DOC_TYPES;
    if (!allowedTypes.has(file.type)) {
      return NextResponse.json(
        {
          error:
            kind === 'PHOTO'
              ? 'Photos must be JPG, PNG, or WebP images.'
              : 'Documents must be JPG, PNG, WebP, or PDF files.',
        },
        { status: 400 },
      );
    }

    const maxBytes = kind === 'PHOTO' ? MAX_PHOTO_BYTES : MAX_DOC_BYTES;
    if (file.size > maxBytes) {
      return NextResponse.json(
        {
          error:
            kind === 'PHOTO'
              ? 'Each photo must be 5 MB or smaller.'
              : 'Document must be 8 MB or smaller.',
        },
        { status: 400 },
      );
    }

    const ext = extForMime(file.type);
    const key = `spa-applications/${property.id}/${kind.toLowerCase()}-${crypto.randomUUID()}.${ext}`;
    const uploaded = await uploadObject({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType: file.type,
      visibility: kind === 'ID_DOCUMENT' ? 'private' : 'public',
    });

    return NextResponse.json({
      url: uploaded.url,
      key,
      kind,
      fileName: file.name,
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to upload file right now. Please try again.' },
      { status: 500 },
    );
  }
}
