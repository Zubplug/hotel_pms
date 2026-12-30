"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  validateSpaIntakeAndConsents,
} from "@hotel-pms/types";
import {
  DELIVERY_MODE_META,
  computeOnlinePointsPreview,
  spaPortalHref,
  toLocalDateStr,
  type DeliveryMode,
  type EquipmentItem,
  type LoyaltyProgramPublic,
  type SlotOption,
  type SpaInfo,
  type ServiceItem,
  type TherapistItem,
} from "./types";
import { SpaPortalShell, type SpaPortalTheme } from "./SpaPortalShell";
import { BookingFlowView } from "./BookingFlowView";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";

type BookPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
  equipment: EquipmentItem[];
  onlinePaymentAvailable: boolean;
  loyaltyProgram: LoyaltyProgramPublic | null;
  initialServiceId?: string | null;
  initialVariantId?: string | null;
  initialAddonIds?: string[];
  initialTherapistId?: string | null;
  fromCategory?: string | null;
};

export function BookPageClient({
  slug,
  locationCode,
  spa,
  locations,
  services,
  therapists,
  equipment,
  onlinePaymentAvailable,
  loyaltyProgram,
  initialServiceId,
  initialVariantId,
  initialAddonIds = [],
  initialTherapistId,
  fromCategory,
}: BookPageClientProps) {
  const router = useRouter();
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData, refreshPortal } = useSpaPortalSession(slug, locationCode);

  const supportsHotelGuests = spa.propertyType !== "STANDALONE_SPA";

  const [selectedServiceId, setSelectedServiceId] = useState(
    (initialServiceId && services.some((s) => s.id === initialServiceId) ? initialServiceId : services[0]?.id) ?? "",
  );
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(initialVariantId ?? null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>(initialAddonIds);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(
    spa.operatingMode === "MOBILE_ONLY" ? "HOME_SERVICE" : "IN_SPA",
  );
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [selectedDeliveryZoneId, setSelectedDeliveryZoneId] = useState("");
  const [selectedCountry, setSelectedCountry] = useState("");
  const [guestCount, setGuestCount] = useState(1);
  const [groupMode, setGroupMode] = useState<"SEQUENTIAL" | "PARALLEL">("SEQUENTIAL");
  const [selectedEquipmentId, setSelectedEquipmentId] = useState("");
  const [preferredTherapistId, setPreferredTherapistId] = useState(initialTherapistId ?? "");
  const [consultationChannel, setConsultationChannel] = useState<"CHAT" | "VOICE" | "VIDEO">("CHAT");
  const [dateStr, setDateStr] = useState(() => toLocalDateStr(new Date()));
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [chosenSlot, setChosenSlot] = useState<SlotOption | null>(null);

  const [customerType, setCustomerType] = useState<"EXTERNAL" | "HOTEL_GUEST">("EXTERNAL");
  const [roomNumber, setRoomNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [intakeValues, setIntakeValues] = useState<Record<string, string>>({});
  const [consentSigned, setConsentSigned] = useState<Record<string, string>>({});
  const [patchTestDate, setPatchTestDate] = useState("");
  const [bookPayMode, setBookPayMode] = useState<"PAY_AT_SPA" | "PAY_ONLINE">(
    onlinePaymentAvailable ? "PAY_ONLINE" : "PAY_AT_SPA",
  );
  const [useBookPoints, setUseBookPoints] = useState(false);
  const [requestedBookPoints, setRequestedBookPoints] = useState("");
  const [bookGiftCardInput, setBookGiftCardInput] = useState("");
  const [appliedBookGiftCard, setAppliedBookGiftCard] = useState<{ code: string; remainingBalance: number } | null>(null);
  const [bookGiftCardError, setBookGiftCardError] = useState<string | null>(null);
  const [checkingBookGiftCard, setCheckingBookGiftCard] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    appointmentNumber: string;
    serviceName: string;
    scheduledStart: string;
    confirmationIcs: string;
    consultationRoomId?: string | null;
    consultationAccessToken?: string | null;
    arrivalPin?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!portalData?.guest) return;
    setCustomerName((prev) => prev || `${portalData.guest?.firstName || ""} ${portalData.guest?.lastName || ""}`.trim());
    setCustomerPhone((prev) => prev || portalData.guest?.phone || "");
    setCustomerEmail((prev) => prev || portalData.guest?.email || portalData.email || "");
  }, [portalData]);

  useEffect(() => {
    const svc = services.find((s) => s.id === selectedServiceId);
    if (svc?.isConsultation && svc.consultationChannels?.length) {
      const first = svc.consultationChannels[0] as "CHAT" | "VOICE" | "VIDEO";
      if (["CHAT", "VOICE", "VIDEO"].includes(first)) setConsultationChannel(first);
    }
    const allowed = (svc?.supportedDeliveryModes?.length ? svc.supportedDeliveryModes : ["IN_SPA"]).filter(
      (m): m is DeliveryMode => m in DELIVERY_MODE_META && (supportsHotelGuests || m !== "HOTEL_ROOM"),
    );
    if (allowed.length > 0 && !allowed.includes(deliveryMode)) {
      setDeliveryMode(allowed.includes("IN_SPA") ? "IN_SPA" : allowed[0]);
    }
  }, [services, selectedServiceId, supportsHotelGuests, deliveryMode]);

  const fetchSlots = useCallback(async () => {
    if (!selectedServiceId || !dateStr) return;
    setLoadingSlots(true);
    setChosenSlot(null);
    try {
      const qs = new URLSearchParams({
        location: locationCode,
        serviceId: selectedServiceId,
        date: dateStr,
        deliveryMode,
      });
      if (preferredTherapistId) qs.set("therapistId", preferredTherapistId);
      const svc = services.find((s) => s.id === selectedServiceId);
      const variantForSlots =
        selectedVariantId ??
        svc?.variants?.find((v) => v.isDefault)?.id ??
        svc?.variants?.[0]?.id ??
        null;
      if (variantForSlots) qs.set("variantId", variantForSlots);
      if (selectedAddonIds.length > 0) qs.set("addonIds", selectedAddonIds.join(","));
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}?${qs.toString()}`);
      const json = await res.json();
      setSlots(json.suggestions ?? []);
    } catch {
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }, [slug, locationCode, selectedServiceId, selectedVariantId, selectedAddonIds, services, dateStr, preferredTherapistId, deliveryMode]);

  useEffect(() => {
    void fetchSlots();
  }, [fetchSlots]);

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    const selectedService = services.find((s) => s.id === selectedServiceId) ?? null;
    if (!chosenSlot || !selectedService) {
      setBookError("Please select an available time slot.");
      return;
    }
    const selectedVariant =
      (selectedVariantId
        ? selectedService.variants?.find((v) => v.id === selectedVariantId)
        : selectedService.variants?.find((v) => v.isDefault) ?? selectedService.variants?.[0]) ?? null;
    const selectedAddons = (selectedService.addons ?? []).filter(
      (a) => (!a.variantId || a.variantId === selectedVariant?.id) && selectedAddonIds.includes(a.id),
    );
    const formFields = selectSpaFormFieldsForVariant(selectedService.formFields ?? [], selectedVariant?.id ?? null);
    const consentTemplates = selectSpaConsentTemplatesForVariant(
      selectedService.consentTemplates ?? [],
      selectedVariant?.id ?? null,
    );
    const intakesForSubmit = formFields.map((f) => ({
      fieldKey: f.fieldKey,
      label: f.label,
      value: intakeValues[f.fieldKey] ?? "",
    }));
    const consentsForSubmit = consentTemplates.map((t) => ({
      templateId: t.id,
      title: t.title,
      body: t.body,
      version: t.version,
      signedName: consentSigned[t.id] ?? "",
    }));
    const intakeErrors = validateSpaIntakeAndConsents({
      fields: formFields,
      consentTemplates,
      intakes: intakesForSubmit,
      consents: consentsForSubmit,
    });
    if (intakeErrors.length > 0) {
      setBookError(intakeErrors[0]);
      return;
    }
    if ((deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE") && !deliveryAddress.trim()) {
      setBookError("Please provide your street or office address for callout service.");
      return;
    }
    const effectiveCustomerType: "EXTERNAL" | "HOTEL_GUEST" =
      supportsHotelGuests && customerType === "HOTEL_GUEST" ? "HOTEL_GUEST" : "EXTERNAL";
    if (bookPayMode === "PAY_ONLINE" && !customerEmail.trim()) {
      setBookError("Email address is required for online payment receipt.");
      return;
    }

    const activeLoyalty = portalData?.loyalty?.program ?? loyaltyProgram;
    const walletBalance = portalData?.authenticated ? Number(portalData.loyalty?.account?.pointsBalance ?? 0) : 0;
    const totalEstimate =
      Number(selectedVariant?.price ?? selectedService.price) +
      selectedAddons.reduce((s, a) => s + Number(a.price), 0);
    const pointsPreview =
      useBookPoints && activeLoyalty?.isEnabled && walletBalance > 0
        ? computeOnlinePointsPreview({
            billTotal: totalEstimate,
            pointsBalance: walletBalance,
            requestedPoints: requestedBookPoints.trim() ? Number(requestedBookPoints) : null,
            program: activeLoyalty,
          })
        : null;

    setSubmitting(true);
    setBookError(null);
    try {
      if (bookPayMode === "PAY_ONLINE") {
        const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/checkout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationCode,
            kind: "APPOINTMENT_PREPAY",
            country: selectedCountry || spa.visitorCountry || undefined,
            customerName,
            customerPhone,
            customerEmail: customerEmail.trim(),
            redeemPoints: pointsPreview && pointsPreview.pointsUsed > 0 ? pointsPreview.pointsUsed : undefined,
            giftCardCode: appliedBookGiftCard?.code ?? undefined,
            appointment: {
              spaServiceId: selectedService.id,
              variantId: selectedVariant?.id ?? null,
              addonIds: selectedAddons.map((a) => a.id),
              therapistId: chosenSlot.therapistId,
              roomId: chosenSlot.roomId,
              resourceId: chosenSlot.resourceId ?? null,
              equipmentId: selectedEquipmentId || null,
              deliveryMode,
              deliveryAddress:
                deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
                  ? deliveryAddress.trim()
                  : null,
              deliveryZoneId:
                deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
                  ? selectedDeliveryZoneId || null
                  : null,
              guestCount: selectedService.isConsultation ? 1 : guestCount,
              groupMode: selectedService.isConsultation ? "SEQUENTIAL" : groupMode,
              scheduledStartIso: chosenSlot.startIso,
              customerType: effectiveCustomerType,
              roomNumber: effectiveCustomerType === "HOTEL_GUEST" ? roomNumber : null,
              notes: notes?.trim() || null,
              consultationChannel: selectedService.isConsultation ? consultationChannel : null,
              intakes: intakesForSubmit,
              consents: consentsForSubmit,
              patchTestDate: patchTestDate || null,
            },
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Unable to initialize online payment");
        if (json.instantPaidByPoints && json.receipt?.appointment) {
          setAppliedBookGiftCard(null);
          setBookGiftCardInput("");
          setBookGiftCardError(null);
          setConfirmed({
            appointmentNumber: json.receipt.appointment.appointmentNumber,
            serviceName: json.receipt.appointment.serviceName,
            scheduledStart: json.receipt.appointment.scheduledStart,
            confirmationIcs: json.receipt.appointment.confirmationIcs,
            consultationRoomId: json.receipt.appointment.consultationRoomId ?? null,
            consultationAccessToken: json.receipt.appointment.consultationAccessToken ?? null,
          });
          void refreshPortal();
          return;
        }
        window.location.href = json.authorizationUrl;
        return;
      }

      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationCode,
          spaServiceId: selectedService.id,
          variantId: selectedVariant?.id ?? null,
          addonIds: selectedAddons.map((a) => a.id),
          therapistId: chosenSlot.therapistId,
          roomId: chosenSlot.roomId,
          resourceId: chosenSlot.resourceId ?? null,
          equipmentId: selectedEquipmentId || null,
          deliveryMode,
          deliveryAddress:
            deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
              ? deliveryAddress.trim()
              : null,
          deliveryZoneId:
            deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
              ? selectedDeliveryZoneId || null
              : null,
          guestCount: selectedService.isConsultation ? 1 : guestCount,
          groupMode: selectedService.isConsultation ? "SEQUENTIAL" : groupMode,
          scheduledStartIso: chosenSlot.startIso,
          customerType: effectiveCustomerType,
          customerName,
          customerPhone,
          customerEmail: customerEmail || null,
          roomNumber: effectiveCustomerType === "HOTEL_GUEST" ? roomNumber : null,
          notes: notes?.trim() || null,
          consultationChannel: selectedService.isConsultation ? consultationChannel : null,
          intakes: intakesForSubmit,
          consents: consentsForSubmit,
          patchTestDate: patchTestDate || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to complete booking");
      setConfirmed({
        appointmentNumber: json.appointment.appointmentNumber,
        serviceName: json.appointment.serviceName,
        scheduledStart: json.appointment.scheduledStart,
        confirmationIcs: json.confirmationIcs,
        consultationRoomId: json.consultationRoomId ?? json.appointment?.consultationRoomId ?? null,
        consultationAccessToken: json.consultationAccessToken ?? json.appointment?.consultationAccessToken ?? null,
        arrivalPin: json.arrivalPin ?? json.appointment?.arrivalPin ?? null,
      });
      void refreshPortal();
    } catch (err) {
      setBookError(err instanceof Error ? err.message : "Booking failed");
    } finally {
      setSubmitting(false);
    }
  }

  const theme: SpaPortalTheme =
    fromCategory === "barber"
      ? "barber"
      : fromCategory === "salon"
        ? "salon"
        : fromCategory === "beauty-maintenance"
          ? "beauty"
          : fromCategory === "consultations"
            ? "consult"
            : "default";

  const backPath =
    fromCategory === "barber"
      ? "/barber"
      : fromCategory === "salon"
        ? "/salon"
        : fromCategory === "beauty-maintenance"
          ? "/beauty-maintenance"
          : fromCategory === "consultations"
            ? "/consultations"
            : "/treatments";

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="BOOK"
      theme={theme}
      pageEyebrow="Appointment Booking"
      pageTitle="Reserve"
      backHref={spaPortalHref(slug, backPath, { location: locationCode })}
      hideFab
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <BookingFlowView
        slug={slug}
        spa={spa}
        isInSpaMode={false}
        services={services}
        therapists={therapists}
        equipment={equipment}
        onlinePaymentAvailable={onlinePaymentAvailable}
        loyaltyProgram={loyaltyProgram}
        portalData={portalData}
        selectedServiceId={selectedServiceId}
        onSelectServiceId={(id) => {
          setSelectedServiceId(id);
          setSelectedVariantId(null);
          setSelectedAddonIds([]);
        }}
        selectedVariantId={selectedVariantId}
        onSelectVariantId={setSelectedVariantId}
        selectedAddonIds={selectedAddonIds}
        onToggleAddonId={(id) =>
          setSelectedAddonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
        }
        deliveryMode={deliveryMode}
        onDeliveryModeChange={setDeliveryMode}
        deliveryAddress={deliveryAddress}
        onDeliveryAddressChange={(v) => {
          setDeliveryAddress(v);
          if (selectedDeliveryZoneId) setSelectedDeliveryZoneId("");
        }}
        selectedDeliveryZoneId={selectedDeliveryZoneId}
        onDeliveryZoneIdChange={setSelectedDeliveryZoneId}
        onSelectedCountryChange={setSelectedCountry}
        guestCount={guestCount}
        onGuestCountChange={setGuestCount}
        groupMode={groupMode}
        onGroupModeChange={setGroupMode}
        selectedEquipmentId={selectedEquipmentId}
        onEquipmentChange={setSelectedEquipmentId}
        preferredTherapistId={preferredTherapistId}
        onPreferredTherapistChange={setPreferredTherapistId}
        consultationChannel={consultationChannel}
        onConsultationChannelChange={setConsultationChannel}
        dateStr={dateStr}
        onDateChange={setDateStr}
        slots={slots}
        loadingSlots={loadingSlots}
        chosenSlot={chosenSlot}
        onChooseSlot={setChosenSlot}
        customerType={customerType}
        onCustomerTypeChange={setCustomerType}
        roomNumber={roomNumber}
        onRoomNumberChange={setRoomNumber}
        customerName={customerName}
        onCustomerNameChange={setCustomerName}
        customerPhone={customerPhone}
        onCustomerPhoneChange={setCustomerPhone}
        customerEmail={customerEmail}
        onCustomerEmailChange={setCustomerEmail}
        notes={notes}
        onNotesChange={setNotes}
        intakeValues={intakeValues}
        onIntakeChange={(k, v) => setIntakeValues((prev) => ({ ...prev, [k]: v }))}
        consentSigned={consentSigned}
        onConsentChange={(id, v) => setConsentSigned((prev) => ({ ...prev, [id]: v }))}
        patchTestDate={patchTestDate}
        onPatchTestDateChange={setPatchTestDate}
        bookPayMode={bookPayMode}
        onBookPayModeChange={setBookPayMode}
        useBookPoints={useBookPoints}
        onUseBookPointsChange={setUseBookPoints}
        requestedBookPoints={requestedBookPoints}
        onRequestedBookPointsChange={setRequestedBookPoints}
        bookGiftCardInput={bookGiftCardInput}
        onBookGiftCardInputChange={(v) => {
          setBookGiftCardInput(v);
          if (bookGiftCardError) setBookGiftCardError(null);
        }}
        appliedBookGiftCard={appliedBookGiftCard}
        bookGiftCardError={bookGiftCardError}
        checkingBookGiftCard={checkingBookGiftCard}
        onApplyBookGiftCard={async () => {
          const code = bookGiftCardInput.trim();
          if (!code) return;
          setCheckingBookGiftCard(true);
          setBookGiftCardError(null);
          try {
            const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/gift-cards/validate`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code, locationCode: spa.code || undefined }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json?.ok) {
              setAppliedBookGiftCard(null);
              setBookGiftCardError(json?.error || "Invalid or inactive gift card code.");
              return;
            }
            setAppliedBookGiftCard({
              code: String(json.code),
              remainingBalance: Number(json.remainingBalance || 0),
            });
          } catch {
            setBookGiftCardError("Could not validate gift card code right now.");
          } finally {
            setCheckingBookGiftCard(false);
          }
        }}
        onRemoveBookGiftCard={() => {
          setAppliedBookGiftCard(null);
          setBookGiftCardInput("");
          setBookGiftCardError(null);
        }}
        submitting={submitting}
        bookError={bookError}
        confirmed={confirmed}
        onResetConfirmed={() => {
          setConfirmed(null);
          void fetchSlots();
        }}
        onSubmit={handleConfirmBooking}
        onBack={() => router.push(spaPortalHref(slug, backPath, { location: locationCode }))}
      />
    </SpaPortalShell>
  );
}
