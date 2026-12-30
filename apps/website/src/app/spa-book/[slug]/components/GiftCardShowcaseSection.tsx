"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useSpaLocale } from "./SpaLocaleProvider";
import { GiftCardModal } from "./GiftCardModal";
import { spaPortalHref } from "./types";
import { IconChevronRight, IconGift, IconSparkle } from "./Icons";

type GiftCardShowcaseSectionProps = {
  slug: string;
  spaName: string;
  locationCode?: string | null;
};

export function GiftCardShowcaseSection({
  slug,
  spaName,
  locationCode,
}: GiftCardShowcaseSectionProps) {
  const { t } = useSpaLocale();
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <section
        aria-labelledby="gift-card-showcase-heading"
        className="spa-surface spa-rise overflow-hidden border-[color:var(--champagne-line)] p-0"
      >
        <div className="grid grid-cols-1 items-stretch lg:grid-cols-[1.08fr_0.92fr]">
          {/* Editorial Artwork */}
          <div className="relative min-h-[210px] min-w-0 overflow-hidden bg-[#1a1815] sm:min-h-[270px] lg:min-h-[300px]">
            <img
              src="/images/spa-egift-card-hero.jpg"
              alt={`${spaName} Digital E-Gift Card`}
              className="h-full w-full object-cover transition duration-700 hover:scale-[1.03]"
              loading="lazy"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:via-transparent lg:to-black/20"
            />
            <span className="absolute left-3.5 top-3.5 inline-flex items-center gap-1.5 rounded-full border border-[#e6cfa2]/40 bg-black/65 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f3e1bc] backdrop-blur-md">
              <IconSparkle className="h-3 w-3 text-[#e6cfa2]" />
              Instant Digital Delivery
            </span>
          </div>

          {/* Copy & CTA */}
          <div className="flex min-w-0 flex-col justify-center gap-4 p-5 sm:p-7 lg:p-8">
            <div className="space-y-1.5">
              <span className="spa-eyebrow text-[color:var(--champagne)]">
                {t("giftCardsEyebrow")} · Worldwide
              </span>
              <h2
                id="gift-card-showcase-heading"
                className="spa-display text-[1.7rem] font-semibold leading-tight text-[color:var(--ink)] sm:text-[2rem]"
              >
                Give the gift of calm
              </h2>
              <p className="max-w-md text-xs leading-relaxed text-[color:var(--muted)] sm:text-[13px]">
                {t("giftCardsDesc")} Surprise someone for birthdays, Mother&apos;s Day, weddings, or send a spa ritual home from anywhere in the world.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 text-[10px] font-semibold text-[color:var(--ink-2)]">
              <span className="rounded-full border border-[color:var(--line-strong)] bg-[color:var(--canvas-warm)] px-2.5 py-1">
                Instant Email Delivery
              </span>
              <span className="rounded-full border border-[color:var(--line-strong)] bg-[color:var(--canvas-warm)] px-2.5 py-1">
                Redeem Online
              </span>
              <span className="rounded-full border border-[color:var(--line-strong)] bg-[color:var(--canvas-warm)] px-2.5 py-1">
                Global Cards Accepted
              </span>
            </div>

            <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="spa-button spa-button-ink min-h-[46px] w-full px-6 text-xs font-bold sm:min-h-[42px] sm:w-auto"
              >
                <IconGift className="h-4 w-4" />
                {t("sendGiftCard")}
                <IconChevronRight className="h-3.5 w-3.5" />
              </button>
              <Link
                href={spaPortalHref(slug, "/products", { location: locationCode || undefined })}
                className="spa-button spa-button-outline min-h-[42px] w-full px-4 text-xs sm:w-auto"
              >
                Redeem at Checkout
              </Link>
            </div>
          </div>
        </div>
      </section>

      <GiftCardModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        slug={slug}
        spaName={spaName}
      />
    </>
  );
}
