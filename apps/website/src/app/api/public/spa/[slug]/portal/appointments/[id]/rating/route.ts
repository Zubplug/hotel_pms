import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { readCustomerSessionFromRequest } from '@/lib/spa-customer-auth';

const RatingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.string().trim().min(1).max(40)).max(6).optional().default([]),
  review: z.string().trim().max(1000).optional().nullable(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Spa portal not available' }, { status: 404 });
  }
  const { organization, property } = resolved;

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  if (!session) {
    return NextResponse.json({ error: 'Please sign in to rate your visit' }, { status: 401 });
  }

  let body: z.infer<typeof RatingSchema>;
  try {
    body = RatingSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof z.ZodError ? err.errors[0]?.message || 'Invalid rating' : 'Invalid rating payload' },
      { status: 400 },
    );
  }

  try {
    const guests = await prisma.guest.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        email: { equals: session.email, mode: 'insensitive' },
      },
      select: { id: true, phone: true },
    });
    const guestIds = guests.map((g) => g.id);
    const phones = Array.from(new Set(guests.map((g) => g.phone).filter((p): p is string => Boolean(p))));

    const appointment = await prisma.spaAppointment.findFirst({
      where: {
        id,
        organizationId: organization.id,
        propertyId: property.id,
        OR: [
          ...(guestIds.length ? [{ guestId: { in: guestIds } }] : []),
          { customerEmail: { equals: session.email, mode: 'insensitive' } },
          ...(phones.length ? [{ customerPhone: { in: phones } }] : []),
        ],
      },
      include: {
        items: {
          select: { therapistId: true },
          take: 1,
        },
      },
    });

    if (!appointment) {
      return NextResponse.json({ error: 'Appointment not found' }, { status: 404 });
    }

    if (appointment.status.toUpperCase() !== 'COMPLETED') {
      return NextResponse.json({ error: 'Only completed visits can be rated' }, { status: 400 });
    }

    const existing = await prisma.spaAppointmentRating.findUnique({
      where: { appointmentId: appointment.id },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json({ error: 'You have already rated this visit' }, { status: 409 });
    }

    const dedupedTags = Array.from(new Set(body.tags.map((t) => t.trim()).filter(Boolean))).slice(0, 6);

    const saved = await prisma.spaAppointmentRating.create({
      data: {
        organizationId: organization.id,
        propertyId: property.id,
        appointmentId: appointment.id,
        therapistId: appointment.items[0]?.therapistId ?? null,
        rating: body.rating,
        tags: dedupedTags,
        review: body.review?.trim() || null,
      },
      select: {
        id: true,
        rating: true,
        tags: true,
        review: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      rating: {
        id: saved.id,
        rating: saved.rating,
        tags: saved.tags,
        review: saved.review,
        createdAt: saved.createdAt.toISOString(),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('does not exist') || msg.includes('P2021')) {
      return NextResponse.json(
        { error: 'Visit ratings are temporarily unavailable. Please try again shortly.' },
        { status: 503 },
      );
    }
    console.error('Spa appointment rating error:', err);
    return NextResponse.json({ error: 'Unable to save rating right now' }, { status: 500 });
  }
}
