'use client';

import { useState, useEffect } from 'react';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  Loader2,
  AlertCircle,
  BedDouble,
  Sparkles,
  ShieldCheck,
  Clock,
  WifiOff,
  Wifi,
  TriangleAlert,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatRoomNumber } from '@/lib/format-room';

// ─── types ────────────────────────────────────────────────────────────────────
type HKStatus =
  | 'PENDING'
  | 'ASSIGNED'
  | 'CLEANING'
  | 'CLEAN'
  | 'INSPECTED'
  | 'CANCELLED'
  | 'MAINTENANCE_REQUIRED';

// Legacy records remain readable, but the active workflow is CLEANING -> INSPECTED.
const normalizeHKStatus = (status: string): HKStatus => {
  const normalized = status.toUpperCase();
  if (normalized === 'PENDING' || normalized === 'ASSIGNED' || normalized === 'CLEAN') return 'CLEANING';
  return normalized as HKStatus;
};

interface HKTask {
  id: string;
  room: { number?: string; roomType?: { name?: string } };
  priority: string;
  type: string;
  status: HKStatus;
  assignedTo?: string | null;
}

// ─── status configuration ──────────────────────────────────────────────────────
const STATUS_CONFIG: Record<
  string,
  { label: string; bg: string; text: string; dot: string }
> = {
  PENDING: {
    label: 'Pending',
    bg: 'bg-amber-300/10',
    text: 'text-amber-200',
    dot: 'bg-amber-400',
  },
  ASSIGNED: {
    label: 'Assigned',
    bg: 'bg-blue-300/10',
    text: 'text-blue-200',
    dot: 'bg-blue-400',
  },
  CLEANING: {
    label: 'Cleaning',
    bg: 'bg-indigo-300/10',
    text: 'text-indigo-200',
    dot: 'bg-indigo-400',
  },
  CLEAN: {
    label: 'Clean',
    bg: 'bg-emerald-300/10',
    text: 'text-emerald-200',
    dot: 'bg-emerald-400',
  },
  INSPECTED: {
    label: 'Inspected ✓',
    bg: 'bg-green-300/10',
    text: 'text-green-200',
    dot: 'bg-green-500',
  },
  MAINTENANCE_REQUIRED: {
    label: 'Maint. Required',
    bg: 'bg-rose-300/10',
    text: 'text-rose-200',
    dot: 'bg-red-500',
  },
  CANCELLED: {
    label: 'Cancelled',
    bg: 'bg-white/[.03]',
    text: 'text-slate-400',
    dot: 'bg-slate-500',
  },
};

// ─── KPI card ─────────────────────────────────────────────────────────────────
function KpiCard({
  label,
  value,
  gradient,
  icon: Icon,
  iconBg,
  iconColor,
}: {
  label: string;
  value: number;
  gradient: string;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <div className={cn('p-5 rounded-2xl border shadow-sm flex flex-col gap-3', gradient)}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider opacity-70">{label}</span>
        <div className={cn('p-2 rounded-lg', iconBg)}>
          <Icon className={cn('w-4 h-4', iconColor)} />
        </div>
      </div>
      <span className="text-4xl font-extrabold">{value}</span>
    </div>
  );
}

// ─── status pill ──────────────────────────────────────────────────────────────
function StatusPill({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] ?? {
    label: status,
    bg: 'bg-white/[.03]',
    text: 'text-slate-300',
    dot: 'bg-slate-500',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold',
        cfg.bg,
        cfg.text,
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', cfg.dot)} />
      {cfg.label}
    </span>
  );
}

// ─── priority pill ────────────────────────────────────────────────────────────
function PriorityPill({ priority }: { priority: string }) {
  if (priority === 'HIGH' || priority === 'URGENT') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-300/10 text-rose-200">
        <TriangleAlert className="w-3 h-3" /> {priority}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-white/[.05] text-slate-400">
      {priority || 'NORMAL'}
    </span>
  );
}

// ─── main component ───────────────────────────────────────────────────────────
export default function HousekeepingDashboard() {
  const { propertyId } = useProperty();
  const { data: session } = useLodgeCoreSession();
  const { provider, isDesktopMode, isOnline } = useLodgeCoreProvider();

  const [tasks, setTasks] = useState<HKTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);

  const fetchTasks = async () => {
    if (!propertyId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await provider.housekeeping.list(propertyId);
      const data = Array.isArray(result) ? result : (result as any)?.data || [];
      setTasks(
        data.map((task: any) => ({
          ...task,
          status: normalizeHKStatus(String(task.status || 'CLEANING')),
          room: task.room || { number: task.roomNumber || '??' },
          type: task.type || task.taskType || 'CLEANING',
          assignedTo: task.assignedTo || task.assignedToUserId || null,
        })),
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleStatusUpdate = async (task: HKTask, status: 'INSPECTED') => {
    setUpdatingTaskId(task.id);
    setError(null);
    try {
      await provider.housekeeping.updateTask(task.id, status);
      await fetchTasks();
    } catch (err: any) {
      setError(err?.message || 'Unable to update housekeeping task. Try again.');
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleBulkInspect = async () => {
    const pendingTasks = tasks.filter((task) => task.status === 'CLEANING');
    if (pendingTasks.length === 0) return;
    setBulkUpdating(true);
    setError(null);
    try {
      for (const task of pendingTasks) {
        await provider.housekeeping.updateTask(task.id, 'INSPECTED');
      }
      await fetchTasks();
    } catch (err: any) {
      setError(err?.message || 'Some housekeeping tasks could not be marked inspected. Refresh and review the task list.');
    } finally {
      setBulkUpdating(false);
    }
  };

  useEffect(() => {
    fetchTasks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, provider]);

  // ── guard: no property ──
  if (!propertyId) {
    return (
      <div className="flex flex-col items-center justify-center h-[70vh] gap-4 text-slate-500">
        <BedDouble className="w-16 h-16 opacity-20" />
        <p className="text-lg font-medium text-slate-300">No property selected</p>
        <p className="text-sm text-slate-500">Select a property from the top navigation to view housekeeping.</p>
      </div>
    );
  }

  // ── guard: permissions ──
  const role = String((session?.user as any)?.role || '').toUpperCase();
  const capabilities = ((session?.user as any)?.capabilities || []) as string[];
  const canManage =
    ['RECEPTIONIST', 'FRONT_DESK', 'HOUSEKEEPER', 'HOUSEKEEPING_MANAGER', 'MANAGER', 'ADMIN'].includes(role) ||
    capabilities.includes('ACCESS_MANAGEMENT');

  if (!canManage) {
    return (
      <div className="flex flex-col items-center justify-center h-[70vh] gap-4">
        <ShieldCheck className="w-16 h-16 text-slate-500" />
        <h2 className="text-xl font-bold text-slate-200">Housekeeping access required</h2>
        <p className="text-sm text-slate-400 max-w-sm text-center">
          Housekeeping tasks are managed from this dashboard by authorized housekeeping and operations staff.
        </p>
      </div>
    );
  }

  // ── KPI data ──
  const kpis = {
    queue: tasks.filter((t) => t.status === 'CLEANING').length,
    inspected: tasks.filter((t) => t.status === 'INSPECTED').length,
    maintenance: tasks.filter((t) => t.status === 'MAINTENANCE_REQUIRED').length,
    total: tasks.length,
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.10),transparent_55%),linear-gradient(180deg,#07111f_0%,#091522_100%)] pb-20 text-slate-100">
      <div className="mx-auto max-w-7xl space-y-8 px-4 animate-in fade-in slide-in-from-bottom-4 duration-700 md:px-8">

        {/* ── Header ── */}
        <div className="relative overflow-hidden rounded-b-[30px] bg-[#091b2b] px-5 py-8 text-white shadow-[0_20px_60px_-28px_rgba(15,118,110,0.45)] md:px-8">
          <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-emerald-500/15 blur-[80px]" />
          <div className="relative flex flex-col gap-7 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.24em] text-emerald-300"><span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-300/20 bg-emerald-400/15"><Sparkles className="h-3.5 w-3.5" /></span> Rooms &amp; service control</div>
            <h1 className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">Housekeeping command desk</h1>
            <p className="mt-2 text-sm text-slate-400">Turn cleaning progress into rooms the front desk can confidently sell.</p>
          </div>

          <div className="flex items-center gap-3">
            {/* connectivity badge */}
            <span
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border',
                isDesktopMode && !isOnline
                  ? 'bg-amber-300/10 border-amber-300/20 text-amber-200'
                  : 'bg-emerald-300/10 border-emerald-300/20 text-emerald-200',
              )}
            >
              {isDesktopMode && !isOnline ? (
                <><WifiOff className="w-3 h-3" /> Offline — local tasks</>
              ) : (
                <><Wifi className="w-3 h-3" /> Live task list</>
              )}
            </span>

          </div>
          </div>
          <div className="relative mt-7 grid max-w-2xl grid-cols-3 gap-2 sm:gap-3"><div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">In cleaning</p><p className="text-xl font-black text-white">{kpis.queue}</p></div><div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Ready to sell</p><p className="text-xl font-black text-emerald-300">{kpis.inspected}</p></div><div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Exceptions</p><p className="text-xl font-black text-amber-300">{kpis.maintenance}</p></div></div>
        </div>

        {/* ── Error Banner ── */}
        {error && (
          <div className="bg-rose-300/10 border-l-4 border-rose-400 p-4 rounded-r-xl flex items-center gap-3 shadow-sm">
            <AlertCircle className="w-5 h-5 text-rose-300 shrink-0" />
            <p className="text-sm text-rose-100 font-medium">{error}</p>
          </div>
        )}

        {/* ── KPI Row ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Cleaning"
            value={kpis.queue}
            gradient="bg-gradient-to-br from-amber-300/10 to-amber-300/[.03] border-amber-300/20 text-amber-100"
            icon={Clock}
            iconBg="bg-amber-300/15"
            iconColor="text-amber-200"
          />
          <KpiCard
            label="Inspected & Ready"
            value={kpis.inspected}
            gradient="bg-gradient-to-br from-green-300/10 to-green-300/[.03] border-green-300/20 text-green-100"
            icon={ShieldCheck}
            iconBg="bg-green-300/15"
            iconColor="text-green-200"
          />
          <KpiCard
            label="Maintenance"
            value={kpis.maintenance}
            gradient="bg-gradient-to-br from-rose-300/10 to-rose-300/[.03] border-rose-300/20 text-rose-100"
            icon={TriangleAlert}
            iconBg="bg-rose-300/15"
            iconColor="text-rose-200"
          />
          <KpiCard
            label="Total Tasks"
            value={kpis.total}
            gradient="bg-gradient-to-br from-white/[.06] to-white/[.02] border-white/[.10] text-slate-100"
            icon={BedDouble}
            iconBg="bg-white/[.08]"
            iconColor="text-slate-300"
          />
        </div>

        {/* ── Task Table ── */}
        <div className="bg-white/[.045] rounded-3xl border border-white/[.08] shadow-xl shadow-black/20 overflow-hidden">
          {/* table header */}
          <div className="px-6 py-5 border-b border-white/[.08] bg-white/[.025] flex items-center justify-between">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-300" />
              Today's Tasks
            </h2>
            <div className="flex items-center gap-3">
              <span className="bg-white/[.07] text-slate-300 py-1 px-3 rounded-full text-xs font-bold">
                {tasks.length} tasks
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkUpdating || tasks.every((task) => task.status !== 'CLEANING')}
                onClick={handleBulkInspect}
                className="border-emerald-300/30 bg-emerald-300/10 text-emerald-200 hover:bg-emerald-300/20 hover:text-emerald-100"
              >
                {bulkUpdating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}
                Mark all inspected
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20 gap-3 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="font-medium">Loading tasks…</span>
            </div>
          ) : tasks.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-400">
              <BedDouble className="w-12 h-12 opacity-20" />
              <p className="font-medium">No housekeeping tasks for today.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-white/[.025] text-slate-400 text-xs uppercase tracking-wider border-b border-white/[.08]">
                  <tr>
                    <th className="px-6 py-4 font-semibold">Room</th>
                    <th className="px-6 py-4 font-semibold">Type</th>
                    <th className="px-6 py-4 font-semibold">Task</th>
                    <th className="px-6 py-4 font-semibold">Priority</th>
                    <th className="px-6 py-4 font-semibold">Status</th>
                    <th className="px-6 py-4 font-semibold">Assigned To</th>
                    <th className="px-6 py-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[.07]">
                  {tasks.map((task) => {
                    return (
                      <tr
                        key={task.id}
                        className="hover:bg-white/[.035] transition-colors group"
                      >
                        {/* Room number */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-white/[.07] flex items-center justify-center font-bold text-slate-200 text-sm group-hover:bg-white/[.12] transition-colors">
                              {formatRoomNumber(task.room?.number) || '??'}
                            </div>
                          </div>
                        </td>

                        {/* Room type */}
                        <td className="px-6 py-4 text-slate-400 text-xs">
                          {task.room?.roomType?.name || '—'}
                        </td>

                        {/* Task type */}
                        <td className="px-6 py-4 font-medium text-slate-200">
                          {task.type.replace(/_/g, ' ')}
                        </td>

                        {/* Priority */}
                        <td className="px-6 py-4">
                          <PriorityPill priority={task.priority} />
                        </td>

                        {/* Status */}
                        <td className="px-6 py-4">
                          <StatusPill status={task.status} />
                        </td>

                        {/* Assigned to */}
                        <td className="px-6 py-4">
                          {task.assignedTo ? (
                            <div className="flex items-center gap-2">
                              <div className="w-7 h-7 rounded-full bg-blue-300/15 text-blue-200 flex items-center justify-center text-xs font-bold">
                                {task.assignedTo.slice(0, 2).toUpperCase()}
                              </div>
                              <span className="text-xs text-slate-300 font-medium">
                                Staff …{task.assignedTo.slice(-4)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-500 italic text-xs">Unassigned</span>
                          )}
                        </td>

                        {/* Frontdesk/reception completes the control step after housekeeping reports cleaning finished. */}
                        <td className="px-6 py-4 text-right">
                          {task.status === 'CLEANING' ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={updatingTaskId === task.id}
                              onClick={() => handleStatusUpdate(task, 'INSPECTED')}
                              className="bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              {updatingTaskId === task.id ? (
                                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                              )}
                              Mark Inspected
                            </Button>
                          ) : task.status === 'INSPECTED' ? (
                            <span className="text-xs font-medium text-emerald-300">Ready for sale</span>
                          ) : (
                            <span className="text-xs text-slate-400">No action</span>
                          )}
                        </td>

                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
