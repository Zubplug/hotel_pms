import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

function matchesClientKey(
  app: {
    guestId: string | null;
    customerEmail: string | null;
    customerPhone: string | null;
    customerName: string;
  },
  key: string,
): boolean {
  if (app.guestId && key === `g_${app.guestId}`) return true;
  const raw = (app.customerEmail || app.customerPhone || app.customerName).trim().toLowerCase();
  const computed = `e_${Buffer.from(raw).toString('base64url').slice(0, 48)}`;
  return key === computed;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ clientKey: string }> },
) {
  const { clientKey } = await params;
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.clients', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  if (!ctx.therapistId) {
    return NextResponse.json({ error: 'No active practitioner profile linked' }, { status: 403 });
  }

  try {
    const allApps = await prisma.spaAppointment.findMany({
      where: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        ...(clientKey.startsWith('g_') ? { guestId: clientKey.slice(2) } : {}),
        items: {
          some: {
            OR: [
              { therapistId: ctx.therapistId },
              { therapists: { some: { therapistId: ctx.therapistId } } },
            ],
          },
        },
      },
      include: {
        guest: { select: { id: true, vipLevel: true, preferences: true, notes: true } },
        intakes: { orderBy: { capturedAt: 'desc' } },
        appointmentRating: { select: { rating: true, review: true, tags: true, createdAt: true } },
        items: {
          where: {
            OR: [
              { therapistId: ctx.therapistId },
              { therapists: { some: { therapistId: ctx.therapistId } } },
            ],
          },
          include: {
            service: { select: { name: true, category: { select: { name: true } } } },
            room: { select: { name: true } },
            session: { select: { id: true, status: true, completedAt: true, therapistNotes: true, recommendedProductNote: true } },
          },
        },
      },
      orderBy: { scheduledStart: 'desc' },
      take: 100,
    });

    const matched = allApps.filter((a) => matchesClientKey(a, clientKey));
    if (matched.length === 0) {
      return NextResponse.json({ error: 'Client not found in your assigned records' }, { status: 404 });
    }

    const latest = matched[0];
    const allergies: Array<{ id: string; label: string; value: string | null }> = [];
    const aftercareHistory: Array<{ id: string; text: string; recordedAt: string }> = [];
    const authorizedNotes: Array<{ id: string; label: string; text: string; recordedAt: string }> = [];

    for (const app of matched) {
      for (const intake of app.intakes) {
        if (
          !intake.fieldKey.startsWith('therapist_') &&
          /allerg|contra|medical|sensitiv|pregnan/i.test(`${intake.fieldKey} ${intake.labelSnapshot}`)
        ) {
          allergies.push({ id: intake.id, label: intake.labelSnapshot, value: intake.value });
        } else if (intake.fieldKey.startsWith('therapist_aftercare:')) {
          let text = intake.value || '';
          try {
            const p = JSON.parse(text);
            if (p?.text) text = String(p.text);
          } catch {
            // keep text
          }
          aftercareHistory.push({ id: intake.id, text, recordedAt: intake.capturedAt.toISOString() });
        } else if (
          intake.fieldKey.startsWith('therapist_customer_note:') ||
          (intake.fieldKey.startsWith('therapist_internal_note:') && intake.capturedBy === ctx.userId)
        ) {
          let text = intake.value || '';
          try {
            const p = JSON.parse(text);
            if (p?.text) text = String(p.text);
          } catch {
            // keep text
          }
          authorizedNotes.push({
            id: intake.id,
            label: intake.labelSnapshot,
            text,
            recordedAt: intake.capturedAt.toISOString(),
          });
        }
      }
    }

    return NextResponse.json({
      client: {
        clientKey,
        name: latest.customerName,
        customerType: latest.customerType,
        phone: latest.customerPhone,
        email: latest.customerEmail,
        vipLevel: latest.guest?.vipLevel ?? null,
        preferences: latest.guest?.preferences ?? null,
        visitCount: matched.length,
        completedCount: matched.filter((m) => m.status === 'COMPLETED').length,
        allergies: allergies.slice(0, 20),
        aftercareHistory: aftercareHistory.slice(0, 20),
        notes: authorizedNotes.slice(0, 25),
        history: matched.map((app) => ({
          appointmentId: app.id,
          appointmentNumber: app.appointmentNumber,
          status: app.status,
          scheduledStart: app.scheduledStart.toISOString(),
          rating: app.appointmentRating
            ? {
                rating: app.appointmentRating.rating,
                review: app.appointmentRating.review,
                tags: app.appointmentRating.tags,
              }
            : null,
          items: app.items.map((it) => ({
            id: it.id,
            serviceName: it.serviceNameSnapshot || it.service?.name || 'Spa Treatment',
            category: it.service?.category?.name ?? it.departmentSnapshot ?? null,
            durationMinutes: it.durationMinutes,
            roomName: it.room?.name ?? null,
            sessionId: it.session?.id ?? null,
            sessionStatus: it.session?.status ?? null,
          })),
        })),
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load client profile');
  }
}
