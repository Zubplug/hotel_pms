import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@hotel-pms/db";
import { buildAppointmentIcs, resolvePublicSpaTarget, windowsOverlap } from "@/lib/spa-booking";

const BookSchema = z.object({
  locationCode: z.string().optional().nullable(),
  spaServiceId: z.string().uuid(),
  therapistId: z.string().uuid().optional().nullable(),
  roomId: z.string().uuid().optional().nullable(),
  scheduledStartIso: z.string().datetime(),
  customerType: z.enum(["EXTERNAL", "HOTEL_GUEST"]).default("EXTERNAL"),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(5).max(40),
  customerEmail: z.string().trim().email().optional().or(z.literal("")).nullable(),
  roomNumber: z.string().trim().max(24).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

function makeAppointmentNumber(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `SPA-${y}${m}${day}-${rand}`;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  let body: z.infer<typeof BookSchema>;
  try {
    body = BookSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid booking request" },
      { status: 400 },
    );
  }

  const resolved = await resolvePublicSpaTarget(slug, body.locationCode);
  if (!resolved) {
    return NextResponse.json(
      { error: "Online Spa booking is not available for this location" },
      { status: 404 },
    );
  }

  const { property, organization, location } = resolved;
  const start = new Date(body.scheduledStartIso);
  if (Number.isNaN(start.getTime()) || start.getTime() < Date.now() - 5 * 60_000) {
    return NextResponse.json({ error: "Appointment time must be in the future" }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SpaLocation" WHERE id = ${location.id}::uuid FOR UPDATE`;

      const service = await tx.spaService.findFirst({
        where: {
          id: body.spaServiceId,
          organizationId: organization.id,
          propertyId: property.id,
          spaLocationId: location.id,
          isActive: true,
        },
      });
      if (!service) throw new Error("Selected treatment is no longer active");

      const durationMs = (service.durationMinutes || 60) * 60_000;
      const turnaround = Math.max(service.bufferMinutes ?? 0, location.defaultTurnaroundMinutes);
      const end = new Date(start.getTime() + durationMs);
      const bufferEnd = new Date(end.getTime() + turnaround * 60_000);

      const dayStart = new Date(start.getTime() - 24 * 60 * 60_000);
      const dayEnd = new Date(start.getTime() + 24 * 60 * 60_000);

      const overlappingApps = await tx.spaAppointment.findMany({
        where: {
          spaLocationId: location.id,
          scheduledStart: { gte: dayStart, lte: dayEnd },
          status: { notIn: ["CANCELLED", "NO_SHOW"] },
        },
        include: { items: true },
      });

      const busyWindows = overlappingApps.flatMap((a) =>
        a.items
          .filter((i) => i.status !== "CANCELLED")
          .map((i) => ({
            therapistId: i.therapistId,
            roomId: i.roomId,
            start: i.scheduledStart.getTime(),
            end: i.scheduledEnd.getTime() + Math.max(i.bufferMinutes ?? 0, turnaround) * 60_000,
          })),
      );

      let chosenTherapistId = body.therapistId || null;
      if (chosenTherapistId) {
        const thBusy = busyWindows.some(
          (w) => w.therapistId === chosenTherapistId && windowsOverlap(start.getTime(), bufferEnd.getTime(), w.start, w.end),
        );
        if (thBusy) throw new Error("Selected therapist is no longer free at that time");
      } else {
        const therapists = await tx.spaTherapist.findMany({
          where: { spaLocationId: location.id, isActive: true },
          include: { qualifiedServices: { select: { serviceId: true } } },
        });
        const qualified = therapists.filter(
          (t) => t.qualifiedServices.length === 0 || t.qualifiedServices.some((q) => q.serviceId === service.id),
        );
        const freeTh = qualified.find(
          (t) => !busyWindows.some((w) => w.therapistId === t.id && windowsOverlap(start.getTime(), bufferEnd.getTime(), w.start, w.end)),
        );
        if (!freeTh) throw new Error("No qualified therapist is available for this slot");
        chosenTherapistId = freeTh.id;
      }

      let chosenRoomId = body.roomId || null;
      if (chosenRoomId) {
        const rmBusy = busyWindows.some(
          (w) => w.roomId === chosenRoomId && windowsOverlap(start.getTime(), bufferEnd.getTime(), w.start, w.end),
        );
        if (rmBusy) throw new Error("Selected treatment room is no longer available");
      } else {
        const rooms = await tx.spaRoom.findMany({
          where: { spaLocationId: location.id, isActive: true, status: { not: "MAINTENANCE" } },
        });
        const matchingRooms = service.requiresRoomType
          ? rooms.filter((r) => !r.roomType || r.roomType === service.requiresRoomType)
          : rooms;
        const pool = matchingRooms.length > 0 ? matchingRooms : rooms;
        const freeRoom = pool.find(
          (r) => !busyWindows.some((w) => w.roomId === r.id && windowsOverlap(start.getTime(), bufferEnd.getTime(), w.start, w.end)),
        );
        if (!freeRoom) throw new Error("No treatment room is available for this slot");
        chosenRoomId = freeRoom.id;
      }

      // Reuse or create customer Guest record (strictly without creating hotel reservations).
      const nameParts = body.customerName.trim().split(/\s+/);
      const firstName = nameParts[0] || body.customerName;
      const lastName = nameParts.slice(1).join(" ") || "Guest";
      let guest = await tx.guest.findFirst({
        where: {
          organizationId: organization.id,
          propertyId: property.id,
          OR: [
            { phone: body.customerPhone },
            ...(body.customerEmail ? [{ email: body.customerEmail }] : []),
          ],
        },
        select: { id: true },
      });
      if (!guest) {
        guest = await tx.guest.create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            firstName,
            lastName,
            phone: body.customerPhone,
            email: body.customerEmail || null,
          },
          select: { id: true },
        });
      }

      const appointmentNumber = makeAppointmentNumber(start);
      const isHotelGuest = property.propertyType !== "STANDALONE_SPA" && body.customerType === "HOTEL_GUEST";

      const appointment = await tx.spaAppointment.create({
        data: {
          organizationId: organization.id,
          propertyId: property.id,
          spaLocationId: location.id,
          appointmentNumber,
          source: "ONLINE",
          customerType: isHotelGuest ? "HOTEL_GUEST" : "EXTERNAL",
          guestId: guest.id,
          roomNumberSnapshot: isHotelGuest && body.roomNumber ? body.roomNumber : null,
          customerName: body.customerName,
          customerPhone: body.customerPhone,
          customerEmail: body.customerEmail || null,
          status: "CONFIRMED",
          scheduledStart: start,
          scheduledEnd: end,
          notes: body.notes || null,
        },
      });

      const appItem = await tx.spaAppointmentItem.create({
        data: {
          appointmentId: appointment.id,
          spaServiceId: service.id,
          therapistId: chosenTherapistId,
          roomId: chosenRoomId,
          scheduledStart: start,
          scheduledEnd: end,
          durationMinutes: service.durationMinutes || 60,
          bufferMinutes: turnaround,
          unitPrice: service.price,
          taxRate: service.taxRate,
          status: "CONFIRMED",
        },
      });

      await tx.spaResourceBooking.createMany({
        data: [
          ...(chosenTherapistId
            ? [
                {
                  organizationId: organization.id,
                  propertyId: property.id,
                  spaLocationId: location.id,
                  appointmentId: appointment.id,
                  appointmentItemId: appItem.id,
                  therapistId: chosenTherapistId,
                  startsAt: start,
                  endsAt: end,
                  bufferEndsAt: bufferEnd,
                  status: "CONFIRMED",
                },
              ]
            : []),
          ...(chosenRoomId
            ? [
                {
                  organizationId: organization.id,
                  propertyId: property.id,
                  spaLocationId: location.id,
                  appointmentId: appointment.id,
                  appointmentItemId: appItem.id,
                  roomId: chosenRoomId,
                  startsAt: start,
                  endsAt: end,
                  bufferEndsAt: bufferEnd,
                  status: "CONFIRMED",
                },
              ]
            : []),
        ],
      });

      await tx.spaTreatmentSession.create({
        data: {
          organizationId: organization.id,
          propertyId: property.id,
          spaLocationId: location.id,
          appointmentItemId: appItem.id,
          therapistId: chosenTherapistId,
          roomId: chosenRoomId,
          status: "READY",
        },
      });

      return { appointment, serviceName: service.name };
    });

    const confirmationIcs = buildAppointmentIcs({
      id: result.appointment.id,
      appointmentNumber: result.appointment.appointmentNumber,
      spaName: location.name,
      serviceName: result.serviceName,
      customerName: body.customerName,
      startIso: start.toISOString(),
      endIso: result.appointment.scheduledEnd.toISOString(),
    });

    return NextResponse.json(
      {
        appointment: {
          id: result.appointment.id,
          appointmentNumber: result.appointment.appointmentNumber,
          serviceName: result.serviceName,
          scheduledStart: result.appointment.scheduledStart.toISOString(),
          scheduledEnd: result.appointment.scheduledEnd.toISOString(),
          status: result.appointment.status,
        },
        confirmationIcs,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to confirm online booking";
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
