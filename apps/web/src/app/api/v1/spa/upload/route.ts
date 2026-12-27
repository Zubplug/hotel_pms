import { NextRequest, NextResponse } from 'next/server';
import { signPublicCatalogUrl, uploadObject } from '@hotel-pms/storage';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const propertyId = typeof form.get('propertyId') === 'string' ? String(form.get('propertyId')) : undefined;
    const authResult = await authorizeSpaApi({
      propertyId,
      permission: { resource: 'spa.services', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;

    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: 'An image file is required' }, { status: 400 });
    }
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Images must be 5 MB or smaller' }, { status: 400 });
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ error: 'Only PNG, JPG, WebP, and SVG images are supported' }, { status: 400 });
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const uploaded = await uploadObject({
      key: `spa-catalog/${authResult.ctx.organizationId}/${crypto.randomUUID()}-${safeName}`,
      body: Buffer.from(await file.arrayBuffer()),
      contentType: file.type,
      visibility: 'public',
    });

    const previewUrl = await signPublicCatalogUrl(uploaded.url);
    return NextResponse.json({ url: uploaded.url, previewUrl });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to upload Spa catalog image');
  }
}
