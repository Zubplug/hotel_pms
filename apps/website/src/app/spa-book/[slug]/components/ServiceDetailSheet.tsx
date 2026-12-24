"use client";

import React from "react";
import { SPA_DEPARTMENT_LABELS, resolveSpaVariantUnitPrice, type SpaDepartment } from "@hotel-pms/types";
import {
  DELIVERY_MODE_META,
  fmtNaira,
  getServiceFallbackImage,
  type DeliveryMode,
  type ServiceItem,
} from "./types";
import { IconCalendar, IconClock, IconShield, IconVideo, IconX } from "./Icons";

export function ServiceDetailSheet({
  service,
  supportsHotelGuests = true,
  onClose,
  onBook,
}: {
  service: ServiceItem | null;
  supportsHotelGuests?: boolean;
  onClose: () => void;
  onBook: (service: ServiceItem) => void;
}) {
  if (!service) return null;

  const deptLabel =
    SPA_DEPARTMENT_LABELS[(service.department?.toUpperCase() || "SPA") as SpaDepartment] || service.categoryName;
  const imgSrc = service.imageUrl || getServiceFallbackImage(service);
  const deliveryModes = (service.supportedDeliveryModes ?? ["IN_SPA"]).filter(
    (m): m is DeliveryMode =>
      m in DELIVERY_MODE_META && (supportsHotelGuests || m !== "HOTEL_ROOM"),
  );

  return (
    <div
      className="spa-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-detail-title"
      onClick={onClose}
    >
      <div className="spa-sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="relative h-56 w-full overflow-hidden bg-[#efe8da] sm:h-64 sm:rounded-t-[28px]">
          <img src={imgSrc} alt={service.name} className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/15" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close service details"
            className="spa-icon-button absolute right-4 top-4 h-9 w-9 border-0 bg-white/92 shadow-md backdrop-blur"
          >
            <IconX className="h-4 w-4" />
          </button>
          <span className="absolute bottom-3.5 left-4 rounded-full bg-white/92 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--ink)]">
            {service.isConsultation ? "Consultation" : deptLabel}
          </span>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">{service.categoryName}</span>
            <h2 id="service-detail-title" className="spa-display mt-1 text-3xl font-semibold leading-tight text-[color:var(--ink)]">
              {service.name}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[color:var(--muted)]">
              <span className="text-lg font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(service.price)}</span>
              <span className="inline-flex items-center gap-1">
                <IconClock className="h-3.5 w-3.5" /> {service.durationMinutes} minutes
              </span>
              {service.isConsultation && (
                <span className="spa-badge spa-badge-soft">
                  <IconVideo className="h-3 w-3" /> {(service.consultationChannels || ["CHAT"]).join(" / ")}
                </span>
              )}
            </div>
          </div>

          {service.description && (
            <p className="text-sm leading-relaxed text-[color:var(--ink-2)]">{service.description}</p>
          )}

          {service.variants && service.variants.length > 0 && (
            <div>
              <div className="spa-label">Available options</div>
              <div className="grid gap-2">
                {service.variants.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded-2xl border border-[color:var(--line)] bg-white px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[color:var(--ink)]">{v.name}</div>
                      <div className="text-[color:var(--muted)]">{v.durationMinutes} min</div>
                    </div>
                    <span className="font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(resolveSpaVariantUnitPrice(service.price, v.price))}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {service.addons && service.addons.length > 0 && (
            <div>
              <div className="spa-label">Optional enhancements</div>
              <div className="flex flex-wrap gap-1.5">
                {service.addons.slice(0, 8).map((addon) => (
                  <span key={addon.id} className="spa-badge spa-badge-ink">
                    {addon.name} (+{fmtNaira(addon.price)})
                  </span>
                ))}
              </div>
            </div>
          )}

          {deliveryModes.length > 0 && (
            <div>
              <div className="spa-label">Where it&apos;s offered</div>
              <div className="flex flex-wrap gap-1.5">
                {deliveryModes.map((mode) => (
                  <span key={mode} className="spa-badge spa-badge-soft">
                    {DELIVERY_MODE_META[mode].label}
                  </span>
                ))}
              </div>
            </div>
          )}

          {service.patchTestRequiredHours && service.patchTestRequiredHours > 0 && (
            <div className="flex items-start gap-2 rounded-2xl border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] p-3 text-xs text-[#6e5220]">
              <IconShield className="mt-0.5 h-4 w-4 shrink-0" />
              <span>A patch test is required at least {service.patchTestRequiredHours} hours prior to this treatment.</span>
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onBook(service);
              }}
              className="spa-button spa-button-ink w-full"
            >
              <IconCalendar className="h-4 w-4" /> Continue to booking
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
