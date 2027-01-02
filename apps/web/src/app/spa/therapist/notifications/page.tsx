'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { formatDateShort, formatTimeLabel } from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const NOTIFICATIONS_CACHE_KEY = 'spa_therapist_notifications';

type NotificationsCachePayload = {
  notifications: NotifRow[];
  unreadCount: number;
};

type NotifRow = {
  id: string;
  subject: string | null;
  body: string;
  priority: string | null;
  category: string | null;
  readAt: string | null;
  createdAt: string;
};

export default function SpaTherapistNotificationsPage() {
  const [items, setItems] = useState<NotifRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useSpaPageLoading(loading && items.length === 0);

  const load = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<NotificationsCachePayload>(NOTIFICATIONS_CACHE_KEY) : null;
    if (cached) {
      setItems(cached.notifications);
      setUnreadCount(cached.unreadCount);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const res = await fetch('/api/v1/spa/therapist/notifications', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        const next: NotificationsCachePayload = {
          notifications: body.notifications || [],
          unreadCount: body.unreadCount || 0,
        };
        setItems(next.notifications);
        setUnreadCount(next.unreadCount);
        setSpaViewCache(NOTIFICATIONS_CACHE_KEY, next);
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id?: string, markAll = false) {
    const res = await fetch('/api/v1/spa/therapist/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(markAll ? { markAll: true } : { id }),
    });
    if (res.ok) {
      if (markAll) toast.success('All notifications marked read.');
      await load(true);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">Inbox</p>
          <h1 className="mt-1 text-2xl font-bold text-white">Notifications</h1>
          <p className="mt-1 text-sm text-slate-400">{unreadCount} unread update{unreadCount === 1 ? '' : 's'}</p>
        </div>
        <div className="flex gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void markRead(undefined, true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-400/30 bg-teal-500/10 px-3 py-2 text-xs font-semibold text-teal-200 hover:bg-teal-500/20"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {loading && items.length === 0 ? (
        <SpaContentSkeleton variant="table" rows={5} />
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <Bell className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">You&apos;re all caught up</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => { if (!n.readAt) void markRead(n.id); }}
              className={cn(
                'block w-full rounded-2xl border p-4 text-left transition',
                n.readAt
                  ? 'border-white/[0.06] bg-[#0c1624] text-slate-400'
                  : 'border-[#d4a853]/30 bg-[#d4a853]/[0.07] text-slate-100',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-white">{n.subject || 'Update'}</p>
                <span className="shrink-0 text-[10px] text-slate-500">
                  {formatDateShort(n.createdAt)} · {formatTimeLabel(n.createdAt)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed">{n.body}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
