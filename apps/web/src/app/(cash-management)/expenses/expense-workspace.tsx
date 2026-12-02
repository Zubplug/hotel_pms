'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_INPUT_CLASS,
  CASH_FIELD_TEXTAREA_CLASS,
  CASH_SELECT_CONTENT_CLASS,
  CASH_SELECT_TRIGGER_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import {
  CashEmptyState,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
  formatTreasuryMoney,
} from '@/components/cash-management/cash-treasury-ui';
import { cn } from '@/lib/utils';
import {
  AlertTriangle,
  Banknote,
  BarChart3,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Eye,
  Landmark,
  ListChecks,
  Loader2,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  WalletCards,
  XCircle,
} from 'lucide-react';

type ExpenseLine = {
  description: string;
  unit?: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
};

type Expense = {
  id: string;
  expenseReference: string;
  status: string;
  amount: number;
  currency: string;
  category: string;
  description: string;
  payee: string;
  receiptUrl?: string | null;
  costCenter?: string | null;
  createdAt: string;
  lineItems?: ExpenseLine[];
};

type Option = { id: string; code: string; name: string };
type BankAccount = {
  id: string;
  name: string;
  bankName?: string | null;
  accountNumber?: string | null;
  balance: number;
};

const NO_COST_CENTER = '__NONE__';

export function ExpenseWorkspace({
  propertyId,
  expenses,
  categories,
  costCenters,
  bankAccounts,
  role,
}: {
  propertyId: string;
  expenses: Expense[];
  categories: Option[];
  costCenters: Option[];
  bankAccounts: BankAccount[];
  role: string;
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [feedback, setFeedback] = useState<'success' | 'error' | ''>('');
  const [rejecting, setRejecting] = useState<Expense | null>(null);
  const [releasing, setReleasing] = useState<Expense | null>(null);
  const [reviewing, setReviewing] = useState<Expense | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH');
  const [bankAccountId, setBankAccountId] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [form, setForm] = useState({
    amount: '',
    categoryId: '',
    description: '',
    payee: '',
    receiptUrl: '',
    costCenterId: '',
  });
  const canCreate =
    Boolean(propertyId) && (role === 'GENERAL_CASHIER' || role === 'SUPER_ADMIN');
  const canApprove = [
    'GENERAL_CASHIER',
    'ACCOUNTANT',
    'FINANCE_MANAGER',
    'GENERAL_MANAGER',
    'HOTEL_MANAGER',
    'CEO',
    'SUPER_ADMIN',
  ].includes(role);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'REJECTED'
  >('ALL');

  const pendingExpenses = expenses.filter((e) => e.status === 'PENDING_APPROVAL');
  const approvedExpenses = expenses.filter((e) => e.status === 'APPROVED');
  const paidExpenses = expenses.filter((e) => e.status === 'PAID');
  const rejectedExpenses = expenses.filter((e) => e.status === 'REJECTED');

  const pendingAmount = pendingExpenses.reduce((sum, e) => sum + e.amount, 0);
  const approvedAmount = approvedExpenses.reduce((sum, e) => sum + e.amount, 0);
  const paidAmount = paidExpenses.reduce((sum, e) => sum + e.amount, 0);

  const categoryTotals = expenses.reduce<Record<string, number>>((totals, e) => {
    totals[e.category] = (totals[e.category] || 0) + e.amount;
    return totals;
  }, {});
  const topCategories = Object.entries(categoryTotals)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 4);
  const categoryMax = Math.max(...topCategories.map(([, amount]) => amount), 1);
  const averageExpense = expenses.length
    ? expenses.reduce((sum, e) => sum + e.amount, 0) / expenses.length
    : 0;
  const approvalRate = expenses.length
    ? Math.round(((approvedExpenses.length + paidExpenses.length) / expenses.length) * 100)
    : 0;

  const visibleExpenses = expenses.filter((expense) => {
    const haystack =
      `${expense.expenseReference} ${expense.payee} ${expense.description} ${expense.category}`.toLowerCase();
    return (
      (statusFilter === 'ALL' || expense.status === statusFilter) &&
      (!search.trim() || haystack.includes(search.trim().toLowerCase()))
    );
  });

  const create = async () => {
    setBusy(true);
    setMessage('');
    setFeedback('');
    try {
      const response = await fetch('/api/v1/financial-control/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId, ...form }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Unable to create expense');
      setForm({
        amount: '',
        categoryId: '',
        description: '',
        payee: '',
        receiptUrl: '',
        costCenterId: '',
      });
      setShowForm(false);
      setMessage('Expense requisition submitted for approval.');
      setFeedback('success');
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to create expense');
      setFeedback('error');
    } finally {
      setBusy(false);
    }
  };

  const action = async (
    id: string,
    actionName: string,
    reason?: string,
    payment?: { method: 'CASH' | 'BANK_TRANSFER'; bankAccountId?: string; paymentReference?: string }
  ) => {
    setBusy(true);
    setMessage('');
    setFeedback('');
    try {
      const response = await fetch(`/api/v1/financial-control/expenses/${id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: actionName,
          reason,
          ...(actionName === 'pay'
            ? {
                method: payment?.method || 'CASH',
                bankAccountId: payment?.bankAccountId,
                paymentReference: payment?.paymentReference,
              }
            : {}),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Unable to update expense');
      setMessage(
        actionName === 'approve'
          ? 'Expense approval recorded.'
          : actionName === 'pay'
          ? 'Expense released and posted to accounting.'
          : 'Expense rejected and returned.'
      );
      setFeedback('success');
      setRejecting(null);
      setReleasing(null);
      setRejectionReason('');
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to update expense');
      setFeedback('error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[#E5C17B]/25 bg-gradient-to-r from-[#E5C17B]/[0.1] via-[#13141B] to-[#111216] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]">
            <WalletCards className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Controlled Safe & Bank Disbursements</p>
            <p className="mt-0.5 text-xs text-slate-400">
              Maker-checker expenditure control: every payout is reviewed, approved, and posted before funds move.
            </p>
          </div>
        </div>
        {canCreate && (
          <Button
            onClick={() => setShowForm(true)}
            className="h-10 gap-2 rounded-xl border border-[#E5C17B] bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_10px_24px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8]"
          >
            <Plus className="h-4 w-4" />
            New Expense
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CashMetricTile
          label="Pending Approval"
          value={pendingExpenses.length}
          helper={`${formatTreasuryMoney(pendingAmount)} awaiting decision`}
          icon={<Clock3 className="h-5 w-5" />}
          tone="amber"
        />
        <CashMetricTile
          label="Approved to Release"
          value={approvedExpenses.length}
          helper={`${formatTreasuryMoney(approvedAmount)} ready for payout`}
          icon={<ShieldCheck className="h-5 w-5" />}
          tone="cyan"
        />
        <CashMetricTile
          label="Disbursed / Paid"
          value={paidExpenses.length}
          helper={`${formatTreasuryMoney(paidAmount)} posted`}
          icon={<CircleDollarSign className="h-5 w-5" />}
          tone="emerald"
        />
        <CashMetricTile
          label="Total Register"
          value={expenses.length}
          helper={`${rejectedExpenses.length} returned or rejected`}
          icon={<ListChecks className="h-5 w-5" />}
          tone="indigo"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <CashPanel
          eyebrow="Disbursement Intelligence"
          title="Spend by Expense Category"
          subtitle="Distribution across configured hotel expense categories."
          icon={<BarChart3 className="h-4 w-4" />}
          tone="indigo"
          action={<CircleDollarSign className="h-4 w-4 text-emerald-300" />}
          bodyClassName="p-5 sm:p-6"
        >
          {topCategories.length === 0 ? (
            <div className="flex h-32 items-center justify-center text-xs text-slate-500">
              No expense activity recorded yet.
            </div>
          ) : (
            <div className="space-y-4">
              {topCategories.map(([category, amount], index) => (
                <div key={category}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-semibold text-slate-200">{category}</span>
                    <span className="font-bold text-white tabular-nums">
                      {formatTreasuryMoney(amount)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        index === 0
                          ? 'bg-[#E5C17B]'
                          : index === 1
                          ? 'bg-cyan-400'
                          : index === 2
                          ? 'bg-amber-400'
                          : 'bg-slate-400'
                      )}
                      style={{ width: `${Math.min((amount / categoryMax) * 100, 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </CashPanel>

        <CashPanel
          eyebrow="Control Posture"
          title="Approval & Payout Health"
          subtitle="Disbursement velocity and exception governance."
          icon={<ShieldCheck className="h-4 w-4" />}
          tone="emerald"
          bodyClassName="p-5 sm:p-6 space-y-3"
        >
          <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
            <span className="text-xs text-slate-300">Average expense ticket</span>
            <span className="text-sm font-bold text-white tabular-nums">
              {formatTreasuryMoney(averageExpense)}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] px-4 py-3">
            <span className="text-xs text-emerald-200">Approved or paid ratio</span>
            <span className="text-sm font-bold text-emerald-300 tabular-nums">{approvalRate}%</span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-amber-400/20 bg-amber-500/[0.08] px-4 py-3">
            <span className="text-xs text-amber-200">Cash awaiting approval</span>
            <span className="text-sm font-bold text-amber-300 tabular-nums">
              {formatTreasuryMoney(pendingAmount)}
            </span>
          </div>
        </CashPanel>
      </div>

      {message && (
        <div
          className={cn(
            'flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium',
            feedback === 'success'
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-400/25 bg-rose-500/10 text-rose-200'
          )}
        >
          {feedback === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
          )}
          <span>{message}</span>
        </div>
      )}

      <CashPanel
        eyebrow="Disbursement Register"
        title="Expense Requisitions"
        subtitle="Filter, audit line items, approve requisitions, and release payments."
        icon={<ReceiptText className="h-4 w-4" />}
        tone="indigo"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap rounded-xl border border-white/[0.08] bg-[#070d1b] p-1">
              {(
                [
                  { id: 'ALL', label: 'All', count: expenses.length },
                  { id: 'PENDING_APPROVAL', label: 'Pending', count: pendingExpenses.length },
                  { id: 'APPROVED', label: 'Approved', count: approvedExpenses.length },
                  { id: 'PAID', label: 'Paid', count: paidExpenses.length },
                  { id: 'REJECTED', label: 'Rejected', count: rejectedExpenses.length },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                    statusFilter === tab.id
                      ? 'bg-[#E5C17B] text-[#09090B] font-bold shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[10px] tabular-nums',
                      statusFilter === tab.id
                        ? 'bg-white/20 text-white'
                        : 'bg-white/[0.07] text-slate-400'
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search payee, ref…"
                className="h-9 w-48 rounded-xl border border-white/[0.1] bg-[#09090B] pl-8 pr-3 text-xs text-[#F8F6F0] placeholder:text-zinc-500 focus:border-[#E5C17B]/55 focus:outline-none"
              />
            </div>
          </div>
        }
      >
        {visibleExpenses.length === 0 ? (
          <CashEmptyState
            icon={<ReceiptText className="h-6 w-6" />}
            title="No expenses match this view"
            description="Adjust your status tab or search term, or submit a new controlled cash expense requisition."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] bg-white/[0.02]">
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Reference
                  </th>
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Payee & Purpose
                  </th>
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Category
                  </th>
                  <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Amount
                  </th>
                  <th className="px-6 py-3.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Status
                  </th>
                  <th className="sticky right-0 border-l border-white/[0.07] bg-[#111216] px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-400">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {visibleExpenses.map((expense) => (
                  <tr key={expense.id} className="group transition-colors hover:bg-white/[0.03]">
                    <td className="px-6 py-4">
                      <p className="font-mono text-xs font-semibold text-[#F3DDA8]">
                        {expense.expenseReference}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {new Date(expense.createdAt).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      <p className="font-semibold text-white">{expense.payee}</p>
                      <p className="mt-0.5 max-w-xs truncate text-xs text-slate-400">
                        {expense.description}
                      </p>
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-300">
                      <p className="font-medium text-slate-200">{expense.category}</p>
                      {expense.costCenter && (
                        <p className="mt-0.5 text-[11px] text-slate-500">{expense.costCenter}</p>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right font-bold text-white tabular-nums">
                      {formatTreasuryMoney(expense.amount, expense.currency)}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <CashStatusBadge
                        status={
                          expense.status === 'PENDING_APPROVAL' ? 'PENDING' : expense.status
                        }
                        label={
                          expense.status === 'PENDING_APPROVAL'
                            ? 'Pending Approval'
                            : undefined
                        }
                      />
                    </td>
                    <td className="sticky right-0 border-l border-white/[0.07] bg-[#111216] px-6 py-4 text-right shadow-[-6px_0_14px_rgba(0,0,0,0.45)] group-hover:bg-[#171922]">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setReviewing(expense)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.1] hover:text-white"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Invoice
                        </button>
                        {canApprove && expense.status === 'PENDING_APPROVAL' && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => action(expense.id, 'approve')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 hover:text-white disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setRejecting(expense);
                                setRejectionReason('');
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 hover:text-white disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </>
                        )}
                        {canCreate && expense.status === 'APPROVED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setReleasing(expense);
                              setPaymentMethod('CASH');
                              setBankAccountId(bankAccounts[0]?.id || '');
                              setPaymentReference('');
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 hover:text-white disabled:opacity-50"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Release Funds
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CashPanel>

      {/* New Expense Modal */}
      <Dialog open={showForm} onOpenChange={(open) => !busy && setShowForm(open)}>
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-2xl')}>
          <CashModalHeader
            icon={<ReceiptText className="h-5 w-5" />}
            eyebrow="Disbursement Requisition"
            title="New Cash Expense"
            subtitle="Submit a controlled expense for approval. No cash leaves the safe until approved."
            tone="indigo"
            onClose={() => !busy && setShowForm(false)}
          />
          <div className="px-6 py-5">
            {categories.length === 0 ? (
              <CashModalCallout
                tone="warning"
                icon={<AlertTriangle className="h-4 w-4 text-amber-300" />}
                title="No Active Categories Configured"
              >
                Ask an accountant or super admin to configure active expense categories before creating cash expenses.
              </CashModalCallout>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <CashModalField label="Amount" required>
                  <AmountInput
                    autoFocus
                    min="0.01"
                    placeholder="0.00"
                    value={form.amount}
                    onValueChange={(amount) => setForm({ ...form, amount })}
                    className={cn(CASH_FIELD_INPUT_CLASS, 'font-bold tabular-nums')}
                  />
                </CashModalField>

                <CashModalField label="Expense Category" required>
                  <Select
                    value={form.categoryId}
                    onValueChange={(categoryId) => setForm({ ...form, categoryId: categoryId ?? '' })}
                  >
                    <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                      {categories.map((item) => (
                        <SelectItem
                          key={item.id}
                          value={item.id}
                          className="focus:bg-white/[0.08] focus:text-white"
                        >
                          {item.name} · {item.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CashModalField>

                <CashModalField label="Payee / Vendor" required>
                  <Input
                    placeholder="Who is being paid?"
                    value={form.payee}
                    onChange={(e) => setForm({ ...form, payee: e.target.value })}
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>

                <CashModalField label="Cost Center" hint="Optional">
                  <Select
                    value={form.costCenterId || NO_COST_CENTER}
                    onValueChange={(value) =>
                      setForm({
                        ...form,
                        costCenterId: !value || value === NO_COST_CENTER ? '' : value,
                      })
                    }
                  >
                    <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="No cost center" />
                    </SelectTrigger>
                    <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                      <SelectItem
                        value={NO_COST_CENTER}
                        className="focus:bg-white/[0.08] focus:text-white"
                      >
                        No cost center
                      </SelectItem>
                      {costCenters.map((item) => (
                        <SelectItem
                          key={item.id}
                          value={item.id}
                          className="focus:bg-white/[0.08] focus:text-white"
                        >
                          {item.name} · {item.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CashModalField>

                <CashModalField label="Business Purpose" required className="md:col-span-2">
                  <Textarea
                    placeholder="Describe the operational reason for this disbursement"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    rows={3}
                    className={CASH_FIELD_TEXTAREA_CLASS}
                  />
                </CashModalField>

                <CashModalField label="Receipt Reference / URL" hint="Optional" className="md:col-span-2">
                  <Input
                    placeholder="Voucher number or secure receipt URL"
                    value={form.receiptUrl}
                    onChange={(e) => setForm({ ...form, receiptUrl: e.target.value })}
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={busy}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                busy ||
                categories.length === 0 ||
                !form.amount ||
                !form.categoryId ||
                !form.description ||
                !form.payee
              }
              onClick={create}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_8px_22px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8] disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {busy ? 'Submitting…' : 'Submit for Approval'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reject Expense Modal */}
      <Dialog open={Boolean(rejecting)} onOpenChange={(open) => !open && !busy && setRejecting(null)}>
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-md')}>
          <CashModalHeader
            icon={<XCircle className="h-5 w-5" />}
            eyebrow="Requisition Decision"
            title={`Reject ${rejecting?.expenseReference || 'Expense'}`}
            subtitle="Provide a clear reason before returning this requisition."
            tone="rose"
            onClose={() => !busy && setRejecting(null)}
          />
          <div className="space-y-4 px-6 py-5">
            {rejecting && (
              <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs">
                <span className="font-medium text-slate-300">{rejecting.payee}</span>
                <span className="font-bold text-white tabular-nums">
                  {formatTreasuryMoney(rejecting.amount, rejecting.currency)}
                </span>
              </div>
            )}
            <CashModalField label="Rejection Reason" required>
              <Textarea
                value={rejectionReason}
                onChange={(event) => setRejectionReason(event.target.value)}
                placeholder="Explain missing documentation, pricing issue, or policy mismatch"
                rows={3}
                className={CASH_FIELD_TEXTAREA_CLASS}
              />
            </CashModalField>
          </div>
          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setRejecting(null)}
              disabled={busy}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !rejectionReason.trim()}
              onClick={() => rejecting && action(rejecting.id, 'reject', rejectionReason)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm Rejection
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Release Approved Expense Modal */}
      <Dialog open={Boolean(releasing)} onOpenChange={(open) => !open && !busy && setReleasing(null)}>
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-lg')}>
          <CashModalHeader
            icon={<Banknote className="h-5 w-5" />}
            eyebrow="Treasury Payout"
            title={`Release ${releasing?.expenseReference || 'Expense'}`}
            subtitle="Choose payment source before posting the accounting journal."
            tone="emerald"
            onClose={() => !busy && setReleasing(null)}
          />
          <div className="space-y-4 px-6 py-5">
            {releasing && (
              <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] px-4 py-3.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-300">
                    Payee · {releasing.category}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-white">{releasing.payee}</p>
                </div>
                <p className="text-lg font-black text-emerald-300 tabular-nums">
                  {formatTreasuryMoney(releasing.amount, releasing.currency)}
                </p>
              </div>
            )}

            <CashModalField label="Settlement Channel" required>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('CASH')}
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl border p-3.5 text-left transition',
                    paymentMethod === 'CASH'
                      ? 'border-emerald-400/40 bg-emerald-500/12 text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:border-white/[0.15]'
                  )}
                >
                  <Banknote className="mt-0.5 h-4 w-4 text-emerald-300" />
                  <div>
                    <p className="text-xs font-bold">Physical Cash</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">General Cashier Safe</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('BANK_TRANSFER')}
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl border p-3.5 text-left transition',
                    paymentMethod === 'BANK_TRANSFER'
                      ? 'border-[#E5C17B]/45 bg-[#E5C17B]/12 text-[#F8F6F0]'
                      : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:border-white/[0.15]'
                  )}
                >
                  <Landmark className="mt-0.5 h-4 w-4 text-[#E5C17B]" />
                  <div>
                    <p className="text-xs font-bold">Bank Transfer</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Configured bank account</p>
                  </div>
                </button>
              </div>
            </CashModalField>

            {paymentMethod === 'BANK_TRANSFER' && (
              <>
                <CashModalField label="Source Bank Account" required>
                  <Select
                    value={bankAccountId}
                    onValueChange={(value) => setBankAccountId(value ?? '')}
                  >
                    <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="Select bank account" />
                    </SelectTrigger>
                    <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                      {bankAccounts.map((account) => (
                        <SelectItem
                          key={account.id}
                          value={account.id}
                          className="focus:bg-white/[0.08] focus:text-white"
                        >
                          {account.name} · balance {formatTreasuryMoney(account.balance)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CashModalField>
                <CashModalField label="Bank Transfer Reference" required>
                  <Input
                    value={paymentReference}
                    onChange={(event) => setPaymentReference(event.target.value)}
                    placeholder="NIP session or bank transfer reference"
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>
              </>
            )}
          </div>
          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => setReleasing(null)}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                busy ||
                !releasing ||
                (paymentMethod === 'BANK_TRANSFER' &&
                  (!bankAccountId || !paymentReference.trim()))
              }
              onClick={() =>
                releasing &&
                action(releasing.id, 'pay', undefined, {
                  method: paymentMethod,
                  bankAccountId: paymentMethod === 'BANK_TRANSFER' ? bankAccountId : undefined,
                  paymentReference: paymentReference || undefined,
                })
              }
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Release & Post
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <InvoiceReviewDialog expense={reviewing} onClose={() => setReviewing(null)} />
    </div>
  );
}

function InvoiceReviewDialog({
  expense,
  onClose,
}: {
  expense: Expense | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(expense)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-3xl')}>
        {expense && (
          <>
            <CashModalHeader
              icon={<ReceiptText className="h-5 w-5" />}
              eyebrow="Requisition Audit"
              title={`Expense Invoice ${expense.expenseReference}`}
              subtitle={`${expense.payee} · Submitted ${new Date(expense.createdAt).toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}`}
              tone="indigo"
              onClose={onClose}
            />
            <div className="space-y-5 px-6 py-5">
              <div className="grid gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 sm:grid-cols-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Payee
                  </p>
                  <p className="mt-1 text-sm font-semibold text-white">{expense.payee}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Category
                  </p>
                  <p className="mt-1 text-sm text-slate-200">{expense.category}</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Total Amount
                  </p>
                  <p className="mt-1 text-lg font-black text-cyan-300 tabular-nums">
                    {formatTreasuryMoney(expense.amount, expense.currency)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                  Business Purpose
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  {expense.description}
                </p>
              </div>

              <div className="overflow-hidden rounded-xl border border-white/[0.08]">
                <div className="grid grid-cols-[1fr_70px_110px_120px] gap-2 border-b border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  <span>Item / Service</span>
                  <span>Qty</span>
                  <span className="text-right">Unit Price</span>
                  <span className="text-right">Total</span>
                </div>
                {(expense.lineItems || []).length > 0 ? (
                  expense.lineItems?.map((line, index) => (
                    <div
                      key={`${line.description}-${index}`}
                      className="grid grid-cols-[1fr_70px_110px_120px] gap-2 border-b border-white/[0.05] px-4 py-3 text-xs"
                    >
                      <span className="font-medium text-slate-200">
                        {line.description}
                        {line.unit ? (
                          <small className="ml-2 text-slate-500">({line.unit})</small>
                        ) : null}
                      </span>
                      <span className="text-slate-400 tabular-nums">{line.quantity}</span>
                      <span className="text-right text-slate-400 tabular-nums">
                        {formatTreasuryMoney(line.unitPrice, expense.currency)}
                      </span>
                      <span className="text-right font-semibold text-white tabular-nums">
                        {formatTreasuryMoney(line.total, expense.currency)}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="p-5 text-xs text-slate-500">
                    No itemized breakdown lines were recorded on this expense requisition.
                  </div>
                )}
                <div className="flex items-center justify-between bg-white/[0.03] px-4 py-3 text-xs font-bold text-white">
                  <span>Invoice Total</span>
                  <span className="text-sm text-cyan-300 tabular-nums">
                    {formatTreasuryMoney(expense.amount, expense.currency)}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white"
              >
                Close Invoice
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
