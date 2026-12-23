"use client";

import React, { useState } from "react";
import { type PortalData, type SpaInfo } from "./types";
import {
  IconCheck,
  IconClock,
  IconLifeBuoy,
  IconMail,
  IconPhone,
  IconPin,
} from "./Icons";

type SupportViewProps = {
  slug: string;
  selectedLocCode: string;
  spa: SpaInfo;
  portalData: PortalData | null;
};

const CATEGORIES = [
  { value: "BOOKING", label: "Booking Help" },
  { value: "CONSULTATION", label: "Consultation" },
  { value: "PAYMENT", label: "Payment / Receipt" },
  { value: "PRODUCTS", label: "Products & Orders" },
  { value: "MEMBERSHIP", label: "Packages & VIP" },
  { value: "FEEDBACK", label: "Feedback" },
  { value: "OTHER", label: "Other" },
] as const;

const FAQS = [
  {
    q: "How early should I arrive for my treatment?",
    a: "Please arrive 10–15 minutes before your scheduled appointment so we can welcome you and prepare your suite.",
  },
  {
    q: "Can I reschedule or cancel my appointment online?",
    a: "Yes. Sign in to My Bookings to reschedule or cancel online up to 2 hours prior to your appointment start time.",
  },
  {
    q: "How do virtual consultations work?",
    a: "After booking a consultation session, a private room link appears in My Bookings and the Consultation tab. Join from your phone browser when it is time.",
  },
  {
    q: "Can I use my loyalty points when paying online?",
    a: "When the spa's loyalty program is active, signed-in guests can preview and apply eligible points directly at checkout for both appointments and retail orders.",
  },
];

export function SupportView({ slug, selectedLocCode, spa, portalData }: SupportViewProps) {
  const defaultName = portalData?.guest
    ? `${portalData.guest.firstName || ""} ${portalData.guest.lastName || ""}`.trim()
    : "";
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]["value"]>("BOOKING");
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(portalData?.guest?.email || portalData?.email || "");
  const [phone, setPhone] = useState(portalData?.guest?.phone || "");
  const [bookingNumber, setBookingNumber] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticketNumber, setTicketNumber] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  async function submitTicket(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/support?location=${encodeURIComponent(selectedLocCode)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category,
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim() || null,
            bookingNumber: bookingNumber.trim() || null,
            subject: subject.trim(),
            message: message.trim(),
          }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to send your message");
      setTicketNumber(json.ticket.number);
      setSubject("");
      setMessage("");
      setBookingNumber("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit request");
    } finally {
      setSubmitting(false);
    }
  }

  const hoursEntries = spa.operatingHours ? Object.entries(spa.operatingHours).slice(0, 7) : [];

  return (
    <div className="space-y-6 pb-4">
      <section className="spa-rise">
        <span className="spa-eyebrow text-[color:var(--champagne)]">Concierge &amp; Care</span>
        <h1 className="spa-display mt-1 text-3xl font-semibold leading-tight sm:text-4xl">
          How can we help?
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)] sm:text-sm">
          Contact {spa.name} reception directly, report an issue, or send us a message below.
        </p>
      </section>

      {/* Direct contact cards */}
      <section className="grid gap-3 sm:grid-cols-3">
        {spa.phone && (
          <a href={`tel:${spa.phone}`} className="spa-surface flex items-center gap-3.5 p-4 transition hover:border-[color:var(--brand-line)]">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              <IconPhone className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">Call reception</div>
              <div className="truncate text-sm font-bold text-[color:var(--ink)]">{spa.phone}</div>
            </div>
          </a>
        )}
        {spa.email && (
          <a href={`mailto:${spa.email}`} className="spa-surface flex items-center gap-3.5 p-4 transition hover:border-[color:var(--brand-line)]">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--champagne-soft)] text-[#7c5c22]">
              <IconMail className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">Email us</div>
              <div className="truncate text-sm font-bold text-[color:var(--ink)]">{spa.email}</div>
            </div>
          </a>
        )}
        {spa.address && (
          <div className="spa-surface flex items-center gap-3.5 p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#f1f3f1] text-[color:var(--ink-2)]">
              <IconPin className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">Visit us</div>
              <div className="line-clamp-2 text-xs font-semibold leading-snug text-[color:var(--ink)]">{spa.address}</div>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        {/* Support form */}
        <section className="spa-surface p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              <IconLifeBuoy className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="spa-display text-2xl font-semibold leading-none text-[color:var(--ink)]">Send a message</h2>
              <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">Our team replies as quickly as possible.</p>
            </div>
          </div>

          {ticketNumber ? (
            <div className="space-y-3 rounded-2xl border border-[#c1e3d2] bg-[#e7f4ed] p-5 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#1a6847] text-white">
                <IconCheck className="h-5 w-5" />
              </span>
              <h3 className="spa-display text-2xl font-semibold text-[#1a6847]">Request received</h3>
              <p className="text-xs leading-relaxed text-[#2e664d]">
                Reference <strong className="font-mono">{ticketNumber}</strong> has been sent to our spa support team. We&apos;ll reach out via email shortly.
              </p>
              <button
                type="button"
                onClick={() => setTicketNumber(null)}
                className="spa-button spa-button-outline spa-button-sm mt-1"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={submitTicket} className="space-y-3.5">
              <div>
                <div className="spa-label">Topic</div>
                <div className="flex flex-wrap gap-1.5">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setCategory(c.value)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                        category === c.value
                          ? "bg-[color:var(--ink)] text-white"
                          : "border border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)]"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="spa-label" htmlFor="sup-name">Full name</label>
                  <input
                    id="sup-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="spa-field"
                  />
                </div>
                <div>
                  <label className="spa-label" htmlFor="sup-email">Email address</label>
                  <input
                    id="sup-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="spa-field"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="spa-label" htmlFor="sup-phone">Phone (optional)</label>
                  <input
                    id="sup-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+234 ..."
                    className="spa-field"
                  />
                </div>
                <div>
                  <label className="spa-label" htmlFor="sup-ref">Booking ref (optional)</label>
                  <input
                    id="sup-ref"
                    value={bookingNumber}
                    onChange={(e) => setBookingNumber(e.target.value)}
                    placeholder="SPA-..."
                    className="spa-field"
                  />
                </div>
              </div>

              <div>
                <label className="spa-label" htmlFor="sup-subject">Subject</label>
                <input
                  id="sup-subject"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="How can we assist you?"
                  className="spa-field"
                />
              </div>

              <div>
                <label className="spa-label" htmlFor="sup-msg">Message</label>
                <textarea
                  id="sup-msg"
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Share details of your question or request..."
                  className="spa-field"
                />
              </div>

              {error && <p className="text-xs font-medium text-[#9e352e]">{error}</p>}

              <button type="submit" disabled={submitting} className="spa-button spa-button-ink w-full">
                {submitting ? "Sending request..." : "Submit support request"}
              </button>
            </form>
          )}
        </section>

        {/* Hours & FAQs */}
        <div className="space-y-4">
          {hoursEntries.length > 0 && (
            <section className="spa-surface p-5">
              <div className="mb-3 flex items-center gap-2">
                <IconClock className="h-4 w-4 text-[color:var(--brand-text)]" />
                <h2 className="spa-display text-xl font-semibold text-[color:var(--ink)]">Opening hours</h2>
              </div>
              <div className="space-y-1.5 text-xs">
                {hoursEntries.map(([day, info]) => (
                  <div key={day} className="flex items-center justify-between gap-2 py-1 border-b border-[color:var(--line)] last:border-0">
                    <span className="capitalize text-[color:var(--ink-2)]">{day}</span>
                    <span className="font-semibold tabular-nums text-[color:var(--ink)]">
                      {info?.closed ? "Closed" : `${info?.open || "09:00"} – ${info?.close || "20:00"}`}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="spa-surface p-5">
            <h2 className="spa-display mb-3 text-xl font-semibold text-[color:var(--ink)]">Frequently asked</h2>
            <div className="divide-y divide-[color:var(--line)]">
              {FAQS.map((item, idx) => {
                const open = openFaq === idx;
                return (
                  <div key={item.q} className="py-2.5">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(open ? null : idx)}
                      className="flex w-full items-center justify-between gap-3 text-left text-xs font-bold text-[color:var(--ink)]"
                    >
                      <span>{item.q}</span>
                      <span className="text-base font-normal text-[color:var(--muted)]">{open ? "−" : "+"}</span>
                    </button>
                    {open && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)]">{item.a}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
