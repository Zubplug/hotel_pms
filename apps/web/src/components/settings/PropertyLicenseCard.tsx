'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, RefreshCw, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';

type License = {
  keyId: string;
  status: string;
  expiresAt: string | null;
  activatedAt: string | null;
  lastUsedAt: string | null;
  activationCount: number;
  rotatedAt: string | null;
  revokedAt: string | null;
};

type LicenseResponse = {
  eligible: boolean;
  license: License | null;
  subscriptionExpiresAt: string | null;
};

function formatDate(value: string | null) {
  if (!value) return 'Not yet';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function PropertyLicenseCard({ propertyId }: { propertyId: string }) {
  const [license, setLicense] = useState<License | null>(null);
  const [eligible, setEligible] = useState<boolean | null>(null);
  const [subscriptionExpiresAt, setSubscriptionExpiresAt] = useState<string | null>(null);
  const [enrollmentKey, setEnrollmentKey] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setIsLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/license`, { cache: 'no-store' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to load POS licensing status');
      const data = json.data as LicenseResponse;
      setEligible(data.eligible);
      setLicense(data.license);
      setSubscriptionExpiresAt(data.subscriptionExpiresAt ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load POS licensing status');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void load(); }, [propertyId]);

  const generate = async () => {
    const action = license?.status === 'ACTIVE' ? 'rotate' : 'generate';
    if (!window.confirm(action === 'rotate'
      ? 'Rotate this property enrollment key? Existing terminals will remain active, but the old key will stop working for new activations.'
      : 'Generate a property enrollment key for new LodgeCore POS terminals?')) return;
    setIsWorking(true);
    setError('');
    setEnrollmentKey('');
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/license`, { method: 'POST' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to generate enrollment key');
      setLicense(json.data.license);
      setEnrollmentKey(json.data.enrollmentKey);
      toast.success(action === 'rotate' ? 'Enrollment key rotated' : 'Enrollment key generated');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to generate enrollment key';
      setError(message);
      toast.error(message);
    } finally {
      setIsWorking(false);
    }
  };

  const revoke = async () => {
    if (!window.confirm('Revoke this property enrollment key? New terminal activations will be blocked until a new key is generated. Existing terminals will not be automatically deleted.')) return;
    setIsWorking(true);
    setError('');
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/license`, { method: 'DELETE' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to revoke enrollment key');
      setLicense((current) => current ? { ...current, status: 'REVOKED', revokedAt: json.data.revokedAt } : null);
      setEnrollmentKey('');
      toast.success('Enrollment key revoked');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to revoke enrollment key';
      setError(message);
      toast.error(message);
    } finally {
      setIsWorking(false);
    }
  };

  const copyKey = async () => {
    await navigator.clipboard.writeText(enrollmentKey);
    toast.success('Enrollment key copied');
  };

  const active = license?.status === 'ACTIVE';

  if (!isLoading && eligible === false) return null;

  return (
    <Card className="overflow-hidden border-slate-200 shadow-sm">
      <CardHeader className="border-b border-slate-100 bg-gradient-to-r from-slate-950 to-slate-800 text-white">
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg"><KeyRound className="h-5 w-5 text-cyan-300" /> POS terminal licensing</CardTitle>
            <CardDescription className="mt-1 text-slate-300">Enroll new LodgeCore Desktop terminals under this property subscription.</CardDescription>
          </div>
          <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold ${active ? 'border-emerald-300/30 bg-emerald-400/10 text-emerald-200' : 'border-amber-300/30 bg-amber-400/10 text-amber-200'}`}>
            {active ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            {isLoading ? 'Checking' : active ? 'Enrollment enabled' : 'Needs enrollment key'}
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-6">
        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
        {isLoading ? <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading licensing status…</div> : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Subscription through</p><p className="mt-1 text-sm font-medium text-slate-900">{formatDate(subscriptionExpiresAt)}</p></div>
              <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Terminals activated</p><p className="mt-1 text-sm font-medium text-slate-900">{license?.activationCount ?? 0}</p></div>
              <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Last activation</p><p className="mt-1 text-sm font-medium text-slate-900">{formatDate(license?.lastUsedAt ?? null)}</p></div>
            </div>
            {license?.keyId && <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm"><span className="text-slate-500">Key reference:</span> <code className="font-mono text-slate-800">{license.keyId}</code><span className="ml-2 text-slate-400">(secret never shown again)</span></div>}
            {enrollmentKey && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-start gap-3"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" /><div className="min-w-0 flex-1"><p className="font-semibold text-amber-900">Copy this key now</p><p className="mt-1 text-sm text-amber-800">It is displayed once. Share it only with the authorized installer for this property.</p><div className="mt-3 flex gap-2"><input readOnly value={enrollmentKey} className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 font-mono text-xs text-slate-800" /><Button type="button" variant="outline" onClick={copyKey} className="shrink-0 gap-2"><Copy className="h-4 w-4" />Copy</Button></div></div></div>
              </div>
            )}
            <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
              <Button type="button" onClick={generate} disabled={isWorking} className="gap-2 bg-slate-900 text-white hover:bg-slate-700"><RefreshCw className="h-4 w-4" />{active ? 'Rotate enrollment key' : 'Generate enrollment key'}</Button>
              {active && <Button type="button" variant="outline" onClick={revoke} disabled={isWorking} className="gap-2 border-rose-200 text-rose-700 hover:bg-rose-50"><XCircle className="h-4 w-4" />Revoke key</Button>}
              <Button type="button" variant="ghost" onClick={() => void load()} disabled={isLoading || isWorking} className="gap-2"><Check className="h-4 w-4" />Refresh status</Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
