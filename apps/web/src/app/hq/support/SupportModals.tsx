'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  FileCode2,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  DEFAULT_SLA_HOURS,
  extractSyncDiagnostics,
  normalizePriority,
  RESOLUTION_CODES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  type HQAdminOption,
  type HQOrganizationOption,
  type HQSupportTicket,
  type ResolutionCode,
  type TicketCategory,
  type TicketPriority,
} from './support-utils';

export function NewTicketModal({
  organizations,
  hqAdmins,
  currentAdminEmail,
  onClose,
  onCreated,
}: {
  organizations: HQOrganizationOption[];
  hqAdmins: HQAdminOption[];
  currentAdminEmail: string;
  onClose: () => void;
  onCreated: (ticket: HQSupportTicket) => void;
}) {
  const [organizationId, setOrganizationId] = useState('');
  const [requesterEmail, setRequesterEmail] = useState(currentAdminEmail);
  const [priority, setPriority] = useState<TicketPriority>('NORMAL');
  const [category, setCategory] = useState<TicketCategory>('PMS_FRONTDESK');
  const [assignee, setAssignee] = useState(currentAdminEmail);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [customSla, setCustomSla] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch('/api/hq/support', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId: organizationId || null,
          requesterEmail: requesterEmail.trim(),
          priority,
          category,
          assignee: assignee.trim() || null,
          subject: subject.trim(),
          description: description.trim(),
          slaDueAt: customSla ? new Date(customSla).toISOString() : undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ticket?: HQSupportTicket;
        error?: string;
      } | null;
      if (!response.ok || !payload?.ticket) {
        setError(payload?.error || 'Could not create support ticket.');
        return;
      }
      onCreated(payload.ticket);
      onClose();
    } catch {
      setError('Network error while creating ticket.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020713]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#101b2f] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-indigo-300">
              HQ Incident Intake
            </p>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-white">
              Open HQ support ticket
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Log an internal incident, property escalation, or customer concierge request with SLA tracking.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="size-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Organisation
              </label>
              <select
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              >
                <option value="">Unlinked / Platform-wide</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.propertiesCount} prop)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Requester Email
              </label>
              <input
                type="email"
                required
                value={requesterEmail}
                onChange={(e) => setRequesterEmail(e.target.value)}
                placeholder="gm@property.com"
                className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Priority ({DEFAULT_SLA_HOURS[priority]}h SLA)
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(normalizePriority(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              >
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p} ({DEFAULT_SLA_HOURS[p]}h target)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
                className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              >
                {TICKET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Assign Owner
              </label>
              <select
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              >
                <option value="">Leave unassigned (OPEN)</option>
                {hqAdmins.map((adm) => (
                  <option key={adm.id} value={adm.email}>
                    {adm.name} ({adm.email})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Subject
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={180}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g., Stanzel Grand offline folio conflict verification"
              className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Incident Description & Context
            </label>
            <textarea
              required
              minLength={5}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include property name, shift/business date, reservation or folio ID, and observed behavior..."
              className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2.5 text-xs leading-relaxed text-white outline-none focus:border-indigo-400"
            />
          </div>

          <div className="rounded-xl border border-white/8 bg-white/[.025] p-3.5">
            <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Optional Custom SLA Deadline Override
            </label>
            <input
              type="datetime-local"
              value={customSla}
              onChange={(e) => setCustomSla(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#0b1525] px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-400 sm:w-auto"
            />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Leave blank to auto-apply the {DEFAULT_SLA_HOURS[priority]}h {priority} SLA target.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-white/8 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
            >
              <Plus className="size-3.5" />
              {submitting ? 'Creating…' : 'Create Ticket'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ResolveTicketModal({
  ticket,
  onClose,
  onConfirm,
}: {
  ticket: HQSupportTicket;
  onClose: () => void;
  onConfirm: (payload: {
    status: 'RESOLVED' | 'CLOSED';
    resolutionCode: ResolutionCode;
    resolutionSummary: string;
  }) => Promise<void>;
}) {
  const [targetStatus, setTargetStatus] = useState<'RESOLVED' | 'CLOSED'>('RESOLVED');
  const [resolutionCode, setResolutionCode] = useState<ResolutionCode>('FIXED_CONFIG');
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await onConfirm({
        status: targetStatus,
        resolutionCode,
        resolutionSummary: resolutionSummary.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020713]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#101b2f] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-emerald-300">
              Closure & RCA Sign-off
            </p>
            <h2 className="mt-1.5 text-lg font-semibold text-white">
              Resolve {ticket.number}
            </h2>
            <p className="mt-1 line-clamp-1 text-xs text-slate-400">{ticket.subject}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close resolution modal"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Final State
              </label>
              <select
                value={targetStatus}
                onChange={(e) => setTargetStatus(e.target.value as 'RESOLVED' | 'CLOSED')}
                className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
              >
                <option value="RESOLVED">RESOLVED (Customer can follow up)</option>
                <option value="CLOSED">CLOSED (Locked complete)</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Root Cause Code
              </label>
              <select
                value={resolutionCode}
                onChange={(e) => setResolutionCode(e.target.value as ResolutionCode)}
                className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
              >
                {RESOLUTION_CODES.map((code) => (
                  <option key={code} value={code}>
                    {code.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Resolution Summary
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={resolutionSummary}
              onChange={(e) => setResolutionSummary(e.target.value)}
              placeholder="Document what was verified, corrected, or communicated..."
              className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2.5 text-xs leading-relaxed text-white outline-none focus:border-emerald-400"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-white/8 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <CheckCircle2 className="size-3.5" />
              {saving ? 'Saving…' : 'Confirm Resolution'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SlaOverrideModal({
  ticket,
  currentDueAt,
  onClose,
  onSave,
}: {
  ticket: HQSupportTicket;
  currentDueAt: string;
  onClose: () => void;
  onSave: (slaDueAt: string | null) => Promise<void>;
}) {
  const initialLocal = currentDueAt ? new Date(currentDueAt).toISOString().slice(0, 16) : '';
  const [deadlineLocal, setDeadlineLocal] = useState(initialLocal);
  const [saving, setSaving] = useState(false);

  function addHoursFromNow(hours: number) {
    const dt = new Date(Date.now() + hours * 3_600_000);
    setDeadlineLocal(dt.toISOString().slice(0, 16));
  }

  async function submitValue(slaDueAt: string | null) {
    setSaving(true);
    try {
      await onSave(slaDueAt);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020713]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101b2f] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-white/8 pb-3.5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-amber-300">
              SLA Deadline Control
            </p>
            <h2 className="mt-1 text-base font-semibold text-white">{ticket.number}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SLA modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: '+2h Urgent', hours: 2 },
              { label: '+6h High', hours: 6 },
              { label: '+24h Normal', hours: 24 },
              { label: '+72h Low', hours: 72 },
            ].map((preset) => (
              <button
                key={preset.hours}
                type="button"
                onClick={() => addHoursFromNow(preset.hours)}
                className="rounded-lg border border-white/10 bg-white/[.04] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-amber-400/40 hover:bg-amber-400/10"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Target Deadline (UTC)
            </label>
            <input
              type="datetime-local"
              value={deadlineLocal}
              onChange={(e) => setDeadlineLocal(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={() => submitValue(null)}
              className="rounded-xl border border-white/10 px-3 py-2 text-[11px] font-medium text-slate-300 hover:bg-white/[.06]"
            >
              Reset to priority default
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/10 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || !deadlineLocal}
                onClick={() => submitValue(new Date(`${deadlineLocal}:00.000Z`).toISOString())}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <Clock3 className="size-3.5" />
                {saving ? 'Updating…' : 'Apply SLA'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DiagnosticPayloadModal({
  ticket,
  onClose,
}: {
  ticket: HQSupportTicket;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const diag = extractSyncDiagnostics(ticket);
  const rawMetadata = ticket.metadata || {};

  async function handleCopyJson() {
    await navigator.clipboard?.writeText(JSON.stringify(rawMetadata, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020713]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/10 bg-[#101b2f] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-cyan-300">
              Diagnostic & Metadata Inspector
            </p>
            <h2 className="mt-1.5 flex items-center gap-2 text-xl font-semibold text-white">
              <FileCode2 className="size-5 text-cyan-300" />
              {ticket.number}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {ticket.organization?.name || 'Unlinked'} · {ticket.requesterEmail}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[.08]"
            >
              {copied ? <Check className="size-3.5 text-emerald-300" /> : <Copy className="size-3.5" />}
              {copied ? 'Copied JSON' : 'Copy Metadata'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {diag.isSyncDiagnostic && (
          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            {[
              { label: 'Channel', value: diag.channel || '—' },
              { label: 'Failure Class', value: diag.failureClass || 'UNKNOWN' },
              { label: 'Retryable', value: diag.retryable === null ? '—' : diag.retryable ? 'Yes' : 'No (Manual review)' },
              { label: 'Aggregate', value: diag.aggregateType ? `${diag.aggregateType} · ${diag.aggregateId || '—'}` : '—' },
              { label: 'Event Type', value: diag.eventType || '—' },
              { label: 'Device / Attempts', value: `${diag.deviceId || '—'} · ${diag.attemptCount ?? 0} tries` },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-white/8 bg-white/[.03] px-3.5 py-2.5"
              >
                <p className="text-[10px] uppercase tracking-wider text-slate-500">{item.label}</p>
                <p className="mt-1 truncate font-mono text-xs text-slate-100">{item.value}</p>
              </div>
            ))}
          </div>
        )}

        {diag.error && (
          <div className="mt-4 rounded-xl border border-rose-400/20 bg-rose-500/[.07] p-3.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-rose-300">
              <ShieldAlert className="size-3.5" />
              Captured Failure Trace
            </div>
            <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-rose-100">
              {diag.error}
            </pre>
          </div>
        )}

        <div className="mt-4">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Full Ticket Metadata & Raw Payload
          </p>
          <pre className="max-h-96 overflow-auto rounded-xl border border-white/10 bg-[#08101d] p-4 font-mono text-xs leading-relaxed text-cyan-100">
            {JSON.stringify(rawMetadata, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
}
