import { NextRequest, NextResponse } from 'next/server';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { sendPortalVerificationEmail } from '@/lib/email/send-portal-verification';
import { resolvePortalOrigin } from '@/lib/email/lodgecore-sender';

const schema = z.object({
  firstName: z.string().trim().min(1).max(60),
  middleName: z.string().trim().max(60).optional().or(z.literal('')),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(254),
  organizationName: z.string().trim().min(2).max(160),
  propertyName: z.string().trim().min(2).max(160),
  productTrack: z.enum(['HOTEL', 'SPA']).optional().default('HOTEL'),
  spaOperatingMode: z.enum(['HYBRID', 'MOBILE_ONLY']).optional().default('HYBRID'),
  mobileCoverageMode: z.enum(['ZONES', 'NATIONWIDE', 'INTERNATIONAL']).optional().default('ZONES'),
  address: z.string().trim().max(240).optional().or(z.literal('')),
  city: z.string().trim().max(100).optional().or(z.literal('')),
  state: z.string().trim().max(100).optional().or(z.literal('')),
  country: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(7).max(30),
  website: z.string().trim().max(200).optional().or(z.literal('')),
  password: z.string().min(12).max(200),
  consent: z.literal(true),
}).superRefine((data, ctx) => {
  const isMobileSpa = data.productTrack === 'SPA' && data.spaOperatingMode === 'MOBILE_ONLY';
  if (!isMobileSpa && (!data.address || data.address.trim().length < 3)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['address'],
      message: 'Street address is required.',
    });
  }
  const needsCityState = !isMobileSpa || data.mobileCoverageMode === 'ZONES';
  if (needsCityState && (!data.city || data.city.trim().length < 2)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['city'],
      message: 'City is required.',
    });
  }
  if (needsCityState && (!data.state || data.state.trim().length < 2)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['state'],
      message: 'State is required.',
    });
  }
});

function slugify(value: string) { return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'customer'; }

export async function POST(request: NextRequest) {
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Complete all fields and use a password with at least 12 characters.' }, { status: 400 });
    const email = parsed.data.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return NextResponse.json({ error: 'An account already exists for this email. Sign in or use the demo request flow.' }, { status: 409 });
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const result = await prisma.$transaction(async (tx) => {
      const baseSlug = slugify(parsed.data.organizationName);
      let slug = baseSlug;
      for (let index = 2; await tx.organization.findUnique({ where: { slug }, select: { id: true } }); index += 1) slug = `${baseSlug}-${index}`;
      const organization = await tx.organization.create({ data: { name: parsed.data.organizationName, slug } });
      const user = await tx.user.create({ data: { email, firstName: parsed.data.firstName, middleName: parsed.data.middleName || null, lastName: parsed.data.lastName, passwordHash, emailVerifiedAt: null } });
      await tx.organizationMembership.create({ data: { userId: user.id, organizationId: organization.id, role: 'OWNER', status: 'ACTIVE' } });
      await tx.organization.update({ where: { id: organization.id }, data: { portalOwnerUserId: user.id } });
      const isSpaTrack = parsed.data.productTrack === 'SPA';
      const isMobileSpa = isSpaTrack && parsed.data.spaOperatingMode === 'MOBILE_ONLY';
      const coverageLabel =
        parsed.data.mobileCoverageMode === 'INTERNATIONAL'
          ? 'Global Mobile Dispatch'
          : parsed.data.mobileCoverageMode === 'NATIONWIDE'
            ? `Nationwide — ${parsed.data.country}`
            : `Mobile Dispatch — ${parsed.data.city || parsed.data.country}`;
      const resolvedAddress = parsed.data.address?.trim() || (isMobileSpa ? coverageLabel : '');
      const resolvedCity = parsed.data.city?.trim() || (isMobileSpa ? (parsed.data.mobileCoverageMode === 'INTERNATIONAL' ? 'Global' : 'Nationwide') : '');
      const resolvedState = parsed.data.state?.trim() || (isMobileSpa ? (parsed.data.mobileCoverageMode === 'INTERNATIONAL' ? 'All Countries' : 'All States') : '');
      const property = await tx.property.create({ data: {
        organizationId: organization.id,
        name: parsed.data.propertyName,
        code: `${isSpaTrack ? 'SPA' : 'PROP'}-${randomUUID().slice(0, 8).toUpperCase()}`,
        propertyType: isSpaTrack ? 'STANDALONE_SPA' : 'HOTEL',
        address: resolvedAddress,
        city: resolvedCity,
        state: resolvedState,
        country: parsed.data.country,
        phone: parsed.data.phone,
        email,
        website: parsed.data.website || null,
        baseCurrency: 'NGN',
        supportedCurrencies: ['NGN'],
        businessDate: new Date(),
        auditStatus: 'OPEN',
        settings: {
          onboarding: {
            needsCompletion: true,
            source: 'PORTAL_REGISTRATION',
            productTrack: parsed.data.productTrack,
            ...(isSpaTrack
              ? {
                  spaOperatingMode: isMobileSpa ? 'MOBILE_ONLY' : 'HYBRID',
                  preferredPlanCode: isMobileSpa ? 'SPA_MOBILE_2026' : 'SPA_STARTER_2026',
                  ...(isMobileSpa ? { mobileCoverageMode: parsed.data.mobileCoverageMode } : {}),
                }
              : {}),
          },
        },
      }, select: { id: true, name: true } });
      await tx.implementationProject.create({
        data: {
          organizationId: organization.id,
          name: `${isMobileSpa ? 'LodgeCore Mobile Spa' : isSpaTrack ? 'LodgeCore Spa' : 'LodgeCore'} implementation — ${property.name}`,
          status: 'DISCOVERY',
          metadata: {
            source: 'PORTAL_REGISTRATION',
            onboardingVersion: 1,
            productTrack: parsed.data.productTrack,
            ...(isSpaTrack ? { spaOperatingMode: isMobileSpa ? 'MOBILE_ONLY' : 'HYBRID' } : {}),
          },
          propertySetups: {
            create: {
              propertyId: property.id,
              status: 'PENDING',
              checklist: isMobileSpa
                ? {
                    mobileSpaProfile: 'PENDING',
                    servicesAndCalloutPricing: 'PENDING',
                    therapistsAndAvailability: 'PENDING',
                    deliveryZonesAndTravelBuffers: 'PENDING',
                    onlineBookingAndArrivalPin: 'PENDING',
                    goLiveReview: 'PENDING',
                  }
                : isSpaTrack
                  ? {
                      spaProfile: 'PENDING',
                      servicesAndPricing: 'PENDING',
                      therapistsAndRooms: 'PENDING',
                      productsAndInventory: 'PENDING',
                      staffAndRoles: 'PENDING',
                      offlineDesktop: 'PENDING',
                      goLiveReview: 'PENDING',
                    }
                  : {
                      propertyProfile: 'PENDING',
                      roomTypesAndRooms: 'PENDING',
                      staffAndRoles: 'PENDING',
                      outletsAndTerminals: 'PENDING',
                      taxAndAccounting: 'PENDING',
                      offlineDesktop: 'PENDING',
                      goLiveReview: 'PENDING',
                    },
            },
          },
          dataMigrations: { create: { type: 'STANDARD_IMPORT', status: 'PLANNED' } },
          trainings: {
            create: isMobileSpa
              ? [
                  { topic: 'Mobile Dispatch Zones, Travel Fees & Buffers', status: 'PLANNED' },
                  { topic: 'Online Booking, Prepaid Checkout & Arrival PIN', status: 'PLANNED' },
                  { topic: 'Therapist Dispatch Flow (En Route, Arrived & Complete)', status: 'PLANNED' },
                ]
              : isSpaTrack
                ? [
                    { topic: 'Spa Reception, Calendar & Bookings', status: 'PLANNED' },
                    { topic: 'Spa POS, Retail & Packages', status: 'PLANNED' },
                    { topic: 'Therapist Sessions, Consumables & Reports', status: 'PLANNED' },
                  ]
                : [
                    { topic: 'Front Desk and Reservations', status: 'PLANNED' },
                    { topic: 'POS and Outlet Operations', status: 'PLANNED' },
                    { topic: 'Night Audit and Financial Controls', status: 'PLANNED' },
                  ],
          },
        },
      });
      const verification = await tx.portalEmailVerification.create({ data: { userId: user.id, tokenHash, expiresAt } });
      return { organization, user, verification };
    });
    const origin = resolvePortalOrigin(request);
    try { await sendPortalVerificationEmail({ to: email, verificationUrl: `${origin}/portal/verify-email/${rawToken}`, expiresAt }); }
    catch (error) { await prisma.$transaction([prisma.portalEmailVerification.delete({ where: { id: result.verification.id } }), prisma.organizationMembership.delete({ where: { userId: result.user.id } }), prisma.user.delete({ where: { id: result.user.id } }), prisma.organization.delete({ where: { id: result.organization.id } })]); throw error; }
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) { console.error('[portal.register] failed', error); return NextResponse.json({ error: 'Unable to create your portal account right now.' }, { status: 500 }); }
}
