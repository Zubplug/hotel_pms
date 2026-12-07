'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  Download,
  FileCode2,
  Filter,
  Headset,
  Inbox,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import {
  buildTicketsCsv,
  computeSupportMetrics,
  extractSyncDiagnostics,
  extractWorklog,
  formatDurationShort,
  getSlaAssessment,
  getTicketCategory,
  getTicketSource,
  HQ_RUNBOOK_MACROS,
  isActiveTicketStatus,
  normalizePriority,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type HQAdminOption,
  type HQOrganizationOption,
  type HQSupportTicket,
  type ResolutionCode,
  type TicketCategory,
  type TicketStatus,
} from './support-utils';
import {
  DiagnosticPayloadModal,
  NewTicketModal,
  ResolveTicketModal,
  SlaOverrideModal,
} from './SupportModals';
import { SupportChartsRow } from './SupportChartsRow';

type QueueTab =
  | 'NEEDS_ATTENTION'
  | 'SLA_RISK'
  | 'SYNC'
  | 'UNASSIGNED'
  | 'CUSTOMER'
  | 'RESOLVED'
  | 'ALL';

type SortMode = 'URGENCY' | 'NEWEST' | 'OLDEST' | 'SLA_DUE';

const PRIORITY_STYLES: Record<string, string> = {
  URGENT: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
  HIGH: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  NORMAL: 'border-sky-400/30 bg-sky-500/10 text-sky-200',
  LOW: 'border-slate-500/30 bg-slate-500/15 text-slate-300',
};

const STATUS_STYLES: Record<string, string> = {
  OPEN: 'border-cyan-400/30 bg-cyan-500/15 text-cyan-200',
  IN_PROGRESS: 'border-indigo-400/30 bg-indigo-500/15 text-indigo-200',
  WAITING_CUSTOMER: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
  RESOLVED: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
  CLOSED: 'border-slate-500/30 bg-slate-500/15 text-slate-300',
};

const PRIORITY_RANK: Record<string, number> = {
  URGENT: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleString('en-NG', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTicketDisplayTitle(ticket: HQSupportTicket): {
  headline: string;
  subline: string | null;
} {
  const diag = extractSyncDiagnostics(ticket);
  if (diag.isSyncDiagnostic && (diag.eventType || diag.error)) {
    const channelLabel = diag.channel === 'POS' ? 'POS' : 'Front Desk';
    const opLabel = diag.eventType
      ? `${diag.eventType.replaceAll('_', ' ')}${diag.aggregateType ? ` · ${diag.aggregateType}` : ''}`
      : ticket.subject;
    return {
      headline: `${channelLabel} Sync: ${opLabel}`,
      subline: diag.error || ticket.subject,
    };
  }
  return {
    headline: ticket.subject,
    subline: null,
  };
}

function formatShortNumber(number: string): string {
  if (number.length <= 18) return number;
  return `${number.slice(0, 15)}…`;
}

export function SupportTicketControlCenter({
  initialTickets,
  hqAdmins,
  organizations,
  currentAdmin,
}: {
  initialTickets: HQSupportTicket[];
  hqAdmins: HQAdminOption[];
  organizations: HQOrganizationOption[];
  currentAdmin: HQAdminOption;
}) {
  const [tickets, setTickets] = useState<HQSupportTicket[]>(initialTickets);
  const [selectedId, setSelectedId] = useState<string>(initialTickets[0]?.id || '');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());

  const [queueTab, setQueueTab] = useState<QueueTab>('NEEDS_ATTENTION');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [orgFilter, setOrgFilter] = useState<string>('');
  const [sortMode, setSortMode] = useState<SortMode>('URGENCY');
  const [showAnalytics, setShowAnalytics] = useState<boolean>(true);

  const [savingId, setSavingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string>('Live snapshot');
  const [banner, setBanner] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  // Composer state
  const [noteBody, setNoteBody] = useState('');
  const [noteVisibility, setNoteVisibility] = useState<'INTERNAL' | 'CUSTOMER'>('INTERNAL');
  const [noteNextStatus, setNoteNextStatus] = useState<string>('');
  const [postingNote, setPostingNote] = useState(false);

  // Modals & micro UI state
  const [showNewModal, setShowNewModal] = useState(false);
  const [resolveTarget, setResolveTarget] = useState<HQSupportTicket | null>(null);
  const [slaTarget, setSlaTarget] = useState<HQSupportTicket | null>(null);
  const [payloadTarget, setPayloadTarget] = useState<HQSupportTicket | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Client clock updated smoothly after hydration so SSR & client never mismatch
  const [nowDate, setNowDate] = useState<Date | null>(null);
  useEffect(() => {
    setNowDate(new Date());
    const id = setInterval(() => setNowDate(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const evalNow = useMemo(() => {
    if (nowDate) return nowDate;
    const latestMs = tickets.reduce((max, t) => {
      const ts = new Date(t.updatedAt || t.createdAt).getTime();
      return ts > max ? ts : max;
    }, 0);
    return new Date(latestMs || Date.UTC(2026, 0, 1));
  }, [nowDate, tickets]);

  function notify(text: string, tone: 'success' | 'error' = 'success') {
    setBanner({ text, tone });
  }

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 3500);
    return () => clearTimeout(t);
  }, [banner]);

  async function copyText(key: string, text: string) {
    await navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  }

  const metrics = useMemo(() => computeSupportMetrics(tickets, evalNow), [tickets, evalNow]);

  const tabCounts = useMemo(() => {
    let needsAttention = 0;
    let slaRisk = 0;
    let sync = 0;
    let unassigned = 0;
    let customer = 0;
    let resolved = 0;

    for (const t of tickets) {
      const active = isActiveTicketStatus(t.status);
      const source = getTicketSource(t);
      const sla = getSlaAssessment(t, evalNow);

      if (active) {
        needsAttention += 1;
        if (sla.state === 'BREACHED' || sla.state === 'AT_RISK' || normalizePriority(t.priority) === 'URGENT') {
          slaRisk += 1;
        }
        if (source === 'OFFLINE_SYNC') sync += 1;
        if (!t.assignee) unassigned += 1;
        if (source === 'PUBLIC_WEBSITE' || source === 'CUSTOMER_PORTAL') customer += 1;
      } else {
        resolved += 1;
      }
    }
    return {
      NEEDS_ATTENTION: needsAttention,
      SLA_RISK: slaRisk,
      SYNC: sync,
      UNASSIGNED: unassigned,
      CUSTOMER: customer,
      RESOLVED: resolved,
      ALL: tickets.length,
    };
  }, [tickets, evalNow]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();

    const list = tickets.filter((ticket) => {
      const active = isActiveTicketStatus(ticket.status);
      const source = getTicketSource(ticket);
      const category = getTicketCategory(ticket);
      const sla = getSlaAssessment(ticket, evalNow);
      const prio = normalizePriority(ticket.priority);

      if (queueTab === 'NEEDS_ATTENTION' && !active) return false;
      if (
        queueTab === 'SLA_RISK' &&
        (!active || (sla.state !== 'BREACHED' && sla.state !== 'AT_RISK' && prio !== 'URGENT'))
      ) {
        return false;
      }
      if (queueTab === 'SYNC' && (!active || source !== 'OFFLINE_SYNC')) return false;
      if (queueTab === 'UNASSIGNED' && (!active || Boolean(ticket.assignee))) return false;
      if (
        queueTab === 'CUSTOMER' &&
        (!active || (source !== 'PUBLIC_WEBSITE' && source !== 'CUSTOMER_PORTAL'))
      ) {
        return false;
      }
      if (queueTab === 'RESOLVED' && active) return false;

      if (priorityFilter === 'URGENT_HIGH') {
        if (prio !== 'URGENT' && prio !== 'HIGH') return false;
      } else if (priorityFilter !== 'ALL' && prio !== priorityFilter) {
        return false;
      }

      if (categoryFilter !== 'ALL' && category !== categoryFilter) return false;

      if (assigneeFilter === 'UNASSIGNED' && ticket.assignee) return false;
      if (assigneeFilter === 'ME' && ticket.assignee !== currentAdmin.email) return false;
      if (
        assigneeFilter !== 'ALL' &&
        assigneeFilter !== 'UNASSIGNED' &&
        assigneeFilter !== 'ME' &&
        ticket.assignee !== assigneeFilter
      ) {
        return false;
      }

      if (orgFilter && ticket.organizationId !== orgFilter) return false;

      if (q) {
        const diag = extractSyncDiagnostics(ticket);
        const haystack = [
          ticket.number,
          ticket.subject,
          ticket.description,
          ticket.requesterEmail,
          ticket.assignee || '',
          ticket.organization?.name || '',
          ticket.organization?.slug || '',
          diag.deviceId || '',
          diag.aggregateId || '',
          diag.eventType || '',
          diag.error || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (sortMode === 'NEWEST') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sortMode === 'OLDEST') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      const slaA = getSlaAssessment(a, evalNow);
      const slaB = getSlaAssessment(b, evalNow);

      if (sortMode === 'SLA_DUE') {
        return new Date(slaA.dueAt).getTime() - new Date(slaB.dueAt).getTime();
      }

      // URGENCY mode: active first, SLA breached first, priority rank desc, newest first
      const activeDiff = Number(isActiveTicketStatus(b.status)) - Number(isActiveTicketStatus(a.status));
      if (activeDiff !== 0) return activeDiff;
      const breachDiff = Number(slaB.state === 'BREACHED') - Number(slaA.state === 'BREACHED');
      if (breachDiff !== 0) return breachDiff;
      const riskDiff = Number(slaB.state === 'AT_RISK') - Number(slaA.state === 'AT_RISK');
      if (riskDiff !== 0) return riskDiff;
      const prioDiff =
        (PRIORITY_RANK[normalizePriority(b.priority)] || 0) -
        (PRIORITY_RANK[normalizePriority(a.priority)] || 0);
      if (prioDiff !== 0) return prioDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return list;
  }, [
    tickets,
    evalNow,
    queueTab,
    priorityFilter,
    categoryFilter,
    assigneeFilter,
    orgFilter,
    search,
    sortMode,
    currentAdmin.email,
  ]);

  const selected = useMemo(
    () =>
      filteredTickets.find((t) => t.id === selectedId) ||
      tickets.find((t) => t.id === selectedId) ||
      filteredTickets[0] ||
      null,
    [filteredTickets, tickets, selectedId],
  );

  useEffect(() => {
    if (selected && selected.id !== selectedId) {
      setSelectedId(selected.id);
    }
  }, [selected, selectedId]);

  // Keyboard up/down triage navigation
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (showNewModal || resolveTarget || slaTarget || payloadTarget) return;
      if (!filteredTickets.length) return;

      const idx = filteredTickets.findIndex((t) => t.id === selected?.id);
      if (event.key === 'ArrowDown' || event.key === 'j') {
        event.preventDefault();
        const next = filteredTickets[Math.min(filteredTickets.length - 1, Math.max(0, idx + 1))];
        if (next) setSelectedId(next.id);
      } else if (event.key === 'ArrowUp' || event.key === 'k') {
        event.preventDefault();
        const prev = filteredTickets[Math.max(0, idx - 1)];
        if (prev) setSelectedId(prev.id);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredTickets, selected, showNewModal, resolveTarget, slaTarget, payloadTarget]);

  async function refreshQueue() {
    setRefreshing(true);
    try {
      const response = await fetch('/api/hq/support', { cache: 'no-store' });
      const data = (await response.json().catch(() => null)) as {
        tickets?: HQSupportTicket[];
        error?: string;
      } | null;
      if (!response.ok || !data?.tickets) {
        notify(data?.error || 'Could not refresh queue.', 'error');
        return;
      }
      setTickets(data.tickets);
      setLastSyncedLabel(
        `Synced ${new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
      );
      notify(`Refreshed ${data.tickets.length} support tickets.`);
    } catch {
      notify('Network error refreshing queue.', 'error');
    } finally {
      setRefreshing(false);
    }
  }

  async function patchTicket(
    id: string,
    values: Record<string, unknown>,
    successMessage?: string,
  ): Promise<HQSupportTicket | null> {
    setSavingId(id);
    try {
      const response = await fetch('/api/hq/support', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, ...values }),
      });
      const data = (await response.json().catch(() => null)) as {
        ticket?: HQSupportTicket;
        error?: string;
      } | null;
      if (!response.ok || !data?.ticket) {
        notify(data?.error || 'Update failed.', 'error');
        return null;
      }
      const updated = data.ticket;
      setTickets((prev) => prev.map((t) => (t.id === id ? updated : t)));
      if (successMessage) notify(successMessage);
      return updated;
    } catch {
      notify('Network error updating ticket.', 'error');
      return null;
    } finally {
      setSavingId(null);
    }
  }

  async function patchBulkTickets(values: Record<string, unknown>, label: string) {
    const ids = Array.from(checkedIds);
    if (!ids.length) return;
    setSavingId('BULK');
    try {
      const response = await fetch('/api/hq/support', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids, ...values }),
      });
      const data = (await response.json().catch(() => null)) as {
        tickets?: HQSupportTicket[];
        error?: string;
      } | null;
      if (!response.ok || !data?.tickets) {
        notify(data?.error || 'Bulk update failed.', 'error');
        return;
      }
      const map = new Map(data.tickets.map((t) => [t.id, t]));
      setTickets((prev) => prev.map((t) => map.get(t.id) || t));
      setCheckedIds(new Set());
      notify(`${label} (${data.tickets.length} tickets).`);
    } catch {
      notify('Network error running bulk action.', 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function submitWorklogEntry(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || !noteBody.trim()) return;
    setPostingNote(true);
    try {
      const payload: Record<string, unknown> = {
        note: noteBody.trim(),
        noteVisibility,
        noteType: noteVisibility === 'CUSTOMER' ? 'REPLY' : 'NOTE',
      };
      if (noteNextStatus) {
        payload.status = noteNextStatus;
      }
      const updated = await patchTicket(
        selected.id,
        payload,
        noteVisibility === 'CUSTOMER' ? 'Customer update logged.' : 'Internal HQ note posted.',
      );
      if (updated) {
        setNoteBody('');
        setNoteNextStatus('');
      }
    } finally {
      setPostingNote(false);
    }
  }

  function handleExportCsv() {
    const csv = buildTicketsCsv(filteredTickets, evalNow);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lodgecore-hq-support-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${filteredTickets.length} tickets to CSV.`);
  }

  function toggleRowChecked(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    const allVisibleSelected =
      filteredTickets.length > 0 && filteredTickets.every((t) => checkedIds.has(t.id));
    if (allVisibleSelected) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(filteredTickets.map((t) => t.id)));
    }
  }

  const activeOrgName = useMemo(
    () => organizations.find((o) => o.id === orgFilter)?.name || null,
    [organizations, orgFilter],
  );

  const selectedDiag = useMemo(
    () => (selected ? extractSyncDiagnostics(selected) : null),
    [selected],
  );
  const selectedSla = useMemo(
    () => (selected ? getSlaAssessment(selected, evalNow) : null),
    [selected, evalNow],
  );
  const selectedWorklog = useMemo(
    () => (selected ? extractWorklog(selected) : []),
    [selected],
  );

  const assigneeOptions = useMemo(() => {
    const seen = new Set(hqAdmins.map((a) => a.email));
    const extra: HQAdminOption[] = [];
    for (const t of tickets) {
      if (t.assignee && !seen.has(t.assignee)) {
        seen.add(t.assignee);
        extra.push({ id: t.assignee, email: t.assignee, name: t.assignee });
      }
    }
    return [...hqAdmins, ...extra];
  }, [hqAdmins, tickets]);

  return (
    <div className="min-h-full bg-[#07111f] p-5 text-slate-200 sm:p-8 xl:p-10">
      <div className="mx-auto max-w-[1600px] space-y-6">
        {/* Command Header */}
        <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.22em] text-indigo-300">
                <Sparkles className="size-3.5" /> LodgeCore HQ · Tier-1 Incident &amp; Support Operations
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-200">
                <span className="size-1.5 rounded-full bg-emerald-400" />
                {lastSyncedLabel} · {tickets.length} tickets
              </span>
            </div>
            <h1 className="text-3xl font-semibold tracking-[-.04em] text-white sm:text-4xl">
              Support command center
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
              Triage property incidents, enforce priority SLA targets, inspect offline desktop sync
              payloads, and log auditable worklogs from one HQ operations desk.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-nowrap">
            <button
              type="button"
              onClick={() => setShowAnalytics((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-[#101b2f] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[.06]"
            >
              <BarChart3 className="size-3.5 text-indigo-300" />
              {showAnalytics ? 'Hide analytics' : 'Show analytics'}
              {showAnalytics ? (
                <ChevronUp className="size-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="size-3.5 text-slate-400" />
              )}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-[#101b2f] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[.06]"
            >
              <Download className="size-3.5 text-cyan-300" />
              Export CSV ({filteredTickets.length})
            </button>

            <button
              type="button"
              onClick={refreshQueue}
              disabled={refreshing}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-[#101b2f] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[.06] disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 text-emerald-300 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>

            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_8px_24px_rgba(99,102,241,0.35)] transition hover:bg-indigo-400"
            >
              <Plus className="size-3.5" />
              New Ticket
            </button>
          </div>
        </header>

        {/* Live Action Notification */}
        {banner && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
              banner.tone === 'error'
                ? 'border-rose-400/30 bg-rose-500/10 text-rose-200'
                : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.tone === 'error' ? (
                <AlertTriangle className="size-4 shrink-0 text-rose-400" />
              ) : (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="rounded p-0.5 text-slate-400 hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* 6-Card Executive KPI Strip */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {[
            {
              label: 'Active Queue',
              value: metrics.activeCount,
              note: `${metrics.unassignedActiveCount} unassigned`,
              icon: Inbox,
              tone: 'indigo',
              active: queueTab === 'NEEDS_ATTENTION' && priorityFilter === 'ALL',
              onClick: () => {
                setQueueTab('NEEDS_ATTENTION');
                setPriorityFilter('ALL');
              },
            },
            {
              label: 'SLA Breached',
              value: metrics.breachedCount,
              note: `${metrics.atRiskCount} approaching due`,
              icon: AlertOctagon,
              tone: metrics.breachedCount > 0 ? 'rose' : 'emerald',
              active: queueTab === 'SLA_RISK',
              onClick: () => setQueueTab('SLA_RISK'),
            },
            {
              label: 'Urgent / High',
              value: metrics.urgentHighActiveCount,
              note: `${metrics.inProgressCount} in progress`,
              icon: ShieldAlert,
              tone: 'amber',
              active: priorityFilter === 'URGENT_HIGH',
              onClick: () => {
                setQueueTab('NEEDS_ATTENTION');
                setPriorityFilter((cur) => (cur === 'URGENT_HIGH' ? 'ALL' : 'URGENT_HIGH'));
              },
            },
            {
              label: 'Sync Alerts',
              value: metrics.syncDiagnosticActiveCount,
              note: 'Desktop / edge alerts',
              icon: Activity,
              tone: 'cyan',
              active: queueTab === 'SYNC',
              onClick: () => setQueueTab('SYNC'),
            },
            {
              label: 'SLA Rate',
              value: metrics.slaCompliancePct !== null ? `${metrics.slaCompliancePct}%` : '—',
              note:
                metrics.medianResolutionMs !== null
                  ? `Median MTTR ${formatDurationShort(metrics.medianResolutionMs)}`
                  : 'Awaiting resolved history',
              icon: Clock3,
              tone: 'sky',
              active: false,
              onClick: () => setQueueTab('RESOLVED'),
            },
            {
              label: 'Resolved',
              value: metrics.resolvedCount,
              note: `${metrics.waitingCustomerCount} waiting customer`,
              icon: CheckCircle2,
              tone: 'emerald',
              active: queueTab === 'RESOLVED',
              onClick: () => setQueueTab('RESOLVED'),
            },
          ].map((card) => {
            const toneBadge: Record<string, string> = {
              indigo: 'bg-indigo-400/10 text-indigo-300',
              rose: 'bg-rose-400/15 text-rose-300',
              amber: 'bg-amber-400/15 text-amber-300',
              cyan: 'bg-cyan-400/15 text-cyan-300',
              sky: 'bg-sky-400/15 text-sky-300',
              emerald: 'bg-emerald-400/15 text-emerald-300',
            };
            return (
              <button
                key={card.label}
                type="button"
                onClick={card.onClick}
                className={`flex flex-col justify-between rounded-2xl border p-4 text-left shadow-[0_12px_34px_rgba(0,0,0,.16)] transition ${
                  card.active
                    ? 'border-indigo-400/50 bg-indigo-500/10'
                    : 'border-white/10 bg-[#101b2f] hover:border-white/20 hover:bg-[#132038]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-medium uppercase tracking-[.12em] text-slate-400">
                      {card.label}
                    </p>
                    <p className="mt-2.5 text-2xl font-semibold tracking-tight text-white">
                      {card.value}
                    </p>
                  </div>
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${toneBadge[card.tone]}`}
                  >
                    <card.icon className="size-4" />
                  </span>
                </div>
                <p className="mt-2.5 truncate text-[11px] text-slate-400">{card.note}</p>
              </button>
            );
          })}
        </section>

        {/* Analytics & Hotspot Row */}
        {showAnalytics && (
          <SupportChartsRow
            summary={metrics}
            activeOrgFilter={orgFilter}
            onSelectOrgFilter={(id) => setOrgFilter(id)}
          />
        )}

        {/* Queue Workbench Container */}
        <section className="rounded-2xl border border-white/10 bg-[#101b2f] shadow-[0_14px_40px_rgba(0,0,0,.22)]">
          {/* Queue Tabs + Filter Controls */}
          <div className="space-y-3 border-b border-white/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'NEEDS_ATTENTION', label: 'Needs Attention' },
                    { key: 'SLA_RISK', label: 'Urgent / SLA' },
                    { key: 'SYNC', label: 'Sync Diagnostics' },
                    { key: 'UNASSIGNED', label: 'Unassigned' },
                    { key: 'CUSTOMER', label: 'Customer & Portal' },
                    { key: 'RESOLVED', label: 'Resolved' },
                    { key: 'ALL', label: 'All History' },
                  ] as const
                ).map((tab) => {
                  const active = queueTab === tab.key;
                  const count = tabCounts[tab.key];
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setQueueTab(tab.key)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'bg-indigo-500 text-white shadow-sm'
                          : 'border border-white/8 bg-white/[.025] text-slate-300 hover:bg-white/[.06]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                          active ? 'bg-white/20 text-white' : 'bg-white/5 text-slate-400'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="text-[11px] text-slate-400">
                Showing <strong className="text-white">{filteredTickets.length}</strong> case
                {filteredTickets.length === 1 ? '' : 's'} · Navigate with{' '}
                <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px]">
                  ↑
                </kbd>{' '}
                <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px]">
                  ↓
                </kbd>
              </div>
            </div>

            <div className="grid gap-2.5 md:grid-cols-12">
              <div className="relative md:col-span-4">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search #, subject, org, email, device, aggregate…"
                  className="w-full rounded-xl border border-white/10 bg-[#0b1525] py-2 pl-9 pr-8 text-xs text-white placeholder:text-slate-500 outline-none focus:border-indigo-400"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <div className="md:col-span-2">
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-400"
                >
                  <option value="ALL">Priority: All</option>
                  <option value="URGENT_HIGH">Urgent + High</option>
                  {TICKET_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-400"
                >
                  <option value="ALL">Category: All</option>
                  {TICKET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-400"
                >
                  <option value="ALL">Owner: All</option>
                  <option value="ME">Assigned to Me</option>
                  <option value="UNASSIGNED">Unassigned only</option>
                  {assigneeOptions.map((adm) => (
                    <option key={adm.email} value={adm.email}>
                      {adm.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-400"
                >
                  <option value="URGENCY">Sort: SLA &amp; Urgency</option>
                  <option value="SLA_DUE">Sort: Nearest SLA Due</option>
                  <option value="NEWEST">Sort: Newest Created</option>
                  <option value="OLDEST">Sort: Oldest Created</option>
                </select>
              </div>
            </div>

            {/* Active filter pills + Bulk Triage Bar */}
            {(activeOrgName ||
              priorityFilter !== 'ALL' ||
              categoryFilter !== 'ALL' ||
              assigneeFilter !== 'ALL' ||
              checkedIds.size > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0b1525] px-3 py-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {activeOrgName && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-2.5 py-1 text-[11px] text-indigo-200">
                      <Building2 className="size-3" />
                      Org: {activeOrgName}
                      <button
                        type="button"
                        onClick={() => setOrgFilter('')}
                        aria-label="Clear org filter"
                        className="hover:text-white"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  )}
                  {(priorityFilter !== 'ALL' ||
                    categoryFilter !== 'ALL' ||
                    assigneeFilter !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setPriorityFilter('ALL');
                        setCategoryFilter('ALL');
                        setAssigneeFilter('ALL');
                        setOrgFilter('');
                      }}
                      className="text-[11px] text-cyan-300 hover:underline"
                    >
                      Reset filters
                    </button>
                  )}
                </div>

                {checkedIds.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-indigo-200">
                      {checkedIds.size} selected
                    </span>
                    <button
                      type="button"
                      disabled={savingId === 'BULK'}
                      onClick={() =>
                        patchBulkTickets(
                          { assignee: currentAdmin.email, status: 'IN_PROGRESS' },
                          'Claimed ownership',
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[.05] px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/10"
                    >
                      <UserCheck className="size-3 text-cyan-300" />
                      Assign to me
                    </button>
                    <select
                      aria-label="Bulk status"
                      defaultValue=""
                      disabled={savingId === 'BULK'}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        patchBulkTickets({ status: e.target.value }, `Marked ${e.target.value}`);
                        e.target.value = '';
                      }}
                      className="rounded-lg border border-white/10 bg-[#101b2f] px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="">Bulk Status…</option>
                      {TICKET_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replaceAll('_', ' ')}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Bulk priority"
                      defaultValue=""
                      disabled={savingId === 'BULK'}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        patchBulkTickets(
                          { priority: e.target.value, recalculateSla: true },
                          `Priority set to ${e.target.value}`,
                        );
                        e.target.value = '';
                      }}
                      className="rounded-lg border border-white/10 bg-[#101b2f] px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="">Bulk Priority…</option>
                      {TICKET_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setCheckedIds(new Set())}
                      className="rounded-lg px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Master-Detail Split Workbench */}
          <div className="grid lg:grid-cols-[360px_minmax(0,1fr)] 2xl:grid-cols-[410px_minmax(0,1fr)]">
            {/* Left Queue Column */}
            <div className="min-w-0 border-b border-white/10 lg:border-b-0 lg:border-r">
              <div className="flex items-center justify-between border-b border-white/8 bg-[#0b1525]/60 px-4 py-2 text-[11px] text-slate-400">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={
                      filteredTickets.length > 0 &&
                      filteredTickets.every((t) => checkedIds.has(t.id))
                    }
                    onChange={toggleSelectAllVisible}
                    className="size-3.5 rounded border-white/20 bg-[#0b1525] accent-indigo-500"
                  />
                  <span>Select all visible</span>
                </label>
                <span>Priority · SLA · Queue</span>
              </div>

              <div className="max-h-[820px] divide-y divide-white/8 overflow-y-auto">
                {filteredTickets.map((ticket) => {
                  const isSelected = selected?.id === ticket.id;
                  const isChecked = checkedIds.has(ticket.id);
                  const sla = getSlaAssessment(ticket, evalNow);
                  const source = getTicketSource(ticket);
                  const prio = normalizePriority(ticket.priority);
                  const display = formatTicketDisplayTitle(ticket);

                  return (
                    <div
                      key={ticket.id}
                      onClick={() => setSelectedId(ticket.id)}
                      className={`group flex cursor-pointer items-start gap-2.5 border-l-2 px-3.5 py-3 transition ${
                        isSelected
                          ? 'border-l-indigo-400 bg-indigo-500/12'
                          : 'border-l-transparent hover:bg-white/[.035]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleRowChecked(ticket.id)}
                        aria-label={`Select ${ticket.number}`}
                        className="mt-1 size-3.5 shrink-0 rounded border-white/20 bg-[#0b1525] accent-indigo-500"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              title={ticket.number}
                              className="truncate font-mono text-[11px] font-semibold text-indigo-300"
                            >
                              {formatShortNumber(ticket.number)}
                            </span>
                            {source === 'OFFLINE_SYNC' && (
                              <span className="shrink-0 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-cyan-200">
                                SYNC
                              </span>
                            )}
                            {source === 'PUBLIC_WEBSITE' && (
                              <span className="shrink-0 rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-violet-200">
                                PUBLIC
                              </span>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <span
                              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${PRIORITY_STYLES[prio]}`}
                            >
                              {prio}
                            </span>
                            <span
                              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${
                                STATUS_STYLES[ticket.status] || STATUS_STYLES.OPEN
                              }`}
                            >
                              {ticket.status.replaceAll('_', ' ')}
                            </span>
                          </div>
                        </div>

                        <p className="mt-1.5 truncate text-xs font-semibold text-white">
                          {display.headline}
                        </p>
                        {display.subline && (
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">
                            {display.subline}
                          </p>
                        )}

                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-slate-400">
                            {ticket.organization?.name || 'Unlinked'}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium ${
                              sla.state === 'BREACHED'
                                ? 'text-rose-300'
                                : sla.state === 'AT_RISK'
                                  ? 'text-amber-300'
                                  : sla.state === 'MET'
                                    ? 'text-emerald-300'
                                    : 'text-slate-400'
                            }`}
                          >
                            <Clock3 className="size-3" />
                            {sla.label}
                          </span>
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                          <span className="truncate">
                            {ticket.assignee ? (
                              <span className="text-slate-300">Owner: {ticket.assignee}</span>
                            ) : (
                              <span className="text-amber-300/80">Unassigned</span>
                            )}
                          </span>
                          <span className="shrink-0">{formatDateTime(ticket.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {!filteredTickets.length && (
                  <div className="px-6 py-16 text-center">
                    <Headset className="mx-auto size-8 text-slate-600" />
                    <p className="mt-3 text-sm font-medium text-slate-300">
                      No tickets match the current triage view
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Clear search/filters or switch to All History to inspect closed cases.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Right Case Inspector */}
            <div className="min-w-0">
              {selected ? (
                <div className="space-y-5 p-5 sm:p-6">
                  {/* Top Action Bar (Full width above title so pills & buttons never overlap) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyText('num', selected.number)}
                        title={`Copy ${selected.number}`}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-indigo-200 hover:bg-indigo-500/20"
                      >
                        <span className="truncate">{selected.number}</span>
                        {copiedKey === 'num' ? (
                          <Check className="size-3 shrink-0 text-emerald-300" />
                        ) : (
                          <Copy className="size-3 shrink-0 opacity-70" />
                        )}
                      </button>

                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          PRIORITY_STYLES[normalizePriority(selected.priority)]
                        }`}
                      >
                        {normalizePriority(selected.priority)}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          STATUS_STYLES[selected.status] || STATUS_STYLES.OPEN
                        }`}
                      >
                        {selected.status.replaceAll('_', ' ')}
                      </span>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {selected.assignee !== currentAdmin.email && (
                        <button
                          type="button"
                          disabled={savingId === selected.id}
                          onClick={() =>
                            patchTicket(
                              selected.id,
                              {
                                assignee: currentAdmin.email,
                                ...(selected.status === 'OPEN' ? { status: 'IN_PROGRESS' } : {}),
                              },
                              'Assigned ticket to you.',
                            )
                          }
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
                        >
                          <UserPlus className="size-3.5" />
                          Assign to me
                        </button>
                      )}

                      {normalizePriority(selected.priority) !== 'URGENT' &&
                        isActiveTicketStatus(selected.status) && (
                          <button
                            type="button"
                            disabled={savingId === selected.id}
                            onClick={() =>
                              patchTicket(
                                selected.id,
                                { priority: 'URGENT', recalculateSla: true },
                                'Escalated to URGENT priority.',
                              )
                            }
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            <AlertTriangle className="size-3.5" />
                            Escalate
                          </button>
                        )}

                      {isActiveTicketStatus(selected.status) ? (
                        <button
                          type="button"
                          onClick={() => setResolveTarget(selected)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                        >
                          <CheckCircle2 className="size-3.5" />
                          Resolve
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={savingId === selected.id}
                          onClick={() =>
                            patchTicket(
                              selected.id,
                              { status: 'IN_PROGRESS' },
                              'Ticket reopened to IN_PROGRESS.',
                            )
                          }
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          <RotateCcw className="size-3.5" />
                          Reopen
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setPayloadTarget(selected)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/[.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[.08]"
                      >
                        <FileCode2 className="size-3.5 text-cyan-300" />
                        Inspect JSON
                      </button>
                    </div>
                  </div>

                  {/* Full-width Case Title & Metadata Pills */}
                  <div className="border-b border-white/10 pb-4">
                    <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                      {formatTicketDisplayTitle(selected).headline}
                    </h2>
                    {formatTicketDisplayTitle(selected).headline !== selected.subject && (
                      <p className="mt-1 text-xs text-slate-400">{selected.subject}</p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-lg border border-white/10 bg-white/[.04] px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-slate-300">
                        {getTicketSource(selected).replaceAll('_', ' ')}
                      </span>

                      <span className="rounded-lg border border-white/10 bg-white/[.04] px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-cyan-200">
                        {getTicketCategory(selected).replaceAll('_', ' ')}
                      </span>

                      {selectedSla && (
                        <button
                          type="button"
                          onClick={() => setSlaTarget(selected)}
                          title="Adjust SLA target deadline"
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            selectedSla.state === 'BREACHED'
                              ? 'border-rose-400/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                              : selectedSla.state === 'AT_RISK'
                                ? 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                                : selectedSla.state === 'MET'
                                  ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                                  : 'border-white/15 bg-white/[.05] text-slate-200 hover:bg-white/10'
                          }`}
                        >
                          <Clock3 className="size-3 shrink-0" />
                          SLA: {selectedSla.label}
                        </button>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-400">
                      {selected.organization ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 className="size-3.5 text-indigo-300" />
                          <a
                            href={`/hq/organizations/${selected.organization.id}`}
                            className="font-medium text-indigo-200 hover:text-white hover:underline"
                          >
                            {selected.organization.name}
                          </a>
                          <ArrowUpRight className="size-3 text-indigo-300" />
                          <button
                            type="button"
                            onClick={() => setOrgFilter(selected.organizationId || '')}
                            title="Filter queue to this organization"
                            className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                          >
                            <Filter className="inline size-2.5" /> Filter org
                          </button>
                        </span>
                      ) : (
                        <span>Unlinked / Platform inquiry</span>
                      )}
                      <span>·</span>
                      <span
                        title={selected.requesterEmail}
                        className="max-w-[280px] truncate"
                      >
                        Requester: {selected.requesterEmail}
                      </span>
                      <span>·</span>
                      <span className="whitespace-nowrap">
                        Opened {formatDateTime(selected.createdAt)}
                      </span>
                    </div>
                  </div>

                  {/* Triage Controls Strip */}
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Status
                      </label>
                      <select
                        value={selected.status}
                        disabled={savingId === selected.id}
                        onChange={(e) => {
                          const next = e.target.value as TicketStatus;
                          if (next === 'RESOLVED' || next === 'CLOSED') {
                            setResolveTarget(selected);
                          } else {
                            patchTicket(selected.id, { status: next }, `Status updated to ${next}.`);
                          }
                        }}
                        className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
                      >
                        {TICKET_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.replaceAll('_', ' ')}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Priority
                      </label>
                      <select
                        value={normalizePriority(selected.priority)}
                        disabled={savingId === selected.id}
                        onChange={(e) =>
                          patchTicket(
                            selected.id,
                            { priority: e.target.value, recalculateSla: true },
                            `Priority set to ${e.target.value}.`,
                          )
                        }
                        className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
                      >
                        {TICKET_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Assigned Owner
                      </label>
                      <select
                        value={selected.assignee || ''}
                        disabled={savingId === selected.id}
                        onChange={(e) =>
                          patchTicket(
                            selected.id,
                            { assignee: e.target.value || null },
                            e.target.value
                              ? `Assigned to ${e.target.value}.`
                              : 'Ticket returned to unassigned queue.',
                          )
                        }
                        className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
                      >
                        <option value="">Unassigned</option>
                        {assigneeOptions.map((adm) => (
                          <option key={adm.email} value={adm.email}>
                            {adm.name} ({adm.email})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Category
                      </label>
                      <select
                        value={getTicketCategory(selected)}
                        disabled={savingId === selected.id}
                        onChange={(e) =>
                          patchTicket(
                            selected.id,
                            { category: e.target.value as TicketCategory },
                            'Ticket category updated.',
                          )
                        }
                        className="w-full rounded-xl border border-white/10 bg-[#0b1525] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
                      >
                        {TICKET_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat.replaceAll('_', ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Resolution Banner if present */}
                  {(typeof selected.metadata?.resolutionSummary === 'string' ||
                    selectedDiag?.resolvedAutomatically) && (
                    <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[.08] p-3.5 text-xs text-emerald-100">
                      <div className="flex items-center gap-2 font-semibold text-emerald-200">
                        <CheckCircle2 className="size-4 text-emerald-300" />
                        {selectedDiag?.resolvedAutomatically
                          ? `Auto-resolved (${selectedDiag.resolutionReason || 'OFFLINE_SYNC_CONFIRMED'})`
                          : `Resolution sign-off (${String(selected.metadata?.resolutionCode || 'RESOLVED').replaceAll('_', ' ')})`}
                      </div>
                      {typeof selected.metadata?.resolutionSummary === 'string' && (
                        <p className="mt-1.5 leading-relaxed text-emerald-100/90">
                          {selected.metadata.resolutionSummary}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Offline Sync Telemetry Card */}
                  {selectedDiag?.isSyncDiagnostic && (
                    <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[.05] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-cyan-200">
                          <Wrench className="size-4 text-cyan-300" />
                          Desktop Offline Sync Forensic Context
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              selectedDiag.failureClass === 'PERMANENT'
                                ? 'bg-rose-500/20 text-rose-200'
                                : selectedDiag.failureClass === 'TRANSIENT_TRANSPORT'
                                  ? 'bg-amber-500/20 text-amber-200'
                                  : 'bg-slate-500/20 text-slate-200'
                            }`}
                          >
                            {selectedDiag.failureClass || 'UNKNOWN'}
                          </span>
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-slate-200">
                            {selectedDiag.retryable ? 'Retryable' : 'Manual check'}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                        {[
                          { label: 'Channel', value: selectedDiag.channel || '—', copyValue: null },
                          {
                            label: 'Operation / Aggregate',
                            value: selectedDiag.eventType
                              ? `${selectedDiag.eventType} (${selectedDiag.aggregateType || '—'})`
                              : '—',
                            copyValue: null,
                          },
                          {
                            label: 'Aggregate ID',
                            value: selectedDiag.aggregateId || '—',
                            copyValue: selectedDiag.aggregateId,
                          },
                          {
                            label: 'Device / Attempts',
                            value: `${selectedDiag.deviceId || 'unknown'} · ${selectedDiag.attemptCount ?? 0}x`,
                            copyValue: selectedDiag.deviceId,
                          },
                          {
                            label: 'Occurred At',
                            value: formatDateTime(selectedDiag.occurredAt),
                            copyValue: null,
                          },
                          {
                            label: 'Property ID',
                            value: selectedDiag.propertyId || '—',
                            copyValue: selectedDiag.propertyId,
                          },
                        ].map((cell) => (
                          <div
                            key={cell.label}
                            className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#0b1525] px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-[10px] uppercase tracking-wider text-slate-500">
                                {cell.label}
                              </p>
                              <p
                                title={cell.value}
                                className="mt-0.5 truncate font-mono text-[11px] text-slate-100"
                              >
                                {cell.value}
                              </p>
                            </div>
                            {cell.copyValue && (
                              <button
                                type="button"
                                onClick={() => copyText(`cell-${cell.label}`, cell.copyValue || '')}
                                title={`Copy ${cell.label}`}
                                className="shrink-0 rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                              >
                                {copiedKey === `cell-${cell.label}` ? (
                                  <Check className="size-3 text-emerald-300" />
                                ) : (
                                  <Copy className="size-3" />
                                )}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      {selectedDiag.idempotencyKey && (
                        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#0b1525] px-3 py-2 text-[11px]">
                          <span className="truncate font-mono text-slate-300">
                            <span className="text-slate-500">Idempotency: </span>
                            {selectedDiag.idempotencyKey}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText('idem', selectedDiag.idempotencyKey || '')}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/10"
                          >
                            {copiedKey === 'idem' ? (
                              <Check className="size-3 text-emerald-300" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                            Copy key
                          </button>
                        </div>
                      )}

                      {selectedDiag.error && (
                        <div className="mt-2.5 rounded-lg border border-rose-400/20 bg-rose-500/10 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-300">
                            Sync Error Payload
                          </p>
                          <p className="mt-1 break-words font-mono text-[11px] leading-relaxed text-rose-100">
                            {selectedDiag.error}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Incident Brief */}
                  <div className="rounded-xl border border-white/8 bg-[#0b1525] p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Incident Brief
                      </span>
                      {selectedSla && (
                        <span className="text-[10px] text-slate-500">
                          Target SLA due {formatDateTime(selectedSla.dueAt)}
                        </span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-6 text-slate-200">
                      {selected.description}
                    </p>
                  </div>

                  {/* Interactive Worklog & Response Composer */}
                  <form
                    onSubmit={submitWorklogEntry}
                    className="rounded-xl border border-white/10 bg-[#0b1525] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex rounded-xl border border-white/10 bg-[#101b2f] p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setNoteVisibility('INTERNAL')}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition ${
                            noteVisibility === 'INTERNAL'
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Lock className="size-3" />
                          Internal HQ Note
                        </button>
                        <button
                          type="button"
                          onClick={() => setNoteVisibility('CUSTOMER')}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition ${
                            noteVisibility === 'CUSTOMER'
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <MessageSquare className="size-3" />
                          Customer Update
                        </button>
                      </div>

                      <select
                        value={noteNextStatus}
                        onChange={(e) => setNoteNextStatus(e.target.value)}
                        aria-label="Update status on submit"
                        className="rounded-lg border border-white/10 bg-[#101b2f] px-2.5 py-1 text-[11px] text-slate-300 outline-none"
                      >
                        <option value="">Keep status ({selected.status})</option>
                        {TICKET_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            Also set → {s.replaceAll('_', ' ')}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Runbook Macros */}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">
                        Runbook macros:
                      </span>
                      {HQ_RUNBOOK_MACROS.map((macro) => (
                        <button
                          key={macro.id}
                          type="button"
                          onClick={() => {
                            setNoteVisibility(macro.visibility);
                            setNoteBody(macro.body);
                            if (macro.suggestedStatus) setNoteNextStatus(macro.suggestedStatus);
                          }}
                          className="rounded-lg border border-white/8 bg-white/[.03] px-2 py-1 text-[10px] text-slate-300 hover:border-indigo-400/40 hover:bg-indigo-500/10 hover:text-white"
                        >
                          {macro.label}
                        </button>
                      ))}
                    </div>

                    <textarea
                      rows={3}
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                      placeholder={
                        noteVisibility === 'INTERNAL'
                          ? 'Record technical investigation steps, database reconciliation notes, or handoff context…'
                          : 'Write a customer-facing resolution update or diagnostic request…'
                      }
                      className={`mt-3 w-full rounded-xl border bg-[#101b2f] px-3 py-2.5 text-xs leading-relaxed text-white outline-none ${
                        noteVisibility === 'INTERNAL'
                          ? 'border-amber-400/20 focus:border-amber-400/60'
                          : 'border-cyan-400/20 focus:border-cyan-400/60'
                      }`}
                    />

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        {noteVisibility === 'INTERNAL'
                          ? 'Visible only inside LodgeCore HQ operations.'
                          : 'Logged as a customer communication entry in ticket history.'}
                      </span>
                      <button
                        type="submit"
                        disabled={postingNote || !noteBody.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-45"
                      >
                        <Send className="size-3.5" />
                        {postingNote ? 'Posting…' : 'Post Entry'}
                      </button>
                    </div>
                  </form>

                  {/* Timeline / Activity History */}
                  <div>
                    <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Case Activity &amp; Audit Worklog ({selectedWorklog.length})
                    </p>
                    <div className="space-y-2">
                      {selectedWorklog.map((entry) => (
                        <div
                          key={entry.id}
                          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                            entry.visibility === 'INTERNAL' && entry.type === 'NOTE'
                              ? 'border-amber-400/20 bg-amber-500/[.05]'
                              : entry.type === 'REPLY'
                                ? 'border-cyan-400/20 bg-cyan-500/[.05]'
                                : 'border-white/8 bg-white/[.02]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span
                                title={entry.author}
                                className="max-w-[230px] truncate font-semibold text-white"
                              >
                                {entry.author}
                              </span>
                              <span className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-300">
                                {entry.type.replaceAll('_', ' ')}
                              </span>
                              {entry.visibility === 'INTERNAL' && (
                                <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-amber-300">
                                  <Lock className="size-2.5" /> Internal
                                </span>
                              )}
                            </div>
                            <span className="shrink-0 text-[10px] text-slate-500">
                              {formatDateTime(entry.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-300">
                            {entry.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex h-full min-h-[420px] flex-col items-center justify-center p-8 text-center">
                  <Headset className="size-10 text-slate-600" />
                  <p className="mt-3 text-sm font-medium text-slate-300">
                    Select a support ticket to inspect
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    Use the queue tabs or open a new ticket to start managing SLA targets and worklogs.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Operational Modals */}
      {showNewModal && (
        <NewTicketModal
          organizations={organizations}
          hqAdmins={hqAdmins}
          currentAdminEmail={currentAdmin.email}
          onClose={() => setShowNewModal(false)}
          onCreated={(created) => {
            setTickets((prev) => [created, ...prev]);
            setSelectedId(created.id);
            setQueueTab('NEEDS_ATTENTION');
            notify(`Opened ${created.number}.`);
          }}
        />
      )}

      {resolveTarget && (
        <ResolveTicketModal
          ticket={resolveTarget}
          onClose={() => setResolveTarget(null)}
          onConfirm={async ({ status, resolutionCode, resolutionSummary }) => {
            await patchTicket(
              resolveTarget.id,
              {
                status,
                resolutionCode: resolutionCode as ResolutionCode,
                resolutionSummary,
              },
              `${resolveTarget.number} marked ${status}.`,
            );
          }}
        />
      )}

      {slaTarget && (
        <SlaOverrideModal
          ticket={slaTarget}
          currentDueAt={getSlaAssessment(slaTarget, evalNow).dueAt}
          onClose={() => setSlaTarget(null)}
          onSave={async (slaDueAt) => {
            await patchTicket(
              slaTarget.id,
              { slaDueAt },
              slaDueAt
                ? `Updated SLA deadline for ${slaTarget.number}.`
                : `Reset SLA deadline to ${slaTarget.priority} default.`,
            );
          }}
        />
      )}

      {payloadTarget && (
        <DiagnosticPayloadModal
          ticket={payloadTarget}
          onClose={() => setPayloadTarget(null)}
        />
      )}
    </div>
  );
}
