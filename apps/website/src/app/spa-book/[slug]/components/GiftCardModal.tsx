"use client";

import React, { useEffect, useState } from "react";
import { useSpaLocale } from "./SpaLocaleProvider";
import { IconGift, IconSparkle } from "./Icons";

const PRESET_AMOUNTS = [25000, 50000, 100000, 150000];

const OCCASIONS = [
  { id: "birthday", label: "Birthday", subtitle: "A little luxury for your special day" },
  { id: "mothers-day", label: "Mother's Day", subtitle: "Celebrating warmth, care & rest" },
  { id: "wedding", label: "Bridal / Wedding", subtitle: "A calm ritual for a new chapter" },
  { id: "thank-you", label: "Thank You", subtitle: "With heartfelt gratitude" },
  { id: "just-because", label: "Just Because", subtitle: "Because you deserve to unwind" },
] as const;

type GiftCardModalProps = {
  open: boolean;
  onClose: () => void;
  slug: string;
  spaName: string;
};

export function GiftCardModal({ open, onClose, slug, spaName }: GiftCardModalProps) {
  const { t } = useSpaLocale();
  const [amount, setAmount] = useState<number>(50000);
  const [customAmount, setCustomAmount] = useState<string>("");
  const [occasionId, setOccasionId] = useState<(typeof OCCASIONS)[number]["id"]>("birthday");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [senderName, setSenderName] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [message, setMessage] = useState("");
  const [step, setStep] = useState<"EDIT" | "PREVIEW">("EDIT");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  const selectedOccasion = OCCASIONS.find((o) => o.id === occasionId) ?? OCCASIONS[0];
  const effectiveAmount = customAmount.trim() !== "" ? Math.max(0, Number(customAmount) || 0) : amount;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  function goToPreview(e: React.FormEvent) {
    e.preventDefault();
    if (effectiveAmount < 5000) {
      setError("Minimum gift card value is ₦5,000.");
      return;
    }
    setError(null);
    setStep("PREVIEW");
  }

  async function submit() {
    if (effectiveAmount < 5000) {
      setError("Minimum gift card value is ₦5,000.");
      setStep("EDIT");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const decoratedNote = message.trim()
        ? `${selectedOccasion.label} · ${message.trim()}`
        : `${selectedOccasion.label} — ${selectedOccasion.subtitle}`;

      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/gift-cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: effectiveAmount,
          recipientName: recipientName.trim(),
          recipientEmail: recipientEmail.trim(),
          senderName: senderName.trim(),
          senderEmail: senderEmail.trim(),
          message: decoratedNote,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to create e-gift card");
      if (json.authorizationUrl) {
        window.location.href = String(json.authorizationUrl);
        return;
      }
      setIssuedCode(json.code || "PENDING");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create e-gift card");
    } finally {
      setBusy(false);
    }
  }

  function resetAndClose() {
    setIssuedCode(null);
    setError(null);
    setStep("EDIT");
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/75 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={resetAndClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Send an E-Gift Card for ${spaName}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-[28px] border border-[color:var(--champagne-line)] bg-[color:var(--surface)] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.65)] sm:max-h-[92vh] sm:rounded-3xl"
      >
        {/* Mobile grab handle + Header */}
        <div className="shrink-0 border-b border-[color:var(--line)] bg-[color:var(--surface)] px-5 pb-3 pt-2.5 sm:px-6 sm:py-4">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-[color:var(--line-strong)] sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="spa-eyebrow text-[color:var(--champagne)]">{t("giftCardsEyebrow")}</p>
              <h2 className="spa-display mt-0.5 truncate text-xl font-semibold text-[color:var(--ink)] sm:text-2xl">
                {t("giftCardsTitle")}
              </h2>
            </div>
            <button
              type="button"
              onClick={resetAndClose}
              aria-label={t("close")}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[color:var(--line)] bg-[color:var(--canvas-warm)] text-lg font-light text-[color:var(--ink-2)] transition hover:border-[color:var(--line-strong)] hover:text-[color:var(--ink)]"
            >
              ×
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          {issuedCode ? (
            <div className="mx-auto max-w-lg space-y-5 p-6 text-center sm:p-10">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
                <IconGift className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                  {t("giftCardReserved")}
                </h3>
                <p className="text-xs leading-relaxed text-[color:var(--muted)]">
                  {t("giftCardConfirmSentTo")} <strong className="text-[color:var(--ink)]">{senderEmail}</strong>.
                </p>
              </div>
              <div className="rounded-2xl border border-[#c8a96e]/40 bg-[linear-gradient(135deg,#171a18_0%,#0c0e0d_100%)] p-5 text-[#f6eedb] shadow-lg">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#d9bd83]">
                  {t("giftCardCodeLabel")}
                </p>
                <p className="mt-2 font-mono text-xl font-bold tracking-wider text-white sm:text-2xl">
                  {issuedCode}
                </p>
                <p className="mt-1.5 text-xs text-[#e7d6b3]">
                  ₦{effectiveAmount.toLocaleString()} · {selectedOccasion.label}
                </p>
              </div>
              <button
                type="button"
                onClick={resetAndClose}
                className="spa-button spa-button-ink min-h-[44px] w-full text-xs"
              >
                {t("close")}
              </button>
            </div>
          ) : step === "PREVIEW" ? (
            <div className="mx-auto max-w-xl space-y-5 p-4 sm:p-7">
              <div className="text-center">
                <span className="spa-eyebrow text-[color:var(--champagne)]">
                  Step 2 of 2 · Pre-Payment Preview
                </span>
                <h3 className="spa-display mt-1 text-xl font-semibold text-[color:var(--ink)] sm:text-2xl">
                  Review your E-Gift Card before paying
                </h3>
                <p className="mt-1 text-xs text-[color:var(--muted)]">
                  This exact design (with your unique redemption code) will be emailed and attached for instant sharing after payment.
                </p>
              </div>

              {/* Exact Obsidian & Champagne Gold Preview */}
              <div className="relative overflow-hidden rounded-2xl border border-[#d4b679]/55 bg-[linear-gradient(140deg,#1c211f_0%,#0f1210_58%,#1a1610_100%)] p-5 text-[#f7f0e1] shadow-[0_24px_48px_-20px_rgba(0,0,0,0.65)] sm:p-7">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-2.5 rounded-xl border border-[#d4b679]/25"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none -right-12 -top-12 absolute h-36 w-36 rounded-full bg-[#d4b679]/12 blur-2xl"
                />
                <div className="relative z-10 flex flex-col items-center gap-3 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-[#dfc48b]">
                    {spaName}
                  </p>
                  <p className="text-[11px] uppercase tracking-[0.18em] text-white/75">
                    {selectedOccasion.label} · Digital E-Gift Card
                  </p>
                  <p className="spa-display my-1 text-4xl font-semibold text-[#f7e5be] sm:text-5xl">
                    ₦{effectiveAmount.toLocaleString()}
                  </p>
                  <p className="max-w-md text-xs italic text-white/85">
                    “{message.trim() || selectedOccasion.subtitle}”
                  </p>
                  <div className="mt-1 w-full max-w-xs rounded-xl border border-dashed border-[#d8bc82]/70 bg-white/5 px-4 py-2.5">
                    <span className="block text-[9px] font-semibold uppercase tracking-[0.22em] text-[#d8bc82]">
                      Redemption Code (Generated on Payment)
                    </span>
                    <span className="mt-0.5 block font-mono text-base font-bold tracking-widest text-white/85 sm:text-lg">
                      GIFT-••••••-••••
                    </span>
                  </div>
                  <div className="mt-2 flex w-full items-center justify-between border-t border-white/10 pt-2.5 text-[11px] text-white/80">
                    <div className="min-w-0 text-left">
                      <span className="block text-[9px] uppercase tracking-widest text-[#d8bc82]">For</span>
                      <span className="block truncate font-semibold text-white">{recipientName.trim()}</span>
                    </div>
                    <div className="min-w-0 text-right">
                      <span className="block text-[9px] uppercase tracking-widest text-[#d8bc82]">From</span>
                      <span className="block truncate font-semibold text-white">{senderName.trim()}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Delivery Confirmation Summary */}
              <div className="space-y-2 rounded-2xl border border-[color:var(--line)] bg-[color:var(--canvas-warm)] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[color:var(--muted)]">Recipient Email</span>
                  <span className="font-semibold text-[color:var(--ink)]">{recipientEmail.trim()}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[color:var(--muted)]">Your Receipt Email</span>
                  <span className="font-semibold text-[color:var(--ink)]">{senderEmail.trim()}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--line)] pt-2">
                  <span className="font-semibold text-[color:var(--ink)]">Total Payable</span>
                  <span className="text-sm font-bold tabular-nums text-[color:var(--ink)]">
                    ₦{effectiveAmount.toLocaleString()}
                  </span>
                </div>
              </div>

              {error && (
                <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] font-medium text-rose-500">
                  {error}
                </p>
              )}
            </div>
          ) : (
            <form id="spa-gift-card-form" onSubmit={goToPreview} className="grid grid-cols-1 lg:grid-cols-[0.92fr_1.08fr]">
              {/* Left Column: Live Digital Obsidian & Gold Card Preview */}
              <div className="min-w-0 border-b border-[color:var(--line)] bg-[color:var(--canvas-warm)] p-4 sm:p-6 lg:border-b-0 lg:border-r">
                <div className="lg:sticky lg:top-6">
                  <p className="mb-2.5 text-[10px] font-bold uppercase tracking-[0.18em] text-[color:var(--muted)]">
                    Live Card Preview
                  </p>
                  <div className="relative overflow-hidden rounded-2xl border border-[#d4b679]/45 bg-[linear-gradient(140deg,#1c211f_0%,#0f1210_58%,#1a1610_100%)] p-5 text-[#f7f0e1] shadow-[0_24px_48px_-20px_rgba(0,0,0,0.65)] sm:p-6">
                    {/* Subtle Art-Deco corner accents */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-2.5 rounded-xl border border-[#d4b679]/25"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none -right-12 -top-12 absolute h-36 w-36 rounded-full bg-[#d4b679]/10 blur-2xl"
                    />

                    <div className="relative z-10 flex min-h-[168px] flex-col justify-between gap-4 sm:min-h-[200px]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-words text-[10px] font-semibold uppercase leading-snug tracking-[0.18em] text-[#dfc48b]">
                            {spaName}
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium text-white/75">
                            {selectedOccasion.label} · E-Gift Card
                          </p>
                        </div>
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#d4b679]/35 bg-[#d4b679]/10 text-[#e8d1a0]">
                          <IconSparkle className="h-3.5 w-3.5" />
                        </span>
                      </div>

                      <div>
                        <p className="spa-display text-3xl font-semibold tracking-tight text-[#f7e5be] sm:text-4xl">
                          ₦{effectiveAmount > 0 ? effectiveAmount.toLocaleString() : "0"}
                        </p>
                        <p className="mt-1 text-[11px] italic text-white/70">
                          “{message.trim() || selectedOccasion.subtitle}”
                        </p>
                      </div>

                      <div className="flex items-end justify-between gap-2 border-t border-white/10 pt-2.5 text-[10px] text-white/75">
                        <div className="min-w-0">
                          <span className="block uppercase tracking-widest text-[#d8bc82]">For</span>
                          <span className="block truncate font-semibold text-white">
                            {recipientName.trim() || "Someone Special"}
                          </span>
                        </div>
                        <div className="min-w-0 text-right">
                          <span className="block uppercase tracking-widest text-[#d8bc82]">From</span>
                          <span className="block truncate font-semibold text-white">
                            {senderName.trim() || "With Love"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mini reassurance cues */}
                  <div className="mt-3.5 hidden flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-[color:var(--muted)] sm:flex">
                    <span>✓ Instant email delivery</span>
                    <span>✓ Redeemable online</span>
                    <span>✓ Multi-currency checkout</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Clean 3-Step Form */}
              <div className="min-w-0 space-y-5 p-4 sm:p-6">
                {/* Step 1: Value */}
                <div className="min-w-0 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[color:var(--ink)]">1. Choose Value</span>
                    <span className="text-[10px] text-[color:var(--muted)]">Min ₦5,000</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {PRESET_AMOUNTS.map((val) => {
                      const active = customAmount.trim() === "" && amount === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setAmount(val);
                            setCustomAmount("");
                          }}
                          className={`min-h-[42px] w-full rounded-xl border px-2 py-2 text-xs font-semibold tabular-nums transition ${
                            active
                              ? "border-[color:var(--ink)] bg-[color:var(--ink)] text-[color:var(--surface)] shadow-sm"
                              : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink)] hover:border-[color:var(--champagne)]"
                          }`}
                        >
                          ₦{val.toLocaleString()}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="number"
                    min={5000}
                    max={5000000}
                    step={1000}
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    placeholder="Or enter a custom amount (₦)"
                    className="spa-field min-h-[42px] w-full min-w-0 text-xs"
                  />
                </div>

                {/* Step 2: Occasion */}
                <div className="min-w-0 space-y-2">
                  <span className="text-xs font-bold text-[color:var(--ink)]">2. Select Occasion</span>
                  <div className="flex flex-wrap gap-1.5">
                    {OCCASIONS.map((occ) => {
                      const active = occ.id === occasionId;
                      return (
                        <button
                          key={occ.id}
                          type="button"
                          onClick={() => setOccasionId(occ.id)}
                          className={`min-h-[36px] rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                            active
                              ? "border-[color:var(--champagne)] bg-[color:var(--champagne)]/15 text-[color:var(--ink)]"
                              : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--muted)] hover:text-[color:var(--ink)]"
                          }`}
                        >
                          {occ.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 3: Recipient & Sender */}
                <div className="min-w-0 space-y-2.5">
                  <span className="text-xs font-bold text-[color:var(--ink)]">3. Recipient &amp; Your Details</span>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      required
                      type="text"
                      placeholder={t("recipientName")}
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="spa-field min-h-[42px] w-full min-w-0 text-xs"
                    />
                    <input
                      required
                      type="email"
                      placeholder={t("recipientEmail")}
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      className="spa-field min-h-[42px] w-full min-w-0 text-xs"
                    />
                    <input
                      required
                      type="text"
                      placeholder={t("yourName")}
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      className="spa-field min-h-[42px] w-full min-w-0 text-xs"
                    />
                    <input
                      required
                      type="email"
                      placeholder={t("yourEmail")}
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                      className="spa-field min-h-[42px] w-full min-w-0 text-xs"
                    />
                  </div>
                  <textarea
                    rows={2}
                    maxLength={280}
                    placeholder={t("giftNoteOptional")}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="spa-field w-full min-w-0 text-xs"
                  />
                </div>

                {error && (
                  <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] font-medium text-rose-500">
                    {error}
                  </p>
                )}

                <p className="text-[10px] leading-relaxed text-[color:var(--muted)]">
                  Secure online checkout powered by Flutterwave/Paystack. International cards supported automatically.
                </p>
              </div>
            </form>
          )}
        </div>

        {/* Sticky Bottom CTA (always reachable on mobile thumbs) */}
        {!issuedCode && (
          <div className="shrink-0 border-t border-[color:var(--line)] bg-[color:var(--surface)] px-4 py-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
            {step === "EDIT" ? (
              <button
                type="submit"
                form="spa-gift-card-form"
                disabled={effectiveAmount < 5000}
                className="spa-button spa-button-ink min-h-[46px] w-full text-xs font-bold tracking-wide disabled:opacity-50"
              >
                <IconSparkle className="h-4 w-4" />
                Preview Card &amp; Continue →
              </button>
            ) : (
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStep("EDIT")}
                  className="spa-button spa-button-outline min-h-[44px] w-full text-xs font-semibold sm:w-auto sm:px-5"
                >
                  ← Edit Details
                </button>
                <button
                  type="button"
                  disabled={busy || effectiveAmount < 5000}
                  onClick={() => void submit()}
                  className="spa-button spa-button-ink min-h-[46px] flex-1 text-xs font-bold tracking-wide disabled:opacity-50"
                >
                  <IconGift className="h-4 w-4" />
                  {busy
                    ? t("creatingGiftCard")
                    : `Confirm & Pay · ₦${effectiveAmount > 0 ? effectiveAmount.toLocaleString() : "0"}`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
