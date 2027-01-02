'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Clock,
  CloudOff,
  Download,
  Eye,
  Plus,
  Receipt,
  Search,
  Upload,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SPA_EXPENSE_CATEGORIES,
  formatSpaExpenseCategory,
  formatSpaExpenseStatus,
  isSpaExpensePendingStatus,
} from '@/lib/spa/expense-constants';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaTableHeadClass,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaConfirmModal } from '@/components/spa/admin/SpaConfirmModal';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type ExpenseRow = {
  id: string;
  claimNumber: string;
  category: string;
  amount: number;
  currency: string;
  receiptUrl: string | null;
  description: string;
  status: string;
  requestedPaymentMethod: 'CASH' | 'BANK_TRANSFER' | string;
  paymentMethod: string | null;
  paymentReference: string | null;
  rejectionReason: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  accountingJournalEntryId?: string | null;
  createdAt: string;
  submittedBy: string;
  submittedById?: string;
  syncStatus?: 'SYNCED' | 'PENDING_SYNC' | string;
};

type ExpenseSummary = {
  pendingCount: number;
  pendingAmount: number;
  approvedAmount: number;
  paidAmount: number;
  rejectedCount: number;
  totalOpex: number;
};

const EMPTY_SUMMARY: ExpenseSummary = {
  pendingCount: 0,
  pendingAmount: 0,
  approvedAmount: 0,
  paidAmount: 0,
  rejectedCount: 0,
  totalOpex: 0,
};

function statusBadgeClass(status: string): string {
  if (status === 'REIMBURSED') return 'border-teal-400/30 bg-teal-500/15 text-teal-200';
  if (status === 'APPROVED_FOR_PAYMENT') return 'border-sky-400/30 bg-sky-500/15 text-sky-200';
  if (status === 'REJECTED') return 'border-rose-400/30 bg-rose-500/15 text-rose-200';
  return 'border-amber-400/30 bg-amber-500/15 text-amber-200';
}

export function SpaExpensesWorkspace({ mode }: { mode: 'admin' | 'desk' }) {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary>(EMPTY_SUMMARY);
  const [canApprove, setCanApprove] = useState(mode === 'admin' && !isDesktopMode);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [formCategory, setFormCategory] = useState<string>('POWER_DIESEL');
  const [formAmount, setFormAmount] = useState('');
  const [formMethod, setFormMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH');
  const [formDescription, setFormDescription] = useState('');
  const [formReceiptUrl, setFormReceiptUrl] = useState('');

  // Review / Action modals
  const [selectedExpense, setSelectedExpense] = useState<ExpenseRow | null>(null);
  const [approveTarget, setApproveTarget] = useState<ExpenseRow | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ExpenseRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [payTarget, setPayTarget] = useState<ExpenseRow | null>(null);
  const [payMethod, setPayMethod] = useState<'CASH' | 'BANK_TRANSFER'>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadExpenses = useCallback(
    async (silent = false) => {
      const cacheKey = `spa_expenses_${mode}_${statusFilter}_${categoryFilter}`;
      const cached = getSpaViewCache<{ expenses: ExpenseRow[]; summary: ExpenseSummary; canApprove: boolean }>(cacheKey);
      if (cached && !silent) {
        setExpenses(cached.expenses);
        setSummary(cached.summary);
        setCanApprove(cached.canApprove);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      const res = await provider.spa.getExpenses({
        status: statusFilter === 'ALL' ? null : statusFilter,
        category: categoryFilter === 'ALL' ? null : categoryFilter,
      });
      if (res.error || !res.data) {
        if (!silent && !cached) toast.error(res.error || 'Failed to load expenses');
        setLoading(false);
        return;
      }
      const nextExpenses = (res.data.expenses ?? []) as ExpenseRow[];
      const nextSummary = (res.data.summary ?? EMPTY_SUMMARY) as ExpenseSummary;
      const nextCanApprove = mode === 'admin' && !isDesktopMode && Boolean(res.data.canApprove);
      setExpenses(nextExpenses);
      setSummary(nextSummary);
      setCanApprove(nextCanApprove);
      setSpaViewCache(cacheKey, {
        expenses: nextExpenses,
        summary: nextSummary,
        canApprove: nextCanApprove,
      });
      setLoading(false);
    },
    [provider, mode, isDesktopMode, statusFilter, categoryFilter],
  );

  useSpaPageLoading(loading && expenses.length === 0);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return expenses;
    return expenses.filter((e) =>
      [e.claimNumber, e.description, e.submittedBy, formatSpaExpenseCategory(e.category), e.paymentReference]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [expenses, search]);

  const handleReceiptUpload = async (file: File | null) => {
    if (!file) return;
    if (isDesktopMode) {
      toast.info('Receipt uploads require an online connection. You can still record the expense offline.');
      return;
    }
    setUploadingReceipt(true);
    try {
      const uploadRes = await provider.spa.uploadExpenseReceipt(file);
      if (uploadRes.error || !uploadRes.data?.url) {
        throw new Error(uploadRes.error || 'Receipt upload failed');
      }
      setFormReceiptUrl(uploadRes.data.url);
      toast.success('Receipt attached');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to upload receipt');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(formAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error('Enter a valid expense amount greater than 0');
      return;
    }
    if (formDescription.trim().length < 3) {
      toast.error('Add a short description (vendor / purpose)');
      return;
    }
    setSubmitting(true);
    const res = await provider.spa.createExpense({
      category: formCategory,
      amount: numericAmount,
      description: formDescription.trim(),
      requestedPaymentMethod: formMethod,
      receiptUrl: formReceiptUrl.trim() || null,
    });
    setSubmitting(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(
      isDesktopMode
        ? 'Expense saved offline and queued for sync & admin approval'
        : res.data?.linkedShift
          ? 'Expense submitted & deducted from active POS shift drawer'
          : 'Expense submitted for admin approval',
    );
    setCreateOpen(false);
    setFormAmount('');
    setFormDescription('');
    setFormReceiptUrl('');
    setFormMethod('CASH');
    setFormCategory('POWER_DIESEL');
    void loadExpenses(true);
  };

  const handleAttachReceiptLater = async (expense: ExpenseRow, file: File | null) => {
    if (!file || isDesktopMode) return;
    setUploadingReceipt(true);
    try {
      const uploadRes = await provider.spa.uploadExpenseReceipt(file);
      if (uploadRes.error || !uploadRes.data?.url) {
        throw new Error(uploadRes.error || 'Receipt upload failed');
      }
      const patchRes = await provider.spa.updateExpenseStatus({
        id: expense.id,
        action: 'ATTACH_RECEIPT',
        receiptUrl: uploadRes.data.url,
      });
      if (patchRes.error) throw new Error(patchRes.error);
      toast.success('Receipt attached to pending expense');
      setSelectedExpense({ ...expense, receiptUrl: uploadRes.data.url });
      void loadExpenses(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to attach receipt');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleResubmit = (expense: ExpenseRow) => {
    setFormCategory(expense.category || 'POWER_DIESEL');
    setFormAmount(String(expense.amount || ''));
    setFormMethod(expense.requestedPaymentMethod === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'CASH');
    setFormDescription(expense.description || '');
    setFormReceiptUrl('');
    setSelectedExpense(null);
    setCreateOpen(true);
  };

  const handleApprove = async () => {
    if (!approveTarget) return;
    setActionBusy(true);
    const res = await provider.spa.updateExpenseStatus({
      id: approveTarget.id,
      action: 'APPROVE',
    });
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Approved ${approveTarget.claimNumber} — now reflected in P&L`);
    setApproveTarget(null);
    setSelectedExpense(null);
    void loadExpenses(true);
  };

  const handleReject = async () => {
    if (!rejectTarget) return;
    if (rejectReason.trim().length < 3) {
      toast.error('Please enter a reason for rejecting this expense');
      return;
    }
    setActionBusy(true);
    const res = await provider.spa.updateExpenseStatus({
      id: rejectTarget.id,
      action: 'REJECT',
      rejectionReason: rejectReason.trim(),
    });
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Rejected ${rejectTarget.claimNumber}`);
    setRejectTarget(null);
    setRejectReason('');
    setSelectedExpense(null);
    void loadExpenses(true);
  };

  const handleMarkPaid = async () => {
    if (!payTarget) return;
    setActionBusy(true);
    const res = await provider.spa.updateExpenseStatus({
      id: payTarget.id,
      action: 'MARK_PAID',
      paymentMethod: payMethod,
      paymentReference: payRef.trim() || null,
    });
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Marked ${payTarget.claimNumber} as paid`);
    setPayTarget(null);
    setPayRef('');
    setSelectedExpense(null);
    void loadExpenses(true);
  };

  const handleExportCsv = () => {
    const rows = [
      ['Ref', 'Date', 'Category', 'Description', 'Payment Method', 'Amount', 'Status', 'Submitted By', 'Payment Ref', 'Rejection Reason'],
      ...filteredExpenses.map((e) => [
        e.claimNumber,
        new Date(e.createdAt).toLocaleString(),
        formatSpaExpenseCategory(e.category),
        e.description,
        e.paymentMethod || e.requestedPaymentMethod,
        String(e.amount),
        formatSpaExpenseStatus(e.status),
        e.submittedBy,
        e.paymentReference || '',
        e.rejectionReason || '',
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `spa-expenses-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow={
          isDesktopMode
            ? 'Offline Terminal • Expenses Queue to Cloud'
            : mode === 'admin'
              ? 'Finance & Admin • Operating Expenses (OpEx)'
              : 'Front Desk / POS • Petty Cash & Expenses'
        }
        title="Operating Expenses"
        description={
          canApprove
            ? 'Review staff-submitted expenses, approve or reject with audit trail, mark payouts, and feed approved OpEx directly into the P&L.'
            : 'Record daily spa operating expenses (diesel, laundry, repairs, refreshments) for Admin approval.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'admin' && !isDesktopMode && (
              <button onClick={handleExportCsv} disabled={filteredExpenses.length === 0} className={spaSecondaryBtnClass}>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            )}
            <button onClick={() => setCreateOpen(true)} className={spaPrimaryBtnClass}>
              <Plus className="h-3.5 w-3.5" />
              Record Expense
            </button>
          </div>
        }
      />

      {isDesktopMode && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 sm:text-sm">
          <CloudOff className="h-4 w-4 shrink-0" />
          <span>
            Offline mode active — expenses recorded here are saved locally and automatically sync to the cloud for Admin approval when online.
          </span>
        </div>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Pending Approval"
          value={formatNaira(summary.pendingAmount)}
          sublabel={`${summary.pendingCount} item(s) awaiting review`}
          icon={Clock}
          tone="amber"
        />
        <SpaKpiCard
          label="Approved (Unpaid)"
          value={formatNaira(summary.approvedAmount)}
          sublabel="Included in P&L OpEx"
          icon={CheckCircle2}
          tone="sky"
        />
        <SpaKpiCard
          label="Paid / Reimbursed"
          value={formatNaira(summary.paidAmount)}
          sublabel="Settled operating expenses"
          icon={Wallet}
          tone="teal"
        />
        <SpaKpiCard
          label="Total Approved OpEx"
          value={formatNaira(summary.totalOpex)}
          sublabel={`${summary.rejectedCount} rejected`}
          icon={Receipt}
          tone="gold"
        />
      </div>

      {/* Filters + Table */}
      <SpaSectionCard
        title={canApprove ? 'Expense Register & Approvals' : 'My Submitted Expenses'}
        subtitle="Non-inventory operating costs (inventory & treatment oils belong in Inventory)"
        icon={Receipt}
      >
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'ALL', label: 'All' },
              { id: 'PENDING_APPROVAL', label: `Pending (${summary.pendingCount})` },
              { id: 'APPROVED_FOR_PAYMENT', label: 'Approved' },
              { id: 'REIMBURSED', label: 'Paid' },
              { id: 'REJECTED', label: 'Rejected' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setStatusFilter(item.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === item.id
                    ? 'border border-[#2dd4bf]/30 bg-[#2dd4bf]/15 text-teal-200'
                    : 'border border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ref, vendor, staff…"
                className={`${spaInputClass} w-52 pl-9 py-1.5 text-xs`}
              />
            </div>
            <SpaSelect
              value={categoryFilter}
              onValueChange={(v) => setCategoryFilter(v)}
              searchable
              aria-label="Filter by category"
              className="w-52"
              options={[
                { value: 'ALL', label: 'All Categories' },
                ...SPA_EXPENSE_CATEGORIES.map((c) => ({ value: c.value, label: c.label })),
              ]}
            />
          </div>
        </div>

        {loading && expenses.length === 0 ? (
          <SpaContentSkeleton variant="table" rows={5} />
        ) : filteredExpenses.length === 0 ? (
          <SpaEmptyState
            icon={Receipt}
            title="No expenses found"
            description="Record operating expenses like diesel, laundry, repairs, or ads to track real spa profitability."
          />
        ) : (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <table className="w-full min-w-[780px] text-left text-xs sm:text-sm">
              <thead className={spaTableHeadClass}>
                <tr>
                  <th className="px-4 py-3">Ref</th>
                  <th className="px-4 py-3">Category &amp; Description</th>
                  <th className="px-4 py-3">Submitted By</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredExpenses.map((row) => {
                  const pending = isSpaExpensePendingStatus(row.status);
                  return (
                    <tr key={row.id} className="transition hover:bg-white/[0.025]">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-white">{row.claimNumber}</div>
                        <div className="text-[11px] text-slate-500">{new Date(row.createdAt).toLocaleDateString()}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-200">{formatSpaExpenseCategory(row.category)}</div>
                        <div className="max-w-xs truncate text-xs text-slate-400">{row.description}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{row.submittedBy}</td>
                      <td className="px-4 py-3 text-xs text-slate-400">
                        {(row.paymentMethod || row.requestedPaymentMethod || 'CASH').replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-white tabular-nums">
                        {formatNaira(row.amount)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${statusBadgeClass(row.status)}`}>
                            {formatSpaExpenseStatus(row.status)}
                          </span>
                          {row.syncStatus === 'PENDING_SYNC' && (
                            <span className="rounded-full border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                              Pending Sync
                            </span>
                          )}
                          {row.accountingJournalEntryId && (
                            <span
                              className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300"
                              title="Posted to General Ledger"
                            >
                              GL Posted
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => setSelectedExpense(row)}
                            className="rounded-lg border border-white/[0.08] bg-white/[0.04] p-1.5 text-slate-300 hover:bg-white/[0.08] hover:text-white"
                            title="View details & receipt"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {canApprove && pending && (
                            <>
                              <button
                                onClick={() => setApproveTarget(row)}
                                className="rounded-lg border border-teal-400/30 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/25"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => {
                                  setRejectTarget(row);
                                  setRejectReason('');
                                }}
                                className="rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {canApprove && row.status === 'APPROVED_FOR_PAYMENT' && (
                            <button
                              onClick={() => {
                                setPayTarget(row);
                                setPayMethod((row.requestedPaymentMethod as 'CASH' | 'BANK_TRANSFER') || 'BANK_TRANSFER');
                                setPayRef('');
                              }}
                              className="rounded-lg border border-[#d4a853]/30 bg-[#d4a853]/15 px-2.5 py-1 text-[11px] font-semibold text-[#e5c177] hover:bg-[#d4a853]/25"
                            >
                              Mark Paid
                            </button>
                          )}
                          {row.status === 'REJECTED' && (
                            <button
                              onClick={() => handleResubmit(row)}
                              className="rounded-lg border border-amber-400/30 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                            >
                              Resubmit
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SpaSectionCard>

      {/* Record Expense Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-white/[0.1] bg-[#0b1526] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Record Operating Expense</h3>
              <button onClick={() => setCreateOpen(false)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Category</label>
                <SpaSelect
                  value={formCategory}
                  onValueChange={setFormCategory}
                  searchable
                  options={SPA_EXPENSE_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Amount (₦)</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="e.g. 25000"
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Payment Method</label>
                  <SpaSelect
                    value={formMethod}
                    onValueChange={(v) => setFormMethod(v as 'CASH' | 'BANK_TRANSFER')}
                    searchable={false}
                    options={[
                      { value: 'CASH', label: 'Cash / Petty Cash' },
                      { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Description &amp; Vendor</label>
                <textarea
                  required
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="e.g. 25L diesel for generator from Total station"
                  className={spaInputClass}
                />
              </div>
              {!isDesktopMode && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Receipt Photo (optional)</label>
                  <div className="flex items-center gap-3">
                    <label className={`${spaSecondaryBtnClass} cursor-pointer`}>
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingReceipt ? 'Uploading…' : formReceiptUrl ? 'Replace Receipt' : 'Upload Receipt'}
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={(e) => void handleReceiptUpload(e.target.files?.[0] ?? null)}
                      />
                    </label>
                    {formReceiptUrl && (
                      <a
                        href={formReceiptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-teal-300 hover:underline"
                      >
                        View attached receipt
                      </a>
                    )}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateOpen(false)} className={spaSecondaryBtnClass}>
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className={spaPrimaryBtnClass}>
                  {submitting ? 'Saving…' : isDesktopMode ? 'Save Offline' : 'Submit for Approval'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail / Receipt Modal */}
      {selectedExpense && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-white/[0.1] bg-[#0b1526] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-xs text-slate-400">{selectedExpense.claimNumber}</div>
                <h3 className="text-base font-semibold text-white">{formatSpaExpenseCategory(selectedExpense.category)}</h3>
              </div>
              <button onClick={() => setSelectedExpense(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs">
              <div>
                <div className="text-slate-500">Amount</div>
                <div className="mt-0.5 text-base font-semibold text-white tabular-nums">{formatNaira(selectedExpense.amount)}</div>
              </div>
              <div>
                <div className="text-slate-500">Status</div>
                <div className="mt-1">
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(selectedExpense.status)}`}>
                    {formatSpaExpenseStatus(selectedExpense.status)}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-slate-500">Submitted By</div>
                <div className="mt-0.5 text-slate-200">{selectedExpense.submittedBy}</div>
              </div>
              <div>
                <div className="text-slate-500">Method</div>
                <div className="mt-0.5 text-slate-200">
                  {(selectedExpense.paymentMethod || selectedExpense.requestedPaymentMethod).replace(/_/g, ' ')}
                </div>
              </div>
            </div>
            <div className="text-xs sm:text-sm">
              <div className="text-xs text-slate-500">Description</div>
              <p className="mt-1 text-slate-200">{selectedExpense.description}</p>
            </div>
            {selectedExpense.paymentReference && (
              <div className="text-xs">
                <span className="text-slate-500">Payment Ref: </span>
                <span className="font-mono text-teal-300">{selectedExpense.paymentReference}</span>
              </div>
            )}
            {selectedExpense.rejectionReason && (
              <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-xs text-rose-200">
                <strong>Rejection reason:</strong> {selectedExpense.rejectionReason}
              </div>
            )}
            {selectedExpense.receiptUrl ? (
              <div className="space-y-2">
                <div className="text-xs text-slate-500">Attached Receipt</div>
                <a
                  href={selectedExpense.receiptUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300 hover:underline"
                >
                  Open receipt in new tab →
                </a>
              </div>
            ) : (
              !isDesktopMode &&
              isSpaExpensePendingStatus(selectedExpense.status) && (
                <div className="space-y-2">
                  <div className="text-xs text-slate-500">Attached Receipt</div>
                  <label className={`${spaSecondaryBtnClass} cursor-pointer`}>
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingReceipt ? 'Uploading…' : 'Attach Receipt Now'}
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => void handleAttachReceiptLater(selectedExpense, e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>
              )
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setSelectedExpense(null)} className={spaSecondaryBtnClass}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approve Confirm Modal */}
      <SpaConfirmModal
        open={Boolean(approveTarget)}
        onOpenChange={(open) => {
          if (!open) setApproveTarget(null);
        }}
        title="Approve Operating Expense"
        description={
          approveTarget
            ? `Approve ${approveTarget.claimNumber} (${formatNaira(approveTarget.amount)} — ${formatSpaExpenseCategory(approveTarget.category)})? Approved expenses immediately appear in the P&L Statement on /spa/reports.`
            : ''
        }
        confirmLabel="Approve Expense"
        tone="primary"
        busy={actionBusy}
        onConfirm={() => void handleApprove()}
      />

      {/* Reject Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0b1526] p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 text-rose-300">
              <XCircle className="h-5 w-5" />
              <h3 className="text-base font-semibold text-white">Reject Expense</h3>
            </div>
            <p className="text-xs text-slate-400">
              Reject <strong className="text-white">{rejectTarget.claimNumber}</strong> ({formatNaira(rejectTarget.amount)}). A reason is required for the audit trail.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Missing receipt or duplicate submission"
              className={spaInputClass}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setRejectTarget(null)} className={spaSecondaryBtnClass}>
                Cancel
              </button>
              <button
                onClick={() => void handleReject()}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
              >
                {actionBusy ? 'Rejecting…' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mark Paid Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0b1526] p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-semibold text-white">Record Expense Payment</h3>
            <p className="text-xs text-slate-400">
              Mark <strong className="text-white">{payTarget.claimNumber}</strong> ({formatNaira(payTarget.amount)}) as paid.
            </p>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Payment Method</label>
              <SpaSelect
                value={payMethod}
                onValueChange={(v) => setPayMethod(v as 'CASH' | 'BANK_TRANSFER')}
                searchable={false}
                options={[
                  { value: 'CASH', label: 'Cash / Petty Cash' },
                  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Payment Reference (optional)</label>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. NIP-20270102-8834"
                className={spaInputClass}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setPayTarget(null)} className={spaSecondaryBtnClass}>
                Cancel
              </button>
              <button onClick={() => void handleMarkPaid()} disabled={actionBusy} className={spaPrimaryBtnClass}>
                {actionBusy ? 'Saving…' : 'Mark as Paid'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
