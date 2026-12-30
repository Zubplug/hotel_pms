"use client";

import React, { useState } from "react";
import { useSpaLocale } from "./SpaLocaleProvider";
import { GiftCardModal } from "./GiftCardModal";
import { IconGift, IconSparkle } from "./Icons";

export function GiftCardBanner({ slug, spaName }: { slug: string; spaName: string }) {
  const { t } = useSpaLocale();
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <div className="spa-surface-soft overflow-hidden rounded-2xl border border-[color:var(--champagne-line)] p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/images/spa-egift-card-hero.jpg"
              alt={`${spaName} E-Gift Card`}
              className="h-14 w-20 shrink-0 rounded-xl object-cover shadow-sm sm:h-16 sm:w-24"
              loading="lazy"
            />
            <div className="min-w-0">
              <p className="spa-eyebrow inline-flex items-center gap-1 text-[color:var(--champagne)]">
                <IconSparkle className="h-3 w-3" /> {t("giftCardsEyebrow")}
              </p>
              <p className="mt-0.5 break-words text-sm font-semibold leading-snug text-[color:var(--ink)]">
                {t("giftCardsTitle")} — {spaName}
              </p>
              <p className="line-clamp-2 text-[11px] text-[color:var(--muted)]">{t("giftCardsDesc")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="spa-button spa-button-ink min-h-[42px] w-full shrink-0 px-4 text-xs sm:min-h-[38px] sm:w-auto"
          >
            <IconGift className="h-3.5 w-3.5" />
            {t("sendGiftCard")}
          </button>
        </div>
      </div>

      <GiftCardModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        slug={slug}
        spaName={spaName}
      />
    </>
  );
}
