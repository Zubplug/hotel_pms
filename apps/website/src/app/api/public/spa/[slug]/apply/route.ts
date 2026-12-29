import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { hasPublicMobileDispatch } from '@/lib/spa-mobile-entitlements';
import { extractTherapistDispatchZones, extractSpaOperatingMode } from '@hotel-pms/types';

const ApplySchema = z.object({
  firstName: z.string().trim().min(1).max(60).optional(),
  middleName: z.string().trim().max(60).optional().nullable(),
  lastName: z.string().trim().min(1).max(60).optional(),
  fullName: z.string().trim().min(2).max(160).optional(),
  email: z.string().trim().email().max(254),
  phoneCountryCode: z.string().trim().max(8).optional(),
  phone: z.string().trim().min(6).max(32),
  specialties: z.array(z.string().trim().min(2).max(80)).min(1).max(20),
  country: z.string().trim().min(2).max(80).default('Nigeria'),
  state: z.string().trim().max(80).optional().nullable(),
  requestedZoneIds: z.array(z.string().trim().min(1).max(64)).max(30).default([]),
  bio: z.string().trim().max(1000).optional().nullable(),
  certificationUrl: z.string().trim().url().max(600).optional().nullable().or(z.literal('')),
  portfolioUrl: z.string().trim().url().max(600).optional().nullable().or(z.literal('')),
  idDocumentType: z.string().trim().min(2).max(60),
  idDocumentUrl: z.string().trim().min(5).max(600),
  idNumber: z.string().trim().max(80).optional().nullable(),
  photos: z
    .array(z.string().trim().min(5).max(600))
    .min(2, 'Please upload at least 2 clear photos of yourself.')
    .max(5, 'You can upload a maximum of 5 photos.'),
  emergencyContactName: z.string().trim().min(2).max(120),
  emergencyContactPhone: z.string().trim().min(6).max(32),
  residentialAddress: z.string().trim().max(300).optional().nullable(),
  countryVerificationField: z.string().trim().max(160).optional().nullable(),
  countryVerificationValue: z.string().trim().max(160).optional().nullable(),
  backgroundConsent: z.boolean().refine((v) => v === true, {
    message: 'You must confirm the identity and safety verification declaration.',
  }),
  payoutSchedule: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).default('WEEKLY'),
});

const FALLBACK_SPECIALTIES = [
  'Massage Therapy',
  'Facial & Skincare',
  'Nail Technician',
  'Braids & Hair Styling',
  'Barber & Grooming',
  'Lashes & Brows',
  'Waxing & Beauty',
  'Makeup & Bridal',
  'Body Treatments',
  'Post-Op Recovery',
  'Aromatherapy',
];

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }
    const { organization, location, property } = target;
    const zones = extractTherapistDispatchZones(location.deliveryFeeConfig).filter(
      (z) => z.isActive !== false,
    );
    const operatingMode = extractSpaOperatingMode(location.deliveryFeeConfig);
    const allowed = await hasPublicMobileDispatch(organization.id, property.id);
    if (!allowed) {
      return NextResponse.json(
        {
          error:
            'Specialist applications are only available for Mobile Spa or Mobile Dispatch Add-on properties.',
        },
        { status: 404 },
      );
    }

    const categories = await prisma.spaServiceCategory.findMany({
      where: { propertyId: property.id, isActive: true },
      select: { name: true, _count: { select: { services: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const dynamicSpecialties = categories
      .filter((c) => c._count.services > 0 && c.name.trim().length >= 2)
      .map((c) => c.name.trim());

    const visitorCountry =
      req.nextUrl.searchParams.get('country')?.toUpperCase() ||
      req.headers.get('x-vercel-ip-country')?.toUpperCase() ||
      req.headers.get('cf-ipcountry')?.toUpperCase() ||
      req.headers.get('x-country-code')?.toUpperCase() ||
      req.headers.get('x-geo-country')?.toUpperCase() ||
      null;

    return NextResponse.json({
      spaName: property.name,
      operatingMode,
      visitorCountry,
      specialties:
        dynamicSpecialties.length > 0 ? dynamicSpecialties : FALLBACK_SPECIALTIES,
      zones: zones.map((z) => ({
        id: z.id,
        name: z.name,
        country: z.country ?? null,
        city: z.city ?? null,
      })),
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
      {
        error:
          error instanceof z.ZodError
            ? error.issues[0]?.message || 'Please complete all required application fields.'
            : error instanceof Error
              ? error.message
              : 'Please complete all required application fields.',
      },
      { status: 400 },
    );
  }

  const resolvedFullName = (
    body.fullName?.trim() ||
    [body.firstName?.trim(), body.middleName?.trim(), body.lastName?.trim()]
      .filter(Boolean)
      .join(' ')
  ).trim();

  if (resolvedFullName.length < 2) {
    return NextResponse.json(
      { error: 'Please enter your first and last name.' },
      { status: 400 },
    );
  }

  const fullPhone = body.phoneCountryCode
    ? `${body.phoneCountryCode.trim()} ${body.phone.trim()}`.trim()
    : body.phone.trim();

  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }
    const { organization, property, location } = target;
    const allowed = await hasPublicMobileDispatch(organization.id, property.id);
    if (!allowed) {
      return NextResponse.json(
        {
          error:
            'Specialist applications are only available for Mobile Spa or Mobile Dispatch Add-on properties.',
        },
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

    const kycPayload = {
      firstName: body.firstName?.trim() || null,
      middleName: body.middleName?.trim() || null,
      lastName: body.lastName?.trim() || null,
      phoneCountryCode: body.phoneCountryCode?.trim() || null,
      idDocumentType: body.idDocumentType,
      idDocumentUrl: body.idDocumentUrl,
      idNumber: body.idNumber?.trim() || null,
      photos: body.photos,
      portfolioUrl: body.portfolioUrl?.trim() || null,
      emergencyContactName: body.emergencyContactName,
      emergencyContactPhone: body.emergencyContactPhone,
      residentialAddress: body.residentialAddress?.trim() || null,
      countryVerificationField: body.countryVerificationField?.trim() || null,
      countryVerificationValue: body.countryVerificationValue?.trim() || null,
      backgroundConsent: body.backgroundConsent,
    };

    const encodedBio = [
      body.bio?.trim() || '',
      `[[APPLICATION_KYC:${JSON.stringify(kycPayload)}]]`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const application = await prisma.spaTherapistApplication.create({
      data: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        fullName: resolvedFullName,
        email: body.email.toLowerCase(),
        phone: fullPhone,
        specialties: body.specialties,
        country: body.country,
        state: body.state || null,
        requestedZoneIds: body.requestedZoneIds,
        bio: encodedBio,
        certificationUrl: body.certificationUrl || body.portfolioUrl || null,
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

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.LODGECORE_FROM_EMAIL;
    if (apiKey && from) {
      const esc = (v: string) =>
        v.replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c] || c);
      const html = `<div style="margin:0;padding:24px 12px;background:#f4f5f7;font-family:Inter,Arial,sans-serif;line-height:1.6;color:#172033">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden">
    <div style="background:#08111e;padding:22px 26px;border-bottom:2px solid #d894a3">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#d894a3">${esc(location.name)}</div>
      <h1 style="margin:6px 0 0;font-size:18px;font-weight:700;color:#ffffff">Application Received</h1>
    </div>
    <div style="padding:24px 26px;font-size:14px;color:#334155">
      <p style="margin:0 0 12px">Hello <strong>${esc(resolvedFullName)}</strong>,</p>
      <p style="margin:0 0 12px">Thank you for applying to join <strong>${esc(location.name)}</strong> as a mobile specialist. Our team is reviewing your documents and profile photos.</p>
      <p style="margin:0 0 12px">Once approved, we will email you a secure link to set your password and access your specialist dashboard.</p>
      <p style="margin:14px 0 0;font-size:12px;color:#64748b">Reference ID: <code>${esc(application.id)}</code></p>
    </div>
  </div>
</div>`;
      fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [body.email.toLowerCase()],
          subject: `Application received — ${location.name}`,
          html,
        }),
      }).catch(() => {});
    }

    return NextResponse.json({ application }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Unable to submit application right now.' },
      { status: 500 },
    );
  }
}
