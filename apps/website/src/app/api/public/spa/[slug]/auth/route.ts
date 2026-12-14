import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import {
  CUSTOMER_OTP_COOKIE,
  CUSTOMER_SESSION_COOKIE,
  createCustomerSessionToken,
  createOtpChallengeToken,
  dispatchCustomerOtpEmail,
  verifyOtpChallengeToken,
} from '@/lib/spa-customer-auth';

const AuthActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('REQUEST_OTP'),
    email: z.string().trim().email().max(254),
    locationCode: z.string().optional().nullable(),
  }),
  z.object({
    action: z.literal('VERIFY_OTP'),
    email: z.string().trim().email().max(254),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
    locationCode: z.string().optional().nullable(),
  }),
  z.object({
    action: z.literal('LOGOUT'),
  }),
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  let body: z.infer<typeof AuthActionSchema>;
  try {
    body = AuthActionSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid request payload' },
      { status: 400 },
    );
  }

  if (body.action === 'LOGOUT') {
    const res = NextResponse.json({ authenticated: false });
    res.cookies.set(CUSTOMER_SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
    return res;
  }

  const resolved = await resolvePublicSpaTarget(slug, body.locationCode);
  if (!resolved) {
    return NextResponse.json({ error: 'Spa customer portal is not available for this location' }, { status: 404 });
  }
  const { organization, property, location } = resolved;

  if (body.action === 'REQUEST_OTP') {
    const email = body.email.trim().toLowerCase();
    const code = String(crypto.randomInt(100000, 999999));
    try {
      const delivery = await dispatchCustomerOtpEmail({
        to: email,
        spaName: location.name || property.name,
        code,
      });

      await prisma.notification
        .create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            recipientType: 'guest',
            recipientEmail: email,
            channel: 'email',
            subject: `${location.name} Customer Portal OTP`,
            body: `Customer portal verification code dispatched for ${email}.`,
            status: delivery.delivered ? 'sent' : 'queued',
            sentAt: new Date(),
            category: 'GUESTS',
            priority: 'P2',
          },
        })
        .catch(() => {});

      const challenge = createOtpChallengeToken({
        email,
        organizationId: organization.id,
        propertyId: property.id,
        code,
      });

      const res = NextResponse.json({
        challengeSent: true,
        deliveredViaEmail: delivery.delivered,
        ...(process.env.NODE_ENV !== 'production' && !delivery.delivered ? { devPreviewCode: code } : {}),
      });
      res.cookies.set(CUSTOMER_OTP_COOKIE, challenge.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: challenge.maxAge,
      });
      return res;
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Unable to send verification code' },
        { status: 500 },
      );
    }
  }

  // VERIFY_OTP
  const challengeToken = req.cookies.get(CUSTOMER_OTP_COOKIE)?.value || '';
  const email = body.email.trim().toLowerCase();
  const valid = verifyOtpChallengeToken({
    token: challengeToken,
    email,
    organizationId: organization.id,
    propertyId: property.id,
    code: body.code,
  });
  if (!valid) {
    return NextResponse.json(
      { error: 'Invalid or expired verification code. Request a new code and try again.' },
      { status: 401 },
    );
  }

  // Ensure a Guest profile exists for this email on this property
  let guest = await prisma.guest.findFirst({
    where: {
      organizationId: organization.id,
      propertyId: property.id,
      email: { equals: email, mode: 'insensitive' },
    },
    select: { id: true, firstName: true, lastName: true, email: true, phone: true },
  });
  if (!guest) {
    const apptMatch = await prisma.spaAppointment.findFirst({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        customerEmail: { equals: email, mode: 'insensitive' },
      },
      orderBy: [{ createdAt: 'desc' }],
      select: { customerName: true, customerPhone: true },
    });
    const nameParts = (apptMatch?.customerName || email.split('@')[0] || 'Spa Guest').trim().split(/\s+/);
    guest = await prisma.guest.create({
      data: {
        organizationId: organization.id,
        propertyId: property.id,
        firstName: nameParts[0] || 'Spa',
        lastName: nameParts.slice(1).join(' ') || 'Guest',
        email,
        phone: apptMatch?.customerPhone || null,
      },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true },
    });
  }

  const session = createCustomerSessionToken({
    email,
    organizationId: organization.id,
    propertyId: property.id,
  });

  const res = NextResponse.json({
    authenticated: true,
    email,
    guest,
  });
  res.cookies.set(CUSTOMER_OTP_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
  res.cookies.set(CUSTOMER_SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: session.maxAge,
  });
  return res;
}
