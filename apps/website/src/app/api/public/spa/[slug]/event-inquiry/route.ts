import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';

const EventInquirySchema = z.object({
  eventType: z.enum(['WEDDING', 'BRIDAL_PARTY', 'CORPORATE_WELLNESS', 'VILLA_SPA_DAY', 'BIRTHDAY_PARTY', 'OTHER']),
  guestCount: z.coerce.number().int().min(7).max(500),
  preferredDate: z.string().trim().min(4).max(40),
  location: z.string().trim().min(2).max(200),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(5).max(40),
  customerEmail: z.string().trim().email().max(200),
  notes: z.string().trim().max(1000).optional().nullable(),
});

/**
 * Captures 7+ guest Event / Corporate wellness inquiries (weddings, villa days,
 * office chair massage contracts) in AuditLog for admin follow-up — zero schema migration.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const parsed = EventInquirySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please complete all required event details (minimum 7 guests).' },
      { status: 400 },
    );
  }

  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa not found' }, { status: 404 });
    }
    const reference = `EVT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    await prisma.auditLog.create({
      data: {
        organizationId: target.organization.id,
        propertyId: target.property.id,
        action: 'SPA_EVENT_CORPORATE_INQUIRY',
        resource: 'SPA_LOCATION',
        resourceId: target.location.id,
        requestId: crypto.randomUUID(),
        newValue: {
          reference,
          submittedAt: new Date().toISOString(),
          ...parsed.data,
        },
      },
    });
    return NextResponse.json({ ok: true, reference }, { status: 201 });
  } catch (err) {
    console.error('[SPA Event Inquiry POST]', err);
    return NextResponse.json({ error: 'Unable to submit event inquiry' }, { status: 500 });
  }
}
