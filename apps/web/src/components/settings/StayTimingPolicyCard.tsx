'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_STAY_TIMING_POLICY,
  type StayTimingChargeMode,
  type StayTimingPolicyConfig,
  type StayTimingRuleConfig,
} from '@/lib/stay-timing-policy';

interface StayTimingPolicyCardProps {
  propertyId: string;
}

export function StayTimingPolicyCard({ propertyId }: StayTimingPolicyCardProps) {
  const [policy, setPolicy] = useState<StayTimingPolicyConfig>(DEFAULT_STAY_TIMING_POLICY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [checkInTime, setCheckInTime] = useState('14:00');
  const [checkOutTime, setCheckOutTime] = useState('12:00');
  const [currency, setCurrency] = useState('NGN');

  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    fetch(`/api/v1/properties/${propertyId}/stay-timing-policy`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error?.message || 'Unable to load pricing policy');
        if (body?.data?.policy) setPolicy(body.data.policy);
        if (body?.data?.checkInTime) setCheckInTime(body.data.checkInTime);
        if (body?.data?.checkOutTime) setCheckOutTime(body.data.checkOutTime);
        if (body?.data?.baseCurrency) setCurrency(body.data.baseCurrency);
      })
      .catch((err) => setNotice({ text: err instanceof Error ? err.message : 'Unable to load policy', error: true }))
      .finally(() => setLoading(false));
  }, [propertyId]);

  const updateRule = (
    kind: 'earlyCheckIn' | 'lateCheckOut',
    patch: Partial<StayTimingRuleConfig>,
  ) => {
    setPolicy((prev) => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/stay-timing-policy`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(policy),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || 'Unable to save pricing policy');
      setNotice({ text: 'Early check-in & late check-out pricing policy saved.' });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'Unable to save policy', error: true });
    } finally {
      setSaving(false);
    }
  };

  const renderRule = (
    kind: 'earlyCheckIn' | 'lateCheckOut',
    title: string,
    standardLabel: string,
    cutoffLabel: string,
  ) => {
    const rule = policy[kind];
    return (
      <div className="rounded-xl border p-4 space-y-4 bg-slate-50/60">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">{title}</p>
            <p className="text-xs text-muted-foreground">{standardLabel}</p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={rule.enabled}
              onChange={(e) => updateRule(kind, { enabled: e.target.checked })}
            />
            Enabled
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-medium text-slate-700">
            <span>Pricing mode</span>
            <select
              className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
              value={rule.mode}
              disabled={!rule.enabled}
              onChange={(e) => updateRule(kind, { mode: e.target.value as StayTimingChargeMode })}
            >
              <option value="PER_HOUR">Per hour ({currency})</option>
              <option value="FLAT">Flat fee ({currency})</option>
              <option value="PERCENT_OF_NIGHT">% of nightly rate</option>
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700">
            <span>{rule.mode === 'PERCENT_OF_NIGHT' ? 'Percentage (%)' : `Rate (${currency}, tax-inclusive)`}</span>
            <Input
              type="number"
              min="0"
              step={rule.mode === 'PERCENT_OF_NIGHT' ? '1' : '100'}
              className="h-9 text-xs"
              disabled={!rule.enabled}
              value={String(rule.value)}
              onChange={(e) => updateRule(kind, { value: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700">
            <span>Grace period (minutes free)</span>
            <Input
              type="number"
              min="0"
              max="240"
              className="h-9 text-xs"
              disabled={!rule.enabled}
              value={String(rule.gracePeriodMinutes)}
              onChange={(e) => updateRule(kind, { gracePeriodMinutes: Math.max(0, Math.min(240, Number(e.target.value) || 0)) })}
            />
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700">
            <span>{cutoffLabel}</span>
            <Input
              type="time"
              className="h-9 text-xs"
              disabled={!rule.enabled}
              value={rule.fullNightCutoffTime}
              onChange={(e) => updateRule(kind, { fullNightCutoffTime: e.target.value })}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-4 pt-1">
          {rule.mode === 'PER_HOUR' && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!rule.enabled}
                checked={rule.roundUpHours}
                onChange={(e) => updateRule(kind, { roundUpHours: e.target.checked })}
              />
              Round up to started hour
            </label>
          )}
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={!rule.enabled}
              checked={rule.capAtNightlyRate}
              onChange={(e) => updateRule(kind, { capAtNightlyRate: e.target.checked })}
            />
            Cap fee at 1 full night&apos;s rate
          </label>
        </div>
      </div>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-amber-600" />
          Early check-in &amp; late check-out pricing
        </CardTitle>
        <CardDescription>
          Used automatically at the Front Desk (online and offline). Fees are tax-inclusive and decomposed into Net Room Fee + VAT + Service Charge using the property&apos;s tax rules.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice && (
          <div className={`flex items-center gap-2 rounded-lg border p-2.5 text-xs ${notice.error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice.text}
          </div>
        )}
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading pricing policy…
          </div>
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              {renderRule('earlyCheckIn', 'Early check-in fee', `Standard check-in is ${checkInTime}`, 'Full-night cutoff (before)')}
              {renderRule('lateCheckOut', 'Late check-out fee', `Standard check-out is ${checkOutTime}`, 'Full-night cutoff (after)')}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.allowComplimentaryWaiver}
                  onChange={(e) => setPolicy((p) => ({ ...p, allowComplimentaryWaiver: e.target.checked }))}
                />
                Allow staff to waive fees as complimentary (requires reason)
              </label>
              <Button size="sm" onClick={() => void handleSave()} disabled={saving} className="gap-1.5">
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving…' : 'Save pricing policy'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
