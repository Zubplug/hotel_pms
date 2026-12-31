"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { IconChevronRight, IconLifeBuoy, IconMail, IconPhone, IconChat, IconX } from "./Icons";
import { spaPortalHref } from "./types";

function toWhatsAppUrl(phone?: string | null, spaName?: string) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  const intl = digits.startsWith("0") && digits.length === 11 ? `234${digits.slice(1)}` : digits;
  const msg = encodeURIComponent(`Hello ${spaName || "Spa Team"}, I would like to make an enquiry.`);
  return `https://wa.me/${intl}?text=${msg}`;
}

export function SupportFloatButton({
  slug,
  spaName,
  phone,
  email,
  locationCode,
  hidden = false,
}: {
  slug: string;
  spaName: string;
  phone?: string | null;
  email?: string | null;
  locationCode?: string | null;
  hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (hidden) return null;

  const cleanPhone = phone?.trim() || "";
  const cleanEmail = email?.trim() || "";
  const waUrl = toWhatsAppUrl(cleanPhone, spaName);

  return (
    <>
      <button
        type="button"
        id="floating-support-btn"
        aria-label="Contact support"
        onClick={() => setOpen(true)}
        className="fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom))] left-4 z-[38] inline-flex min-h-[46px] items-center gap-2 rounded-full border border-white/20 bg-[linear-gradient(135deg,#162a22_0%,var(--brand-deep)_100%)] px-4 text-xs font-semibold text-[#fffdf8] shadow-[var(--shadow-float)] transition hover:-translate-y-0.5 active:scale-95 md:bottom-7 md:left-7 md:min-h-[50px] md:px-5"
      >
        <IconLifeBuoy className="h-4 w-4 text-[#ead8b5]" />
        <span>Support</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="spa-support-modal-title"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-3xl border border-[color:var(--line)] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 bg-[linear-gradient(135deg,#162a22_0%,#0f1f1a_100%)] px-5 py-4 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[#ead8b5]">
                  <IconLifeBuoy className="h-5 w-5" />
                </span>
                <div>
                  <h3 id="spa-support-modal-title" className="spa-display text-lg font-semibold leading-tight">
                    Need help?
                  </h3>
                  <p className="mt-0.5 text-[11px] text-white/75">
                    Reach {spaName} directly via your preferred app.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close support dialog"
                onClick={() => setOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white"
              >
                <IconX className="h-4 w-4" />
              </button>
            </div>

            {/* Channel Options */}
            <div className="space-y-2.5 p-4">
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-left transition hover:bg-emerald-50"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                      <IconChat className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#10201a]">WhatsApp</p>
                      <p className="text-[11px] text-emerald-800/80">Fastest chat response</p>
                    </div>
                  </div>
                  <IconChevronRight className="h-4 w-4 text-emerald-700" />
                </a>
              )}

              {cleanPhone && (
                <a
                  href={`tel:${cleanPhone}`}
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[color:var(--line)] bg-[#faf7f2] px-4 py-3 text-left transition hover:border-[color:var(--brand-line)] hover:bg-[#f3eee5]"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#162a22] text-[#ead8b5]">
                      <IconPhone className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#10201a]">Phone Call</p>
                      <p className="text-[11px] text-[color:var(--muted)]">{cleanPhone}</p>
                    </div>
                  </div>
                  <IconChevronRight className="h-4 w-4 text-[color:var(--muted)]" />
                </a>
              )}

              {cleanEmail && (
                <a
                  href={`mailto:${cleanEmail}?subject=${encodeURIComponent(`Enquiry — ${spaName}`)}`}
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[color:var(--line)] bg-[#faf7f2] px-4 py-3 text-left transition hover:border-[color:var(--brand-line)] hover:bg-[#f3eee5]"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e9f0ec] text-[#162a22]">
                      <IconMail className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#10201a]">Email</p>
                      <p className="truncate text-[11px] text-[color:var(--muted)]">{cleanEmail}</p>
                    </div>
                  </div>
                  <IconChevronRight className="h-4 w-4 text-[color:var(--muted)]" />
                </a>
              )}

              {!waUrl && !cleanPhone && !cleanEmail && (
                <p className="rounded-2xl border border-dashed border-[color:var(--line)] bg-[#faf7f2] px-4 py-4 text-center text-xs text-[color:var(--muted)]">
                  Direct contact details are not configured yet. Use our Support Centre below to send a message.
                </p>
              )}

              <Link
                href={spaPortalHref(slug, "/support", { location: locationCode })}
                onClick={() => setOpen(false)}
                className="flex items-center justify-center gap-1.5 rounded-2xl border border-[color:var(--line)] bg-white px-4 py-2.5 text-xs font-semibold text-[#162a22] transition hover:bg-[#f7f4ee]"
              >
                <span>Open Support Centre</span>
                <IconChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
