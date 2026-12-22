import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@hotel-pms/db";
import {
  allocateOnlineAppointmentResourcesInTx,
  buildAppointmentIcs,
  resolvePublicDeliverySurcharge,
  resolvePublicSpaTarget,
  type SpaDeliveryMode,
} from "@/lib/spa-booking";

const BookSchema = z.object({
  locationCode: z.string().optional().nullable(),
  spaServiceId: z.string().uuid(),
  therapistId: z.string().uuid().optional().nullable(),
  roomId: z.string().uuid().optional().nullable(),
  equipmentId: z.string().uuid().optional().nullable(),
  deliveryMode: z.enum(["IN_SPA", "HOTEL_ROOM", "HOME_SERVICE", "OFFICE_SERVICE"]).default("IN_SPA"),
  deliveryAddress: z.string().trim().max(300).optional().nullable(),
  scheduledStartIso: z.string().datetime(),
  customerType: z.enum(["EXTERNAL", "HOTEL_GUEST"]).default("EXTERNAL"),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(5).max(40),
  customerEmail: z.string().trim().email().optional().or(z.literal("")).nullable(),
  roomNumber: z.string().trim().max(24).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
  consultationChannel: z.enum(["CHAT", "VOICE", "VIDEO"]).optional().nullable(),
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

      const deliveryMode = (body.deliveryMode || "IN_SPA") as SpaDeliveryMode;
      const supportedModes =
        Array.isArray(service.supportedDeliveryModes) && service.supportedDeliveryModes.length > 0
          ? service.supportedDeliveryModes
          : ["IN_SPA"];
      if (!supportedModes.includes(deliveryMode)) {
        throw new Error(`${service.name} does not support ${deliveryMode.replace(/_/g, " ").toLowerCase()}`);
      }
      if ((deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE") && !body.deliveryAddress?.trim()) {
        throw new Error("Please enter a street address for home or office callout service");
      }

      const selectedEquipment = body.equipmentId
        ? await tx.spaEquipment.findFirst({
            where: {
              id: body.equipmentId,
              organizationId: organization.id,
              propertyId: property.id,
              spaLocationId: location.id,
              isActive: true,
            },
          })
        : null;
      if (body.equipmentId && !selectedEquipment) {
        throw new Error("Selected equipment add-on is not available");
      }

      const deliveryFee = resolvePublicDeliverySurcharge({
        deliveryMode,
        locationFeeConfig: location.deliveryFeeConfig,
        serviceSurcharges: service.deliverySurcharges,
      });
      const equipmentFee = selectedEquipment ? Number(selectedEquipment.extraFee || 0) : 0;

      const durationMs = (service.durationMinutes || 60) * 60_000;
      const turnaround = Math.max(service.bufferMinutes ?? 0, location.defaultTurnaroundMinutes);
      const end = new Date(start.getTime() + durationMs);
      const bufferEnd = new Date(end.getTime() + turnaround * 60_000);

      if (service.isConsultation) {
        const allowedChannels = Array.isArray(service.consultationChannels) && service.consultationChannels.length > 0
          ? service.consultationChannels
          : ["CHAT"];
        const channel = body.consultationChannel || allowedChannels[0] || "CHAT";
        if (!allowedChannels.includes(channel)) {
          throw new Error(`${service.name} does not support ${channel.toLowerCase()} consultations`);
        }
      }

      const { therapistIds, chosenRoomId } = await allocateOnlineAppointmentResourcesInTx(tx, {
        spaLocationId: location.id,
        serviceId: service.id,
        requiresRoomType: service.requiresRoomType,
        requiredTherapists: service.requiredTherapists || 1,
        defaultTurnaroundMinutes: location.defaultTurnaroundMinutes,
        serviceBufferMinutes: service.bufferMinutes,
        deliveryMode,
        isConsultation: service.isConsultation,
        preferredTherapistId: body.therapistId,
        preferredRoomId: body.roomId,
        start,
        bufferEnd,
        strictPreferred: true,
      });
      const primaryTherapistId = therapistIds[0] ?? null;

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
          deliveryMode,
          deliveryAddress: body.deliveryAddress?.trim() || null,
          deliveryFee,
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
          therapistId: primaryTherapistId,
          roomId: chosenRoomId,
          equipmentId: selectedEquipment?.id ?? null,
          equipmentFee,
          scheduledStart: start,
          scheduledEnd: end,
          durationMinutes: service.durationMinutes || 60,
          bufferMinutes: turnaround,
          unitPrice: service.price,
          taxRate: service.taxRate,
          status: "CONFIRMED",
        },
      });

      if (therapistIds.length > 0) {
        const share = Number((1 / therapistIds.length).toFixed(4));
        await tx.spaAppointmentItemTherapist.createMany({
          data: therapistIds.map((tid, idx) => ({
            appointmentItemId: appItem.id,
            therapistId: tid,
            role: idx === 0 ? "PRIMARY" : "ASSISTANT",
            commissionShare: idx === 0 ? Number((1 - share * (therapistIds.length - 1)).toFixed(4)) : share,
          })),
        });
      }

      await tx.spaResourceBooking.createMany({
        data: [
          ...therapistIds.map((tid) => ({
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: location.id,
            appointmentId: appointment.id,
            appointmentItemId: appItem.id,
            therapistId: tid,
            startsAt: start,
            endsAt: end,
            bufferEndsAt: bufferEnd,
            status: "CONFIRMED",
          })),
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

      if (!service.isConsultation) {
        await tx.spaTreatmentSession.create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: location.id,
            appointmentItemId: appItem.id,
            therapistId: primaryTherapistId,
            roomId: chosenRoomId,
            status: "READY",
          },
        });
      }

      const consultationChannel = service.isConsultation
        ? (body.consultationChannel || (Array.isArray(service.consultationChannels) && service.consultationChannels.length > 0 ? service.consultationChannels[0] : "CHAT"))
        : null;

      let consultationRoomId: string | null = null;
      if (service.isConsultation && primaryTherapistId) {
        const room = await tx.spaConsultationRoom.create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: location.id,
            appointmentId: appointment.id,
            appointmentItemId: appItem.id,
            consultantId: primaryTherapistId,
            customerId: guest?.id ?? null,
            channel: consultationChannel || "CHAT",
            consultationTier: service.consultationTier || "STANDARD",
            status: "SCHEDULED",
            scheduledStart: start,
            scheduledEnd: end,
          },
        });
        consultationRoomId = room.id;
        await tx.spaAppointment.update({
          where: { id: appointment.id },
          data: { consultationChannel },
        });
      }

      return { appointment, serviceName: service.name, consultationRoomId };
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
