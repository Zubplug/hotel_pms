"use client";

import React, { useMemo, useState } from "react";
import {
  SPA_ASSETS,
  extractTherapistExperience,
  fmtNaira,
  formatConsultChannelLabel,
  formatWorkingDaysSummary,
  getTherapistRateInfo,
  getTherapistSummary,
  statusBadgeClass,
  type PortalData,
  type ServiceItem,
  type SpaInfo,
  type TherapistItem,
} from "./types";
import {
  IconCalendar,
  IconChat,
  IconClock,
  IconPhone,
  IconPin,
  IconShield,
  IconStar,
  IconVideo,
} from "./Icons";
import {
  ConsultationRequestSheet,
  type ConsultationRequestChannel,
} from "./ConsultationRequestSheet";
import { SpecialistAvatar, SpecialistProfileModal } from "./SpecialistCard";

type ConsultationViewProps = {
  slug: string;
  selectedLocCode: string;
  spa: SpaInfo;
  services: ServiceItem[];
  therapists: TherapistItem[];
  portalData: PortalData | null;
  onBookService: (service: ServiceItem, preferredTherapistId?: string) => void;
  onOpenSupport: () => void;
};

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Share your goals",
    desc: "Book an available consultation slot or submit a consultation request with your preferred format, focus area, and timing.",
  },
  {
    step: "02",
    title: "Specialist confirmation",
    desc: "Our team reviews your notes and confirms your appointment by email or phone. Online sessions include a private portal room link.",
  },
  {
    step: "03",
    title: "Connect & get your plan",
    desc: "Join via video, voice, or live chat right from your browser—or visit us at the sanctuary—to receive tailored treatment and care advice.",
  },
] as const;

export function ConsultationView({
  slug,
  selectedLocCode,
  spa,
  services,
  therapists,
  portalData,
  onBookService,
  onOpenSupport,
}: ConsultationViewProps) {
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestChannel, setRequestChannel] = useState<ConsultationRequestChannel>("VIDEO");
  const [requestSpecialistId, setRequestSpecialistId] = useState("");
  const [profileTherapist, setProfileTherapist] = useState<TherapistItem | null>(null);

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

  function openRequestForm(channel: ConsultationRequestChannel = "VIDEO", specialistId = "") {
    setRequestChannel(channel);
    setRequestSpecialistId(specialistId);
    setRequestOpen(true);
  }

  function scrollToSection(id: string) {
    if (typeof document === "undefined") return;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="space-y-6 pb-4">
      {/* Hero */}
      <section className="spa-rise relative overflow-hidden rounded-[26px] shadow-[0_22px_48px_-28px_rgba(16,32,26,0.45)]">
        <img
          src={SPA_ASSETS.consultation}
          alt="Private Wellness Consultation"
          className="absolute inset-0 h-full w-full object-cover"
          loading="eager"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#102019]/92 via-[#102019]/58 to-[#102019]/22"
        />
        <div className="relative flex min-h-[230px] flex-col justify-end gap-4 p-5 sm:min-h-[260px] sm:p-7">
          <div>
            <span className="spa-eyebrow text-[#e5cfa4]">Private advisory</span>
            <h1 className="spa-display mt-1 text-3xl font-semibold leading-tight text-white sm:text-4xl">
              Speak with a specialist
            </h1>
            <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-white/85 sm:text-sm">
              Book a virtual video, voice, live chat, or in-person consultation for skincare plans, treatment guidance, and wellness programs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {consultationServices.length > 0 ? (
              <button
                type="button"
                onClick={() => scrollToSection("available-consultations")}
                className="spa-button spa-button-light spa-button-sm px-5"
              >
                <IconCalendar className="h-3.5 w-3.5" /> Book a session
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openRequestForm("VIDEO")}
                className="spa-button spa-button-light spa-button-sm px-5"
              >
                <IconCalendar className="h-3.5 w-3.5" /> Request consultation
              </button>
            )}
            <button
              type="button"
              onClick={() => scrollToSection("how-consultations-work")}
              className="spa-button spa-button-ghost-light spa-button-sm px-4"
            >
              How it works
            </button>
          </div>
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
                          {room.channel === "VIDEO" ? (
                            <IconVideo className="h-3 w-3" />
                          ) : room.channel === "VOICE" ? (
                            <IconPhone className="h-3 w-3" />
                          ) : (
                            <IconChat className="h-3 w-3" />
                          )}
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
                      href={`/spa-book/${encodeURIComponent(slug)}/consultations/${room.id}/waiting${room.accessToken ? `?token=${encodeURIComponent(room.accessToken)}` : ""}`}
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

      {/* Channel highlights (clickable to start a request in that format) */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3.5">
        {(
          [
            { value: "VIDEO", icon: IconVideo, title: "Video Call", desc: "Face-to-face online" },
            { value: "VOICE", icon: IconPhone, title: "Voice Call", desc: "Private audio call" },
            { value: "CHAT", icon: IconChat, title: "Live Chat", desc: "Guided messaging" },
            { value: "IN_PERSON", icon: IconPin, title: "In-Person", desc: "At the sanctuary" },
          ] as const
        ).map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => openRequestForm(item.value)}
            className="spa-surface group flex flex-col items-center p-3.5 text-center transition hover:border-[color:var(--brand-line)] sm:p-4"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] transition group-hover:bg-[color:var(--brand-deep)] group-hover:text-white">
              <item.icon className="h-5 w-5" />
            </span>
            <span className="mt-2 text-xs font-bold text-[color:var(--ink)]">{item.title}</span>
            <span className="mt-0.5 text-[10px] leading-snug text-[color:var(--muted)]">{item.desc}</span>
          </button>
        ))}
      </section>

      {/* Consultation services or direct request form trigger */}
      <section id="available-consultations" className="scroll-mt-24 space-y-3">
        <div>
          <span className="spa-eyebrow text-[color:var(--champagne)]">Available sessions</span>
          <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
            Book a consultation
          </h2>
        </div>

        {consultationServices.length > 0 ? (
          <div className="space-y-3.5">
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

            <div className="spa-surface flex flex-col gap-3 bg-[linear-gradient(135deg,#f6efe2_0%,#ffffff_100%)] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-[color:var(--ink)]">Need a custom time or callback?</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[color:var(--muted)]">
                  Submit a consultation request with your goals and preferred schedule, and our specialist team will reach out to confirm.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openRequestForm("VIDEO")}
                className="spa-button spa-button-outline spa-button-sm shrink-0"
              >
                <IconChat className="h-3.5 w-3.5" /> Request consultation
              </button>
            </div>
          </div>
        ) : (
          <div className="spa-surface bg-[linear-gradient(155deg,#ffffff_0%,#f8f2e7_100%)] p-6 sm:p-7">
            <div className="mx-auto max-w-lg text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                <IconChat className="h-5 w-5" />
              </span>
              <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                Request a private consultation
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)] sm:text-sm">
                Tell us your preferred format (video, voice, chat, or in-person), focus area, and best time. Our specialists at {spa.name} will confirm your session directly.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openRequestForm("VIDEO")}
                  className="spa-button spa-button-ink spa-button-sm px-5"
                >
                  <IconCalendar className="h-3.5 w-3.5" /> Request consultation
                </button>
                {spa.phone && (
                  <a href={`tel:${spa.phone}`} className="spa-button spa-button-outline spa-button-sm">
                    <IconPhone className="h-3.5 w-3.5" /> Call reception
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* How consultations work */}
      <section id="how-consultations-work" className="scroll-mt-24 space-y-3">
        <div>
          <span className="spa-eyebrow text-[color:var(--champagne)]">How it works</span>
          <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
            How consultations are done
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {HOW_IT_WORKS_STEPS.map((item) => (
            <div key={item.step} className="spa-surface flex flex-col gap-2 p-5">
              <span className="spa-display text-2xl font-semibold leading-none text-[color:var(--champagne)]">
                {item.step}
              </span>
              <h3 className="text-sm font-bold text-[color:var(--ink)]">{item.title}</h3>
              <p className="text-xs leading-relaxed text-[color:var(--muted)]">{item.desc}</p>
            </div>
          ))}
        </div>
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
          <div className="grid gap-3.5 sm:grid-cols-2">
            {consultants.map((t) => {
              const consultSvc = consultationServices[0] || null;
              const rawCh = (t.consultationChannels?.[0] || "").toUpperCase();
              const preferredCh: ConsultationRequestChannel =
                rawCh === "VOICE" || rawCh === "CHAT" || rawCh === "IN_PERSON" ? rawCh : "VIDEO";
              const experience = extractTherapistExperience(t);
              const rate = getTherapistRateInfo(t, services, { consultationsOnly: true });
              const schedule = formatWorkingDaysSummary(t.workingDays);
              const summary = getTherapistSummary(t, true);
              const hasRating = t.consultantRatingAvg != null && (t.consultantRatingCount ?? 0) > 0;
              const firstName = t.displayName.split(" ")[0] || t.displayName;
              return (
                <div key={t.id} className="spa-surface flex min-w-0 flex-col gap-3.5 p-4 transition hover:border-[color:var(--champagne)]">
                  <div className="flex items-start gap-3.5">
                    <button
                      type="button"
                      onClick={() => setProfileTherapist(t)}
                      className="shrink-0 focus:outline-none"
                      aria-label={`View ${t.displayName}'s profile`}
                    >
                      <SpecialistAvatar therapist={t} size="lg" accent="spa" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-[color:var(--ink)]">{t.displayName}</h3>
                          <p className="mt-0.5 truncate text-[11px] font-semibold text-[color:var(--brand-text)]">
                            {t.specialties?.[0] || "Wellness Consultant"}
                          </p>
                        </div>
                        {hasRating && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[color:var(--champagne-soft)] px-2 py-0.5 text-[11px] font-bold text-[#8a6320]">
                            <IconStar className="h-3 w-3 text-[#c89b46]" />
                            {t.consultantRatingAvg!.toFixed(1)}
                            <span className="font-normal opacity-75">({t.consultantRatingCount})</span>
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {t.isConsultant && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--brand-text)]">
                            <IconShield className="h-2.5 w-2.5" /> Verified
                          </span>
                        )}
                        {experience && (
                          <span className="rounded-full border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] px-2 py-0.5 text-[10px] font-bold text-[#7c5c22]">
                            {experience}
                          </span>
                        )}
                        {rate && (
                          <span className="rounded-full border border-[color:var(--line)] bg-white px-2 py-0.5 text-[10px] font-bold tabular-nums text-[color:var(--ink)]">
                            {rate.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {summary && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-[color:var(--muted)]">{summary}</p>
                  )}

                  {t.specialties && t.specialties.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {t.specialties.slice(0, 4).map((sp) => (
                        <span key={sp} className="spa-badge spa-badge-ink">
                          {sp}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[color:var(--muted)]">
                    {t.consultationChannels && t.consultationChannels.length > 0 && (
                      <span>{t.consultationChannels.map(formatConsultChannelLabel).join(" · ")}</span>
                    )}
                    {t.languages && t.languages.length > 0 && (
                      <span>• {t.languages.slice(0, 3).join(", ")}</span>
                    )}
                    {schedule && <span>• {schedule}</span>}
                  </div>

                  <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-[color:var(--line)] pt-3">
                    <button
                      type="button"
                      onClick={() => setProfileTherapist(t)}
                      className="spa-button spa-button-outline spa-button-sm min-h-[36px] px-3 text-[11px]"
                    >
                      View profile
                    </button>
                    {consultSvc ? (
                      <button
                        type="button"
                        onClick={() => onBookService(consultSvc, t.id)}
                        className="spa-button spa-button-soft spa-button-sm ml-auto min-h-[36px] flex-1 px-3 text-[11px] sm:flex-none"
                      >
                        Book with {firstName}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openRequestForm(preferredCh, t.id)}
                        className="spa-button spa-button-soft spa-button-sm ml-auto min-h-[36px] flex-1 px-3 text-[11px] sm:flex-none"
                      >
                        Consult {firstName}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Subtle note distinguishing general support from consultations */}
      <p className="pt-1 text-center text-[11px] text-[color:var(--muted)]">
        Have a question about an existing booking, payment, or retail order?{" "}
        <button type="button" onClick={onOpenSupport} className="spa-link">
          Contact support
        </button>
      </p>

      <SpecialistProfileModal
        therapist={profileTherapist}
        services={services}
        consultationsOnly={consultationServices.length > 0}
        onClose={() => setProfileTherapist(null)}
        onBook={consultationServices.length > 0 ? (svc, tId) => onBookService(svc, tId) : undefined}
        onConsult={(th) => {
          const rawCh = (th.consultationChannels?.[0] || "").toUpperCase();
          const preferredCh: ConsultationRequestChannel =
            rawCh === "VOICE" || rawCh === "CHAT" || rawCh === "IN_PERSON" ? rawCh : "VIDEO";
          openRequestForm(preferredCh, th.id);
        }}
      />

      <ConsultationRequestSheet
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        slug={slug}
        selectedLocCode={selectedLocCode}
        spa={spa}
        consultants={consultants}
        consultationServices={consultationServices}
        portalData={portalData}
        initialChannel={requestChannel}
        initialSpecialistId={requestSpecialistId}
      />
    </div>
  );
}
