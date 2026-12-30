"use client";

import React, { useEffect, useState } from "react";
import { IconGift, IconSparkle } from "./Icons";

export type VerifiedGiftCardData = {
  code: string;
  amount: number;
  currency?: string;
  spaName?: string;
  recipientName?: string;
  recipientEmail?: string;
  senderName?: string;
  senderEmail?: string;
  message?: string | null;
  reference?: string;
  redeemUrl?: string;
  cardDownloadUrl?: string;
  emailsSent?: boolean;
};

type GiftCardSuccessModalProps = {
  card: VerifiedGiftCardData | null;
  fallbackSpaName: string;
  onClose: () => void;
};

function formatGiftValue(amount: number, currency?: string): string {
  const code = (currency || "NGN").toUpperCase();
  const num = Number(amount || 0);
  if (code === "NGN") return `₦${num.toLocaleString("en-NG")}`;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${code} ${num.toLocaleString("en-US")}`;
  }
}

export function GiftCardSuccessModal({
  card,
  fallbackSpaName,
  onClose,
}: GiftCardSuccessModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!card) return;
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
  }, [card, onClose]);

  if (!card) return null;

  const spaName = card.spaName || fallbackSpaName;
  const amountLabel = formatGiftValue(card.amount, card.currency);
  const inlineCardUrl = card.cardDownloadUrl ? card.cardDownloadUrl.replace("&download=1", "") : null;
  const whatsappText = encodeURIComponent(
    `Hi ${card.recipientName || "there"}! I just sent you a ${amountLabel} E-Gift Card for ${spaName}.\n\nRedemption Code: ${card.code}${card.message ? `\nNote: "${card.message}"` : ""}${card.redeemUrl ? `\nRedeem here: ${card.redeemUrl}` : ""}`,
  );

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(card!.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback ignored
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/75 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="E-Gift Card Activated"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] border border-[color:var(--champagne-line)] bg-[color:var(--surface)] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.7)] sm:max-h-[92vh] sm:rounded-3xl"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-[color:var(--line)] px-5 pb-3 pt-2.5 sm:px-6 sm:py-4">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-[color:var(--line-strong)] sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-500">
                <IconSparkle className="h-3 w-3" /> Payment Successful
              </p>
              <h2 className="spa-display mt-0.5 text-xl font-semibold text-[color:var(--ink)] sm:text-2xl">
                Your E-Gift Card is Ready!
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[color:var(--line)] bg-[color:var(--canvas-warm)] text-lg font-light text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
            >
              ×
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
          {/* Bespoke Obsidian & Champagne Gold Card */}
          <div className="relative overflow-hidden rounded-2xl border border-[#d4b679]/55 bg-[linear-gradient(140deg,#1c211f_0%,#0f1210_58%,#1a1610_100%)] p-5 text-[#f7f0e1] shadow-[0_24px_48px_-20px_rgba(0,0,0,0.65)] sm:p-6">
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
                Digital E-Gift Card
              </p>
              <p className="spa-display my-1 text-4xl font-semibold text-[#f7e5be] sm:text-5xl">
                {amountLabel}
              </p>
              <p className="max-w-sm text-xs italic text-white/80">
                “{card.message || "Wishing you a calm, restorative wellness ritual."}”
              </p>
              <div className="mt-1 w-full max-w-xs rounded-xl border border-dashed border-[#d8bc82]/70 bg-white/5 px-4 py-2.5">
                <span className="block text-[9px] font-semibold uppercase tracking-[0.22em] text-[#d8bc82]">
                  Redemption Code
                </span>
                <span className="mt-0.5 block font-mono text-lg font-bold tracking-wider text-white sm:text-xl">
                  {card.code}
                </span>
              </div>
              <div className="mt-2 flex w-full items-center justify-between border-t border-white/10 pt-2.5 text-[11px] text-white/80">
                <div className="min-w-0 text-left">
                  <span className="block text-[9px] uppercase tracking-widest text-[#d8bc82]">For</span>
                  <span className="block truncate font-semibold text-white">
                    {card.recipientName || "Someone Special"}
                  </span>
                </div>
                <div className="min-w-0 text-right">
                  <span className="block text-[9px] uppercase tracking-widest text-[#d8bc82]">From</span>
                  <span className="block truncate font-semibold text-white">
                    {card.senderName || "With Love"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Delivery status */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-[color:var(--ink)]">
            {card.emailsSent ? (
              <>
                <strong>Sent with attached card design!</strong> Delivered to{" "}
                <strong>{card.recipientEmail}</strong>
                {card.senderEmail ? (
                  <>
                    {" "}
                    and a copy sent to <strong>{card.senderEmail}</strong>
                  </>
                ) : null}
                .
              </>
            ) : (
              <>
                <strong>Activated and ready to redeem!</strong> Save or share the card design below with{" "}
                <strong>{card.recipientName || card.recipientEmail || "your loved one"}</strong>.
              </>
            )}
          </div>

          {/* One-Tap Share & Download Actions */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void copyCode()}
              className="spa-button spa-button-ink min-h-[44px] w-full text-xs font-bold"
            >
              <IconGift className="h-4 w-4" />
              {copied ? "Code Copied!" : "Copy Gift Code"}
            </button>

            <a
              href={`https://wa.me/?text=${whatsappText}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-[#25D366] px-4 text-xs font-bold text-[#0b2615] transition hover:brightness-105"
            >
              Share on WhatsApp
            </a>

            {card.cardDownloadUrl && (
              <a
                href={card.cardDownloadUrl}
                download={`spa-gift-card-${card.code}.svg`}
                className="spa-button spa-button-outline min-h-[42px] w-full text-xs"
              >
                Download Card Design
              </a>
            )}

            {inlineCardUrl && (
              <a
                href={inlineCardUrl}
                target="_blank"
                rel="noreferrer"
                className="spa-button spa-button-outline min-h-[42px] w-full text-xs"
              >
                Open / Print Card
              </a>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full pt-1 text-center text-xs font-semibold text-[color:var(--muted)] hover:text-[color:var(--ink)]"
          >
            Continue Browsing
          </button>
        </div>
      </div>
    </div>
  );
}
