"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  spaPortalHref,
  statusBadgeClass,
  type ServiceItem,
  type SpaInfo,
  type SupportTicketItem,
  type TherapistItem,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { ConsultationView } from "./ConsultationView";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import { IconCalendar, IconChat } from "./Icons";

type ConsultationsPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
};

export function ConsultationsPageClient({
  slug,
  locationCode,
  spa,
  locations,
  services,
  therapists,
}: ConsultationsPageClientProps) {
  const router = useRouter();
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const [requests, setRequests] = useState<SupportTicketItem[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(false);

  useEffect(() => {
    if (!portalData?.authenticated) {
      setRequests([]);
      return;
    }
    let active = true;
    setLoadingReqs(true);
    fetch(
      `/api/public/spa/${encodeURIComponent(slug)}/support?location=${encodeURIComponent(locationCode)}&scope=CONSULTATION`,
    )
      .then((r) => (r.ok ? r.json() : { tickets: [] }))
      .then((json) => {
        if (active && Array.isArray(json.tickets)) setRequests(json.tickets);
      })
      .catch(() => {
        if (active) setRequests([]);
      })
      .finally(() => {
        if (active) setLoadingReqs(false);
      });
    return () => {
      active = false;
    };
  }, [portalData?.authenticated, slug, locationCode]);

  const pastConsults = (portalData?.appointments ?? []).filter(
    (a) =>
      (a.consultationRoom || a.consultationChannel || a.treatments.some((t) => t.isConsultation)) &&
      ["COMPLETED", "CANCELLED", "NO_SHOW"].includes(a.status.toUpperCase()),
  );

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="CONSULTATIONS"
      theme="consult"
      pageEyebrow="Private Advisory"
      pageTitle="Consultations"
      hideFab
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-8 pb-4">
        <ConsultationView
          slug={slug}
          selectedLocCode={locationCode}
          spa={spa}
          services={services}
          therapists={therapists}
          portalData={portalData}
          onBookService={(service, preferredTherapistId) => {
            router.push(
              spaPortalHref(slug, "/book", {
                location: locationCode,
                serviceId: service.id,
                therapistId: preferredTherapistId || undefined,
                from: "consultations",
              }),
            );
          }}
          onOpenSupport={() =>
            router.push(spaPortalHref(slug, "/support", { location: locationCode }))
          }
        />

        {/* Consultation History (Appointments + Submitted Requests) */}
        {portalData?.authenticated && (pastConsults.length > 0 || requests.length > 0 || loadingReqs) && (
          <section className="space-y-3.5">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Your history</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                Past consultations &amp; requests
              </h2>
            </div>

            {loadingReqs ? (
              <div className="spa-skeleton h-20 w-full" />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {pastConsults.map((appt) => (
                  <div key={appt.id} className="spa-surface space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[color:var(--muted)]">
                        {appt.appointmentNumber}
                      </span>
                      <span className={statusBadgeClass(appt.status)}>{appt.status}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm font-bold text-[color:var(--ink)]">
                      <IconCalendar className="h-4 w-4 text-[color:var(--brand-text)]" />
                      {appt.treatments[0]?.name || "Consultation"}
                    </div>
                    <div className="text-xs text-[color:var(--muted)]">
                      {new Date(appt.scheduledStart).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                      {appt.treatments[0]?.therapist ? ` · ${appt.treatments[0].therapist}` : ""}
                    </div>
                  </div>
                ))}

                {requests.map((req) => (
                  <div key={req.id} className="spa-surface space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[color:var(--muted)]">
                        {req.number}
                      </span>
                      <span className={statusBadgeClass(req.status)}>{req.status}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm font-bold text-[color:var(--ink)]">
                      <IconChat className="h-4 w-4 text-[color:var(--champagne)]" />
                      <span className="truncate">{req.subject}</span>
                    </div>
                    <div className="text-xs text-[color:var(--muted)]">
                      {req.channelLabel || "Consultation request"}
                      {req.preferredSpecialistName ? ` · ${req.preferredSpecialistName}` : ""}
                      {req.preferredDate ? ` · ${req.preferredDate}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </SpaPortalShell>
  );
}
