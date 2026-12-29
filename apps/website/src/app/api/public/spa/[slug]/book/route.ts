import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import prisma from "@hotel-pms/db";
import {
  allocateOnlineAppointmentResourcesInTx,
  buildAppointmentIcs,
  resolvePublicDeliverySurcharge,
  resolvePublicSpaTarget,
  type SpaDeliveryMode,
} from "@/lib/spa-booking";
import {
  buildSpaStepTimeline,
  extractTherapistDispatchZones,
  extractSpaMobileDispatchConfig,
  extractSpaOperatingMode,
  matchSpaDeliveryZone,
  resolveMobileTravelFee,
  resolveSpaVariantUnitPrice,
  resolveTravelBufferMinutes,
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  selectSpaStepsForSelection,
  validateSpaIntakeAndConsents,
} from "@hotel-pms/types";
import { signConsultationRoomToken } from "@/lib/spa-consultation-auth";
import { sendMobileArrivalPinNotifications } from "@/lib/notifications/mobile-pin-delivery";

const BookSchema = z.object({
  locationCode: z.string().optional().nullable(),
  spaServiceId: z.string().uuid(),
  variantId: z.string().uuid().optional().nullable(),
  addonIds: z.array(z.string().uuid()).optional(),
  therapistId: z.string().uuid().optional().nullable(),
  roomId: z.string().uuid().optional().nullable(),
  resourceId: z.string().uuid().optional().nullable(),
  equipmentId: z.string().uuid().optional().nullable(),
  deliveryMode: z.enum(["IN_SPA", "HOTEL_ROOM", "HOME_SERVICE", "OFFICE_SERVICE"]).default("IN_SPA"),
  deliveryAddress: z.string().trim().max(300).optional().nullable(),
  deliveryZoneId: z.string().trim().max(64).optional().nullable(),
  landmark: z.string().trim().max(200).optional().nullable(),
  guestCount: z.coerce.number().int().min(1).max(6).default(1),
  groupMode: z.enum(["SEQUENTIAL", "PARALLEL"]).default("SEQUENTIAL"),
  scheduledStartIso: z.string().datetime(),
  customerType: z.enum(["EXTERNAL", "HOTEL_GUEST"]).default("EXTERNAL"),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(5).max(40),
  customerEmail: z.string().trim().email().optional().or(z.literal("")).nullable(),
  roomNumber: z.string().trim().max(24).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
  consultationChannel: z.enum(["CHAT", "VOICE", "VIDEO"]).optional().nullable(),
  intakes: z
    .array(
      z.object({
        appointmentItemId: z.string().uuid().nullable().optional(),
        fieldKey: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(160),
        value: z.string().max(2000).nullable().optional(),
      }),
    )
    .max(100)
    .optional(),
  consents: z
    .array(
      z.object({
        appointmentItemId: z.string().uuid().nullable().optional(),
        templateId: z.string().uuid().nullable().optional(),
        title: z.string().trim().min(1).max(160),
        body: z.string().max(8000),
        version: z.string().trim().min(1).max(20).optional(),
        signedName: z.string().max(160).nullable().optional(),
      }),
    )
    .max(40)
    .optional(),
  patchTestDate: z.string().trim().max(40).nullable().optional(),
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
        include: {
          steps: { where: { isActive: true }, orderBy: [{ sequence: "asc" }] },
          formFields: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }] },
          consentTemplates: { where: { isActive: true }, orderBy: [{ createdAt: "asc" }] },
        },
      });
      if (!service) throw new Error("Selected treatment is no longer active");

      const operatingMode = extractSpaOperatingMode(location.deliveryFeeConfig);
      const isMobileOnly = operatingMode === "MOBILE_ONLY";
      const mobileDispatchConfig = extractSpaMobileDispatchConfig(location.deliveryFeeConfig);

      const deliveryMode = (body.deliveryMode || (isMobileOnly ? "HOME_SERVICE" : "IN_SPA")) as SpaDeliveryMode;
      if (isMobileOnly && deliveryMode === "IN_SPA") {
        throw new Error("This Mobile Spa only supports off-site dispatch (Home Service, Office Service, or Hotel Room).");
      }
      const supportedModes =
        Array.isArray(service.supportedDeliveryModes) && service.supportedDeliveryModes.length > 0
          ? service.supportedDeliveryModes
          : isMobileOnly ? ["HOME_SERVICE"] : ["IN_SPA"];
      if (!supportedModes.includes(deliveryMode)) {
        throw new Error(`${service.name} does not support ${deliveryMode.replace(/_/g, " ").toLowerCase()}`);
      }
      if (property.propertyType === "STANDALONE_SPA" && deliveryMode === "HOTEL_ROOM") {
        throw new Error("Hotel room delivery is not available for standalone spas");
      }
      const deliveryAddress = body.deliveryAddress?.trim() || "";
      if ((deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE" || isMobileOnly) && !deliveryAddress) {
        throw new Error("Please enter a street address and nearest landmark for home or office callout service");
      }
      const configuredZones = extractTherapistDispatchZones(location.deliveryFeeConfig).filter((z) => z.isActive !== false);
      const zoneMatch =
        deliveryMode !== "IN_SPA" && deliveryAddress && configuredZones.length > 0
          ? matchSpaDeliveryZone(configuredZones, deliveryAddress, body.deliveryZoneId)
          : { zone: null, matches: [], autoMatched: false };
      if (isMobileOnly && mobileDispatchConfig.coverageMode === "ZONES" && configuredZones.length > 0 && !zoneMatch.zone) {
        throw new Error("This address is outside the configured Mobile Spa service coverage zones.");
      }
      const travelBufferMinutes =
        isMobileOnly || (deliveryMode !== "IN_SPA" && zoneMatch.zone)
          ? resolveTravelBufferMinutes(location.deliveryFeeConfig, zoneMatch.zone)
          : 0;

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

      const variant = body.variantId
        ? await tx.spaServiceVariant.findFirst({
            where: { id: body.variantId, spaServiceId: service.id, isActive: true },
          })
        : await tx.spaServiceVariant.findFirst({
            where: { spaServiceId: service.id, isDefault: true, isActive: true },
          });
      if (body.variantId && !variant) {
        throw new Error("Selected service option is no longer available");
      }

      const requestedAddonIds = Array.from(new Set((body.addonIds ?? []).filter(Boolean)));
      const addonLinks = requestedAddonIds.length
        ? await tx.spaServiceAddonLink.findMany({
            where: {
              spaServiceId: service.id,
              addonId: { in: requestedAddonIds },
              addon: { isActive: true },
              OR: [{ variantId: null }, ...(variant ? [{ variantId: variant.id }] : [])],
            },
            include: { addon: true },
          })
        : [];
      const addons = requestedAddonIds.map((addonId) => {
        const link = addonLinks.find((l) => l.addonId === addonId);
        if (!link) throw new Error("Selected add-on is no longer available for this service");
        return link.addon;
      });

      const baseDeliverySurcharge = resolvePublicDeliverySurcharge({
        deliveryMode,
        locationFeeConfig: location.deliveryFeeConfig,
        serviceSurcharges: service.deliverySurcharges,
      });
      const deliveryFee = isMobileOnly
        ? resolveMobileTravelFee({
            config: location.deliveryFeeConfig,
            zone: zoneMatch.zone,
            baseSurcharge: baseDeliverySurcharge,
          })
        : baseDeliverySurcharge + (zoneMatch.zone ? Number(zoneMatch.zone.deliveryFee || 0) : 0);
      const equipmentFee = selectedEquipment ? Number(selectedEquipment.extraFee || 0) : 0;

      const basePrice = resolveSpaVariantUnitPrice(Number(service.price), variant ? Number(variant.price) : null);
      const addonsTotal = addons.reduce((sum, addon) => sum + Number(addon.price), 0);
      const unitPrice = Math.round((basePrice + addonsTotal + Number.EPSILON) * 100) / 100;
      const serviceTaxRate = Number(variant?.taxRate ?? service.taxRate ?? 0);
      const addonDuration = addons.reduce((sum, addon) => sum + Number(addon.durationMinutes || 0), 0);
      const addonBuffer = addons.reduce((sum, addon) => sum + Number(addon.bufferMinutes || 0), 0);
      const selectedFormFields = selectSpaFormFieldsForVariant(service.formFields ?? [], variant?.id ?? null);
      const selectedConsentTemplates = selectSpaConsentTemplatesForVariant(service.consentTemplates ?? [], variant?.id ?? null);
      const intakeErrors = validateSpaIntakeAndConsents({
        fields: selectedFormFields,
        consentTemplates: selectedConsentTemplates,
        intakes: body.intakes ?? [],
        consents: body.consents ?? [],
      });
      if (intakeErrors.length > 0) {
        throw new Error(intakeErrors[0]);
      }
      const serviceSteps = selectSpaStepsForSelection(service.steps ?? [], { variantId: variant?.id ?? null });
      const explicitStepMinutes = serviceSteps.reduce(
        (sum, step) => sum + Math.max(0, Number(step.durationMinutes || 0)),
        0,
      );
      const hasExplicitSteps = explicitStepMinutes > 0;
      const guestCount = service.isConsultation ? 1 : Math.min(6, Math.max(1, body.guestCount ?? 1));
      const groupMode: "SEQUENTIAL" | "PARALLEL" =
        guestCount > 1 && body.groupMode === "PARALLEL" ? "PARALLEL" : "SEQUENTIAL";
      const singleDurationMinutes =
        (hasExplicitSteps ? explicitStepMinutes : Number(variant?.durationMinutes ?? service.durationMinutes ?? 60)) + addonDuration;
      const finalDurationMinutes =
        groupMode === "SEQUENTIAL" ? singleDurationMinutes * guestCount : singleDurationMinutes;
      const durationMs = finalDurationMinutes * 60_000;
      const baseTurnaround =
        Math.max(Number(variant?.bufferMinutes ?? service.bufferMinutes ?? 0), location.defaultTurnaroundMinutes) +
        addonBuffer;
      const turnaround = travelBufferMinutes > 0 ? Math.max(baseTurnaround, travelBufferMinutes) : baseTurnaround;
      const end = new Date(start.getTime() + durationMs);
      const bufferEnd = new Date(end.getTime() + turnaround * 60_000);
      const addonsSnapshot = addons.map((addon) => ({
        id: addon.id,
        name: addon.name,
        code: addon.code,
        durationMinutes: addon.durationMinutes,
        price: Number(addon.price),
      }));

      if (service.isConsultation) {
        const allowedChannels = Array.isArray(service.consultationChannels) && service.consultationChannels.length > 0
          ? service.consultationChannels
          : ["CHAT"];
        const channel = body.consultationChannel || allowedChannels[0] || "CHAT";
        if (!allowedChannels.includes(channel)) {
          throw new Error(`${service.name} does not support ${channel.toLowerCase()} consultations`);
        }
      }

      const requiredTherapistsForGroup =
        groupMode === "PARALLEL"
          ? Math.max(service.requiredTherapists || 1, guestCount)
          : service.requiredTherapists || 1;

      const { therapistIds, chosenRoomId, chosenResourceId } = await allocateOnlineAppointmentResourcesInTx(tx, {
        spaLocationId: location.id,
        serviceId: service.id,
        variantId: variant?.id ?? null,
        addonIds: requestedAddonIds,
        requiresRoomType: service.requiresRoomType,
        requiredTherapists: requiredTherapistsForGroup,
        defaultTurnaroundMinutes: location.defaultTurnaroundMinutes,
        serviceBufferMinutes: service.bufferMinutes,
        deliveryMode,
        isConsultation: service.isConsultation,
        preferredTherapistId: body.therapistId,
        preferredRoomId: body.roomId,
        preferredResourceId: body.resourceId,
        start,
        bufferEnd,
        strictPreferred: true,
        zoneTarget:
          isMobileOnly || Boolean(zoneMatch.zone)
            ? {
                zoneId: zoneMatch.zone?.id ?? null,
                country: zoneMatch.zone?.country ?? null,
                state: zoneMatch.zone?.city ?? null,
              }
            : null,
        autoAssign: isMobileOnly ? mobileDispatchConfig.autoAssignEnabled : true,
        autoAssignStrategy: isMobileOnly ? mobileDispatchConfig.autoAssignStrategy : "LEAST_BUSY",
        allowUnassignedMobileFallback: isMobileOnly,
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
      const appointmentId = crypto.randomUUID();
      const shouldAttachDispatch = isMobileOnly || (deliveryMode !== "IN_SPA" && Boolean(zoneMatch.zone));
      const arrivalPin =
        shouldAttachDispatch && mobileDispatchConfig.requireArrivalPin
          ? String(crypto.randomInt(100000, 1000000))
          : null;
      const pinHash = arrivalPin
        ? crypto.createHash("sha256").update(`${appointmentId}:${arrivalPin}`).digest("hex")
        : null;
      const baseNotes = body.notes?.trim() || "";
      const effectiveDeliveryFee =
        groupMode === "PARALLEL" && deliveryFee > 0
          ? deliveryFee * Math.max(1, therapistIds.length || guestCount)
          : deliveryFee;
      const persistedNotes = shouldAttachDispatch
        ? [
            baseNotes,
            `[[MOBILE_DISPATCH:${JSON.stringify({
              stage: "SCHEDULED",
              zoneId: zoneMatch.zone?.id ?? null,
              zoneName: zoneMatch.zone?.name ?? null,
              landmark: body.landmark?.trim() || null,
              travelBufferMinutes,
              guestCount,
              groupMode,
              enRouteAt: null,
              enRouteBy: null,
              arrivedAt: null,
              arrivedBy: null,
              requireArrivalPin: Boolean(mobileDispatchConfig.requireArrivalPin),
              pinHash,
              pinVerifiedAt: null,
              pinVerifiedBy: null,
              emergencyDispatchContact: mobileDispatchConfig.emergencyDispatchContact ?? null,
            })}]]`,
          ]
            .filter(Boolean)
            .join("\n")
        : body.notes || null;

      const appointment = await tx.spaAppointment.create({
        data: {
          id: appointmentId,
          organizationId: organization.id,
          propertyId: property.id,
          spaLocationId: location.id,
          appointmentNumber,
          source: "ONLINE",
          customerType: isHotelGuest ? "HOTEL_GUEST" : "EXTERNAL",
          deliveryMode,
          deliveryAddress: deliveryAddress || null,
          deliveryFee: effectiveDeliveryFee,
          guestId: guest.id,
          roomNumberSnapshot: isHotelGuest && body.roomNumber ? body.roomNumber : null,
          customerName: body.customerName,
          customerPhone: body.customerPhone,
          customerEmail: body.customerEmail || null,
          status: "PENDING",
          scheduledStart: start,
          scheduledEnd: end,
          notes: persistedNotes,
          catalogueSnapshotVersion: 1,
          serviceSummarySnapshot: {
            spaServiceId: service.id,
            serviceName: guestCount > 1 ? `${service.name} (${guestCount} people)` : service.name,
            serviceCode: service.code,
            department: service.department || "SPA",
            serviceType: service.serviceType || service.treatmentType || "OTHER",
            variantId: variant?.id ?? null,
            variantName: variant?.name ?? null,
            variantCode: variant?.code ?? null,
            addons: addonsSnapshot,
            durationMinutes: finalDurationMinutes,
            singleDurationMinutes,
            guestCount,
            groupMode,
            bufferMinutes: turnaround,
            serviceBasePrice: basePrice,
            addonsTotal,
            unitPrice,
            taxRate: serviceTaxRate,
            taxTreatment: service.taxTreatment,
          },
        },
      });

      const stepTimeline = hasExplicitSteps
        ? buildSpaStepTimeline({
            steps: serviceSteps,
            variantId: variant?.id ?? null,
            start,
            fallbackName: service.name,
            fallbackDurationMinutes: finalDurationMinutes,
          })
        : [];

      const appItem = await tx.spaAppointmentItem.create({
        data: {
          appointmentId: appointment.id,
          spaServiceId: service.id,
          variantId: variant?.id ?? null,
          therapistId: primaryTherapistId,
          roomId: chosenRoomId,
          resourceId: chosenResourceId,
          equipmentId: selectedEquipment?.id ?? null,
          equipmentFee,
          scheduledStart: start,
          scheduledEnd: end,
          durationMinutes: finalDurationMinutes,
          bufferMinutes: turnaround,
          unitPrice,
          taxRate: serviceTaxRate,
          serviceNameSnapshot: service.name,
          serviceCodeSnapshot: service.code,
          departmentSnapshot: service.department || "SPA",
          serviceTypeSnapshot: service.serviceType || service.treatmentType || "OTHER",
          variantNameSnapshot: variant?.name ?? null,
          variantCodeSnapshot: variant?.code ?? null,
          addonsSnapshot,
          serviceBasePrice: basePrice,
          addonsTotal,
          taxTreatmentSnapshot: service.taxTreatment,
          status: "PENDING",
        },
      });

      if (stepTimeline.length > 0) {
        await tx.spaAppointmentItemStep.createMany({
          data: stepTimeline.map((step) => ({
            appointmentItemId: appItem.id,
            sequence: step.sequence,
            nameSnapshot: step.name,
            durationMinutes: step.durationMinutes,
            scheduledStart: new Date(step.scheduledStart),
            scheduledEnd: new Date(step.scheduledEnd),
            status: "PENDING",
            therapistId: step.holdsTherapist ? primaryTherapistId : null,
            resourceId: step.holdsResource ? chosenResourceId : null,
          })),
        });
      }

      if (guestCount > 1) {
        const singleMs = singleDurationMinutes * 60_000;
        for (let idx = 1; idx < guestCount; idx++) {
          const itemStart =
            groupMode === "SEQUENTIAL" ? new Date(start.getTime() + idx * singleMs) : start;
          const itemEnd = new Date(itemStart.getTime() + singleMs);
          const itemTherapistId =
            groupMode === "PARALLEL"
              ? (therapistIds[idx] ?? primaryTherapistId)
              : primaryTherapistId;
          const extraItem = await tx.spaAppointmentItem.create({
            data: {
              appointmentId: appointment.id,
              spaServiceId: service.id,
              variantId: variant?.id ?? null,
              therapistId: itemTherapistId,
              roomId: chosenRoomId,
              resourceId: chosenResourceId,
              equipmentId: null,
              equipmentFee: 0,
              scheduledStart: itemStart,
              scheduledEnd: itemEnd,
              durationMinutes: singleDurationMinutes,
              bufferMinutes: idx === guestCount - 1 ? turnaround : 0,
              unitPrice,
              taxRate: serviceTaxRate,
              serviceNameSnapshot: `${service.name} (Guest ${idx + 1})`,
              serviceCodeSnapshot: service.code,
              departmentSnapshot: service.department || "SPA",
              serviceTypeSnapshot: service.serviceType || service.treatmentType || "OTHER",
              variantNameSnapshot: variant?.name ?? null,
              variantCodeSnapshot: variant?.code ?? null,
              addonsSnapshot,
              serviceBasePrice: basePrice,
              addonsTotal,
              taxTreatmentSnapshot: service.taxTreatment,
              status: "PENDING",
            },
          });
          if (itemTherapistId) {
            await tx.spaAppointmentItemTherapist.create({
              data: {
                appointmentItemId: extraItem.id,
                therapistId: itemTherapistId,
              },
            });
          }
        }
      }

      const intakeRows = [...(body.intakes ?? [])];
      if (body.patchTestDate) {
        intakeRows.push({ fieldKey: 'patch_test_date', label: 'Patch test date', value: body.patchTestDate, appointmentItemId: null });
      }
      if (intakeRows.length > 0) {
        await tx.spaAppointmentIntake.createMany({
          data: intakeRows.map((row) => ({
            organizationId: organization.id,
            propertyId: property.id,
            appointmentId: appointment.id,
            appointmentItemId: row.appointmentItemId ?? null,
            fieldKey: row.fieldKey,
            labelSnapshot:
              selectedFormFields.find((field) => field.fieldKey === row.fieldKey)?.label || row.label || row.fieldKey,
            value: row.value ?? null,
          })),
        });
      }
      const consentRows = (body.consents ?? []).map((row) => {
        const template = selectedConsentTemplates.find(
          (item) => (row.templateId && item.id === row.templateId) || item.title === row.title,
        );
        return {
          organizationId: organization.id,
          propertyId: property.id,
          appointmentId: appointment.id,
          appointmentItemId: row.appointmentItemId ?? null,
          templateId: template?.id ?? row.templateId ?? null,
          titleSnapshot: template?.title ?? row.title,
          bodySnapshot: template?.body ?? row.body,
          version: template?.version ?? row.version ?? '1.0',
          signedName: row.signedName?.trim() || null,
          signedAt: row.signedName?.trim() ? new Date() : null,
        };
      });
      if (consentRows.length > 0) {
        await tx.spaAppointmentConsent.createMany({ data: consentRows });
      }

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

      const holdingSteps = hasExplicitSteps ? stepTimeline.filter((step) => step.holdsTherapist) : [];
      const therapistBookings = hasExplicitSteps
        ? therapistIds.flatMap((tid) =>
            holdingSteps.map((step, sIdx) => ({
              organizationId: organization.id,
              propertyId: property.id,
              spaLocationId: location.id,
              appointmentId: appointment.id,
              appointmentItemId: appItem.id,
              therapistId: tid,
              startsAt: new Date(step.scheduledStart),
              endsAt: new Date(step.scheduledEnd),
              bufferEndsAt: sIdx === holdingSteps.length - 1 ? bufferEnd : new Date(step.scheduledEnd),
              status: "CONFIRMED",
            })),
          )
        : therapistIds.map((tid) => ({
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
          }));

      await tx.spaResourceBooking.createMany({
        data: [
          ...therapistBookings,
          ...(chosenResourceId
            ? [
                {
                  organizationId: organization.id,
                  propertyId: property.id,
                  spaLocationId: location.id,
                  appointmentId: appointment.id,
                  appointmentItemId: appItem.id,
                  resourceId: chosenResourceId,
                  roomId: chosenRoomId,
                  startsAt: start,
                  endsAt: end,
                  bufferEndsAt: bufferEnd,
                  status: "CONFIRMED",
                },
              ]
            : chosenRoomId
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

      return { appointment, serviceName: service.name, consultationRoomId, arrivalPin };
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

    let consultationAccessToken: string | null = null;
    if (result.consultationRoomId) {
      try {
        consultationAccessToken = signConsultationRoomToken(result.consultationRoomId);
      } catch {
        consultationAccessToken = null;
      }
    }

    let pinDelivery: Awaited<ReturnType<typeof sendMobileArrivalPinNotifications>> | null = null;
    if (result.arrivalPin) {
      pinDelivery = await sendMobileArrivalPinNotifications({
        spaName: location.name,
        appointmentNumber: result.appointment.appointmentNumber,
        serviceName: result.serviceName,
        scheduledStartIso: result.appointment.scheduledStart.toISOString(),
        deliveryAddress: body.deliveryAddress?.trim() || null,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        customerEmail: body.customerEmail || null,
        arrivalPin: result.arrivalPin,
      });
    }

    return NextResponse.json(
      {
        appointment: {
          id: result.appointment.id,
          appointmentNumber: result.appointment.appointmentNumber,
          serviceName: result.serviceName,
          scheduledStart: result.appointment.scheduledStart.toISOString(),
          scheduledEnd: result.appointment.scheduledEnd.toISOString(),
          status: result.appointment.status,
          consultationRoomId: result.consultationRoomId,
          consultationAccessToken,
          ...(result.arrivalPin ? { arrivalPin: result.arrivalPin } : {}),
        },
        consultationRoomId: result.consultationRoomId,
        consultationAccessToken,
        ...(result.arrivalPin ? { arrivalPin: result.arrivalPin, pinDelivery } : {}),
        confirmationIcs,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to confirm online booking";
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
