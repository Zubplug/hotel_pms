"use client";

import React, { useState } from "react";
import type { PortalAppointment } from "./types";
import { IconCheck, IconStar, IconX } from "./Icons";

export const RATING_SENTIMENT_LABELS: Record<number, string> = {
  1: "Needs care",
  2: "Fair",
  3: "Good",
  4: "Wonderful",
  5: "Unforgettable",
};

export const RATING_COMPLIMENT_TAGS = [
  "Perfect pressure",
  "Warm welcome",
  "Right on time",
  "Deeply relaxing",
  "Spotless suite",
  "Great advice",
] as const;

type RateVisitFormProps = {
  slug: string;
  selectedLocCode: string;
  appointment: PortalAppointment;
  onSubmitted: () => Promise<void> | void;
  onRebook?: (appointment: PortalAppointment) => void;
  compact?: boolean;
};

export function RateVisitForm({
  slug,
  selectedLocCode,
  appointment,
  onSubmitted,
  onRebook,
  compact = false,
}: RateVisitFormProps) {
  const [stars, setStars] = useState(5);
  const [hovered, setHovered] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const mainTreatment = appointment.treatments[0];
  const therapistName = mainTreatment?.therapist || "your specialist";
  const displayStars = hovered ?? stars;

  const toggleTag = (tag: string) => {
    setTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : prev.length < 6 ? [...prev, tag] : prev,
    );
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/portal/appointments/${encodeURIComponent(appointment.id)}/rating?location=${encodeURIComponent(selectedLocCode)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rating: stars,
            tags,
            review: review.trim() || null,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to submit rating");
      setSubmitted(true);
      await onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit rating");
    } finally {
      setBusy(false);
    }
  }

  if (submitted) {
    return (
      <div className="space-y-3 rounded-2xl border border-[#c1e3d2] bg-[#eef8f3] p-5 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#1a6847] text-white">
          <IconCheck className="h-5 w-5" />
        </span>
        <div>
          <h3 className="spa-display text-2xl font-semibold text-[#143d2b]">Thank you for sharing</h3>
          <p className="mt-1 text-xs text-[#2d5b46]">
            Your {stars}-star feedback for <strong>{therapistName}</strong> has been saved.
          </p>
        </div>
        {onRebook && mainTreatment?.spaServiceId && (
          <button
            type="button"
            onClick={() => onRebook(appointment)}
            className="spa-button spa-button-ink spa-button-sm mt-1"
          >
            Book again with {mainTreatment.therapist ? mainTreatment.therapist.split(" ")[0] : "us"}
          </button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className={compact ? "space-y-3.5" : "space-y-4"}>
      {/* Star picker */}
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-[color:var(--champagne-line)] bg-[linear-gradient(155deg,#fffdf9_0%,#f6efe2_100%)] px-4 py-4">
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Rate your visit from 1 to 5 stars">
          {[1, 2, 3, 4, 5].map((n) => {
            const active = n <= displayStars;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={stars === n}
                aria-label={`${n} star${n === 1 ? "" : "s"}`}
                onMouseEnter={() => setHovered(n)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => setStars(n)}
                className="flex h-10 w-10 items-center justify-center rounded-full transition-transform hover:scale-110 active:scale-95"
              >
                <IconStar
                  className={`h-7 w-7 transition-colors ${
                    active ? "text-[#b8862b]" : "text-[#d9d0c1]"
                  }`}
                />
              </button>
            );
          })}
        </div>
        <span className="text-xs font-semibold text-[#7c5c22]">
          {RATING_SENTIMENT_LABELS[displayStars]}
        </span>
      </div>

      {/* Compliment tags */}
      <div>
        <p className="spa-label">What stood out?</p>
        <div className="flex flex-wrap gap-1.5">
          {RATING_COMPLIMENT_TAGS.map((tag) => {
            const selected = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                  selected
                    ? "border-[color:var(--ink)] bg-[color:var(--ink)] text-white"
                    : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)] hover:border-[color:var(--champagne)]"
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      {/* Optional note */}
      <div>
        <label className="spa-label" htmlFor={`rate-note-${appointment.id}`}>
          Note for {therapistName} (optional)
        </label>
        <textarea
          id={`rate-note-${appointment.id}`}
          rows={2}
          maxLength={1000}
          value={review}
          onChange={(e) => setReview(e.target.value)}
          placeholder="Tell us what you loved or how we can make next time even better..."
          className="spa-field"
        />
      </div>

      {error && <p className="text-xs font-medium text-[#9e352e]">{error}</p>}

      <button type="submit" disabled={busy} className="spa-button spa-button-ink w-full">
        {busy ? "Saving feedback..." : `Submit ${stars}-star rating`}
      </button>
    </form>
  );
}

export function RateVisitSheet({
  slug,
  selectedLocCode,
  appointment,
  onClose,
  onSubmitted,
  onRebook,
}: {
  slug: string;
  selectedLocCode: string;
  appointment: PortalAppointment;
  onClose: () => void;
  onSubmitted: () => Promise<void> | void;
  onRebook?: (appointment: PortalAppointment) => void;
}) {
  const mainTreatment = appointment.treatments[0];
  return (
    <div className="spa-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="spa-sheet-panel space-y-4 p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="spa-eyebrow text-[color:var(--champagne)]">Rate your visit</span>
            <h2 className="spa-display mt-1 truncate text-2xl font-semibold text-[color:var(--ink)]">
              {mainTreatment?.name || appointment.appointmentNumber}
            </h2>
            <p className="mt-0.5 text-xs text-[color:var(--muted)]">
              {mainTreatment?.therapist ? `With ${mainTreatment.therapist} · ` : ""}
              {new Date(appointment.scheduledStart).toLocaleDateString([], { dateStyle: "medium" })}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close rating sheet" className="spa-icon-button shrink-0">
            <IconX className="h-4 w-4" />
          </button>
        </div>

        <RateVisitForm
          slug={slug}
          selectedLocCode={selectedLocCode}
          appointment={appointment}
          onSubmitted={async () => {
            await onSubmitted();
          }}
          onRebook={onRebook}
          compact
        />
      </div>
    </div>
  );
}
