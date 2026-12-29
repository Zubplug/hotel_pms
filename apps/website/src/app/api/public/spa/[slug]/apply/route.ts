import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { hasPublicMobileDispatch } from '@/lib/spa-mobile-entitlements';
import { extractTherapistDispatchZones, extractSpaOperatingMode } from '@hotel-pms/types';

const ApplySchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(32),
  specialties: z.array(z.string().trim().min(2).max(60)).min(1).max(12),
  country: z.string().trim().min(2).max(80).default('Nigeria'),
  state: z.string().trim().max(80).optional().nullable(),
  requestedZoneIds: z.array(z.string().trim().min(1).max(64)).max(30).default([]),
  bio: z.string().trim().max(1000).optional().nullable(),
  certificationUrl: z.string().trim().url().max(400).optional().nullable().or(z.literal('')),
  payoutSchedule: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).default('WEEKLY'),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }
    const { organization, location, property } = target;
    const zones = extractTherapistDispatchZones(location.deliveryFeeConfig).filter((z) => z.isActive !== false);
    const operatingMode = extractSpaOperatingMode(location.deliveryFeeConfig);
    const allowed = await hasPublicMobileDispatch(organization.id, property.id);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Specialist applications are only available for Mobile Spa or Mobile Dispatch Add-on properties.' },
        { status: 404 },
      );
    }
    return NextResponse.json({
      spaName: property.name,
      operatingMode,
      zones: zones.map((z) => ({ id: z.id, name: z.name })),
    });
  } catch {
    return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  let body: z.infer<typeof ApplySchema>;
  try {
    body = ApplySchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Please complete all required application fields.' },
      { status: 400 },
    );
  }

  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }
    const { organization, property, location } = target;
    const allowed = await hasPublicMobileDispatch(organization.id, property.id);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Specialist applications are only available for Mobile Spa or Mobile Dispatch Add-on properties.' },
        { status: 403 },
      );
    }
    const existing = await prisma.spaTherapistApplication.findFirst({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        email: body.email.toLowerCase(),
        status: 'PENDING',
      },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: 'You already have a pending application with this spa.' },
        { status: 409 },
      );
    }

    const application = await prisma.spaTherapistApplication.create({
      data: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        fullName: body.fullName,
        email: body.email.toLowerCase(),
        phone: body.phone,
        specialties: body.specialties,
        country: body.country,
        state: body.state || null,
        requestedZoneIds: body.requestedZoneIds,
        bio: body.bio || null,
        certificationUrl: body.certificationUrl || null,
        payoutSchedule: body.payoutSchedule,
        status: 'PENDING',
      },
      select: {
        id: true,
        fullName: true,
        status: true,
        payoutSchedule: true,
        requestedZoneIds: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ application }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Unable to submit application right now.' }, { status: 500 });
  }
}
