"use client";

import React, { useEffect, useState } from "react";
import { toLocalDateStr, type PortalData, type ServiceItem, type SpaInfo, type TherapistItem } from "./types";

function fmtFee(amount: number, currency = "NGN") {
  const sym = currency.toUpperCase() === "NGN" ? "₦" : `${currency.toUpperCase()} `;
  return `${sym}${Number(amount || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}
import { SpaPortalSelect } from "./SpaPortalSelect";
import {
  IconCalendar,
  IconChat,
  IconCheck,
  IconClock,
  IconPhone,
  IconPin,
  IconShield,
  IconVideo,
  IconX,
} from "./Icons";

export type ConsultationRequestChannel = "VIDEO" | "VOICE" | "CHAT" | "IN_PERSON";
type TimeWindow = "MORNING" | "AFTERNOON" | "EVENING" | "FLEXIBLE";

type SubmittedRequest = {
  id: string;
  number: string;
  channel: ConsultationRequestChannel;
  channelLabel: string;
  topic: string;
  suggestedServiceId?: string | null;
  suggestedServiceName?: string | null;
  quotedPrice?: number;
  quotedDurationMinutes?: number | null;
  currency?: string;
  preferredSpecialistName: string | null;
  preferredDate: string | null;
  preferredTimeWindow: TimeWindow;
  timeWindowLabel: string;
};

type ConsultationRequestSheetProps = {
  open: boolean;
  onClose: () => void;
  slug: string;
  selectedLocCode: string;
  spa: SpaInfo;
  consultants: TherapistItem[];
  consultationServices?: ServiceItem[];
  portalData: PortalData | null;
  initialChannel?: ConsultationRequestChannel;
  initialSpecialistId?: string;
};

const CHANNELS: Array<{
  value: ConsultationRequestChannel;
  label: string;
  desc: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "VIDEO", label: "Video call", desc: "Face-to-face online", Icon: IconVideo },
  { value: "VOICE", label: "Voice call", desc: "Private audio call", Icon: IconPhone },
  { value: "CHAT", label: "Live chat", desc: "Guided messaging", Icon: IconChat },
  { value: "IN_PERSON", label: "In-person", desc: "At the sanctuary", Icon: IconPin },
];

const TOPICS = [
  "Skincare & Facial Plan",
  "Body & Massage Therapy",
  "Aesthetics & Treatment Advice",
  "Hair, Salon & Beauty",
  "Barber & Grooming",
  "Packages & Events",
  "General Wellness",
] as const;

const TIME_WINDOWS: Array<{ value: TimeWindow; label: string }> = [
  { value: "MORNING", label: "Morning (9 AM – 12 PM)" },
  { value: "AFTERNOON", label: "Afternoon (12 PM – 4 PM)" },
  { value: "EVENING", label: "Evening (4 PM – 8 PM)" },
  { value: "FLEXIBLE", label: "Flexible / First available" },
];

export function ConsultationRequestSheet({
  open,
  onClose,
  slug,
  selectedLocCode,
  spa,
  consultants,
  consultationServices = [],
  portalData,
  initialChannel = "VIDEO",
  initialSpecialistId = "",
}: ConsultationRequestSheetProps) {
  const defaultName = portalData?.guest
    ? `${portalData.guest.firstName || ""} ${portalData.guest.lastName || ""}`.trim()
    : "";

  const [channel, setChannel] = useState<ConsultationRequestChannel>(initialChannel);
  const [topic, setTopic] = useState<string>(TOPICS[0]);
  const [suggestedServiceId, setSuggestedServiceId] = useState<string>("");
  const [preferredSpecialistId, setPreferredSpecialistId] = useState<string>(initialSpecialistId);
  const [preferredDate, setPreferredDate] = useState("");
  const [preferredTimeWindow, setPreferredTimeWindow] = useState<TimeWindow>("FLEXIBLE");
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState(portalData?.guest?.phone || "");
  const [email, setEmail] = useState(portalData?.guest?.email || portalData?.email || "");
  const [concerns, setConcerns] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SubmittedRequest | null>(null);

  useEffect(() => {
    if (!open) return;
    setChannel(initialChannel);
    setPreferredSpecialistId(initialSpecialistId);
    setError(null);
    setSubmitted(null);
    setName((prev) => prev || defaultName);
    setPhone((prev) => prev || portalData?.guest?.phone || "");
    setEmail((prev) => prev || portalData?.guest?.email || portalData?.email || "");
  }, [open, initialChannel, initialSpecialistId, defaultName, portalData?.guest?.phone, portalData?.guest?.email, portalData?.email]);

  const selectedService = consultationServices.find((s) => s.id === suggestedServiceId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const today = toLocalDateStr(new Date());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (phone.trim().length < 6) {
      setError("Please enter a valid phone number so we can confirm your session.");
      return;
    }
    if (!email.trim().includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (concerns.trim().length < 10) {
      setError("Please share a short note about your goals or questions (at least 10 characters).");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/consultations/request?location=${encodeURIComponent(selectedLocCode)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim(),
            channel,
            topic,
            suggestedServiceId: suggestedServiceId || null,
            preferredSpecialistId: preferredSpecialistId || null,
            preferredDate: preferredDate || null,
            preferredTimeWindow,
            concerns: concerns.trim(),
          }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to submit your consultation request.");
      setSubmitted(json.request as SubmittedRequest);
      setConcerns("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit your request right now.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="spa-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consult-req-title"
      onClick={onClose}
    >
      <div className="spa-sheet-panel max-w-xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[color:var(--line)] bg-[color:var(--canvas)]/95 px-5 py-4 backdrop-blur sm:px-6">
          <div className="min-w-0">
            <span className="spa-eyebrow text-[color:var(--champagne)]">Private consultation</span>
            <h2 id="consult-req-title" className="spa-display mt-0.5 text-2xl font-semibold leading-tight text-[color:var(--ink)] sm:text-[1.75rem]">
              {submitted ? "Request received" : "Request a consultation"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close consultation request form"
            className="spa-icon-button h-9 w-9 shrink-0"
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-4 sm:px-6">
          {submitted ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#c1e3d2] bg-[#e7f4ed] p-5 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1a6847] text-white">
                  <IconCheck className="h-6 w-6" />
                </span>
                <p className="mt-3 text-sm font-bold text-[#1a6847]">
                  Your consultation request has been sent to {spa.name}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#2e664d]">
                  Reference <strong className="font-mono">{submitted.number}</strong> has been logged for our specialist team.
                </p>
              </div>

              <div className="spa-surface-solid space-y-2.5 p-4 text-xs">
                <div className="flex items-center justify-between gap-3 border-b border-[color:var(--line)] pb-2">
                  <span className="text-[color:var(--muted)]">Preferred format</span>
                  <span className="font-semibold text-[color:var(--ink)]">{submitted.channelLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-3 border-b border-[color:var(--line)] pb-2">
                  <span className="text-[color:var(--muted)]">Focus area</span>
                  <span className="text-right font-semibold text-[color:var(--ink)]">{submitted.topic}</span>
                </div>
                <div className="flex items-center justify-between gap-3 border-b border-[color:var(--line)] pb-2">
                  <span className="text-[color:var(--muted)]">Estimated fee</span>
                  <span className="text-right font-semibold text-[color:var(--brand-text)]">
                    {submitted.quotedPrice && submitted.quotedPrice > 0
                      ? `${fmtFee(submitted.quotedPrice, submitted.currency || "NGN")}${submitted.suggestedServiceName ? ` · ${submitted.suggestedServiceName}` : ""}`
                      : "Complimentary (₦0)"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 border-b border-[color:var(--line)] pb-2">
                  <span className="text-[color:var(--muted)]">Specialist</span>
                  <span className="text-right font-semibold text-[color:var(--ink)]">
                    {submitted.preferredSpecialistName || "First available specialist"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[color:var(--muted)]">Preferred timing</span>
                  <span className="text-right font-semibold text-[color:var(--ink)]">
                    {submitted.preferredDate ? `${submitted.preferredDate} · ` : ""}
                    {submitted.timeWindowLabel}
                  </span>
                </div>
              </div>

              <div className="spa-surface-soft space-y-2 p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--ink-2)]">
                  What happens next
                </div>
                <ol className="space-y-1.5 text-xs leading-relaxed text-[color:var(--muted)]">
                  <li><strong className="text-[color:var(--ink)]">1. Review:</strong> A specialist reviews your goals and notes.</li>
                  <li><strong className="text-[color:var(--ink)]">2. Confirmation:</strong> We contact you by phone or email with your confirmed time slot.</li>
                  <li><strong className="text-[color:var(--ink)]">3. Session:</strong> Join your private online consultation or visit the sanctuary directly.</li>
                </ol>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {spa.phone && (
                  <a href={`tel:${spa.phone}`} className="spa-button spa-button-outline spa-button-sm flex-1">
                    <IconPhone className="h-3.5 w-3.5" /> Call reception
                  </a>
                )}
                <button type="button" onClick={onClose} className="spa-button spa-button-ink flex-1">
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <p className="text-xs leading-relaxed text-[color:var(--muted)]">
                Share how you would like to connect and what you would like guidance on. Our specialist team will confirm your session directly—no app download required.
              </p>

              {/* Format selection */}
              <div>
                <div className="spa-label">Preferred format</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {CHANNELS.map(({ value, label, desc, Icon }) => {
                    const active = channel === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setChannel(value)}
                        aria-pressed={active}
                        className={`spa-select-card flex flex-col items-start gap-1 p-3 text-left ${
                          active ? "spa-select-card-active" : ""
                        }`}
                      >
                        <span
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-xl ${
                            active
                              ? "bg-[color:var(--brand-deep)] text-white"
                              : "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="mt-0.5 text-xs font-bold leading-tight text-[color:var(--ink)]">{label}</span>
                        <span className="text-[10px] leading-tight text-[color:var(--muted)]">{desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Focus area / Topic */}
              <div>
                <div className="spa-label">What would you like help with?</div>
                <div className="flex flex-wrap gap-1.5">
                  {TOPICS.map((item) => {
                    const active = topic === item;
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setTopic(item)}
                        aria-pressed={active}
                        className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                          active
                            ? "bg-[color:var(--ink)] text-white shadow-sm"
                            : "border border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)] hover:border-[color:var(--brand-line)]"
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Transparent Consultation Fee / Package */}
              {consultationServices.length > 0 && (
                <div className="space-y-2">
                  <label className="spa-label" htmlFor="cons-service">
                    Consultation option &amp; fee
                  </label>
                  <SpaPortalSelect
                    value={suggestedServiceId}
                    onValueChange={setSuggestedServiceId}
                    placeholder="Complimentary / General Inquiry (₦0)"
                    searchPlaceholder="Search consultation options…"
                    aria-label="Consultation option and fee"
                    options={[
                      {
                        value: "",
                        label: "Complimentary / General Inquiry",
                        description: "₦0 · Quick guidance & booking advice",
                        badge: "Free",
                      },
                      ...consultationServices.map((svc) => ({
                        value: svc.id,
                        label: svc.name,
                        imageUrl: svc.imageUrl || null,
                        description: `${fmtFee(Number(svc.price || 0), "NGN")} · ${svc.durationMinutes || 30} min`,
                        badge: Number(svc.price || 0) > 0 ? fmtFee(Number(svc.price || 0), "NGN") : "Free",
                      })),
                    ]}
                  />
                  <div className="flex items-center justify-between rounded-xl border border-[color:var(--brand-line)] bg-[color:var(--brand-soft)] px-3 py-2 text-[11px]">
                    <span className="font-medium text-[color:var(--ink-2)]">
                      {selectedService && Number(selectedService.price || 0) > 0
                        ? `Paid upon confirmation (${selectedService.durationMinutes || 30} min)`
                        : "No payment required to submit request"}
                    </span>
                    <span className="font-bold text-[color:var(--brand-text)]">
                      {selectedService && Number(selectedService.price || 0) > 0
                        ? fmtFee(Number(selectedService.price || 0), "NGN")
                        : "₦0"}
                    </span>
                  </div>
                </div>
              )}

              {/* Specialist & timing */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="spa-label" htmlFor="cons-specialist">Preferred specialist (optional)</label>
                  <SpaPortalSelect
                    value={preferredSpecialistId}
                    onValueChange={setPreferredSpecialistId}
                    placeholder="First available specialist"
                    searchPlaceholder="Search specialists…"
                    aria-label="Preferred specialist"
                    options={[
                      { value: "", label: "First available specialist" },
                      ...consultants.map((t) => ({
                        value: t.id,
                        label: t.displayName,
                        imageUrl: t.consultantPhotoUrl || t.photos?.[0] || null,
                        description: t.specialties?.slice(0, 2).join(", ") || undefined,
                      })),
                    ]}
                  />
                </div>
                <div>
                  <label className="spa-label" htmlFor="cons-date">
                    <span className="inline-flex items-center gap-1">
                      <IconCalendar className="h-3 w-3 text-[color:var(--muted)]" /> Preferred date (optional)
                    </span>
                  </label>
                  <input
                    id="cons-date"
                    type="date"
                    min={today}
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className="spa-field"
                  />
                </div>
              </div>

              <div>
                <label className="spa-label" htmlFor="cons-time">
                  <span className="inline-flex items-center gap-1">
                    <IconClock className="h-3 w-3 text-[color:var(--muted)]" /> Preferred time window
                  </span>
                </label>
                <SpaPortalSelect
                  value={preferredTimeWindow}
                  searchable={false}
                  onValueChange={(v) => setPreferredTimeWindow(v as TimeWindow)}
                  aria-label="Preferred time window"
                  options={TIME_WINDOWS.map((w) => ({ value: w.value, label: w.label }))}
                />
              </div>

              {/* Contact details */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="spa-label" htmlFor="cons-name">Full name</label>
                  <input
                    id="cons-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    className="spa-field"
                  />
                </div>
                <div>
                  <label className="spa-label" htmlFor="cons-phone">Phone / WhatsApp number</label>
                  <input
                    id="cons-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+234 ..."
                    className="spa-field"
                  />
                </div>
              </div>

              <div>
                <label className="spa-label" htmlFor="cons-email">Email address</label>
                <input
                  id="cons-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="spa-field"
                />
              </div>

              {/* Goals / notes */}
              <div>
                <label className="spa-label" htmlFor="cons-concerns">Your goals, concerns, or questions</label>
                <textarea
                  id="cons-concerns"
                  required
                  rows={3}
                  value={concerns}
                  onChange={(e) => setConcerns(e.target.value)}
                  placeholder="Tell us about your skin, wellness goals, event date, or treatment questions so your specialist can prepare..."
                  className="spa-field"
                />
              </div>

              {error && (
                <p role="alert" className="rounded-xl border border-[#f5cbc7] bg-[#fdecea] px-3.5 py-2.5 text-xs font-medium text-[#9e352e]">
                  {error}
                </p>
              )}

              <div className="flex items-start gap-2 rounded-2xl bg-[#f5f0e7] px-3.5 py-2.5 text-[11px] leading-relaxed text-[color:var(--muted)]">
                <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--brand-text)]" />
                <span>Your consultation details are kept private and shared only with the specialist team preparing for your session.</span>
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button type="button" onClick={onClose} className="spa-button spa-button-outline sm:flex-1">
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className="spa-button spa-button-ink sm:flex-[1.5]">
                  {submitting ? "Submitting request..." : "Send consultation request"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
