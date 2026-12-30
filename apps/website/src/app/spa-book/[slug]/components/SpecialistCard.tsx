"use client";

import React, { useEffect, useRef, useState } from "react";
import { translateBadge } from "@/lib/spa-i18n";
import { useSpaLocale } from "./SpaLocaleProvider";
import {
  extractTherapistExperience,
  fmtNaira,
  formatConsultChannelLabel,
  formatWorkingDaysSummary,
  formatWorkingHoursSummary,
  getTherapistInitials,
  getTherapistQualifiedServices,
  getTherapistRateInfo,
  getTherapistSummary,
  type ServiceItem,
  type TherapistItem,
} from "./types";
import {
  IconCalendar,
  IconChat,
  IconChevronRight,
  IconClock,
  IconPhone,
  IconShield,
  IconStar,
  IconVideo,
  IconX,
} from "./Icons";

function ChannelIcon({ channel, className = "h-3 w-3" }: { channel: string; className?: string }) {
  const upper = (channel || "").toUpperCase();
  if (upper === "VIDEO") return <IconVideo className={className} />;
  if (upper === "VOICE") return <IconPhone className={className} />;
  return <IconChat className={className} />;
}

export function SpecialistAvatar({
  therapist,
  size = "md",
  shape = "circle",
  accent = "spa",
  active = false,
}: {
  therapist: Pick<TherapistItem, "displayName" | "consultantPhotoUrl">;
  size?: "sm" | "md" | "lg" | "xl";
  shape?: "circle" | "rounded";
  accent?: "spa" | "salon" | "barber" | "beauty";
  active?: boolean;
}) {
  const dims =
    size === "sm"
      ? "h-11 w-11 text-xs"
      : size === "md"
        ? "h-14 w-14 text-sm"
        : size === "lg"
          ? "h-16 w-16 text-base"
          : "h-20 w-20 text-xl";
  const radius = shape === "rounded" ? "rounded-2xl" : "rounded-full";
  const ringClass =
    accent === "barber"
      ? "ring-2 ring-[#cfa668]/45"
      : accent === "salon"
        ? active
          ? "ring-2 ring-white/40"
          : "ring-2 ring-[#ebd2c6]"
        : accent === "beauty"
          ? active
            ? "ring-2 ring-white/40"
            : "ring-2 ring-[#ebd0d8]"
          : "ring-2 ring-[color:var(--champagne-line)]";
  const fallbackBg =
    accent === "barber"
      ? "bg-[#cfa668]/15 text-[#e6c284]"
      : accent === "salon"
        ? active
          ? "bg-white/20 text-white"
          : "bg-[#f5e6df] text-[#7d4e3f]"
        : accent === "beauty"
          ? active
            ? "bg-white/20 text-white"
            : "bg-[#f4dfe5] text-[#7d4252]"
          : "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]";

  const [imgError, setImgError] = useState(false);

  if (therapist.consultantPhotoUrl && !imgError) {
    return (
      <img
        src={therapist.consultantPhotoUrl}
        alt={therapist.displayName}
        loading="lazy"
        onError={() => setImgError(true)}
        className={`${dims} ${radius} shrink-0 object-cover object-top ${ringClass}`}
      />
    );
  }
  return (
    <span
      className={`flex ${dims} ${radius} shrink-0 items-center justify-center font-bold tracking-wide ${fallbackBg} ${ringClass}`}
    >
      {getTherapistInitials(therapist.displayName)}
    </span>
  );
}

/**
 * Full luxury profile modal / bottom-sheet for any therapist, stylist, barber,
 * technician, or virtual consultant. Shows portrait, bio, experience, rating,
 * languages, schedule, consultation channels, qualified services & rates, and
 * direct booking actions.
 */
export function SpecialistProfileModal({
  therapist,
  services,
  onClose,
  onBook,
  onConsult,
  consultationsOnly = false,
  accent = "spa",
}: {
  therapist: TherapistItem | null;
  services: ServiceItem[];
  onClose: () => void;
  onBook?: (service: ServiceItem, therapistId: string) => void;
  onConsult?: (therapist: TherapistItem) => void;
  consultationsOnly?: boolean;
  accent?: "spa" | "salon" | "barber" | "beauty";
}) {
  const { t } = useSpaLocale();
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const carouselRef = useRef<HTMLDivElement | null>(null);

  const galleryPhotos = therapist
    ? (
        therapist.photos && therapist.photos.length > 0
          ? therapist.photos
          : therapist.consultantPhotoUrl
            ? [therapist.consultantPhotoUrl]
            : []
      ).slice(0, 5)
    : [];

  useEffect(() => {
    setActivePhotoIdx(0);
    if (carouselRef.current) {
      carouselRef.current.scrollTo({ left: 0, behavior: "auto" });
    }
  }, [therapist?.id]);

  const goToPhoto = (nextIdx: number) => {
    if (galleryPhotos.length === 0) return;
    const bounded = (nextIdx + galleryPhotos.length) % galleryPhotos.length;
    setActivePhotoIdx(bounded);
    const el = carouselRef.current;
    if (el) {
      el.scrollTo({ left: bounded * el.clientWidth, behavior: "smooth" });
    }
  };

  useEffect(() => {
    if (!therapist) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (galleryPhotos.length > 1 && e.key === "ArrowRight") {
        goToPhoto(activePhotoIdx + 1);
      } else if (galleryPhotos.length > 1 && e.key === "ArrowLeft") {
        goToPhoto(activePhotoIdx - 1);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [therapist, onClose, activePhotoIdx, galleryPhotos.length]);

  if (!therapist) return null;

  const experience = extractTherapistExperience(therapist);
  const summary = getTherapistSummary(therapist, consultationsOnly || Boolean(therapist.isConsultant));
  const schedule = formatWorkingDaysSummary(therapist.workingDays);
  const hours = formatWorkingHoursSummary(therapist.workingDays);
  const pool = consultationsOnly ? services.filter((s) => s.isConsultation) : services;
  const offeredServices = getTherapistQualifiedServices(therapist, pool);
  const displayServices = offeredServices.length > 0 ? offeredServices : pool;
  const rate = getTherapistRateInfo(therapist, services, { consultationsOnly });
  const firstName = therapist.displayName.split(/\s+/)[0] || therapist.displayName;
  const hasRating =
    therapist.consultantRatingAvg != null && (therapist.consultantRatingCount ?? 0) > 0;
  const isDark = accent === "barber";
  const safePhotoIdx = activePhotoIdx < galleryPhotos.length ? activePhotoIdx : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${therapist.displayName} profile`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] shadow-2xl sm:rounded-[26px] ${
          isDark
            ? "border border-[#cfa668]/30 bg-[#12161d] text-[#f4efe7]"
            : "border border-[color:var(--line)] bg-[#fffdf9] text-[color:var(--ink)]"
        }`}
      >
        {/* Header / Portrait */}
        <div
          className={`relative flex items-start gap-4 border-b p-5 sm:p-6 ${
            isDark
              ? "border-white/10 bg-[linear-gradient(135deg,#1d1912_0%,#12161d_100%)]"
              : "border-[color:var(--line)] bg-[linear-gradient(135deg,#f6efe2_0%,#fffdf9_100%)]"
          }`}
        >
          <SpecialistAvatar
            therapist={therapist}
            size="xl"
            shape={isDark ? "rounded" : "circle"}
            accent={accent}
          />
          <div className="min-w-0 flex-1 pr-8">
            <div className="flex flex-wrap items-center gap-1.5">
              {therapist.isConsultant && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    isDark
                      ? "bg-[#cfa668]/20 text-[#e6c284]"
                      : "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                  }`}
                >
                  <IconShield className="h-3 w-3" /> Consultant
                </span>
              )}
              {experience && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    isDark
                      ? "bg-white/10 text-[#f4efe7]"
                      : "bg-[color:var(--champagne-soft)] text-[#7c5c22]"
                  }`}
                >
                  {experience}
                </span>
              )}
            </div>
            <h2 className="spa-display mt-1.5 break-words text-2xl font-semibold leading-tight">
              {therapist.displayName}
            </h2>
            <p className={`mt-0.5 text-xs ${isDark ? "text-[#b6aea2]" : "text-[color:var(--muted)]"}`}>
              {therapist.specialties?.[0] ||
                (therapist.isConsultant ? "Wellness Consultant" : "Certified Spa Specialist")}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {hasRating && (
                <span
                  className={`inline-flex items-center gap-1 font-bold ${
                    isDark ? "text-[#e6c284]" : "text-[#8a6320]"
                  }`}
                >
                  <IconStar className="h-3.5 w-3.5 text-[#c89b46]" />
                  {therapist.consultantRatingAvg!.toFixed(1)}
                  <span className="font-normal opacity-75">({therapist.consultantRatingCount})</span>
                </span>
              )}
              {rate && (
                <span className={`font-bold tabular-nums ${isDark ? "text-[#f4efe7]" : "text-[color:var(--ink)]"}`}>
                  {rate.label}
                </span>
              )}
              {therapist.acceptingWalkIns && (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                    isDark ? "text-emerald-300" : "text-[#1f6b52]"
                  }`}
                >
                  • {t("walkInsWelcome")}
                </span>
              )}
            </div>
            {therapist.verificationBadges && therapist.verificationBadges.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {therapist.verificationBadges.map((badge) => (
                  <span
                    key={badge}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      isDark
                        ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                        : "border-emerald-300/80 bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    ✓ {translateBadge(badge, t)}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close specialist profile"
            className={`absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border transition ${
              isDark
                ? "border-white/15 bg-white/5 text-[#f4efe7] hover:bg-white/10"
                : "border-[color:var(--line)] bg-white text-[color:var(--ink)] hover:bg-[color:var(--champagne-soft)]"
            }`}
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {galleryPhotos.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                  Photos ({galleryPhotos.length})
                </h3>
                {galleryPhotos.length > 1 && (
                  <span className="text-[11px] text-[color:var(--muted)]">
                    {safePhotoIdx + 1} / {galleryPhotos.length}
                  </span>
                )}
              </div>
              <div className="relative">
                <div
                  ref={carouselRef}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (!el.clientWidth) return;
                    const idx = Math.round(el.scrollLeft / el.clientWidth);
                    if (idx !== activePhotoIdx && idx >= 0 && idx < galleryPhotos.length) {
                      setActivePhotoIdx(idx);
                    }
                  }}
                  className="flex aspect-[4/3] w-full snap-x snap-mandatory overflow-x-auto scroll-smooth rounded-2xl border border-[color:var(--line)] bg-[#f4efe4] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {galleryPhotos.map((url, idx) => (
                    <div key={`slide-${url}-${idx}`} className="h-full w-full shrink-0 snap-center">
                      <img
                        src={url}
                        alt={`${therapist.displayName} photo ${idx + 1}`}
                        className="h-full w-full object-cover object-top"
                      />
                    </div>
                  ))}
                </div>
                {galleryPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => goToPhoto(safePhotoIdx - 1)}
                      aria-label="Previous photo"
                      className="absolute left-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition hover:bg-black/75"
                    >
                      <IconChevronRight className="h-4 w-4 rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() => goToPhoto(safePhotoIdx + 1)}
                      aria-label="Next photo"
                      className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition hover:bg-black/75"
                    >
                      <IconChevronRight className="h-4 w-4" />
                    </button>
                    <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5">
                      {galleryPhotos.map((_, idx) => (
                        <span
                          key={`dot-${idx}`}
                          className={`h-1.5 rounded-full transition-all ${
                            idx === safePhotoIdx ? "w-4 bg-white" : "w-1.5 bg-white/55"
                          }`}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
              {galleryPhotos.length > 1 && (
                <div className="grid grid-cols-5 gap-2">
                  {galleryPhotos.map((url, idx) => (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      onClick={() => goToPhoto(idx)}
                      className={`relative aspect-square overflow-hidden rounded-xl border-2 transition ${
                        idx === safePhotoIdx
                          ? isDark
                            ? "border-[#cfa668]"
                            : "border-[color:var(--brand-deep)]"
                          : "border-transparent opacity-70 hover:opacity-100"
                      }`}
                    >
                      <img
                        src={url}
                        alt={`${therapist.displayName} thumbnail ${idx + 1}`}
                        className="h-full w-full object-cover object-top"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {summary && (
            <div className="space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                About &amp; Experience
              </h3>
              <p className={`text-sm leading-relaxed ${isDark ? "text-[#d5cec2]" : "text-[color:var(--ink-soft)]"}`}>
                {summary}
              </p>
            </div>
          )}

          {/* Meta details */}
          {(schedule || hours || (therapist.languages && therapist.languages.length > 0)) && (
            <div
              className={`grid gap-3 rounded-2xl border p-3.5 text-xs sm:grid-cols-2 ${
                isDark ? "border-white/10 bg-white/[0.03]" : "border-[color:var(--line)] bg-white"
              }`}
            >
              {(schedule || hours) && (
                <div className="flex items-start gap-2.5">
                  <IconCalendar className="mt-0.5 h-4 w-4 shrink-0 text-[#c89b46]" />
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--muted)]">
                      Availability
                    </div>
                    <div className="mt-0.5 font-semibold">{schedule || "By appointment"}</div>
                    {hours && <div className="text-[11px] opacity-75">{hours}</div>}
                  </div>
                </div>
              )}
              {therapist.languages && therapist.languages.length > 0 && (
                <div className="flex items-start gap-2.5">
                  <IconChat className="mt-0.5 h-4 w-4 shrink-0 text-[#c89b46]" />
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--muted)]">
                      Languages
                    </div>
                    <div className="mt-0.5 font-semibold">{therapist.languages.join(", ")}</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Specialties */}
          {therapist.specialties && therapist.specialties.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                Specialties
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {therapist.specialties.map((sp) => (
                  <span
                    key={sp}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                      isDark
                        ? "border-[#cfa668]/25 bg-[#cfa668]/10 text-[#e6c284]"
                        : "border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] text-[#5e4418]"
                    }`}
                  >
                    {sp}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Consultation Channels */}
          {therapist.isConsultant &&
            therapist.consultationChannels &&
            therapist.consultationChannels.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                  Consultation Formats
                </h3>
                <div className="flex flex-wrap gap-2">
                  {therapist.consultationChannels.map((ch) => (
                    <span
                      key={ch}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                        isDark
                          ? "border-white/15 bg-white/5 text-[#f4efe7]"
                          : "border-[color:var(--brand)]/25 bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                      }`}
                    >
                      <ChannelIcon channel={ch} className="h-3.5 w-3.5" />
                      {formatConsultChannelLabel(ch)}
                    </span>
                  ))}
                </div>
              </div>
            )}

          {/* Offered Services & Exact Rates */}
          {displayServices.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                {consultationsOnly ? "Consultation Options & Rates" : "Services & Rates"}
              </h3>
              <div className="space-y-2">
                {displayServices.slice(0, 6).map((svc) => (
                  <div
                    key={svc.id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 ${
                      isDark ? "border-white/10 bg-white/[0.03]" : "border-[color:var(--line)] bg-white"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold">{svc.name}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[color:var(--muted)]">
                        <span className="inline-flex items-center gap-1">
                          <IconClock className="h-3 w-3" /> {svc.durationMinutes} min
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="text-xs font-bold tabular-nums">
                        {svc.price > 0 ? fmtNaira(svc.price) : "Free"}
                      </span>
                      {onBook && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onBook(svc, therapist.id);
                          }}
                          className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                            isDark
                              ? "bg-[#cfa668] text-[#15110a] hover:bg-[#dec08a]"
                              : "bg-[color:var(--brand)] text-white hover:brightness-110"
                          }`}
                        >
                          Book
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer CTA */}
        {(onBook && displayServices[0]) || onConsult ? (
          <div
            className={`flex items-center justify-between gap-3 border-t p-4 sm:px-6 ${
              isDark ? "border-white/10 bg-[#0e1116]" : "border-[color:var(--line)] bg-white"
            }`}
          >
            <div className="min-w-0">
              {rate && (
                <>
                  <span className="block text-[10px] uppercase tracking-wider text-[color:var(--muted)]">
                    Rate
                  </span>
                  <span className="truncate text-sm font-bold tabular-nums">{rate.label}</span>
                </>
              )}
            </div>
            {onBook && displayServices[0] ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBook(displayServices[0], therapist.id);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-bold shadow-sm transition ${
                  isDark
                    ? "bg-[#cfa668] text-[#15110a] hover:bg-[#dec08a]"
                    : "bg-[color:var(--brand)] text-white hover:brightness-110"
                }`}
              >
                Book with {firstName} <IconChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : onConsult ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onConsult(therapist);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[color:var(--brand)] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:brightness-110"
              >
                Consult {firstName} <IconChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Rich, professional specialist card for HomeView ("Meet the specialists").
 */
export function FeaturedSpecialistCard({
  therapist,
  services,
  onSelect,
}: {
  therapist: TherapistItem;
  services: ServiceItem[];
  onSelect: (therapist: TherapistItem) => void;
}) {
  const experience = extractTherapistExperience(therapist);
  const rate = getTherapistRateInfo(therapist, services);
  const schedule = formatWorkingDaysSummary(therapist.workingDays);
  const summary = getTherapistSummary(therapist);
  const hasRating =
    therapist.consultantRatingAvg != null && (therapist.consultantRatingCount ?? 0) > 0;

  const [imgError, setImgError] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onSelect(therapist)}
      className="spa-surface group flex w-[76vw] max-w-[270px] shrink-0 flex-col overflow-hidden text-left transition hover:-translate-y-0.5 hover:border-[color:var(--champagne)] hover:shadow-lg sm:w-auto sm:max-w-none"
    >
      {/* Portrait Header */}
      <div className="relative h-44 w-full overflow-hidden bg-[linear-gradient(135deg,#efe5d4_0%,#f7f2ea_100%)]">
        {therapist.consultantPhotoUrl && !imgError ? (
          <img
            src={therapist.consultantPhotoUrl}
            alt={therapist.displayName}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/85 text-2xl font-bold text-[color:var(--brand-text)] shadow-sm ring-2 ring-[color:var(--champagne-line)]">
              {getTherapistInitials(therapist.displayName)}
            </span>
          </div>
        )}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 to-transparent"
        />
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          {therapist.isConsultant && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-bold text-[color:var(--brand-text)] shadow-sm">
              <IconShield className="h-2.5 w-2.5" /> Consultant
            </span>
          )}
          {experience && (
            <span className="rounded-full bg-[#1a221e]/85 px-2.5 py-0.5 text-[10px] font-bold text-[#f3dfb6] backdrop-blur-sm">
              {experience}
            </span>
          )}
        </div>
        {(therapist.photos?.length ?? 0) > 1 && (
          <span className="absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
            {therapist.photos!.length} photos
          </span>
        )}
        {hasRating && (
          <span className="absolute bottom-2.5 right-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-bold text-[#7a5617] shadow-sm">
            <IconStar className="h-3 w-3 text-[#c89b46]" />
            {therapist.consultantRatingAvg!.toFixed(1)}
            <span className="font-normal text-[color:var(--muted)]">
              ({therapist.consultantRatingCount})
            </span>
          </span>
        )}
      </div>

      {/* Details Body */}
      <div className="flex flex-1 flex-col p-4">
        <h3 className="line-clamp-1 text-sm font-bold text-[color:var(--ink)]">
          {therapist.displayName}
        </h3>
        <p className="mt-0.5 line-clamp-1 text-[11px] font-semibold text-[color:var(--brand-text)]">
          {therapist.specialties?.[0] ||
            (therapist.isConsultant ? "Wellness Consultant" : "Spa Specialist")}
        </p>

        {summary && (
          <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[color:var(--muted)]">
            {summary}
          </p>
        )}

        {therapist.specialties && therapist.specialties.length > 1 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {therapist.specialties.slice(0, 3).map((sp) => (
              <span
                key={sp}
                className="rounded-full border border-[color:var(--line)] bg-[color:var(--bg)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--ink-soft)]"
              >
                {sp}
              </span>
            ))}
          </div>
        )}

        <div className="mt-auto flex items-end justify-between gap-2 border-t border-[color:var(--line)] pt-3 mt-3.5">
          <div className="min-w-0">
            {rate ? (
              <>
                <span className="block text-[9px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">
                  Rate
                </span>
                <span className="block truncate text-xs font-bold tabular-nums text-[color:var(--ink)]">
                  {rate.label}
                </span>
              </>
            ) : schedule ? (
              <span className="block truncate text-[10px] text-[color:var(--muted)]">
                {schedule}
              </span>
            ) : (
              <span className="block text-[10px] text-[color:var(--muted)]">
                {therapist.acceptingWalkIns ? "Walk-ins welcome" : "By appointment"}
              </span>
            )}
          </div>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold text-[color:var(--brand-text)] group-hover:underline">
            Profile <IconChevronRight className="h-3 w-3" />
          </span>
        </div>
      </div>
    </button>
  );
}
