'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, Save } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DEFAULT_SLA_MINUTES_BY_TYPE } from '@/lib/guest-request-sla';

const SLA_ROWS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'WAKE_UP_CALL', label: 'Wake-Up Calls', hint: 'Target minutes to acknowledge scheduled calls' },
  { key: 'SPECIAL_REQUEST', label: 'Towels & Special Requests', hint: 'Default target for towels, toiletries & late checkout messages' },
  { key: 'EXTRA_BED', label: 'Pillows / Extra Bed', hint: 'Housekeeping bedding delivery target' },
  { key: 'AIRPORT_TRANSFER', label: 'Taxi / Airport Transfer', hint: 'Target minutes to confirm transport' },
  { key: 'LAUNDRY', label: 'Laundry Pickup', hint: 'Pickup confirmation target' },
  { key: 'ROOM_SERVICE', label: 'Room Service Inquiries', hint: 'Front Desk follow-up target' },
  { key: 'OTHER', label: 'AC / Wi-Fi / Maintenance', hint: 'General room issue response target' },
];

export function GuestRequestSlaCard({ propertyId }: { propertyId: string }) {
  const [values, setValues] = useState<Record<string, number>>({ ...DEFAULT_SLA_MINUTES_BY_TYPE });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage(null);
    fetch(`/api/v1/properties/${propertyId}/guest-request-sla`)
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        const next = json?.data?.slaMinutes;
        if (next && typeof next === 'object') {
          setValues({ ...DEFAULT_SLA_MINUTES_BY_TYPE, ...next });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const sanitized: Record<string, number> = {};
      for (const row of SLA_ROWS) {
        const n = Math.round(Number(values[row.key] ?? DEFAULT_SLA_MINUTES_BY_TYPE[row.key]));
        sanitized[row.key] = Number.isFinite(n) ? Math.min(240, Math.max(1, n)) : DEFAULT_SLA_MINUTES_BY_TYPE[row.key];
      }
      const res = await fetch(`/api/v1/properties/${propertyId}/guest-request-sla`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slaMinutes: sanitized }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || 'Failed to save SLA settings.');
      setValues(sanitized);
      setMessage({ text: 'Guest request SLA timers saved.' });
    } catch (err: any) {
      setMessage({ text: err?.message || 'Could not save SLA settings.', error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <CardTitle>Guest Request SLA Timers</CardTitle>
            <CardDescription>
              Set response-time targets (in minutes) for Room QR &amp; Front Desk tickets. Tickets turn amber at 75% and red (OVERDUE) past target.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {message && (
          <div
            className={`flex items-center gap-2 rounded-xl border p-3 text-sm ${
              message.error
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {message.text}
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading SLA targets…
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {SLA_ROWS.map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-3 rounded-xl border bg-background p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{row.label}</p>
                    <p className="text-xs text-muted-foreground truncate">{row.hint}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Input
                      type="number"
                      min={1}
                      max={240}
                      value={values[row.key] ?? DEFAULT_SLA_MINUTES_BY_TYPE[row.key]}
                      onChange={(e) =>
                        setValues((prev) => ({ ...prev, [row.key]: Number(e.target.value) }))
                      }
                      className="h-9 w-20 text-right font-mono tabular-nums"
                    />
                    <span className="text-xs text-muted-foreground">min</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end pt-1">
              <Button onClick={() => void handleSave()} disabled={saving} className="gap-2">
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save SLA timers'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
