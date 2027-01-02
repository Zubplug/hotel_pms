import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { readCustomerSessionFromRequest } from '@/lib/spa-customer-auth';

const CHANNEL_LABELS = {
  VIDEO: 'Video Call',
  VOICE: 'Voice Call',
  CHAT: 'Live Chat',
  IN_PERSON: 'In-Person Visit',
} as const;

const TIME_WINDOW_LABELS = {
  MORNING: 'Morning (9:00 AM – 12:00 PM)',
  AFTERNOON: 'Afternoon (12:00 PM – 4:00 PM)',
  EVENING: 'Evening (4:00 PM – 8:00 PM)',
  FLEXIBLE: 'Flexible / First available',
} as const;

const ConsultationRequestSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name').max(120),
  email: z.string().trim().email('Please enter a valid email address').max(254),
  phone: z.string().trim().min(6, 'Please enter a valid phone number').max(40),
  channel: z.enum(['VIDEO', 'VOICE', 'CHAT', 'IN_PERSON']).default('VIDEO'),
  topic: z.string().trim().min(2, 'Please choose a consultation focus').max(120),
  preferredSpecialistId: z.string().trim().uuid().optional().nullable(),
  preferredDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Please select a valid date')
    .optional()
    .nullable(),
  preferredTimeWindow: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']).default('FLEXIBLE'),
  suggestedServiceId: z.string().trim().uuid().optional().nullable(),
  concerns: z
    .string()
    .trim()
    .min(10, 'Please share a brief note about your goals or questions (at least 10 characters)')
    .max(2000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Consultation requests are not available for this location' }, { status: 404 });
  }
  const { organization, property, location } = resolved;

  let body: z.infer<typeof ConsultationRequestSchema>;
  try {
    const raw = await req.json();
    body = ConsultationRequestSchema.parse({
      ...raw,
      preferredSpecialistId: raw?.preferredSpecialistId || null,
      preferredDate: raw?.preferredDate || null,
      suggestedServiceId: raw?.suggestedServiceId || null,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || 'Please complete all required consultation fields' },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: 'Invalid consultation request payload' }, { status: 400 });
  }

  let specialist: { id: string; displayName: string } | null = null;
  if (body.preferredSpecialistId) {
    specialist = await prisma.spaTherapist
      .findFirst({
        where: {
          id: body.preferredSpecialistId,
          organizationId: organization.id,
          propertyId: property.id,
          spaLocationId: location.id,
          isActive: true,
        },
        select: { id: true, displayName: true },
      })
      .catch(() => null);
  }

  let selectedService: { id: string; name: string; price: number; durationMinutes: number } | null = null;
  if (body.suggestedServiceId) {
    const svc = await prisma.spaService
      .findFirst({
        where: {
          id: body.suggestedServiceId,
          organizationId: organization.id,
          propertyId: property.id,
          spaLocationId: location.id,
          isActive: true,
        },
        select: { id: true, name: true, price: true, durationMinutes: true },
      })
      .catch(() => null);
    if (svc) {
      selectedService = {
        id: svc.id,
        name: svc.name,
        price: Number(svc.price || 0),
        durationMinutes: Number(svc.durationMinutes || 30),
      };
    }
  }

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  const requestNumber = `CONS-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const channelLabel = CHANNEL_LABELS[body.channel];
  const timeWindowLabel = TIME_WINDOW_LABELS[body.preferredTimeWindow];
  const currency = property.baseCurrency || 'NGN';
  const quotedPrice = selectedService ? selectedService.price : 0;

  try {
    const ticket = await prisma.supportTicket.create({
      data: {
        organizationId: organization.id,
        number: requestNumber,
        subject: `[${location.name} · Consultation Request] ${body.topic} (${channelLabel})`,
        description: [
          `Consultation Request: ${requestNumber}`,
          `Client: ${body.name}`,
          `Email: ${body.email}`,
          `Phone: ${body.phone}`,
          `Format: ${channelLabel}`,
          `Focus Area: ${body.topic}`,
          selectedService
            ? `Consultation Option: ${selectedService.name} (${currency} ${quotedPrice.toLocaleString()} · ${selectedService.durationMinutes} min)`
            : 'Consultation Option: Complimentary / General Inquiry',
          specialist ? `Preferred Specialist: ${specialist.displayName}` : 'Preferred Specialist: First available specialist',
          `Preferred Date: ${body.preferredDate || 'Flexible'}`,
          `Preferred Time: ${timeWindowLabel}`,
          '',
          'Goals & Questions:',
          body.concerns,
        ].join('\n'),
        status: 'OPEN',
        priority: 'NORMAL',
        requesterEmail: session?.email || body.email.toLowerCase(),
        metadata: {
          source: 'SPA_CONSULTATION_REQUEST',
          category: 'CONSULTATION',
          propertyId: property.id,
          spaLocationId: location.id,
          spaLocationName: location.name,
          customerName: body.name,
          customerPhone: body.phone,
          channel: body.channel,
          channelLabel,
          topic: body.topic,
          suggestedServiceId: selectedService?.id || null,
          suggestedServiceName: selectedService?.name || null,
          quotedPrice,
          quotedDurationMinutes: selectedService?.durationMinutes ?? null,
          currency,
          preferredSpecialistId: specialist?.id || null,
          preferredSpecialistName: specialist?.displayName || null,
          preferredDate: body.preferredDate || null,
          preferredTimeWindow: body.preferredTimeWindow,
          timeWindowLabel,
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
          subject: `New Consultation Request ${ticket.number}`,
          body: `${body.name} requested a ${channelLabel} consultation for ${body.topic}${
            selectedService ? ` (${currency} ${quotedPrice.toLocaleString()})` : ' (Complimentary)'
          }${specialist ? ` with ${specialist.displayName}` : ''}.`,
          status: 'sent',
          sentAt: new Date(),
          category: 'GUESTS',
          priority: 'P2',
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        request: {
          id: ticket.id,
          number: ticket.number,
          status: ticket.status,
          channel: body.channel,
          channelLabel,
          topic: body.topic,
          suggestedServiceId: selectedService?.id || null,
          suggestedServiceName: selectedService?.name || null,
          quotedPrice,
          quotedDurationMinutes: selectedService?.durationMinutes ?? null,
          currency,
          preferredSpecialistName: specialist?.displayName || null,
          preferredDate: body.preferredDate || null,
          preferredTimeWindow: body.preferredTimeWindow,
          timeWindowLabel,
          createdAt: ticket.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error('[public.spa.consultations.request] failed', err);
    return NextResponse.json(
      { error: 'Unable to submit your consultation request right now. Please try again or call our reception.' },
      { status: 500 },
    );
  }
}
