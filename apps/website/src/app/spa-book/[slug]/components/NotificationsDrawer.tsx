"use client";

import React from "react";
import { type PortalData, type PortalTab } from "./types";
import { IconBell, IconCalendar, IconX } from "./Icons";

export function NotificationsDrawer({
  open,
  onClose,
  portalData,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  portalData: PortalData | null;
  onNavigate: (tab: PortalTab) => void;
}) {
  if (!open) return null;

  const notifications = portalData?.notifications ?? [];
  const upcoming = (portalData?.appointments ?? [])
    .filter((a) => ["BOOKED", "CONFIRMED"].includes(a.status.toUpperCase()) && new Date(a.scheduledStart).getTime() > Date.now())
    .slice(0, 3);

  return (
    <div className="spa-sheet-backdrop" role="dialog" aria-modal="true" aria-label="Notifications" onClick={onClose}>
      <div className="spa-sheet-panel space-y-4 p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">Updates</span>
            <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">Notifications</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close notifications" className="spa-icon-button">
            <IconX className="h-4 w-4" />
          </button>
        </div>

        {!portalData?.authenticated ? (
          <div className="spa-surface-soft space-y-3 p-6 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              <IconBell className="h-5 w-5" />
            </span>
            <p className="text-sm font-semibold text-[color:var(--ink)]">Sign in for live booking updates</p>
            <p className="text-xs leading-relaxed text-[color:var(--muted)]">
              Receive appointment reminders, payment confirmations, and consultation alerts in one place.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate("PROFILE");
              }}
              className="spa-button spa-button-ink spa-button-sm"
            >
              Sign in with email
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {upcoming.length > 0 && (
              <div className="space-y-2">
                <div className="spa-label mb-1">Upcoming reminders</div>
                {upcoming.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate("BOOKINGS");
                    }}
                    className="spa-surface flex w-full items-start gap-3 p-3.5 text-left transition hover:border-[color:var(--brand-line)]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                      <IconCalendar className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-[color:var(--ink)]">
                        {a.treatments[0]?.name || a.appointmentNumber}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                        {new Date(a.scheduledStart).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <div className="spa-label mb-1">Recent messages</div>
              {notifications.length === 0 ? (
                <div className="spa-surface-soft p-5 text-center text-xs text-[color:var(--muted)]">
                  You&apos;re all caught up. No new notifications.
                </div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="spa-surface p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-bold text-[color:var(--ink)]">{n.subject || "Spa update"}</h3>
                      <span className="shrink-0 text-[10px] text-[color:var(--muted)]">
                        {new Date(n.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">{n.body}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
