'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ElementType } from 'react';
import { AlertCircle, ArrowUpRight, CheckCircle2, Clock3, FileCheck2, FileText, RefreshCw, Search, ShieldCheck, WalletCards, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';

type ApprovalCenterProps = { audience: 'ACCOUNTING' | 'CASHIER' | 'MANAGEMENT' };
type Item = { kind: 'EVENT_INVOICE' | 'REFUND' | 'POS' | 'COMPLIMENTARY' | 'STOCK_TRANSFER' | 'PURCHASE_ORDER' | 'CORPORATE_CONTRACT' | 'ACCOUNT_DELETION' | 'PAYMENT_CORRECTION' | 'EXPENSE' | 'EMPLOYEE_REIMBURSEMENT' | 'EMPLOYEE_BENEFIT' | 'EMPLOYEE_PROFILE_CHANGE' | 'EMERGENCY_CHECKOUT' | 'SKIPPER_CHECKOUT' | 'REINSTATEMENT' | 'STAY_TIMING_CONCESSION' | 'GUEST_SERVICE_CONCESSION' | 'GUEST_ALERT_CHANGE' | 'GUEST_FOLIO_TRANSFER' | 'GUEST_CREDIT_APPLICATION' | 'FRONTDESK_SESSION_RECOVERY'; value: any };

const money = (value: unknown, currency = 'NGN') => new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0));
const label = (value: string) => value.replaceAll('_', ' ');
const fullName = (guest: any) => `${guest?.firstName || ''} ${guest?.lastName || ''}`.trim();
const dateTime = (value: unknown) => value ? new Date(String(value)).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

function eventName(invoice: any) {
  if (invoice.event?.name) return invoice.event.name;
  if (invoice.event?.guest) return fullName(invoice.event.guest) || 'Individual event';
  return invoice.event?.corporateAccount?.name || 'Event invoice';
}

function hasDiscountRequest(invoice: any) {
  return Number(invoice.requestedDiscount || 0) > 0 || (invoice.items || []).some((line: any) => Number(line.requestedDiscount || line.discountAmount || 0) > 0);
}

export function ApprovalControlCenter({ audience }: ApprovalCenterProps) {
  const [data, setData] = useState<any>({ priceApprovals: [], refunds: [], eventInvoices: [], stockTransfers: [], purchaseOrders: [], corporateContracts: [], accountDeletions: [], emergencyCheckouts: [], skipperCheckouts: [], reinstatementApprovals: [], stayTimingConcessions: [], guestServiceConcessions: [], guestAlertChanges: [], guestFolioTransfers: [], guestCreditApplications: [], frontdeskSessionRecoveries: [], staffComplimentaryApprovals: [], paymentCorrections: [], expenses: [], employeeReimbursements: [], employeeBenefits: [] });
  const [tab, setTab] = useState<'ALL' | Item['kind']>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelectedState] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [lineDiscounts, setLineDiscounts] = useState<Record<string, string>>({});
  const [lineReasons, setLineReasons] = useState<Record<string, string>>({});
  const [transferQuantities, setTransferQuantities] = useState<Record<string, string>>({});
  const [recoveryDecision, setRecoveryDecision] = useState<'CLOUD_DATE' | 'ORIGINAL_DATE'>('CLOUD_DATE');

  const openItem = (item: Item) => {
    setSelectedState(item);
    setReason('');
    setRecoveryDecision('CLOUD_DATE');
    if (item.kind === 'EVENT_INVOICE') {
      setLineDiscounts(Object.fromEntries((item.value.items || []).map((line: any) => [line.id, String(line.requestedDiscount ?? line.discountAmount ?? 0)])));
      setLineReasons(Object.fromEntries((item.value.items || []).map((line: any) => [line.id, line.discountReason || ''])));
    }
    if (item.kind === 'STOCK_TRANSFER') {
      setTransferQuantities(Object.fromEntries((item.value.items || []).map((line: any) => [line.id, String(line.quantity ?? '')])));
    }
  };
  const setSelected = (item: Item | null) => item ? openItem(item) : setSelectedState(null);

  const load = async () => {
    setLoading(true);
    try {
      const [approvalResponse, expenseResponse, reimbursementResponse, benefitsResponse, profileChangesResponse] = await Promise.all([
        fetch('/api/v1/approval-center', { cache: 'no-store' }),
        fetch('/api/v1/financial-control/expenses', { cache: 'no-store' }),
        fetch('/api/hr/expense-reimbursements', { cache: 'no-store' }),
        fetch('/api/hr/benefits', { cache: 'no-store' }),
        audience === 'MANAGEMENT' ? fetch('/api/hr/profile-change-requests', { cache: 'no-store' }) : Promise.resolve(null),
      ]);
      const body = await approvalResponse.json();
      const expenseBody = await expenseResponse.json();
      const reimbursementBody = await reimbursementResponse.json();
      const benefitsBody = await benefitsResponse.json();
      const profileChangesBody = profileChangesResponse ? await profileChangesResponse.json() : { requests: [] };
      if (!approvalResponse.ok) throw new Error(body.error || 'Unable to load approval center');
      if (!expenseResponse.ok) throw new Error(expenseBody.error || 'Unable to load expense approvals');
      if (!reimbursementResponse.ok) throw new Error(reimbursementBody.error || 'Unable to load employee reimbursements');
      if (!benefitsResponse.ok) throw new Error(benefitsBody.error || 'Unable to load employee benefits');
      if (profileChangesResponse && !profileChangesResponse.ok) throw new Error(profileChangesBody.error || 'Unable to load employee profile changes');
      const expenseStage = audience === 'CASHIER' ? 'GENERAL_CASHIER' : audience === 'MANAGEMENT' ? 'GENERAL_MANAGER' : 'ACCOUNTANT';
      const employeeBenefits = audience === 'MANAGEMENT' ? [...(benefitsBody.loans || []).filter((item: any) => item.status === 'MANAGER_REVIEW').map((value: any) => ({ ...value, benefitType: 'LOAN', details: { name: `Employee loan · ${value.staffName}`, price: value.principalAmount } })), ...(benefitsBody.advances || []).filter((item: any) => item.status === 'MANAGER_REVIEW').map((value: any) => ({ ...value, benefitType: 'ADVANCE', details: { name: `Salary advance · ${value.staffName}`, price: value.amount } }))] : [];
      const employeeProfileChanges = audience === 'MANAGEMENT' ? (profileChangesBody.requests || []).filter((request: any) => ['PENDING', 'CLARIFICATION'].includes(request.status)).map((value: any) => ({ ...value, details: { name: `Staff profile change · ${value.staff?.firstName || ''} ${value.staff?.lastName || ''}`.trim(), price: 0 } })) : [];
      setData({ ...(body.data || {}), expenses: expenseBody.readOnly ? [] : (expenseBody.data || []).filter((expense: any) => expense.currentApprovalStage === expenseStage), employeeReimbursements: audience === 'MANAGEMENT' ? (reimbursementBody.claims || []).filter((claim: any) => claim.status === 'GENERAL_MANAGER_REVIEW') : [], employeeBenefits, employeeProfileChanges });
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to load approval center'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const items = useMemo<Item[]>(() => [
    ...data.eventInvoices.map((value: any) => ({ kind: 'EVENT_INVOICE' as const, value })),
    ...data.refunds.map((value: any) => ({ kind: 'REFUND' as const, value })),
    ...data.priceApprovals.map((value: any) => ({ kind: 'POS' as const, value })),
    ...(data.staffComplimentaryApprovals || []).map((value: any) => ({
      kind: 'COMPLIMENTARY' as const,
      value: {
        ...value,
        // Reuse the register's common display contract while keeping the
        // complete complimentary record available to the review dialog.
        details: { name: `Staff complimentary · ${fullName(value.staff) || 'POS staff'}`, price: value.complAmount },
        description: `${value.posOrder?.orderNumber || 'POS order'} · ${value.reason || 'No reason provided'}`,
      },
    })),
    ...(data.stockTransfers || []).map((value: any) => ({ kind: 'STOCK_TRANSFER' as const, value })),
    ...(data.purchaseOrders || []).map((value: any) => ({ kind: 'PURCHASE_ORDER' as const, value })),
    ...(data.corporateContracts || []).map((value: any) => ({ kind: 'CORPORATE_CONTRACT' as const, value })),
    ...(data.accountDeletions || []).map((value: any) => ({ kind: 'ACCOUNT_DELETION' as const, value })),
    ...(data.paymentCorrections || []).map((value: any) => ({ kind: 'PAYMENT_CORRECTION' as const, value })),
    ...(data.expenses || []).map((value: any) => ({ kind: 'EXPENSE' as const, value })),
    ...(data.employeeReimbursements || []).map((value: any) => ({ kind: 'EMPLOYEE_REIMBURSEMENT' as const, value })),
    ...(data.employeeBenefits || []).map((value: any) => ({ kind: 'EMPLOYEE_BENEFIT' as const, value })),
    ...(data.employeeProfileChanges || []).map((value: any) => ({ kind: 'EMPLOYEE_PROFILE_CHANGE' as const, value })),
    ...(data.emergencyCheckouts || []).map((value: any) => ({ kind: 'EMERGENCY_CHECKOUT' as const, value })),
    ...(data.skipperCheckouts || []).map((value: any) => ({ kind: 'SKIPPER_CHECKOUT' as const, value })),
    ...(data.reinstatementApprovals || []).map((value: any) => ({ kind: 'REINSTATEMENT' as const, value })),
    ...(data.stayTimingConcessions || []).map((value: any) => ({ kind: 'STAY_TIMING_CONCESSION' as const, value })),
    ...(data.guestServiceConcessions || []).map((value: any) => ({ kind: 'GUEST_SERVICE_CONCESSION' as const, value })),
    ...(data.guestAlertChanges || []).map((value: any) => ({ kind: 'GUEST_ALERT_CHANGE' as const, value })),
    ...(data.guestFolioTransfers || []).map((value: any) => ({ kind: 'GUEST_FOLIO_TRANSFER' as const, value })),
    ...(data.guestCreditApplications || []).map((value: any) => ({ kind: 'GUEST_CREDIT_APPLICATION' as const, value })),
    ...(data.frontdeskSessionRecoveries || []).map((value: any) => ({ kind: 'FRONTDESK_SESSION_RECOVERY' as const, value })),
  ].filter((item) => {
    const rejected = [item.value.status, item.value.workflowStatus, item.value.approvalStatus, item.value.approval?.status]
      .filter(Boolean)
      .some((status) => String(status).toUpperCase() === 'REJECTED');
    if (rejected) return false;
    if (tab !== 'ALL' && item.kind !== tab) return false;
    const query = search.trim().toLowerCase();
    return !query || JSON.stringify(item.value).toLowerCase().includes(query);
  }), [data, search, tab]);

  const pending = items.filter((item) => item.kind === 'COMPLIMENTARY' ? item.value.status === 'PENDING_NIGHT_AUDIT' : item.kind === 'REINSTATEMENT' || item.kind === 'STAY_TIMING_CONCESSION' || item.kind === 'GUEST_SERVICE_CONCESSION' || item.kind === 'GUEST_ALERT_CHANGE' ? item.value.status === 'PENDING' : item.kind === 'SKIPPER_CHECKOUT' ? ['PENDING', 'APPROVED'].includes(item.value.status) : item.kind === 'GUEST_FOLIO_TRANSFER' || item.kind === 'GUEST_CREDIT_APPLICATION' ? item.value.status === 'PENDING' || ['NOT_APPLIED', 'APPLYING', 'FAILED'].includes(item.value.executionStatus) : item.kind === 'PAYMENT_CORRECTION' ? item.value.status === 'REQUESTED' : item.kind === 'CORPORATE_CONTRACT' || item.kind === 'ACCOUNT_DELETION' ? item.value.status === 'PENDING' : item.kind === 'EXPENSE' ? Boolean(item.value.currentApprovalStage) : item.kind === 'EMPLOYEE_REIMBURSEMENT' ? item.value.status === 'GENERAL_MANAGER_REVIEW' : item.kind === 'EMPLOYEE_BENEFIT' ? item.value.status === 'MANAGER_REVIEW' : item.kind === 'EMPLOYEE_PROFILE_CHANGE' ? ['PENDING', 'CLARIFICATION'].includes(item.value.status) : item.value.status === 'PENDING' || ['SUBMITTED', 'IN_REVIEW', 'APPROVED'].includes(item.value.workflowStatus) || ['PENDING_APPROVAL', 'ISSUED'].includes(item.value.status));
  const workflowOwner = (item: Item) => {
    if (item.kind === 'EVENT_INVOICE') return ['SUBMITTED', 'IN_REVIEW'].includes(item.value.workflowStatus) ? 'ACCOUNTING' : item.value.workflowStatus === 'APPROVED' ? 'GENERAL CASHIER' : 'WORKFLOW COMPLETE';
    if (item.kind === 'REFUND') return item.value.approvalStage === 'GENERAL_CASHIER_REVIEW' ? 'GENERAL CASHIER' : item.value.approvalStage === 'ACCOUNTANT_REVIEW' ? 'ACCOUNTING' : 'MANAGEMENT';
    if (item.kind === 'PURCHASE_ORDER') return item.value.approvalStage === 'GENERAL_MANAGER' ? 'MANAGEMENT' : 'ACCOUNTING';
    if (item.kind === 'CORPORATE_CONTRACT' || item.kind === 'ACCOUNT_DELETION') return 'MANAGEMENT';
    if (item.kind === 'EMERGENCY_CHECKOUT') return item.value.approvalStage === 'REOPEN_AUTHORIZATION' ? 'ACCOUNTING' : 'MANAGEMENT';
    if (item.kind === 'GUEST_FOLIO_TRANSFER') return 'ANY AUTHORIZED REVIEWER';
    if (item.kind === 'GUEST_CREDIT_APPLICATION') return 'ANY AUTHORIZED REVIEWER';
    if (item.kind === 'FRONTDESK_SESSION_RECOVERY') return 'MANAGEMENT';
    if (item.kind === 'POS') return item.value.approvalStage === 'GENERAL_CASHIER_REVIEW' ? 'GENERAL CASHIER' : 'ACCOUNTING';
    if (item.kind === 'COMPLIMENTARY') return 'MANAGEMENT / NIGHT AUDIT';
    if (item.kind === 'STOCK_TRANSFER') return 'MANAGEMENT / ACCOUNTING';
    if (item.kind === 'EXPENSE') return item.value.currentApprovalStage || 'WORKFLOW';
    if (item.kind === 'EMPLOYEE_REIMBURSEMENT' || item.kind === 'EMPLOYEE_BENEFIT' || item.kind === 'EMPLOYEE_PROFILE_CHANGE') return 'MANAGEMENT';
    if (item.kind === 'PAYMENT_CORRECTION' || item.kind === 'REINSTATEMENT' || item.kind === 'STAY_TIMING_CONCESSION' || item.kind === 'GUEST_SERVICE_CONCESSION' || item.kind === 'GUEST_ALERT_CHANGE' || item.kind === 'SKIPPER_CHECKOUT') return 'MANAGEMENT / NIGHT AUDIT';
    return 'WORKFLOW';
  };
  const canAct = (item: Item) => {
    if (item.kind === 'COMPLIMENTARY') return item.value.status === 'PENDING_NIGHT_AUDIT' && ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience);
    if (item.kind === 'EVENT_INVOICE') return audience === 'ACCOUNTING' ? ['SUBMITTED', 'IN_REVIEW'].includes(item.value.workflowStatus) : audience === 'CASHIER' && item.value.workflowStatus === 'APPROVED';
    if (item.kind === 'REFUND') {
      const stageAudience = item.value.approvalStage === 'GENERAL_CASHIER_REVIEW' ? 'CASHIER' : item.value.approvalStage === 'ACCOUNTANT_REVIEW' ? 'ACCOUNTING' : 'MANAGEMENT';
      return audience === stageAudience && item.value.status === 'PENDING_APPROVAL' && item.value.approval?.status === 'PENDING';
    }
    if (item.kind === 'STOCK_TRANSFER') return ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience); // Server route remains the final permission check.
    if (item.kind === 'PURCHASE_ORDER') return audience === 'ACCOUNTING' ? (item.value.approvalStage === 'ACCOUNTANT' || item.value.approvalStage == null) : audience === 'MANAGEMENT' && item.value.approvalStage === 'GENERAL_MANAGER';
    if (item.kind === 'CORPORATE_CONTRACT') return audience === 'MANAGEMENT' && item.value.approvalStage === 'MANAGEMENT_REVIEW';
    if (item.kind === 'ACCOUNT_DELETION') return audience === 'MANAGEMENT' && (item.value.status === 'PENDING' || item.value.details?.deletionStatus === 'AWAITING_DATA_REVIEW');
    if (item.kind === 'PAYMENT_CORRECTION') return ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience) && item.value.status === 'REQUESTED';
    if (item.kind === 'EXPENSE') return true;
    if (item.kind === 'EMPLOYEE_REIMBURSEMENT') return audience === 'MANAGEMENT' && item.value.status === 'GENERAL_MANAGER_REVIEW';
    if (item.kind === 'EMPLOYEE_BENEFIT') return audience === 'MANAGEMENT' && item.value.status === 'MANAGER_REVIEW';
    if (item.kind === 'EMPLOYEE_PROFILE_CHANGE') return audience === 'MANAGEMENT' && ['PENDING', 'CLARIFICATION'].includes(item.value.status);
    if (item.kind === 'EMERGENCY_CHECKOUT') {
      const stage = item.value.approvalStage || item.value.details?.stage;
      return item.value.status === 'PENDING' && ((audience === 'MANAGEMENT' && stage !== 'REOPEN_AUTHORIZATION') || (audience === 'ACCOUNTING' && stage === 'REOPEN_AUTHORIZATION'));
    }
    if (item.kind === 'SKIPPER_CHECKOUT') return ['PENDING', 'APPROVED'].includes(item.value.status) && ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience);
    if (item.kind === 'REINSTATEMENT' || item.kind === 'STAY_TIMING_CONCESSION' || item.kind === 'GUEST_SERVICE_CONCESSION' || item.kind === 'GUEST_ALERT_CHANGE') return item.value.status === 'PENDING' && ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience);
    if (item.kind === 'GUEST_FOLIO_TRANSFER') return item.value.status === 'PENDING' && ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience);
    if (item.kind === 'GUEST_CREDIT_APPLICATION') return item.value.status === 'PENDING' && ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience);
    if (item.kind === 'FRONTDESK_SESSION_RECOVERY') return item.value.status === 'PENDING' && ['ACCOUNTING', 'CASHIER', 'MANAGEMENT'].includes(audience);
    const stage = item.value.details?.stage;
    return audience === 'CASHIER' ? stage === 'GENERAL_CASHIER_REVIEW' : stage === 'ACCOUNTANT_REVIEW';
  };
  const act = async (action: 'approve' | 'reject' | 'issue' | 'fulfill') => {
    if (!selected) return;
    if (action === 'reject' && selected.kind === 'EMPLOYEE_PROFILE_CHANGE' && reason.trim().length < 5) {
      toast.error('A rejection reason of at least 5 characters is required');
      return;
    }
    if (action === 'reject' && selected.kind === 'COMPLIMENTARY' && reason.trim().length < 5) {
      toast.error('A rejection reason of at least 5 characters is required');
      return;
    }
    setBusy(true);
    try {
      let url = ''; let body: Record<string, unknown> = {};
      if (selected.kind === 'EVENT_INVOICE') {
        url = `/api/v1/approval-center/event-invoices/${selected.value.id}`;
        body = { action, discountReason: reason, lineDiscounts: Object.fromEntries(Object.entries(lineDiscounts).map(([id, value]) => [id, Number(value || 0)])), lineReasons };
      } else if (selected.kind === 'POS') {
        const stage = selected.value.details?.stage;
        url = stage === 'GENERAL_CASHIER_REVIEW' ? `/api/v1/pos/price-approvals/${selected.value.id}/cashier` : `/api/v1/pos/price-approvals/${selected.value.id}/accountant`;
        body = { notes: reason };
      } else if (selected.kind === 'COMPLIMENTARY') {
        url = '/api/v1/financial-control/complimentary';
        body = { id: selected.value.id, propertyId: selected.value.propertyId, status: action === 'approve' ? 'VERIFIED' : 'REVERSED', rejectionReason: action === 'reject' ? reason : undefined };
      } else if (selected.kind === 'STOCK_TRANSFER') {
        if (action === 'approve') {
          url = selected.value.status === 'ISSUED' 
            ? `/api/v1/inventory/transfers/${selected.value.id}/receive`
            : `/api/v1/inventory/transfers/${selected.value.id}/approve`;
        } else {
          url = `/api/v1/inventory/transfers/${selected.value.id}/reject`;
        }
        body = action === 'reject' ? { reason } : {};
      } else if (selected.kind === 'PURCHASE_ORDER') {
        url = `/api/v1/inventory/purchase-orders/${selected.value.id}/${action}`;
        body = action === 'reject' ? { reason } : {};
      } else if (selected.kind === 'EXPENSE') {
        url = `/api/v1/financial-control/expenses/${selected.value.id}/action`;
        body = action === 'reject' ? { action, reason } : { action };
      } else if (selected.kind === 'EMPLOYEE_REIMBURSEMENT') {
        url = '/api/hr/expense-reimbursements';
        body = { id: selected.value.id, action, ...(action === 'reject' ? { reason } : {}) };
      } else if (selected.kind === 'EMPLOYEE_BENEFIT') {
        const type = selected.value.benefitType === 'LOAN' ? 'LOAN' : 'ADVANCE';
        url = '/api/hr/benefits';
        body = { id: selected.value.id, action: `${action === 'approve' ? 'APPROVE' : 'REJECT'}_${type}`, ...(action === 'reject' ? { reason } : {}) };
      } else if (selected.kind === 'EMPLOYEE_PROFILE_CHANGE') {
        url = '/api/hr/profile-change-requests';
        body = { id: selected.value.id, status: action === 'approve' ? 'APPROVED' : 'REJECTED', reviewerNotes: reason };
      } else if (selected.kind === 'CORPORATE_CONTRACT') {
        url = `/api/manager/approvals/${selected.value.id}/${action === 'approve' ? 'approve' : 'reject'}`;
        body = action === 'reject' ? { comment: reason } : { comment: reason };
      } else if (selected.kind === 'ACCOUNT_DELETION') {
        if (action === 'fulfill') {
          url = `/api/manager/approvals/${selected.value.approval.id}/fulfill-account-deletion`;
          body = {};
        } else {
          url = `/api/manager/approvals/${selected.value.approval.id}/${action === 'approve' ? 'approve' : 'reject'}`;
          body = { comment: reason };
        }
      } else if (selected.kind === 'PAYMENT_CORRECTION') {
        url = `/api/v1/frontdesk/payments/${selected.value.id}/correction`;
        body = action === 'reject' ? { decision: 'REJECT', reason } : { decision: 'APPROVE' };
      } else if (selected.kind === 'EMERGENCY_CHECKOUT') {
        url = `/api/manager/approvals/${selected.value.approval.id}/${action === 'approve' ? 'approve' : 'reject'}`;
        body = action === 'reject' ? { comment: reason } : { comment: reason };
      } else if (selected.kind === 'SKIPPER_CHECKOUT') {
        // An approved request may be retried without creating a second
        // approval decision; only the financial execution is retried.
        if (action === 'approve' && selected.value.status === 'APPROVED') {
          url = '';
          } else {
            url = `/api/manager/approvals/${selected.value.id}/${action === 'approve' ? 'approve' : 'reject'}`;
            body = { comment: reason };
          }
      } else if (selected.kind === 'REINSTATEMENT') {
        url = `/api/manager/approvals/${selected.value.id}/${action === 'approve' ? 'approve' : 'reject'}`;
        body = { comment: reason };
      } else if (selected.kind === 'STAY_TIMING_CONCESSION') {
        url = `/api/v1/approval-center/stay-timing/${selected.value.id}`;
        body = { decision: action === 'approve' ? 'APPROVE' : 'REJECT', reviewNotes: reason };
      } else if (selected.kind === 'GUEST_SERVICE_CONCESSION') {
        url = `/api/v1/approval-center/guest-service/${selected.value.id}`;
        body = { decision: action === 'approve' ? 'APPROVE' : 'REJECT', reviewNotes: reason };
      } else if (selected.kind === 'GUEST_ALERT_CHANGE') {
        url = `/api/v1/approval-center/guest-alert/${selected.value.id}`;
        body = { decision: action === 'approve' ? 'APPROVE' : 'REJECT', reviewNotes: reason };
      } else if (selected.kind === 'GUEST_FOLIO_TRANSFER') {
        url = `/api/manager/approvals/${selected.value.id}/${action === 'approve' ? 'approve' : 'reject'}`;
        body = { comment: reason };
      } else if (selected.kind === 'GUEST_CREDIT_APPLICATION') {
        url = `/api/manager/approvals/${selected.value.id}/${action === 'approve' ? 'approve' : 'reject'}`;
        body = { comment: reason };
      } else if (selected.kind === 'FRONTDESK_SESSION_RECOVERY') {
        url = `/api/manager/approvals/${selected.value.id}/${action === 'approve' ? 'approve' : 'reject'}`;
        body = { comment: reason, decision: recoveryDecision };
      } else {
        url = `/api/manager/approvals/${selected.value.approval.id}/${action === 'approve' ? 'approve' : 'reject'}`;
        body = action === 'reject' ? { comment: reason } : { refundMethod: selected.value.requestedMethod || 'ORIGINAL_PAYMENT' };
      }
      if (url) {
        const response = await fetch(url, { method: selected.kind === 'STAY_TIMING_CONCESSION' || selected.kind === 'GUEST_SERVICE_CONCESSION' || selected.kind === 'GUEST_ALERT_CHANGE' || selected.kind === 'COMPLIMENTARY' || selected.kind === 'EMPLOYEE_REIMBURSEMENT' || selected.kind === 'EMPLOYEE_BENEFIT' || selected.kind === 'EMPLOYEE_PROFILE_CHANGE' ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Approval action failed');
      }
      if (selected.kind === 'SKIPPER_CHECKOUT' && action === 'approve') {
        const reservationId = selected.value.details?.reservationId;
        const executeResponse = await fetch(`/api/v1/reservations/${reservationId}/skipper`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approvalId: selected.value.id, reason: selected.value.reason }),
        });
        const executeResult = await executeResponse.json();
        if (!executeResponse.ok) throw new Error(executeResult.error || 'Approval recorded, but City Ledger execution failed. Refresh and retry execution.');
      }
      toast.success(action === 'issue' ? 'Invoice issued' : action === 'reject' ? 'Request rejected' : selected.kind === 'SKIPPER_CHECKOUT' ? 'City Ledger checkout completed' : 'Approval recorded');
      setSelected(null); setReason(''); await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Approval action failed'); }
    finally { setBusy(false); }
  };

  const saveTransferAdjustment = async () => {
    if (!selected || selected.kind !== 'STOCK_TRANSFER') return;
    const originalItems = selected.value.items || [];
    const items = originalItems
      .map((item: any) => ({ id: item.id, quantity: Number(transferQuantities[item.id]) }))
      .filter((item: any, index: number) => Number.isFinite(item.quantity) && item.quantity > 0 && item.quantity < Number(originalItems[index].quantity));
    if (!items.length) {
      toast.error('Enter a lower quantity for at least one item before saving.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/v1/inventory/transfers/${selected.value.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save the adjustment');
      const updatedItems = originalItems.map((item: any) => {
        const revised = items.find((candidate: any) => candidate.id === item.id);
        if (!revised) return item;
        const ratio = revised.quantity / Number(item.quantity);
        return { ...item, quantity: revised.quantity, baseQuantity: Number(item.baseQuantity || 0) * ratio };
      });
      const updatedTransfer = { ...selected.value, items: updatedItems };
      setSelectedState({ kind: 'STOCK_TRANSFER', value: updatedTransfer });
      setTransferQuantities(Object.fromEntries(updatedItems.map((item: any) => [item.id, String(item.quantity)])));
      setData((current: any) => ({ ...current, stockTransfers: (current.stockTransfers || []).map((transfer: any) => transfer.id === updatedTransfer.id ? updatedTransfer : transfer) }));
      toast.success('Request quantities adjusted');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to save the adjustment'); }
    finally { setBusy(false); }
  };

  return <main className="min-h-full bg-[#f6f7f9] px-4 py-6 text-slate-900 sm:px-6 lg:px-8 lg:py-8"><div className="mx-auto max-w-[1480px] space-y-6">
    <header className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8"><div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-end"><div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.22em] text-sky-700"><ShieldCheck className="h-4 w-4" />Controlled approvals</p><h1 className="mt-3 text-3xl font-semibold tracking-[-.04em] text-slate-900 sm:text-4xl">Approval Control Center</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">One decision queue for event invoices, refunds, and F&amp;B pricing. Open each request in its dedicated review model and record an auditable decision.</p></div><Button variant="outline" onClick={() => void load()} disabled={loading} className="border-slate-200 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900"><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh queue</Button></div><div className="relative mt-7 grid gap-3 sm:grid-cols-3"><Metric label="Awaiting my action" value={String(items.filter(canAct).length)} icon={Clock3} /><Metric label="Open requests" value={String(pending.length)} icon={FileCheck2} /><Metric label="Control scope" value={audience === 'ACCOUNTING' ? 'Finance review' : audience === 'MANAGEMENT' ? 'Management review' : 'Cashier review'} icon={WalletCards} /></div></header>
    <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm"><div className="flex flex-col gap-3 border-b border-slate-100 p-5 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="font-semibold text-slate-900">Approval register</h2><p className="mt-1 text-xs text-slate-500">{items.length} request{items.length === 1 ? '' : 's'} in this view · awaiting my action: {items.filter(canAct).length}</p></div><div className="flex flex-col gap-2 sm:flex-row"><div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search approvals…" className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 sm:w-72" /></div><div className="flex flex-wrap rounded-lg border border-slate-200 bg-slate-50/70 p-1">{([['ALL', 'All'], ['EVENT_INVOICE', 'Events'], ['REFUND', 'Refunds'], ['PAYMENT_CORRECTION', 'Payment corrections'], ['EMERGENCY_CHECKOUT', 'Emergency checkout'], ['POS', 'F&B pricing'], ['STOCK_TRANSFER', 'Stock'], ['CORPORATE_CONTRACT', 'Corporate API'], ['ACCOUNT_DELETION', 'Account deletion'], ['EXPENSE', 'Expenses'], ['EMPLOYEE_REIMBURSEMENT', 'Staff claims'], ['FRONTDESK_SESSION_RECOVERY', 'Offline shifts']] as const).map(([value, text]) => <button key={value} onClick={() => setTab(value)} className={`rounded-md px-3 py-2 text-xs font-semibold ${tab === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}>{text}</button>)}</div></div></div>{loading ? <div className="p-16 text-center"><RefreshCw className="mx-auto h-6 w-6 animate-spin text-sky-700" /></div> : !items.length ? <div className="p-16 text-center"><CheckCircle2 className="mx-auto h-9 w-9 text-emerald-700" /><p className="mt-3 font-medium text-slate-900">Approval queue is clear</p><p className="mt-1 text-sm text-slate-500">No requests match the current control scope.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm"><thead className="bg-slate-50/80 text-[10px] uppercase tracking-[.14em] text-slate-500"><tr><th className="px-5 py-3 text-left">Request</th><th className="px-5 py-3 text-left">Amount</th><th className="px-5 py-3 text-left">Workflow</th><th className="px-5 py-3 text-left">Created</th><th className="px-5 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{items.map((item) => { const value = item.value; const title = item.kind === 'FRONTDESK_SESSION_RECOVERY' ? `Offline shift · ${value.details?.shiftReference || value.details?.sessionId?.slice(0, 8) || 'Front Desk'}` : item.kind === 'EMERGENCY_CHECKOUT' ? `Emergency checkout · ${value.details?.reservationId?.slice(0, 8) || 'Reservation'}` : item.kind === 'PAYMENT_CORRECTION' ? `Payment method · ${value.originalPayment?.reference || value.originalPaymentId.slice(0, 8)}` : item.kind === 'ACCOUNT_DELETION' ? `Account deletion · ${value.details?.fullName || value.snapshot?.fullName || 'Staff member'}` : item.kind === 'CORPORATE_CONTRACT' ? `Property default · ${value.details?.reference || 'Corporate API contract'}` : item.kind === 'EVENT_INVOICE' ? eventName(value) : item.kind === 'REFUND' ? `${label(value.category)} · ${value.reservation?.confirmationNumber || 'Reservation'}` : item.kind === 'STOCK_TRANSFER' ? `Transfer: ${value.fromWarehouse?.name} to ${value.toWarehouse?.name}` : item.kind === 'EXPENSE' ? value.payee : item.kind === 'EMPLOYEE_REIMBURSEMENT' ? `${value.staffName} · ${value.claimNumber}` : item.kind === 'PURCHASE_ORDER' ? `Purchase Order ${value.poNumber}` : value.details?.productName || value.details?.name || 'F&B price request'; const status = item.kind === 'EMERGENCY_CHECKOUT' ? 'MANAGEMENT REVIEW' : item.kind === 'PAYMENT_CORRECTION' ? `${value.originalMethod} → ${value.correctedMethod}` : item.kind === 'CORPORATE_CONTRACT' || item.kind === 'ACCOUNT_DELETION' ? value.approvalStage : item.kind === 'EVENT_INVOICE' ? value.workflowStatus : item.kind === 'REFUND' || item.kind === 'STOCK_TRANSFER' || item.kind === 'PURCHASE_ORDER' ? value.status : item.kind === 'EXPENSE' ? `Expense · ${value.currentApprovalStage}` : item.kind === 'EMPLOYEE_REIMBURSEMENT' ? value.status : item.kind === 'FRONTDESK_SESSION_RECOVERY' ? (value.status === 'APPROVED' ? (value.executionStatus === 'APPLYING' ? 'APPLYING TO TERMINAL' : 'APPROVED · WAITING FOR TERMINAL SYNC') : `${value.status} · ${value.details?.stage || 'MANAGEMENT REVIEW'}`) : `${value.status} · ${value.details?.stage || 'WORKFLOW'}`; const amount = item.kind === 'EMERGENCY_CHECKOUT' || item.kind === 'ACCOUNT_DELETION' || item.kind === 'CORPORATE_CONTRACT' ? 'No automatic reversal' : item.kind === 'PAYMENT_CORRECTION' ? money(value.amount, value.currency) : item.kind === 'EVENT_INVOICE' ? money(value.totalAmount, value.currency) : item.kind === 'REFUND' ? money(value.approvedAmount || value.requestedAmount, value.currency) : item.kind === 'STOCK_TRANSFER' ? money((value.items || []).reduce((sum: number, line: any) => sum + Number(line.quantity) * Number(line.stockItem?.costPrice || 0), 0), 'NGN') : item.kind === 'EXPENSE' || item.kind === 'EMPLOYEE_REIMBURSEMENT' ? money(value.amount, value.currency) : item.kind === 'PURCHASE_ORDER' ? money(value.totalAmount, value.currency || 'NGN') : money(value.details?.newPrice ?? value.details?.price); const owner = workflowOwner(item); const actionable = canAct(item); return <tr key={`${item.kind}-${value.id}`} className="transition hover:bg-slate-50/80"><td className="px-5 py-4"><p className="font-medium text-slate-800">{title}</p><p className="mt-1 text-xs text-slate-500">{item.kind === 'EMERGENCY_CHECKOUT' ? 'Night Audit rejected checkout · Finance correction remains separate' : item.kind === 'PAYMENT_CORRECTION' ? `${value.originalPayment?.reservation?.primaryGuest ? fullName(value.originalPayment.reservation.primaryGuest) : 'Guest'} · ${value.reason}` : item.kind === 'ACCOUNT_DELETION' ? 'Manager review · no data deleted' : item.kind === 'CORPORATE_CONTRACT' ? 'Property default Corporate API contract' : item.kind === 'EMPLOYEE_REIMBURSEMENT' ? `${value.claimNumber} · ${value.category}` : item.kind === 'EXPENSE' ? `${value.expenseReference} · ${value.category}` : item.kind === 'EVENT_INVOICE' ? 'Event invoice' : label(item.kind)}</p></td><td className="px-5 py-4 font-semibold text-slate-900">{amount}</td><td className="px-5 py-4"><Badge variant="outline" className="border-slate-200 bg-slate-50/70 text-slate-700">{item.kind === 'REFUND' ? label(value.approvalStage || status) : label(status)}</Badge><p className={`mt-1 max-w-[260px] truncate text-xs ${actionable ? 'text-emerald-700' : 'text-slate-500'}`}>{actionable ? 'Awaiting your action' : `Waiting for ${owner}`}</p><p className="mt-1 max-w-[260px] truncate text-xs text-slate-500">{value.description || value.reason || ''}</p></td><td className="px-5 py-4 text-xs text-slate-500">{dateTime(value.createdAt)}</td><td className="px-5 py-4 text-right"><Button size="sm" variant="outline" onClick={() => setSelected(item)} className="gap-1.5 border-slate-200 bg-white text-slate-700 hover:bg-slate-100">Open review <ArrowUpRight className="h-3.5 w-3.5" /></Button></td></tr>; })}</tbody></table></div>}</section>
    {selected && <ApprovalReviewDialog selected={selected} audience={audience} busy={busy} reason={reason} setReason={setReason} lineDiscounts={lineDiscounts} setLineDiscounts={setLineDiscounts} lineReasons={lineReasons} setLineReasons={setLineReasons} transferQuantities={transferQuantities} setTransferQuantities={setTransferQuantities} saveTransferAdjustment={saveTransferAdjustment} recoveryDecision={recoveryDecision} setRecoveryDecision={setRecoveryDecision} canAct={canAct(selected)} onAction={act} onClose={() => setSelected(null)} />}
  </div></main>;
}

function PurchaseOrderReview({ value }: { value: any }) {
  const details = value.details || {};
  const items = value.items || details.items || [];
  const supplier = value.supplier || details.supplier || {};
  return <div className="space-y-5">
    <section className="grid gap-4 rounded-xl border border-sky-200/80 bg-sky-50 p-5 sm:grid-cols-2 lg:grid-cols-4">
      <Detail label="Purchase order" value={value.poNumber || details.reference || '—'} />
      <Detail label="Supplier" value={supplier.name || '—'} />
      <Detail label="Property" value={value.property?.name || '—'} />
      <Detail label="Approval stage" value={label(value.approvalStage || details.approvalStage || 'ACCOUNTANT')} />
      <Detail label="Expected date" value={dateTime(value.expectedDate)} />
      <Detail label="Created" value={dateTime(value.createdAt)} />
      <Detail label="Currency" value={value.currency || 'NGN'} />
      <Detail label="Total" value={money(value.totalAmount ?? value.amount, value.currency)} />
    </section>
    {value.notes && <p className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-700">Note: {value.notes}</p>}
    <section className="overflow-hidden rounded-xl border border-slate-200">
      <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-4"><h3 className="font-semibold text-slate-900">Invoice line items</h3><p className="mt-1 text-xs text-slate-600">Review every requested item, quantity, unit price, and line total.</p></div>
      <div className="divide-y divide-slate-200">{items.map((item: any) => <div key={item.id} className="grid gap-3 px-5 py-4 text-sm sm:grid-cols-[minmax(0,1fr)_90px_130px_140px] sm:items-center"><div><p className="font-medium text-slate-900">{item.stockItem?.name || item.description || 'Stock item'}</p><p className="mt-1 text-xs text-slate-500">{item.stockItem?.baseUnit ? `Base unit: ${label(String(item.stockItem.baseUnit))}` : `Stock item ID: ${item.stockItemId}`}</p></div><span className="text-slate-700">{Number(item.quantity)} {label(String(item.unitOfMeasure || 'UNIT'))}</span><span className="text-slate-700">{money(item.unitPrice, value.currency)}</span><span className="font-semibold text-slate-900 sm:text-right">{money(item.totalPrice, value.currency)}</span></div>)}</div>
      <div className="flex justify-between border-t border-slate-200 bg-slate-50 px-5 py-4 font-bold text-slate-900"><span>Invoice total</span><span>{money(value.totalAmount ?? value.amount, value.currency)}</span></div>
    </section>
  </div>;
}

function RefundReview({ value }: { value: any }) {
  const reservation = value.reservation || {};
  const guest = reservation.primaryGuest || {};
  const room = reservation.reservationRooms?.[0]?.room;
  const snapshot = reservation.ratePlanSnapshot || {};
  const originalTotal = snapshot.total ?? snapshot.totalAmount ?? snapshot.grandTotal;
  const stage = value.approvalStage || 'GENERAL_CASHIER_REVIEW';
  return <div className="space-y-5">
    <section className="rounded-xl border border-violet-200/80 bg-violet-50 p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">Reservation refund</p><h3 className="mt-2 text-2xl font-semibold text-slate-900">{reservation.confirmationNumber || 'Reservation refund'}</h3><p className="mt-1 text-sm text-slate-700">{fullName(guest) || 'Guest not available'} · {reservation.property?.name || 'Property not available'}</p></div><Badge variant="outline" className="w-fit border-violet-200 bg-violet-50 text-violet-800">{label(stage)}</Badge></div>
      <p className="mt-4 border-t border-slate-200 pt-4 text-sm text-slate-700">{value.reason || 'No cancellation/refund reason supplied.'}</p>
    </section>
    <section className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 sm:grid-cols-2 lg:grid-cols-4">
      <Detail label="Guest" value={fullName(guest) || '—'} /><Detail label="Guest email" value={guest.email || '—'} /><Detail label="Guest phone" value={guest.phone || '—'} /><Detail label="Property" value={reservation.property?.name || '—'} />
      <Detail label="Room type" value={room?.roomType?.name || '—'} /><Detail label="Room number" value={room?.number || 'Not assigned'} /><Detail label="Check-in" value={dateTime(reservation.checkIn)} /><Detail label="Check-out" value={dateTime(reservation.checkOut)} />
      <Detail label="Guests" value={`${reservation.adults || 0} adults · ${reservation.children || 0} children`} /><Detail label="Reservation status" value={label(reservation.status || '—')} /><Detail label="Refund category" value={label(value.category || '—')} /><Detail label="Requested by" value={value.requestedById || '—'} />
    </section>
    <section className="grid gap-4 rounded-xl border border-emerald-200/80 bg-emerald-50 p-5 sm:grid-cols-2 lg:grid-cols-4">
      <Detail label="Original reservation total" value={originalTotal == null ? 'Not available' : money(originalTotal, reservation.currency || value.currency)} /><Detail label="Payment received" value={value.payment?.amount == null ? 'Not available' : money(value.payment.amount, value.payment.currency || value.currency)} /><Detail label="Requested refund" value={money(value.requestedAmount, value.currency)} /><Detail label="Approved amount" value={value.approvedAmount == null ? 'Pending' : money(value.approvedAmount, value.currency)} />
      <Detail label="Payment provider" value={label(value.payment?.provider || '—')} /><Detail label="Payment method" value={label(value.payment?.method || value.requestedMethod || '—')} /><Detail label="Settlement" value={label(value.requestedMethod || 'ORIGINAL_PAYMENT')} /><Detail label="Gateway transaction" value={value.payment?.providerTransactionId || '—'} />
    </section>
    <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Control trail</h3><div className="mt-4 grid gap-4 sm:grid-cols-3"><Detail label="Current stage" value={label(stage)} /><Detail label="Request status" value={label(value.status || '—')} /><Detail label="Requested at" value={dateTime(value.createdAt)} /></div>{value.approval?.details?.rejectionComment && <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">Previous note: {value.approval.details.rejectionComment}</p>}</section>
  </div>;
}

function ProfileChangeReview({ value, reason, setReason }: { value: any; reason: string; setReason: (value: string) => void }) {
  const parse = (raw: any) => {
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch { return raw; }
  };
  const current = parse(value.currentValue);
  const proposed = parse(value.proposedValue);
  const currentProfile = current?.staff || current || {};
  const currentEmployeeProfile = currentProfile.employeeProfile || {};
  const currentSalary = currentProfile.salaryStructure || {};
  const emergency = Array.isArray(currentEmployeeProfile.emergencyContacts) ? currentEmployeeProfile.emergencyContacts[0] || {} : {};
  const currentValue = (field: string) => ({
    firstName: currentProfile.firstName,
    lastName: currentProfile.lastName,
    email: currentProfile.email,
    phone: currentProfile.phone,
    departmentName: currentProfile.department,
    positionTitle: currentProfile.position,
    employmentStatus: currentEmployeeProfile.status || (currentProfile.isActive ? 'ACTIVE' : 'INACTIVE'),
    employmentType: currentEmployeeProfile.employmentType,
    baseSalary: currentSalary.basicSalary,
    housingAllowance: currentSalary.housingAllowance,
    transportAllowance: currentSalary.transportAllowance,
    otherAllowances: currentSalary.otherAllowances,
    nin: currentEmployeeProfile.nin,
    bvn: currentEmployeeProfile.bvn,
    taxId: currentEmployeeProfile.tin,
    bankName: currentSalary.bankName,
    bankAccountNumber: currentSalary.bankAccountNumber,
    bankSortCode: currentSalary.bankSortCode,
    bankAccountName: currentSalary.bankAccountName,
    pfaName: currentSalary.pensionFundAdmin,
    rsaPin: currentSalary.pensionNumber,
    emergencyContact: emergency.name,
    emergencyPhone: emergency.phone,
    emergencyRelation: emergency.relationship,
  } as Record<string, any>)[field];
  const fields = proposed && typeof proposed === 'object' ? Object.entries(proposed) : [[value.fieldName || 'Requested value', proposed]];
  const display = (field: string, fieldValue: any) => {
    if (fieldValue === null || fieldValue === undefined || fieldValue === '') return 'Not provided';
    if (['baseSalary', 'housingAllowance', 'transportAllowance', 'otherAllowances'].includes(field)) return money(fieldValue);
    if (typeof fieldValue === 'object') return JSON.stringify(fieldValue);
    return String(fieldValue);
  };
  return <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-violet-200/80 bg-violet-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4"><Detail label="Employee" value={`${value.staff?.firstName || ''} ${value.staff?.lastName || ''}`.trim() || '—'} /><Detail label="Employee ID" value={value.staff?.employeeId || '—'} /><Detail label="Department" value={value.staff?.department || '—'} /><Detail label="Change type" value={label(value.fieldName || 'Profile change')} /><Detail label="Requested" value={dateTime(value.createdAt)} /><Detail label="Requested by" value={value.requestedBy || '—'} /><Detail label="Status" value={label(value.status || 'PENDING')} /></section><section className="overflow-hidden rounded-xl border border-slate-200"><div className="grid grid-cols-[1fr_1fr_1fr] gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-500"><span>Information</span><span>Current value</span><span>Proposed value</span></div><div className="divide-y divide-slate-200">{fields.map(([field, fieldValue]) => <div key={field} className="grid grid-cols-[1fr_1fr_1fr] gap-4 px-5 py-4 text-sm"><span className="font-medium capitalize text-slate-700">{label(field)}</span><span className="break-words text-slate-600">{display(field, currentValue(field))}</span><span className="break-words font-medium text-emerald-800">{display(field, fieldValue)}</span></div>)}</div></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Employee reason</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{value.reason || 'No reason provided.'}</p></section><label className="block text-sm text-slate-700">Decision note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="A reason is required if you reject this request." /></label></div>;
}

function ApprovalReviewDialog({ selected, audience, busy, reason, setReason, lineDiscounts, setLineDiscounts, lineReasons, setLineReasons, transferQuantities, setTransferQuantities, saveTransferAdjustment, recoveryDecision, setRecoveryDecision, canAct, onAction, onClose }: { selected: Item; audience: ApprovalCenterProps['audience']; busy: boolean; reason: string; setReason: (value: string) => void; lineDiscounts: Record<string, string>; setLineDiscounts: (value: Record<string, string>) => void; lineReasons: Record<string, string>; setLineReasons: (value: Record<string, string>) => void; transferQuantities: Record<string, string>; setTransferQuantities: (value: Record<string, string>) => void; saveTransferAdjustment: () => Promise<void>; recoveryDecision: 'CLOUD_DATE' | 'ORIGINAL_DATE'; setRecoveryDecision: (value: 'CLOUD_DATE' | 'ORIGINAL_DATE') => void; canAct: boolean; onAction: (action: 'approve' | 'reject' | 'issue' | 'fulfill') => Promise<void>; onClose: () => void }) {
  const invoice = selected.kind === 'EVENT_INVOICE' ? selected.value : null;
  const showDiscounts = invoice ? hasDiscountRequest(invoice) : false;
  const clientName = invoice?.event?.corporateAccount?.name || fullName(invoice?.event?.guest) || 'Individual client';
  const invoiceTotal = invoice ? Number(invoice.totalAmount || 0) : 0;
  const grossTotal = invoice ? (invoice.items || []).reduce((sum: number, line: any) => sum + Number(line.grossAmount || line.totalPrice || 0), 0) : 0;
  const discountTotal = invoice ? Number(invoice.totalDiscount || 0) : 0;
  const taxTotal = invoice ? Number(invoice.totalTax || 0) : 0;

  const dialogTitle = selected.kind === 'GUEST_ALERT_CHANGE' ? 'Guest Alert / Do-Not-Rent approval' : selected.kind === 'GUEST_SERVICE_CONCESSION' ? 'Guest service concession approval' : selected.kind === 'STAY_TIMING_CONCESSION' ? 'Early / late fee concession approval' : selected.kind === 'FRONTDESK_SESSION_RECOVERY' ? 'Offline Front Desk shift recovery' : selected.kind === 'GUEST_CREDIT_APPLICATION' ? 'Guest-credit application approval' : selected.kind === 'GUEST_FOLIO_TRANSFER' ? 'Guest folio transfer approval' : selected.kind === 'REINSTATEMENT' ? 'Reservation reinstatement approval' : selected.kind === 'SKIPPER_CHECKOUT' ? 'Skipper checkout approval' : selected.kind === 'EMERGENCY_CHECKOUT' ? 'Emergency checkout control review' : selected.kind === 'PAYMENT_CORRECTION' ? 'Review payment method correction' : selected.kind === 'ACCOUNT_DELETION' ? 'Review account deletion request' : selected.kind === 'CORPORATE_CONTRACT' ? 'Review property default Corporate API contract' : selected.kind === 'EMPLOYEE_PROFILE_CHANGE' ? 'Employee profile update review' : selected.kind === 'EMPLOYEE_BENEFIT' ? `${selected.value.benefitType === 'LOAN' ? 'Loan' : 'Salary advance'} approval review` : selected.kind === 'EVENT_INVOICE' ? 'Review event invoice' : selected.kind === 'REFUND' ? 'Refund control review' : selected.kind === 'STOCK_TRANSFER' ? 'Stock Transfer Review' : selected.kind === 'EXPENSE' ? `Expense invoice ${selected.value.expenseReference}` : selected.kind === 'EMPLOYEE_REIMBURSEMENT' ? `Review reimbursement ${selected.value.claimNumber}` : selected.kind === 'PURCHASE_ORDER' ? `Purchase Order ${selected.value.poNumber}` : 'F&B pricing review';
  const dialogDescription = selected.kind === 'GUEST_ALERT_CHANGE' ? 'Front Desk cannot directly add, edit, or remove a Do-Not-Rent flag. Approving applies the requested guest alert status and writes an audit record. Pending requests block Night Audit.' : selected.kind === 'GUEST_SERVICE_CONCESSION' ? 'Approving applies the waived or discounted guest service fee and posts any non-zero final fee as Net Service Revenue + VAT + Service Charge to the guest folio. Pending requests block Night Audit.' : selected.kind === 'STAY_TIMING_CONCESSION' ? 'Approving applies the waived or discounted fee and posts any non-zero final fee as Net Room Fee + VAT + Service Charge to the guest folio. Pending requests block Night Audit.' : selected.kind === 'FRONTDESK_SESSION_RECOVERY' ? 'The offline shift was opened on a date later than its assigned business date. Approval lets the terminal upload the shift on one controlled date; it does not move Night Audit.' : selected.kind === 'GUEST_FOLIO_TRANSFER' ? 'Approval creates matching source and target folio entries atomically and posts a balanced internal guest-ledger journal. No cash or cashier balance is moved.' : selected.kind === 'REINSTATEMENT' ? 'Any one authorized Manager, General Cashier, or Accountant can approve. Approval applies the new arrival date atomically; Front Desk cannot reinstate it directly.' : selected.kind === 'SKIPPER_CHECKOUT' ? 'Review the outstanding folio and reason. One authorized Management, Accountant, or General Cashier approval authorizes the cloud financial transfer.' : selected.kind === 'EMERGENCY_CHECKOUT' ? 'The cloud checkout is financially preserved. Confirming releases the pending physical-card revocation. Rejecting this manager request sends the operation to authorised reopen review; it does not reverse accounting.' : selected.kind === 'PAYMENT_CORRECTION' ? 'The original receipt and journal remain preserved. Approval reverses the original accounting and posts a replacement payment using the corrected method.' : selected.kind === 'ACCOUNT_DELETION' ? 'Confirm or reject the staff member’s request. Approval records manager authorization only; it does not delete the account or any data.' : selected.kind === 'CORPORATE_CONTRACT' ? 'The accountant submitted this default contract. Final approval activates it for Corporate API pricing.' : selected.kind === 'EMPLOYEE_PROFILE_CHANGE' ? 'Compare the current and proposed employee information, then record the General Manager decision.' : selected.kind === 'EMPLOYEE_BENEFIT' ? 'Review the employee, amount, repayment terms, HR review, and reason before recording the final management decision.' : selected.kind === 'EVENT_INVOICE' ? 'Review the complete invoice before recording the controlled decision.' : selected.kind === 'STOCK_TRANSFER' ? 'Review the transfer request before approving or rejecting.' : selected.kind === 'EXPENSE' ? 'Review the expense line items before approving or rejecting.' : selected.kind === 'EMPLOYEE_REIMBURSEMENT' ? 'HR and Accounting have reviewed this claim. Record the final management decision.' : selected.kind === 'PURCHASE_ORDER' ? 'Review the purchase order details before making a decision.' : 'Review the evidence, then record the decision for this control stage.';
  return <Dialog open onOpenChange={(open) => !open && !busy && onClose()}><DialogContent className="flex max-h-[calc(100vh-2rem)] flex-col gap-0 overflow-hidden border-slate-200 bg-white p-0 text-slate-900 sm:max-w-4xl"><DialogHeader className="shrink-0 border-b border-slate-200 px-6 py-5 pr-14"><div className="flex items-start justify-between gap-4"><div><DialogTitle className="text-xl font-semibold text-slate-900">{dialogTitle}</DialogTitle><DialogDescription className="mt-2 text-slate-600">{dialogDescription}</DialogDescription></div>{selected.kind === 'EVENT_INVOICE' && <Badge variant="outline" className="shrink-0 border-sky-200 bg-sky-50 text-sky-800">{label(invoice.workflowStatus)}</Badge>}</div></DialogHeader>
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
      {selected.kind === 'COMPLIMENTARY' && <div className="mb-5 space-y-5">
        <section className="grid gap-4 rounded-xl border border-amber-200/80 bg-amber-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Beneficiary" value={fullName(selected.value.staff) || 'POS staff'} />
          <Detail label="POS order" value={selected.value.posOrder?.orderNumber || '—'} />
          <Detail label="Amount" value={money(selected.value.complAmount, 'NGN')} />
          <Detail label="Settlement" value={label(selected.value.settlementType || 'STAFF_PAY_LATER')} />
          <Detail label="Outlet" value={selected.value.posOrder?.outlet?.name || '—'} />
          <Detail label="Operator" value={fullName(selected.value.operator) || '—'} />
          <Detail label="Acknowledged by" value={fullName(selected.value.acknowledgedBy) || '—'} />
          <Detail label="Submitted" value={dateTime(selected.value.createdAt)} />
        </section>
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5">
          <h3 className="font-semibold text-slate-900">Complimentary control review</h3>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p>
          <p className="mt-4 text-xs leading-5 text-slate-500">Verification confirms the pending complimentary payment, posts the approved POS accounting and inventory effects, and closes the order. Rejection leaves the order unpaid for correction; it does not create a sale.</p>
        </section>
        {canAct && <label className="block text-sm text-slate-700">Decision note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="A reason of at least 5 characters is required when rejecting." /></label>}
      </div>}
      {selected.kind === 'GUEST_FOLIO_TRANSFER' && <div className="space-y-5">
        <section className="grid gap-4 rounded-xl border border-sky-200/80 bg-sky-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Source guest" value={selected.value.details?.sourceGuestName || selected.value.snapshot?.sourceGuestName || '—'} />
          <Detail label="Target guest" value={selected.value.details?.targetGuestName || selected.value.snapshot?.targetGuestName || '—'} />
          <Detail label="Amount" value={money(selected.value.amount, selected.value.currency || 'NGN')} />
          <Detail label="Business date" value={selected.value.details?.businessDate || '—'} />
          <Detail label="Source folio" value={selected.value.details?.sourceFolioId || '—'} />
          <Detail label="Target folio" value={selected.value.details?.targetFolioId || '—'} />
          <Detail label="Source confirmation" value={selected.value.details?.sourceConfirmationNumber || '—'} />
          <Detail label="Target confirmation" value={selected.value.details?.targetConfirmationNumber || '—'} />
        </section>
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5">
          <h3 className="font-semibold text-slate-900">Front Desk reason</h3>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p>
          <p className="mt-4 text-xs leading-5 text-slate-500">The source folio is charged to consume its credit and the target folio receives a matching payment. Both entries and the balanced internal AR journal commit together, or neither commits.</p>
        </section>
        {canAct && <label className="block text-sm text-slate-700">Decision note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Optional approval note or explain the rejection." /></label>}
      </div>}
      {selected.kind === 'SKIPPER_CHECKOUT' && <div className="space-y-5">
        <section className="grid gap-4 rounded-xl border border-indigo-200/80 bg-indigo-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Guest" value={selected.value.details?.guestName || '—'} />
          <Detail label="Reservation" value={selected.value.details?.confirmationNumber || selected.value.details?.reservationId || '—'} />
          <Detail label="Room" value={(selected.value.details?.roomNumbers || []).join(', ') || '—'} />
          <Detail label="Balance" value={money(selected.value.amount, selected.value.currency || 'NGN')} />
        </section>
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5">
          <h3 className="font-semibold text-slate-900">Front Desk reason</h3>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p>
          <p className="mt-4 text-xs text-slate-500">Approval does not post until the cloud rechecks the folio balance and executes the transfer atomically.</p>
        </section>
        {canAct && <label className="block text-sm text-slate-700">Decision note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Optional approval note or required rejection reason." /></label>}
      </div>}
      {selected.kind === 'FRONTDESK_SESSION_RECOVERY' && <div className="space-y-5">
        <section className="grid gap-4 rounded-xl border border-sky-200/80 bg-sky-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Offline session" value={selected.value.details?.sessionId || '—'} />
          <Detail label="Shift reference" value={selected.value.details?.shiftReference || '—'} />
          <Detail label="Session business date" value={selected.value.details?.requestedBusinessDate || '—'} />
          <Detail label="Shift opened at" value={dateTime(selected.value.details?.openedAt)} />
          <Detail label="Cloud business date when raised" value={selected.value.details?.cloudBusinessDateAtRequest || '—'} />
          <Detail label="Approval status" value={selected.value.status === 'APPROVED' ? (selected.value.executionStatus === 'APPLYING' ? 'Applying to terminal' : 'Approved · waiting for terminal sync') : label(selected.value.status || 'PENDING')} />
          <Detail label="Submitted" value={dateTime(selected.value.createdAt)} />
        </section>
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5">
          <h3 className="font-semibold text-slate-900">Why the terminal stopped</h3>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p>
          <p className="mt-4 text-xs leading-5 text-slate-500">Move to cloud date posts this shift and its money on the current open business date. Keep original date is allowed only while that date is still the open business date. Rejecting leaves the terminal shift unsynced for manual resolution.</p>
        </section>
        {canAct && <label className="block text-sm text-slate-700">Recovery decision
          <select value={recoveryDecision} onChange={(event) => setRecoveryDecision(event.target.value as 'CLOUD_DATE' | 'ORIGINAL_DATE')} className="mt-2 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-slate-900">
            <option value="CLOUD_DATE">Move session to the current cloud business date</option>
            <option value="ORIGINAL_DATE">Keep original business date (only if still open)</option>
          </select>
        </label>}
        {canAct && <label className="block text-sm text-slate-700">Decision note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Add an internal note, or explain why this recovery is rejected." /></label>}
      </div>}
      {selected.kind === 'REINSTATEMENT' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-sky-200/80 bg-sky-50 p-5 text-sm sm:grid-cols-2"><Detail label="Reservation" value={selected.value.details?.confirmationNumber || selected.value.details?.reservationId || '—'} /><Detail label="Guest" value={selected.value.details?.guestName || '—'} /><Detail label="Original arrival" value={dateTime(selected.value.details?.oldCheckIn)} /><Detail label="New arrival" value={selected.value.details?.newCheckIn || '—'} /><Detail label="New departure" value={dateTime(selected.value.details?.newCheckOut)} /><Detail label="Submitted" value={dateTime(selected.value.createdAt)} /></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Front Desk reason</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p></section><label className="block text-sm text-slate-700">Decision note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Optional approval note, or explain the rejection." /></label></div>}
      {selected.kind === 'STAY_TIMING_CONCESSION' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-amber-200/80 bg-amber-50 p-5 text-sm sm:grid-cols-2"><Detail label="Reservation" value={selected.value.details?.confirmationNumber || selected.value.details?.reservationId || '—'} /><Detail label="Guest" value={`${selected.value.details?.guestName || '—'} · Room ${selected.value.details?.roomNumber || '—'}`} /><Detail label="Type" value={`${selected.value.details?.kind === 'LATE_CHECK_OUT' ? 'Late Check-Out' : 'Early Check-In'} · ${selected.value.details?.concessionType || 'WAIVER'}`} /><Detail label="Policy fee" value={`${selected.value.details?.currency || 'NGN'} ${Number(selected.value.details?.calculatedFee || 0).toLocaleString()}`} /><Detail label="Discount requested" value={`${selected.value.details?.currency || 'NGN'} ${Number(selected.value.details?.discountAmount || 0).toLocaleString()}`} /><Detail label="Final fee to post" value={`${selected.value.details?.currency || 'NGN'} ${Number(selected.value.details?.finalFee || 0).toLocaleString()}`} /></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Front Desk reason</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p></section><label className="block text-sm text-slate-700">Decision note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Optional approval note, or explain the rejection (required to reject)." /></label></div>}
      {selected.kind === 'GUEST_SERVICE_CONCESSION' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-amber-200/80 bg-amber-50 p-5 text-sm sm:grid-cols-2"><Detail label="Reservation" value={selected.value.details?.confirmationNumber || selected.value.details?.reservationId || '—'} /><Detail label="Guest" value={`${selected.value.details?.guestName || '—'} · Room ${selected.value.details?.roomNumber || '—'}`} /><Detail label="Service" value={`${selected.value.details?.serviceName || selected.value.details?.serviceType || 'Guest Service'} · ${selected.value.details?.concessionType || 'WAIVER'}`} /><Detail label="Catalog price" value={`${selected.value.details?.currency || 'NGN'} ${Number(selected.value.details?.catalogPrice || 0).toLocaleString()}`} /><Detail label="Discount requested" value={`${selected.value.details?.currency || 'NGN'} ${Number(selected.value.details?.discountAmount || 0).toLocaleString()}`} /><Detail label="Final fee to post" value={`${selected.value.details?.currency || 'NGN'} ${Number(selected.value.details?.finalFee || 0).toLocaleString()}`} /></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Front Desk reason</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p></section><label className="block text-sm text-slate-700">Decision note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Optional approval note, or explain the rejection (required to reject)." /></label></div>}
      {selected.kind === 'GUEST_ALERT_CHANGE' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-rose-200/80 bg-rose-50 p-5 text-sm sm:grid-cols-2"><Detail label="Guest" value={selected.value.details?.guestName || '—'} /><Detail label="Requested by" value={selected.value.details?.requestedByName || 'Front Desk'} /><Detail label="Current alert status" value={label(String(selected.value.details?.currentLevel || 'NONE'))} /><Detail label="Requested status" value={label(String(selected.value.details?.requestedLevel || 'DO_NOT_RENT'))} /><Detail label="Reference / Evidence" value={selected.value.details?.reference || '—'} /><Detail label="Submitted" value={dateTime(selected.value.createdAt)} /></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Front Desk incident / reason</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.details?.requestedReason || selected.value.reason || 'No reason provided.'}</p></section><label className="block text-sm text-slate-700">Decision note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Optional approval note, or explain why this request is rejected (required to reject)." /></label></div>}
      {selected.kind === 'EMERGENCY_CHECKOUT' && <div className="space-y-5">
        <section className="grid gap-4 rounded-xl border border-amber-200/80 bg-amber-50 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Operation" value={selected.value.details?.operationId || selected.value.details?.emergencyOperationId || '—'} />
          <Detail label="Reservation" value={selected.value.details?.reservationId || '—'} />
          <Detail label="Business date" value={selected.value.details?.businessDate || '—'} />
          <Detail label="Control state" value="Financially posted · hardware pending" />
        </section>
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5">
          <h3 className="font-semibold text-slate-900">Night Audit finding</h3>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || selected.value.details?.rejectionReason || 'Emergency checkout was rejected for manual management review.'}</p>
          <p className="mt-4 border-t border-slate-200 pt-4 text-xs leading-5 text-slate-600">Confirming checkout releases the pending keycard revocation. If the guest account or folio requires correction, create a separate authorised refund or folio correction request through Finance; this approval never reverses posted accounting automatically.</p>
        </section>
        <label className="block text-sm text-slate-700">Decision note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Explain the management decision or authorised reopen request." /></label>
      </div>}
      {selected.kind === 'EVENT_INVOICE' && <div className="space-y-6">
        <section className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 sm:grid-cols-2 lg:grid-cols-4"><Detail label="Event" value={eventName(invoice)} /><Detail label="Client" value={clientName} /><Detail label="Invoice status" value={label(invoice.status || 'DRAFT')} /><Detail label="Submitted" value={dateTime(invoice.submittedAt || invoice.createdAt)} /></section>
        <section className="overflow-hidden rounded-xl border border-slate-200"><div className="border-b border-slate-200 bg-slate-50/70 px-5 py-4"><h3 className="font-semibold text-slate-900">Invoice items</h3><p className="mt-1 text-xs text-slate-600">All billable services included in this event booking.</p></div><div className="divide-y divide-slate-200">{(invoice.items || []).map((line: any) => <div key={line.id} className="p-5"><div className="flex flex-col justify-between gap-2 sm:flex-row"><div><p className="font-medium text-slate-900">{line.description}</p><p className="mt-1 text-xs uppercase tracking-wider text-slate-500">{line.category || 'OTHER'} · {line.quantity} × {money(line.unitPrice, invoice.currency)}</p></div><p className="font-semibold text-slate-900">{money(line.totalPrice, invoice.currency)}</p></div>{showDiscounts && audience === 'ACCOUNTING' && <div className="mt-4 grid gap-3 rounded-lg border border-amber-200/80 bg-amber-50 p-4 sm:grid-cols-[160px_1fr]"><label className="text-xs text-slate-700">Approved discount<input value={lineDiscounts[line.id] ?? ''} onChange={(event) => setLineDiscounts({ ...lineDiscounts, [line.id]: event.target.value })} type="number" min="0" step="0.01" className="mt-1 h-9 w-full rounded border border-slate-200 bg-white px-2 text-slate-900" /></label><label className="text-xs text-slate-700">Discount reason<input value={lineReasons[line.id] ?? ''} onChange={(event) => setLineReasons({ ...lineReasons, [line.id]: event.target.value })} className="mt-1 h-9 w-full rounded border border-slate-200 bg-white px-2 text-slate-900" placeholder="Required when applying a discount" /></label></div>}</div>)}</div></section>
        {showDiscounts && <section className="rounded-xl border border-amber-200/80 bg-amber-50 p-5"><div className="flex items-start gap-3"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" /><div><h3 className="font-semibold text-amber-900">Discount approval requested</h3><p className="mt-1 text-sm text-slate-700">Review the line-level requests above and confirm the approved amounts before approving this invoice.</p></div></div></section>}
        <section className="ml-auto max-w-md space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-sm"><TotalRow label="Gross subtotal" value={money(grossTotal, invoice.currency)} /><TotalRow label="Discount" value={money(discountTotal, invoice.currency)} tone={discountTotal > 0 ? 'text-amber-700' : undefined} /><TotalRow label="Tax" value={money(taxTotal, invoice.currency)} /><div className="my-3 border-t border-slate-200" /><TotalRow label="Invoice total" value={money(invoiceTotal, invoice.currency)} strong /></section>
        {audience === 'ACCOUNTING' && <label className="block text-sm text-slate-700">{showDiscounts ? 'Review note or rejection reason' : 'Review note (optional)'}<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900 outline-none focus:border-slate-400" placeholder={showDiscounts ? 'A reason is required if you reject this invoice.' : 'Add an internal review note if needed.'} /></label>}
      </div>}
      {selected.kind === 'REFUND' && <RefundReview value={selected.value} />}
      {selected.kind === 'PAYMENT_CORRECTION' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-amber-200/80 bg-amber-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4"><Detail label="Guest" value={fullName(selected.value.originalPayment?.reservation?.primaryGuest) || '—'} /><Detail label="Confirmation" value={selected.value.originalPayment?.reservation?.confirmationNumber || '—'} /><Detail label="Original amount" value={money(selected.value.amount, selected.value.currency)} /><Detail label="Corrected amount" value={money(selected.value.correctedAmount, selected.value.currency)} /><Detail label="Requested" value={dateTime(selected.value.createdAt)} /></section><section className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-sm sm:grid-cols-2"><Detail label="Original method" value={label(selected.value.originalMethod)} /><Detail label="Correct method" value={label(selected.value.correctedMethod)} /><Detail label="Receipt" value={selected.value.originalPayment?.reference || selected.value.originalPaymentId.slice(0, 8)} /><Detail label="Room" value={selected.value.originalPayment?.reservation?.reservationRooms?.[0]?.room?.number || '—'} /><div className="sm:col-span-2"><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-slate-500">Staff reason</p><p className="mt-1 whitespace-pre-wrap leading-6 text-slate-800">{selected.value.reason}</p>{selected.value.supportingReference && <p className="mt-3 text-xs text-slate-600">Supporting reference: {selected.value.supportingReference}</p>}</div></section>{canAct && <label className="block text-sm text-slate-700">Decision note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Required when rejecting this correction." /></label>}</div>}
      {selected.kind === 'ACCOUNT_DELETION' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-rose-200/80 bg-rose-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4"><Detail label="Staff member" value={selected.value.details?.fullName || selected.value.snapshot?.fullName || '—'} /><Detail label="Account email" value={selected.value.details?.email || selected.value.snapshot?.email || '—'} /><Detail label="Property" value={selected.value.snapshot?.propertyName || selected.value.property?.name || '—'} /><Detail label="Requested" value={dateTime(selected.value.createdAt)} /></section><section className="rounded-xl border border-amber-200/80 bg-amber-50 p-5"><h3 className="font-semibold text-amber-900">Controlled deletion workflow</h3><p className="mt-3 text-sm leading-6 text-slate-700">Manager approval authorises the request. Final fulfilment anonymises the login identity, revokes access and sessions, and removes eligible personal account data. Hotel operational history, financial records, and required audit/security records remain retained.</p></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Requester’s reason</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No reason provided.'}</p></section>{selected.value.details?.deletionStatus === 'NOT_STARTED' || selected.value.status === 'PENDING' ? <label className="block text-sm text-slate-700">Decision note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Add an internal note, or explain why this request is rejected." /></label> : <div className="rounded-lg border border-emerald-200/80 bg-emerald-50 p-4 text-sm text-emerald-900">Manager-approved. An administrator can now complete the final deletion/anonymisation step.</div>}</div>}
      {selected.kind === 'CORPORATE_CONTRACT' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-sky-200/80 bg-sky-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4"><Detail label="Reference" value={selected.value.details?.reference || '—'} /><Detail label="Contract type" value="Property default" /><Detail label="Current stage" value="General Manager approval" /><Detail label="Submitted" value={dateTime(selected.value.createdAt)} /></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Controlled approval route</h3><div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-emerald-200/80 bg-emerald-50 p-3 text-sm text-emerald-900">Accountant submission<br /><span className="text-xs text-emerald-700">Completed</span></div><div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">General Manager approval<br /><span className="text-xs text-amber-700">Awaiting action</span></div></div><p className="mt-4 text-sm leading-6 text-slate-700">The contract remains unavailable to corporate API guests until the General Manager activates the contract and its version.</p></section><label className="block text-sm text-slate-700">Review note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="Add an internal note, or explain why this contract is rejected." /></label></div>}
      {selected.kind === 'PURCHASE_ORDER' && <PurchaseOrderReview value={selected.value} />}
      {selected.kind === 'POS' && <div className="rounded-xl border border-orange-200/80 bg-orange-50 p-5"><p className="text-xs uppercase tracking-wider text-orange-700">{label(selected.value.type)}</p><p className="mt-2 text-2xl font-semibold text-slate-900">{selected.value.details?.productName || selected.value.details?.name || 'F&B item'}</p><p className="mt-2 text-sm text-slate-700">{money(selected.value.details?.newPrice ?? selected.value.details?.price)} requested price</p><label className="mt-5 block text-sm text-slate-700">Approval note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" /></label></div>}
      {selected.kind === 'EMPLOYEE_BENEFIT' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-sky-200/80 bg-sky-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4"><Detail label="Type" value={selected.value.benefitType === 'LOAN' ? 'Employee loan' : 'Salary advance'} /><Detail label="Employee" value={selected.value.staffName || '—'} /><Detail label="Department" value={selected.value.department || '—'} /><Detail label="Position" value={selected.value.position || '—'} /><Detail label="Amount" value={money(selected.value.benefitType === 'LOAN' ? selected.value.principalAmount : selected.value.amount)} /><Detail label="Requested" value={dateTime(selected.value.createdAt)} /><Detail label="Requested by" value={selected.value.requestedBy || '—'} /><Detail label="HR reviewed" value={dateTime(selected.value.hrApprovedAt)} /></section><section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5"><h3 className="font-semibold text-slate-900">Request details</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.value.reason || 'No justification provided.'}</p>{selected.value.benefitType === 'LOAN' && <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 text-sm sm:grid-cols-3"><Detail label="Loan number" value={selected.value.loanNumber || '—'} /><Detail label="Term" value={`${selected.value.tenorMonths || 0} months`} /><Detail label="Monthly deduction" value={money(selected.value.monthlyDeduction)} /></div>}</section><label className="block text-sm text-slate-700">Decision note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="A reason is required if you reject this request." /></label></div>}
      {selected.kind === 'EMPLOYEE_PROFILE_CHANGE' && <ProfileChangeReview value={selected.value} reason={reason} setReason={setReason} />}
      {selected.kind === 'EXPENSE' && <div className="space-y-4"><div className="grid gap-3 rounded-xl border border-violet-200/80 bg-violet-50 p-5 text-sm sm:grid-cols-3"><Detail label="Payee" value={selected.value.payee} /><Detail label="Category" value={selected.value.category} /><Detail label="Total" value={money(selected.value.amount, selected.value.currency)} /></div><p className="text-sm text-slate-700">{selected.value.description}</p><div className="overflow-hidden rounded-xl border border-slate-200"><div className="grid grid-cols-[1fr_70px_110px_110px] gap-2 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600"><span>Item / service</span><span>Qty</span><span>Unit price</span><span className="text-right">Total</span></div>{(selected.value.lineItems || []).map((line: any, index: number) => <div key={`${line.description}-${index}`} className="grid grid-cols-[1fr_70px_110px_110px] gap-2 border-t border-slate-200 px-4 py-3 text-sm"><span>{line.description}{line.unit ? ` · ${line.unit}` : ''}</span><span>{line.quantity}</span><span>{money(line.unitPrice, selected.value.currency)}</span><span className="text-right font-semibold">{money(line.total, selected.value.currency)}</span></div>)}<div className="flex justify-between border-t border-slate-200 bg-slate-50 px-4 py-3 font-bold"><span>Invoice total</span><span>{money(selected.value.amount, selected.value.currency)}</span></div></div><label className="block text-sm text-slate-700">Review note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="A reason is required if you reject this invoice." /></label></div>}
      {selected.kind === 'EMPLOYEE_REIMBURSEMENT' && <div className="space-y-5"><section className="grid gap-4 rounded-xl border border-violet-200/80 bg-violet-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4"><Detail label="Employee" value={selected.value.staffName || '—'} /><Detail label="Employee ID" value={selected.value.employeeId || '—'} /><Detail label="Category" value={selected.value.category || '—'} /><Detail label="Claim amount" value={money(selected.value.amount, selected.value.currency)} /></section><section className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-sm sm:grid-cols-2"><Detail label="Requested payment" value={label(selected.value.requestedPaymentMethod || 'CASH')} /><Detail label="Submitted" value={dateTime(selected.value.createdAt)} /><div className="sm:col-span-2"><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-slate-500">Business justification</p><p className="mt-1 leading-6 text-slate-800">{selected.value.description || 'No description provided.'}</p></div>{selected.value.receiptUrl && <div className="sm:col-span-2"><a href={selected.value.receiptUrl} target="_blank" rel="noreferrer" className="text-sm text-sky-700 underline underline-offset-4">View supporting receipt</a></div>}</section><label className="block text-sm text-slate-700">Decision note or rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" placeholder="A reason is required if you reject this claim." /></label></div>}
      {selected.kind === 'STOCK_TRANSFER' && <div className="space-y-5">
        <section className="rounded-xl border border-emerald-200/80 bg-emerald-50 p-5">
          <p className="text-xs uppercase tracking-wider text-emerald-700">STOCK TRANSFER • {selected.value.transferRef}</p>
          <p className="mt-2 text-xl font-semibold text-slate-900">{selected.value.fromWarehouse?.name} → {selected.value.toWarehouse?.name}</p>
          <p className="mt-2 text-sm text-slate-700">{selected.value.items?.length || 0} item{selected.value.items?.length === 1 ? '' : 's'} requested · Total value: {money((selected.value.items || []).reduce((sum: number, i: any) => sum + (Number(i.quantity) * Number(i.stockItem?.costPrice || 0)), 0), 'NGN')}</p>
          {selected.value.notes && <p className="mt-3 border-t border-slate-200 pt-3 text-xs leading-5 text-slate-600">Request note: {selected.value.notes}</p>}
        </section>
        <section className="overflow-hidden rounded-xl border border-slate-200">
          <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-4">
            <h3 className="font-semibold text-slate-900">Requested stock items</h3>
            <p className="mt-1 text-xs text-slate-600">Review the requested issue unit and its base-unit equivalent before making a decision.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-slate-50/80 text-left text-[10px] uppercase tracking-[.14em] text-slate-500">
                <tr><th className="px-5 py-3">Item</th><th className="px-5 py-3">Requested quantity</th><th className="px-5 py-3">Base quantity</th><th className="px-5 py-3">Notes</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(selected.value.items || []).map((item: any) => <tr key={item.id}>
                  <td className="px-5 py-4"><p className="font-medium text-slate-900">{item.stockItem?.name || 'Stock item'}</p><p className="mt-1 text-xs text-slate-500">Base unit: {label(String(item.stockItem?.baseUnit || 'UNIT'))}</p></td>
                  <td className="px-5 py-4"><input type="number" min="0.0001" max={Number(item.quantity)} step="0.0001" value={transferQuantities[item.id] ?? String(item.quantity)} onChange={(event) => setTransferQuantities({ ...transferQuantities, [item.id]: event.target.value })} disabled={!canAct || busy} className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-emerald-800 outline-none focus:border-emerald-500 disabled:opacity-60" /><span className="ml-2 text-xs text-slate-600">{label(String(item.unitOfMeasure || item.stockItem?.baseUnit || 'UNIT'))}</span></td>
                  <td className="px-5 py-4 text-slate-700">{Number(item.baseQuantity || 0).toLocaleString()} {label(String(item.stockItem?.baseUnit || 'UNIT'))}</td>
                  <td className="px-5 py-4 text-xs text-slate-600">{item.notes || '—'}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </section>
        {canAct && <div className="flex justify-end"><Button variant="outline" onClick={() => void saveTransferAdjustment()} disabled={busy} className="border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100">Save quantity adjustment</Button></div>}
        <label className="block text-sm text-slate-700">Approval/Rejection note<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 bg-white p-3 text-slate-900" /></label>
      </div>}
    </div>
    <DialogFooter className="shrink-0 !mx-0 !mb-0 rounded-none border-slate-200 bg-slate-50 px-6 py-4"><Button variant="outline" onClick={onClose} disabled={busy} className="border-slate-200 bg-white text-slate-700">Close</Button>{canAct && selected.kind === 'ACCOUNT_DELETION' && selected.value.details?.deletionStatus === 'AWAITING_DATA_REVIEW' ? <Button onClick={() => void onAction('fulfill')} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-500">{busy ? 'Completing…' : 'Complete deletion'}</Button> : canAct && <>{selected.kind === 'EMERGENCY_CHECKOUT' && selected.value.approvalStage === 'REOPEN_AUTHORIZATION' ? <Button onClick={() => void onAction('approve')} disabled={busy || reason.trim().length < 10} className="bg-emerald-600 text-white hover:bg-emerald-500">{busy ? 'Recording…' : 'Authorize reopen & send to Finance correction'}</Button> : <>{selected.kind !== 'EVENT_INVOICE' || audience === 'ACCOUNTING' ? <Button variant="outline" onClick={() => void onAction('reject')} disabled={busy || (!reason.trim() && (selected.kind === 'STOCK_TRANSFER' || selected.kind === 'EXPENSE' || selected.kind === 'PURCHASE_ORDER' || selected.kind === 'EMPLOYEE_REIMBURSEMENT' || selected.kind === 'EMERGENCY_CHECKOUT' || selected.kind === 'GUEST_FOLIO_TRANSFER' || selected.kind === 'FRONTDESK_SESSION_RECOVERY')) || (selected.kind === 'PAYMENT_CORRECTION' && reason.trim().length < 10)} className="border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"><X className="mr-2 h-4 w-4" />{selected.kind === 'EMERGENCY_CHECKOUT' ? 'Request authorised reopen' : 'Reject'}</Button> : null}<Button onClick={() => void onAction(selected.kind === 'EVENT_INVOICE' ? audience === 'CASHIER' ? 'issue' : 'approve' : 'approve')} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-500">{busy ? 'Recording…' : selected.kind === 'EMERGENCY_CHECKOUT' ? 'Confirm checkout & release' : selected.kind === 'PAYMENT_CORRECTION' ? 'Approve correction' : selected.kind === 'GUEST_FOLIO_TRANSFER' ? 'Approve & apply transfer' : selected.kind === 'ACCOUNT_DELETION' ? 'Approve for data review' : selected.kind === 'EVENT_INVOICE' && audience === 'CASHIER' ? 'Issue invoice' : selected.kind === 'EMPLOYEE_REIMBURSEMENT' ? 'Approve reimbursement' : selected.kind === 'STOCK_TRANSFER' && selected.value.status === 'ISSUED' ? 'Confirm Receipt' : selected.kind === 'REFUND' && selected.value.approvalStage !== 'MANAGEMENT_REVIEW' ? 'Advance approval' : 'Approve & process'}</Button></>}</>}</DialogFooter>
  </DialogContent></Dialog>;
}

function Detail({ label: title, value }: { label: string; value: string }) { return <div><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-slate-500">{title}</p><p className="mt-1 truncate text-sm font-medium text-slate-900" title={value}>{value}</p></div>; }
function TotalRow({ label: title, value, tone, strong = false }: { label: string; value: string; tone?: string; strong?: boolean }) { return <div className={`flex justify-between gap-4 ${strong ? 'text-base font-bold text-slate-900' : 'text-slate-700'}`}><span>{title}</span><span className={tone}>{value}</span></div>; }
function Metric({ label: title, value, icon: Icon }: { label: string; value: string; icon: ElementType }) { return <div className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wider text-slate-600">{title}</p><Icon className="h-4 w-4 text-sky-700" /></div><p className="mt-2 text-2xl font-black text-slate-900">{value}</p></div>; }
