"use client";

import React, { useMemo } from "react";
import {
  SPA_ASSETS,
  fmtNaira,
  statusBadgeClass,
  type PortalData,
  type ServiceItem,
  type SpaInfo,
  type TherapistItem,
} from "./types";
import {
  IconChat,
  IconClock,
  IconPhone,
  IconStar,
  IconVideo,
  IconCalendar,
  IconLifeBuoy,
} from "./Icons";

type ConsultationViewProps = {
  slug: string;
  spa: SpaInfo;
  services: ServiceItem[];
  therapists: TherapistItem[];
  portalData: PortalData | null;
  onBookService: (service: ServiceItem, preferredTherapistId?: string) => void;
  onOpenSupport: () => void;
};

export function ConsultationView({
  slug,
  spa,
  services,
  therapists,
  portalData,
  onBookService,
  onOpenSupport,
}: ConsultationViewProps) {
  const consultationServices = useMemo(
    () => services.filter((s) => Boolean(s.isConsultation)),
    [services],
  );

  const consultants = useMemo(() => {
    const flagged = therapists.filter((t) => Boolean(t.isConsultant));
    return flagged.length > 0 ? flagged : therapists;
  }, [therapists]);

  const activeRooms = useMemo(
    () =>
      (portalData?.appointments ?? []).filter(
        (a) => a.consultationRoom && !["CANCELLED", "NO_SHOW", "ENDED"].includes(a.consultationRoom.status),
      ),
    [portalData],
  );

  return (
    <div className="space-y-6 pb-4">
      {/* Hero */}
      <section className="spa-rise relative overflow-hidden rounded-[26px] shadow-[0_22px_48px_-28px_rgba(16,32,26,0.45)]">
        <img
          src={SPA_ASSETS.consultation}
          alt="Private Wellness Consultation"
          className="h-48 w-full object-cover sm:h-56"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#102019]/90 via-[#102019]/50 to-[#102019]/15"
        />
        <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-7">
          <span className="spa-eyebrow text-[#e5cfa4]">Private advisory</span>
          <h1 className="spa-display mt-1 text-3xl font-semibold leading-tight text-white sm:text-4xl">
            Speak with a specialist
          </h1>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-white/80 sm:text-sm">
            Book a virtual video, voice, chat or in-person consultation for skincare plans, treatment guidance, and wellness programs.
          </p>
        </div>
      </section>

      {/* Active consultation rooms */}
      {activeRooms.length > 0 && (
        <section className="space-y-3">
          <span className="spa-eyebrow text-[color:var(--brand-text)]">Your upcoming consultations</span>
          <div className="space-y-3">
            {activeRooms.map((appt) => {
              const room = appt.consultationRoom!;
              return (
                <div key={appt.id} className="spa-ink-panel p-5">
                  <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={statusBadgeClass(room.status)}>{room.status}</span>
                        <span className="spa-badge spa-badge-dark">
                          {room.channel === "VIDEO" ? <IconVideo className="h-3 w-3" /> : room.channel === "VOICE" ? <IconPhone className="h-3 w-3" /> : <IconChat className="h-3 w-3" />}
                          {room.channel}
                        </span>
                      </div>
                      <h3 className="spa-display mt-2 text-2xl font-semibold text-white">
                        {appt.treatments[0]?.name || "Consultation"}
                      </h3>
                      <p className="mt-1 text-xs text-white/75">
                        {new Date(room.scheduledStart).toLocaleString([], {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                        {appt.treatments[0]?.therapist ? ` · ${appt.treatments[0].therapist}` : ""}
                      </p>
                    </div>
                    <a
                      href={`/spa-book/${encodeURIComponent(slug)}/consultations/${room.id}/waiting`}
                      className="spa-button spa-button-light spa-button-sm self-start sm:self-center"
                    >
                      Enter waiting room
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Channel highlights */}
      <section className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
        {[
          { icon: IconVideo, title: "Video", desc: "Face-to-face HD" },
          { icon: IconPhone, title: "Voice", desc: "Private audio call" },
          { icon: IconChat, title: "Live Chat", desc: "Instant messaging" },
        ].map((item) => (
          <div key={item.title} className="spa-surface flex flex-col items-center p-3.5 text-center sm:p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              <item.icon className="h-5 w-5" />
            </span>
            <span className="mt-2 text-xs font-bold text-[color:var(--ink)]">{item.title}</span>
            <span className="mt-0.5 text-[10px] text-[color:var(--muted)]">{item.desc}</span>
          </div>
        ))}
      </section>

      {/* Consultation services */}
      <section className="space-y-3">
        <div>
          <span className="spa-eyebrow text-[color:var(--champagne)]">Available sessions</span>
          <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
            Book a consultation
          </h2>
        </div>

        {consultationServices.length > 0 ? (
          <div className="grid gap-3.5 sm:grid-cols-2">
            {consultationServices.map((svc) => (
              <div key={svc.id} className="spa-surface flex flex-col justify-between gap-4 p-5">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {svc.consultationTier && (
                      <span className="spa-badge spa-badge-gold">{svc.consultationTier}</span>
                    )}
                    {(svc.consultationChannels?.length ? svc.consultationChannels : ["CHAT"]).map((ch) => (
                      <span key={ch} className="spa-badge spa-badge-soft">
                        {ch}
                      </span>
                    ))}
                  </div>
                  <h3 className="spa-display mt-2.5 text-2xl font-semibold text-[color:var(--ink)]">{svc.name}</h3>
                  {svc.description && (
                    <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)]">{svc.description}</p>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-[color:var(--line)] pt-3.5">
                  <div>
                    <div className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                      {svc.price === 0 ? "Complimentary" : fmtNaira(svc.price)}
                    </div>
                    <div className="inline-flex items-center gap-1 text-[11px] text-[color:var(--muted)]">
                      <IconClock className="h-3 w-3" /> {svc.durationMinutes} min
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onBookService(svc)}
                    className="spa-button spa-button-ink spa-button-sm"
                  >
                    <IconCalendar className="h-3.5 w-3.5" /> Schedule
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="spa-surface p-6 text-center">
            <p className="text-sm font-semibold text-[color:var(--ink)]">
              Direct specialist consultations are available through our reception desk.
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
              Reach out to {spa.name} for personalized treatment advice, skincare planning, or pre-booking guidance.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {spa.phone && (
                <a href={`tel:${spa.phone}`} className="spa-button spa-button-outline spa-button-sm">
                  <IconPhone className="h-3.5 w-3.5" /> Call now
                </a>
              )}
              <button type="button" onClick={onOpenSupport} className="spa-button spa-button-ink spa-button-sm">
                <IconLifeBuoy className="h-3.5 w-3.5" /> Request consultation
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Specialists directory */}
      {consultants.length > 0 && (
        <section className="space-y-3">
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">Available specialists</span>
            <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
              Choose your consultant
            </h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {consultants.map((t) => {
              const initials = t.displayName
                .split(/\s+/)
                .map((p) => p[0])
                .join("")
                .slice(0, 2)
                .toUpperCase();
              const defaultSvc = consultationServices[0] || services[0];
              return (
                <div key={t.id} className="spa-surface flex items-start gap-3.5 p-4">
                  {t.consultantPhotoUrl ? (
                    <img
                      src={t.consultantPhotoUrl}
                      alt={t.displayName}
                      className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-[color:var(--champagne-line)]"
                    />
                  ) : (
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-base font-bold text-[color:var(--brand-text)] ring-2 ring-[color:var(--champagne-line)]">
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate text-sm font-bold text-[color:var(--ink)]">{t.displayName}</h3>
                      {t.consultantRatingAvg != null && (t.consultantRatingCount ?? 0) > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold text-[#8a6320]">
                          <IconStar className="h-3 w-3 text-[#c89b46]" />
                          {t.consultantRatingAvg.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[color:var(--muted)]">
                      {t.consultantBio || t.bio || t.specialties?.join(" · ") || "Wellness & Spa Specialist"}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {t.languages && t.languages.length > 0 && (
                        <span className="spa-badge spa-badge-ink">{t.languages.slice(0, 2).join(", ")}</span>
                      )}
                      {defaultSvc && (
                        <button
                          type="button"
                          onClick={() => onBookService(defaultSvc, t.id)}
                          className="spa-button spa-button-soft spa-button-sm ml-auto min-h-[34px] px-3 text-[11px]"
                        >
                          Book with {t.displayName.split(" ")[0]}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
