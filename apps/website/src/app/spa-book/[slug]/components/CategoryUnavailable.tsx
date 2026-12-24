"use client";

import React from "react";
import Link from "next/link";
import { spaPortalHref } from "./types";
import { IconArrowLeft, IconSparkle } from "./Icons";

export function CategoryUnavailable({
  slug,
  locationCode,
  categoryLabel,
  spaName,
}: {
  slug: string;
  locationCode: string;
  categoryLabel: string;
  spaName: string;
}) {
  return (
    <section className="spa-surface spa-rise mx-auto my-8 flex max-w-lg flex-col items-center p-8 text-center sm:p-10">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[color:var(--champagne-soft)] text-[color:var(--champagne)]">
        <IconSparkle className="h-6 w-6" />
      </span>
      <span className="spa-eyebrow mt-4 text-[color:var(--champagne)]">Not Offered Here</span>
      <h1 className="spa-display mt-1.5 text-3xl font-semibold text-[color:var(--ink)]">
        {categoryLabel} is not available
      </h1>
      <p className="mt-2 max-w-sm text-xs leading-relaxed text-[color:var(--muted)] sm:text-sm">
        {spaName} does not currently offer {categoryLabel.toLowerCase()} through this portal. Explore the services available at this branch or reach out to reception.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <Link
          href={spaPortalHref(slug, "", { location: locationCode })}
          className="spa-button spa-button-ink spa-button-sm"
        >
          <IconArrowLeft className="h-3.5 w-3.5" /> Back to Service Hub
        </Link>
        <Link
          href={spaPortalHref(slug, "/support", { location: locationCode })}
          className="spa-button spa-button-outline spa-button-sm"
        >
          Contact Reception
        </Link>
      </div>
    </section>
  );
}
