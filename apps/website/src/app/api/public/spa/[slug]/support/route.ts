import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { readCustomerSessionFromRequest } from '@/lib/spa-customer-auth';

const SupportSchema = z.object({
  category: z.enum(['BOOKING', 'CONSULTATION', 'PAYMENT', 'PRODUCTS', 'MEMBERSHIP', 'FEEDBACK', 'OTHER']).default('BOOKING'),
  name: z.string().trim().min(2, 'Please enter your name').max(120),
  email: z.string().trim().email('Please enter a valid email address').max(254),
  phone: z.string().trim().max(40).optional().nullable(),
  bookingNumber: z.string().trim().max(40).optional().nullable(),
  subject: z.string().trim().min(3, 'Please enter a short subject').max(140),
  message: z.string().trim().min(10, 'Please describe how we can help').max(2000),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Spa support is not available for this location' }, { status: 404 });
  }
  const { organization, property, location } = resolved;

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  if (!session) {
    return NextResponse.json({ authenticated: false, tickets: [] }, { status: 401 });
  }

  try {
    const scope = req.nextUrl.searchParams.get('scope');
    const sourceFilter =
      scope === 'CONSULTATION'
        ? 'SPA_CONSULTATION_REQUEST'
        : scope === 'ALL'
          ? null
          : 'SPA_CUSTOMER_PORTAL';

    const rows = await prisma.supportTicket.findMany({
      where: {
        organizationId: organization.id,
        requesterEmail: { equals: session.email, mode: 'insensitive' },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 40,
      select: {
        id: true,
        number: true,
        subject: true,
        description: true,
        status: true,
        priority: true,
        metadata: true,
        createdAt: true,
        updatedAt: true,
        resolvedAt: true,
      },
    });

    const filtered = rows
      .filter((row) => {
        const meta = (row.metadata as Record<string, unknown> | null) ?? {};
        const src = String(meta.source || '');
        const propId = meta.propertyId ? String(meta.propertyId) : null;
        if (propId && propId !== property.id) return false;
        if (sourceFilter) return src === sourceFilter;
        return src === 'SPA_CUSTOMER_PORTAL' || src === 'SPA_CONSULTATION_REQUEST';
      })
      .map((row) => {
        const meta = (row.metadata as Record<string, unknown> | null) ?? {};
        return {
          id: row.id,
          number: row.number,
          subject: row.subject.replace(/^\[[^\]]+\]\s*/, ''),
          status: row.status,
          priority: row.priority,
          source: String(meta.source || 'SPA_CUSTOMER_PORTAL'),
          category: String(meta.category || 'GENERAL'),
          bookingNumber: meta.bookingNumber ? String(meta.bookingNumber) : null,
          channelLabel: meta.channelLabel ? String(meta.channelLabel) : null,
          preferredDate: meta.preferredDate ? String(meta.preferredDate) : null,
          timeWindowLabel: meta.timeWindowLabel ? String(meta.timeWindowLabel) : null,
          preferredSpecialistName: meta.preferredSpecialistName ? String(meta.preferredSpecialistName) : null,
          locationName: meta.spaLocationName ? String(meta.spaLocationName) : location.name,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        };
      });

    return NextResponse.json({ authenticated: true, tickets: filtered });
  } catch (err) {
    console.error('[public.spa.support.GET] failed', err);
    return NextResponse.json({ error: 'Unable to load request history' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Spa support is not available for this location' }, { status: 404 });
  }
  const { organization, property, location } = resolved;

  let body: z.infer<typeof SupportSchema>;
  try {
    body = SupportSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Please complete all required support fields' },
      { status: 400 },
    );
  }

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  const ticketNumber = `SPA-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  try {
    const ticket = await prisma.supportTicket.create({
      data: {
        organizationId: organization.id,
        number: ticketNumber,
        subject: `[${location.name} · ${body.category}] ${body.subject}`,
        description: [
          `Customer: ${body.name}`,
          `Email: ${body.email}`,
          body.phone ? `Phone: ${body.phone}` : null,
          body.bookingNumber ? `Booking Ref: ${body.bookingNumber}` : null,
          '',
          body.message,
        ]
          .filter((line) => line !== null)
          .join('\n'),
        status: 'OPEN',
        priority: body.category === 'PAYMENT' ? 'HIGH' : 'NORMAL',
        requesterEmail: session?.email || body.email.toLowerCase(),
        metadata: {
          source: 'SPA_CUSTOMER_PORTAL',
          propertyId: property.id,
          spaLocationId: location.id,
          spaLocationName: location.name,
          category: body.category,
          customerName: body.name,
          customerPhone: body.phone || null,
          bookingNumber: body.bookingNumber || null,
        },
      },
      select: {
        id: true,
        number: true,
        status: true,
        createdAt: true,
      },
    });

    await prisma.notification
      .create({
        data: {
          organizationId: organization.id,
          propertyId: property.id,
          recipientType: 'staff',
          channel: 'in_app',
          subject: `New Spa Support Request ${ticket.number}`,
          body: `${body.name} (${body.category}): ${body.subject}`,
          status: 'sent',
          sentAt: new Date(),
          category: 'GUESTS',
          priority: body.category === 'PAYMENT' ? 'P1' : 'P2',
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        ticket: {
          id: ticket.id,
          number: ticket.number,
          status: ticket.status,
          createdAt: ticket.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error('[public.spa.support] failed', err);
    return NextResponse.json({ error: 'Unable to submit support request right now. Please try calling us.' }, { status: 500 });
  }
}
