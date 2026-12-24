"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  spaPortalHref,
  statusBadgeClass,
  type SpaInfo,
  type SupportTicketItem,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import {
  IconBag,
  IconCalendar,
  IconChat,
  IconCheck,
  IconClock,
  IconLifeBuoy,
  IconMail,
  IconPhone,
  IconPin,
  IconShield,
} from "./Icons";

type SupportPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
};

const QUICK_HELP = [
  { key: "BOOKING" as const, title: "Booking Assistance", desc: "Changes, cancellations & timing", Icon: IconCalendar },
  { key: "PAYMENT" as const, title: "Payment Assistance", desc: "Receipts, refunds & loyalty points", Icon: IconShield },
  { key: "PRODUCTS" as const, title: "Product & Orders", desc: "Stock, pickups & order status", Icon: IconBag },
  { key: "CONSULTATION" as const, title: "Consultation Help", desc: "Video links & specialist queries", Icon: IconChat },
] as const;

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
    q: "How early should I arrive for my appointment?",
    a: "Please arrive 10–15 minutes before your scheduled start time so we can welcome you and prepare your treatment suite.",
  },
  {
    q: "Can I reschedule or cancel my appointment online?",
    a: "Yes. Open My Bookings while signed in to reschedule or cancel online up to 2 hours prior to your appointment start time.",
  },
  {
    q: "How do virtual video and chat consultations work?",
    a: "Once a consultation is booked, your private waiting room link appears in My Bookings and on the Consultations page. Join directly from your mobile browser.",
  },
  {
    q: "What if a retail product is out of stock?",
    a: "Unavailable items are marked Out of Stock and cannot be purchased online. Send us a request below to ask about restock dates.",
  },
  {
    q: "Can I redeem loyalty points online?",
    a: "When the loyalty program is active, signed-in guests can preview and apply eligible points at checkout for appointments, products, packages, and memberships.",
  },
];

export function SupportPageClient({
  slug,
  locationCode,
  spa,
  locations,
}: SupportPageClientProps) {
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const [category, setCategory] = useState<(typeof CATEGORIES)[number]["value"]>("BOOKING");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [bookingNumber, setBookingNumber] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticketNumber, setTicketNumber] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const [history, setHistory] = useState<SupportTicketItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (!portalData?.guest) return;
    setName((prev) => prev || `${portalData.guest?.firstName || ""} ${portalData.guest?.lastName || ""}`.trim());
    setEmail((prev) => prev || portalData.guest?.email || portalData.email || "");
    setPhone((prev) => prev || portalData.guest?.phone || "");
  }, [portalData]);

  const loadHistory = async () => {
    if (!portalData?.authenticated) return;
    setLoadingHistory(true);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/support?location=${encodeURIComponent(locationCode)}&scope=ALL`,
      );
      if (res.ok) {
        const json = await res.json();
        setHistory(Array.isArray(json.tickets) ? json.tickets : []);
      }
    } catch {
      // Ignore silently.
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (portalData?.authenticated) void loadHistory();
  }, [portalData?.authenticated, slug, locationCode]);

  async function submitTicket(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/support?location=${encodeURIComponent(locationCode)}`,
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
      if (portalData?.authenticated) void loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit request");
    } finally {
      setSubmitting(false);
    }
  }

  function jumpToTopic(catKey: (typeof CATEGORIES)[number]["value"]) {
    setCategory(catKey);
    document.getElementById("support-request-form")?.scrollIntoView({ behavior: "smooth" });
  }

  const hoursEntries = spa.operatingHours ? Object.entries(spa.operatingHours).slice(0, 7) : [];

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="SUPPORT"
      pageEyebrow="Concierge & Care"
      pageTitle="Support"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-4 sm:space-y-8">
        <section className="spa-rise">
          <span className="spa-eyebrow text-[color:var(--champagne)]">Here for you</span>
          <h1 className="spa-display mt-1 text-3xl font-semibold leading-tight sm:text-5xl">
            How can we help?
          </h1>
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-[color:var(--muted)] sm:text-sm">
            Reach {spa.name} reception directly, explore quick answers, submit a support request, or check updates on previous enquiries.
          </p>
        </section>

        {/* Direct Reception Contact Cards */}
        <section className="grid gap-3 sm:grid-cols-3">
          {spa.phone && (
            <a
              href={`tel:${spa.phone}`}
              className="spa-surface flex items-center gap-3.5 p-4 transition hover:border-[color:var(--brand-line)]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                <IconPhone className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--muted)]">
                  Call reception
                </div>
                <div className="truncate text-sm font-bold text-[color:var(--ink)]">{spa.phone}</div>
              </div>
            </a>
          )}
          {spa.email && (
            <a
              href={`mailto:${spa.email}`}
              className="spa-surface flex items-center gap-3.5 p-4 transition hover:border-[color:var(--brand-line)]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--champagne-soft)] text-[#7c5c22]">
                <IconMail className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--muted)]">
                  Email concierge
                </div>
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
                <div className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--muted)]">
                  Visit sanctuary
                </div>
                <div className="line-clamp-2 text-xs font-semibold leading-snug text-[color:var(--ink)]">
                  {spa.address}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Guided Assistance Tiles */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {QUICK_HELP.map(({ key, title, desc, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => jumpToTopic(key)}
              className="spa-surface flex flex-col items-start gap-2.5 p-4 text-left transition hover:border-[color:var(--brand-line)]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                <Icon className="h-5 w-5" />
              </span>
              <div>
                <div className="text-xs font-bold text-[color:var(--ink)] sm:text-sm">{title}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-[color:var(--muted)]">{desc}</div>
              </div>
            </button>
          ))}
        </section>

        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr] lg:items-start">
          {/* Submit Support Request Form */}
          <section id="support-request-form" className="spa-surface scroll-mt-24 p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                <IconLifeBuoy className="h-4.5 w-4.5" />
              </span>
              <div>
                <h2 className="spa-display text-2xl font-semibold leading-none text-[color:var(--ink)]">
                  Submit a support request
                </h2>
                <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                  Our spa concierge responds promptly via email or phone.
                </p>
              </div>
            </div>

            {ticketNumber ? (
              <div className="space-y-3 rounded-2xl border border-[#c1e3d2] bg-[#e7f4ed] p-6 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1a6847] text-white">
                  <IconCheck className="h-6 w-6" />
                </span>
                <h3 className="spa-display text-2xl font-semibold text-[#1a6847]">Request received</h3>
                <p className="text-xs leading-relaxed text-[#2e664d]">
                  Reference <strong className="font-mono">{ticketNumber}</strong> has been logged with our team. We&apos;ll reply shortly.
                </p>
                <button
                  type="button"
                  onClick={() => setTicketNumber(null)}
                  className="spa-button spa-button-outline spa-button-sm mt-1"
                >
                  Send another request
                </button>
              </div>
            ) : (
              <form onSubmit={submitTicket} className="space-y-3.5">
                <div>
                  <div className="spa-label">How can we assist?</div>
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
                    <label className="spa-label" htmlFor="sup-p-name">Full name</label>
                    <input
                      id="sup-p-name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      className="spa-field"
                    />
                  </div>
                  <div>
                    <label className="spa-label" htmlFor="sup-p-email">Email address</label>
                    <input
                      id="sup-p-email"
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
                    <label className="spa-label" htmlFor="sup-p-phone">Phone (optional)</label>
                    <input
                      id="sup-p-phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+234 ..."
                      className="spa-field"
                    />
                  </div>
                  <div>
                    <label className="spa-label" htmlFor="sup-p-ref">Booking / Order ref (optional)</label>
                    <input
                      id="sup-p-ref"
                      value={bookingNumber}
                      onChange={(e) => setBookingNumber(e.target.value)}
                      placeholder="SPA-..."
                      className="spa-field"
                    />
                  </div>
                </div>

                <div>
                  <label className="spa-label" htmlFor="sup-p-subject">Subject</label>
                  <input
                    id="sup-p-subject"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Brief summary of your request"
                    className="spa-field"
                  />
                </div>

                <div>
                  <label className="spa-label" htmlFor="sup-p-msg">Message</label>
                  <textarea
                    id="sup-p-msg"
                    required
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share details so we can help you quickly..."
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

          {/* Opening Hours & FAQs */}
          <div className="space-y-4">
            {hoursEntries.length > 0 && (
              <section className="spa-surface p-5">
                <div className="mb-3 flex items-center gap-2">
                  <IconClock className="h-4 w-4 text-[color:var(--brand-text)]" />
                  <h2 className="spa-display text-xl font-semibold text-[color:var(--ink)]">
                    Opening hours
                  </h2>
                </div>
                <div className="space-y-1.5 text-xs">
                  {hoursEntries.map(([day, info]) => (
                    <div
                      key={day}
                      className="flex items-center justify-between gap-2 border-b border-[color:var(--line)] py-1 last:border-0"
                    >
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
              <h2 className="spa-display mb-3 text-xl font-semibold text-[color:var(--ink)]">
                Frequently asked
              </h2>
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
                        <span className="text-base font-normal text-[color:var(--muted)]">
                          {open ? "−" : "+"}
                        </span>
                      </button>
                      {open && (
                        <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)]">
                          {item.a}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Support Request History */}
        <section className="space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Enquiry Tracking</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                Your support history
              </h2>
            </div>
          </div>

          {!portalData?.authenticated ? (
            <div className="spa-surface flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[color:var(--muted)]">
                Sign in with your email to track previously submitted support and consultation requests.
              </p>
              <Link
                href={spaPortalHref(slug, "", { location: locationCode, tab: "PROFILE" })}
                className="spa-button spa-button-outline spa-button-sm shrink-0 self-start sm:self-center"
              >
                Sign in to view history
              </Link>
            </div>
          ) : loadingHistory ? (
            <div className="spa-skeleton h-20 w-full" />
          ) : history.length === 0 ? (
            <div className="spa-surface p-6 text-center text-xs text-[color:var(--muted)]">
              You have not submitted any support requests yet.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {history.map((ticket) => (
                <article key={ticket.id} className="spa-surface space-y-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[color:var(--muted)]">
                      {ticket.number}
                    </span>
                    <span className={statusBadgeClass(ticket.status)}>{ticket.status}</span>
                  </div>
                  <h3 className="text-sm font-bold text-[color:var(--ink)]">{ticket.subject}</h3>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--muted)]">
                    <span className="spa-badge spa-badge-ink">{ticket.category}</span>
                    {ticket.bookingNumber && <span>Ref: {ticket.bookingNumber}</span>}
                    <span>
                      {new Date(ticket.createdAt).toLocaleDateString([], {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </SpaPortalShell>
  );
}
