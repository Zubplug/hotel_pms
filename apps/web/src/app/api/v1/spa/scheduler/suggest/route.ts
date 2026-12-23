import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { recommendIntelligentSlots, type OperatingHoursMap } from '@/lib/spa/scheduler-engine';

const SuggestSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  spaLocationId: z.string().uuid().optional().nullable(),
  spaServiceId: z.string().uuid(),
  variantId: z.string().uuid().optional().nullable(),
  addonIds: z.array(z.string().uuid()).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  preferredTherapistId: z.string().uuid().optional().nullable(),
  preferredTimeHm: z.string().optional().nullable(),
  deliveryMode: z.enum(['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE']).optional().nullable(),
  bookingSource: z.string().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export async function POST(req: NextRequest) {
  let body: z.infer<typeof SuggestSchema>;
  try {
    body = SuggestSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid slot suggestion request' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  const orgId = authRes.ctx.organizationId;
  const propId = authRes.ctx.propertyId;

  try {
    const defaultLoc = await ensureDefaultSpaLocation(orgId, propId);
    const location = body.spaLocationId
      ? (await prisma.spaLocation.findFirst({ where: { id: body.spaLocationId, organizationId: orgId, propertyId: propId } })) || defaultLoc
      : defaultLoc;

    const dayStart = new Date(`${body.date}T00:00:00.000Z`);
    const dayEnd = new Date(dayStart.getTime() + 48 * 60 * 60_000);

    const [service, therapists, rooms, resources, appointments] = await Promise.all([
      prisma.spaService.findFirst({
        where: { id: body.spaServiceId, organizationId: orgId, propertyId: propId, isActive: true },
        include: {
          variants: { where: { isActive: true }, orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }] },
          addonLinks: { include: { addon: true } },
          resourceRequirements: true,
          steps: { where: { isActive: true }, orderBy: [{ sequence: 'asc' }] },
        },
      }),
      prisma.spaTherapist.findMany({
        where: { organizationId: orgId, propertyId: propId, spaLocationId: location.id, isActive: true },
        include: {
          qualifiedServices: { select: { serviceId: true } },
          schedules: true,
          leaves: { where: { status: 'APPROVED' } },
        },
      }),
      prisma.spaRoom.findMany({
        where: { organizationId: orgId, propertyId: propId, spaLocationId: location.id, isActive: true },
      }),
      prisma.spaResource.findMany({
        where: { organizationId: orgId, propertyId: propId, spaLocationId: location.id, isActive: true },
      }),
      prisma.spaAppointment.findMany({
        where: {
          organizationId: orgId,
          propertyId: propId,
          spaLocationId: location.id,
          scheduledStart: { gte: dayStart, lte: dayEnd },
          status: { notIn: ['CANCELLED', 'NO_SHOW'] },
        },
        include: {
          items: {
            include: {
              therapists: { select: { therapistId: true } },
              steps: { orderBy: { sequence: 'asc' } },
            },
          },
        },
      }),
    ]);

    if (!service) {
      return NextResponse.json({ error: 'Selected spa service not found' }, { status: 404 });
    }
    if (body.variantId && !service.variants.some((v) => v.id === body.variantId)) {
      return NextResponse.json({ error: 'Selected service variant not found' }, { status: 400 });
    }
    const linkedAddons = service.addonLinks.map((link) => link.addon).filter((addon) => addon.isActive);
    if ((body.addonIds ?? []).some((id) => !linkedAddons.some((addon) => addon.id === id))) {
      return NextResponse.json({ error: 'One or more selected add-ons are not available for this service' }, { status: 400 });
    }

    const suggestions = recommendIntelligentSlots({
      dateStr: body.date,
      service: {
        id: service.id,
        name: service.name,
        treatmentType: service.treatmentType,
        durationMinutes: service.durationMinutes,
        bufferMinutes: service.bufferMinutes,
        price: Number(service.price),
        requiresRoomType: service.requiresRoomType,
        requiredTherapists: service.requiredTherapists,
        steps: service.steps.map((step) => ({
          id: step.id,
          sequence: step.sequence,
          name: step.name,
          durationMinutes: step.durationMinutes,
          requiresTherapist: step.requiresTherapist,
          holdsTherapist: step.holdsTherapist,
          holdsResource: step.holdsResource,
          resourceKind: step.resourceKind,
          isActive: step.isActive,
          variantId: step.variantId,
        })),
        resourceRequirements: service.resourceRequirements.map((r) => ({
          id: r.id,
          spaServiceId: r.spaServiceId,
          variantId: r.variantId,
          addonId: r.addonId,
          resourceKind: r.resourceKind,
          resourceId: r.resourceId,
          quantity: r.quantity,
          allowFallback: r.allowFallback,
        })),
        variants: service.variants.map((v) => ({
          id: v.id,
          isDefault: v.isDefault,
          durationMinutes: v.durationMinutes,
          bufferMinutes: v.bufferMinutes,
          isActive: v.isActive,
        })),
        addonLinks: service.addonLinks.map((link) => ({
          addon: {
            id: link.addon.id,
            durationMinutes: link.addon.durationMinutes,
            bufferMinutes: link.addon.bufferMinutes,
            isActive: link.addon.isActive,
          },
        })),
      } as any,
      variantId: body.variantId ?? null,
      addonIds: body.addonIds ?? [],
      deliveryMode: body.deliveryMode ?? 'IN_SPA',
      isConsultation: service.isConsultation,
      therapists: therapists.map((t) => ({
        id: t.id,
        displayName: t.displayName,
        specialties: t.specialties,
        isActive: t.isActive,
        acceptingWalkIns: t.acceptingWalkIns,
        services: t.qualifiedServices.map((q) => ({ spaServiceId: q.serviceId })),
        schedules: t.schedules.map((s) => ({
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          isWorking: s.isWorking,
        })),
        leaves: t.leaves.map((l) => ({
          id: l.id,
          leaveType: l.leaveType,
          startsAt: l.startsAt.toISOString(),
          endsAt: l.endsAt.toISOString(),
          status: l.status,
        })),
      })),
      rooms: rooms.map((r) => ({
        id: r.id,
        name: r.name,
        roomType: r.roomType,
        status: r.status,
        isActive: r.isActive,
      })),
      resources: resources.map((r) => ({
        id: r.id,
        name: r.name,
        code: r.code,
        kind: r.kind,
        status: r.status,
        legacyRoomId: r.legacyRoomId,
        isActive: r.isActive,
      })),
      appointments: appointments.map((a) => ({
        ...a,
        scheduledStart: a.scheduledStart.toISOString(),
        scheduledEnd: a.scheduledEnd.toISOString(),
        items: a.items.map((it) => ({
          ...it,
          scheduledStart: it.scheduledStart.toISOString(),
          scheduledEnd: it.scheduledEnd.toISOString(),
        })),
      })) as any,
      operatingHours: (location.operatingHours as OperatingHoursMap | null) ?? null,
      defaultTurnaroundMinutes: location.defaultTurnaroundMinutes,
      preferredTherapistId: body.preferredTherapistId,
      preferredTimeHm: body.preferredTimeHm,
      bookingSource: body.bookingSource,
      limit: body.limit ?? 8,
    });

    return NextResponse.json({ suggestions, location: { id: location.id, name: location.name } });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to suggest spa appointment slots');
  }
}
