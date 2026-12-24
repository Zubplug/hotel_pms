'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  Clock,
  CreditCard,
  MessageCircle,
  Package,
  X,
} from 'lucide-react';

export type SpaOperationalAlert = {
  id: string;
  category: 'APPOINTMENTS' | 'PAYMENTS' | 'INVENTORY' | 'CONSULTATIONS';
  severity: 'warn' | 'info' | 'urgent';
  title: string;
  description: string;
  href: string;
};

const ALERT_ICON: Record<SpaOperationalAlert['category'], React.ComponentType<{ className?: string }>> = {
  APPOINTMENTS: Clock,
  PAYMENTS: CreditCard,
  INVENTORY: Package,
  CONSULTATIONS: MessageCircle,
};

const SEVERITY_STYLE: Record<SpaOperationalAlert['severity'], string> = {
  urgent: 'border-rose-500/30 bg-rose-500/[0.08] text-rose-200',
  warn: 'border-amber-500/30 bg-amber-500/[0.08] text-amber-200',
  info: 'border-sky-500/25 bg-sky-500/[0.06] text-sky-200',
};

export function SpaNotificationDrawer({
  open,
  onClose,
  alerts,
  readIds,
  onMarkAllRead,
}: {
  open: boolean;
  onClose: () => void;
  alerts: SpaOperationalAlert[];
  readIds: string[];
  onMarkAllRead: () => void;
}) {
  const [filter, setFilter] = useState<'ALL' | SpaOperationalAlert['category']>('ALL');

  if (!open) return null;

  const readSet = new Set(readIds);
  const visible = filter === 'ALL' ? alerts : alerts.filter((a) => a.category === filter);
  const unreadCount = alerts.filter((a) => !readSet.has(a.id)).length;

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Operational Notifications"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-white/[0.1] bg-[#0b1525] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#d894a3]/10 text-[#e5aeb9]">
              <Bell className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-white">Operational Alerts</h2>
              <p className="text-[11px] text-slate-400">
                {unreadCount > 0 ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}` : 'All caught up'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {alerts.length > 0 && unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/[0.06]"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto border-b border-white/[0.06] px-4 py-2.5">
          {(['ALL', 'APPOINTMENTS', 'PAYMENTS', 'INVENTORY', 'CONSULTATIONS'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide transition ${
                filter === tab
                  ? 'bg-[#d894a3]/20 text-[#f1c4ce] border border-[#d894a3]/35'
                  : 'border border-white/[0.06] bg-white/[0.02] text-slate-400 hover:text-white'
              }`}
            >
              {tab === 'ALL' ? 'All' : tab.toLowerCase()}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] py-12 text-center">
              <AlertTriangle className="h-6 w-6 text-slate-600" />
              <p className="mt-2 text-xs font-medium text-slate-300">No active alerts</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Live operational warnings appear here automatically.
              </p>
            </div>
          ) : (
            visible.map((alert) => {
              const Icon = ALERT_ICON[alert.category];
              const isUnread = !readSet.has(alert.id);
              return (
                <Link
                  key={alert.id}
                  href={alert.href}
                  onClick={onClose}
                  className={`block rounded-xl border p-3.5 transition hover:brightness-110 ${SEVERITY_STYLE[alert.severity]}`}
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-white">{alert.title}</p>
                        {isUnread && <span className="h-2 w-2 shrink-0 rounded-full bg-rose-400" />}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed opacity-85">
                        {alert.description}
                      </p>
                    </div>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
