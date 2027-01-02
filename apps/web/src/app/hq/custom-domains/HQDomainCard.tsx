'use client';

import React, { useState, useTransition } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  activateCustomDomainRequest,
  markDomainLiveOverride,
  verifyAndGoLiveCustomDomain,
} from './actions';

export type HQDomainItem = {
  id: string;
  organizationName: string;
  propertyName: string;
  domain: string;
  status: string;
  amount: number;
  currency: string;
  domainTarget: string;
  reviewedBy: string | null;
  bookingSite: {
    customDomain: string | null;
    domainStatus: string | null;
    verificationToken: string | null;
    verifiedAt: string | null;
  } | null;
};

const AWS_SERVER_IP = '13.63.250.157';
const AWS_CNAME_TARGET = 'lodgecore.zubplug.com.ng';

function isSubdomainName(hostname: string) {
  return hostname.split('.').filter(Boolean).length > 2;
}

export function HQDomainCard({ item }: { item: HQDomainItem }) {
  const siteStatus = (item.bookingSite?.domainStatus || '').toUpperCase();
  const isLive = Boolean(
    item.bookingSite?.customDomain === item.domain && ['ACTIVE', 'VERIFIED'].includes(siteStatus),
  );
  const needsProvision = item.status === 'PAID';
  const needsDns = item.status === 'ACTIVE' && !isLive;

  const [expanded, setExpanded] = useState(needsProvision || needsDns);
  const [target, setTarget] = useState(item.domainTarget || 'BOOKING_ENGINE');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const subdomain = isSubdomainName(item.domain);
  const hostLabel = subdomain ? item.domain.split('.')[0] : '@';
  const certbotCmd = `sudo certbot certonly --webroot -w /opt/hotel_pms/deploy/nginx/certbot/www -d ${item.domain} && sudo docker exec deploy-nginx-1 nginx -t && sudo docker exec deploy-nginx-1 nginx -s reload`;

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const runAction = (name: string, fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => {
    setFeedback(null);
    setPendingAction(name);
    startTransition(async () => {
      const res = await fn();
      setPendingAction(null);
      if (res.ok) {
        setFeedback({ kind: 'ok', text: res.message || 'Action completed.' });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Action failed.' });
      }
    });
  };

  const badge = isLive
    ? { cls: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300', dot: 'bg-emerald-400', label: 'Live · SSL Active' }
    : needsDns
      ? { cls: 'border-amber-500/35 bg-amber-500/15 text-amber-200', dot: 'bg-amber-400 animate-pulse', label: 'Pending DNS & SSL' }
      : needsProvision
        ? { cls: 'border-cyan-500/35 bg-cyan-500/15 text-cyan-200', dot: 'bg-cyan-400 animate-pulse', label: 'Paid · Needs Setup' }
        : { cls: 'border-slate-600/50 bg-slate-800 text-slate-300', dot: 'bg-slate-400', label: item.status.replaceAll('_', ' ') };

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-700/60 bg-slate-900/70 shadow-lg backdrop-blur-sm">
      {/* Header Row */}
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 font-mono text-xs font-semibold text-white">
              <Globe className="h-3.5 w-3.5 text-teal-400" />
              {item.domain}
            </span>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
              {badge.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
            <span className="font-medium text-slate-200">{item.organizationName}</span>
            <span>·</span>
            <span>{item.propertyName}</span>
            <span>·</span>
            <span className="font-mono text-[11px]">
              {item.currency.toUpperCase()} {(item.amount / 100).toLocaleString('en-NG', { minimumFractionDigits: 0 })}
            </span>
            <span>·</span>
            <span>{item.domainTarget.replaceAll('_', ' ')}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isLive && (
            <a
              href={`https://${item.domain}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
            >
              Open Live
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            {expanded ? 'Hide controls' : 'Manage DNS & SSL'}
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Operations Panel */}
      {expanded && (
        <div className="space-y-4 border-t border-slate-800 bg-slate-950/50 p-4 sm:p-5">
          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                feedback.kind === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Stage 1: Paid -> Provision */}
          {needsProvision && (
            <div className="flex flex-col gap-3 rounded-xl border border-cyan-500/25 bg-cyan-500/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-xs font-semibold text-cyan-200">Step 1: Provision &amp; generate DNS token</div>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Creates the booking site binding and generates the TXT verification token for DNS setup on AWS Nginx.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  className="h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-200"
                >
                  <option value="BOOKING_ENGINE">Booking Engine / Spa</option>
                  <option value="LODGECORE_WEBSITE">LodgeCore Website</option>
                  <option value="STANDALONE_API">Standalone API</option>
                </select>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => runAction('activate', () => activateCustomDomainRequest(item.id, target))}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-50"
                >
                  {isPending && pendingAction === 'activate' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Provision &amp; Generate DNS
                </button>
              </div>
            </div>
          )}

          {/* DNS Records Table (when token exists) */}
          {item.bookingSite?.verificationToken && (
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                AWS EC2 DNS Records &amp; Certbot SSL
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {/* TXT Record */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>TXT · Host: {hostLabel}</span>
                    <button
                      type="button"
                      onClick={() => void copy('txt', item.bookingSite!.verificationToken!)}
                      className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200"
                    >
                      {copiedKey === 'txt' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'txt' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <code className="mt-1.5 block break-all font-mono text-[11px] text-white">
                    {item.bookingSite.verificationToken}
                  </code>
                </div>

                {/* A / CNAME Record -> AWS EC2 */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>{subdomain ? `CNAME · Host: ${hostLabel}` : 'A · Host: @'}</span>
                    <button
                      type="button"
                      onClick={() => void copy('dns', subdomain ? AWS_CNAME_TARGET : AWS_SERVER_IP)}
                      className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200"
                    >
                      {copiedKey === 'dns' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'dns' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <code className="mt-1.5 block break-all font-mono text-[11px] text-white">
                    {subdomain ? AWS_CNAME_TARGET : AWS_SERVER_IP}
                  </code>
                </div>
              </div>

              {/* Copyable Certbot + Nginx command */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Terminal className="h-3 w-3 text-teal-400" />
                    EC2 Certbot SSL &amp; Nginx Reload
                  </span>
                  <button
                    type="button"
                    onClick={() => void copy('certbot', certbotCmd)}
                    className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200"
                  >
                    {copiedKey === 'certbot' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === 'certbot' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <code className="mt-1.5 block break-all font-mono text-[11px] text-slate-200">
                  {certbotCmd}
                </code>
              </div>
            </div>
          )}

          {/* Action Buttons for Pending DNS / Re-sync */}
          {(needsDns || isLive) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-400" />
                {isLive
                  ? `Verified ${item.bookingSite?.verifiedAt ? new Date(item.bookingSite.verifiedAt).toLocaleDateString('en-GB') : ''} · SSL active`
                  : 'Once DNS propagates and Certbot SSL is added to Nginx, verify below to flip customer modal to LIVE.'}
              </div>
              {needsDns && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => runAction('verify', () => verifyAndGoLiveCustomDomain(item.id))}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isPending && pendingAction === 'verify' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Verify DNS &amp; Go Live
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => runAction('override', () => markDomainLiveOverride(item.id))}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    {isPending && pendingAction === 'override' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Force Mark Live
                  </button>
                </div>
              )}
            </div>
          )}

          {!needsProvision && !needsDns && !isLive && (
            <div className="text-xs text-slate-400">
              Waiting for customer to complete Flutterwave payment inside Spa Settings or the Billing Portal.
            </div>
          )}
        </div>
      )}
    </article>
  );
}
