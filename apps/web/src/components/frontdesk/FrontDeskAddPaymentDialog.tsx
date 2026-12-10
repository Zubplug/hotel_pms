'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Dialog, DialogContent, DialogClose } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { AmountInput } from '@/components/ui/amount-input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Loader2, CreditCard, Banknote, Landmark, Receipt, CheckCircle2, ChevronRight, AlertCircle, ArrowUpRight } from 'lucide-react';
import { cn, generateUUID } from '@/lib/utils';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_TEXTAREA_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';
import { FrontDeskReviewDialog } from './FrontDeskActionDialog';

export function FrontDeskAddPaymentDialog({ open, onOpenChange, folio, initialAmount, onPaymentSuccess, mode = 'payment', eventInvoiceId, requireActualAmount = false }: { open: boolean, onOpenChange: (open: boolean) => void, folio: any, initialAmount?: number, onPaymentSuccess?: () => void, mode?: 'payment' | 'deposit', eventInvoiceId?: string, requireActualAmount?: boolean }) {
  type PaymentLine = { id: string; method: string; amount: string; notes: string };
  const isDeposit = mode === 'deposit';
  const signedBalance = Number(folio?.balance || 0);
  const outstandingBalance = Math.max(0, signedBalance);
  const creditBalance = Math.max(0, -signedBalance);
  const hasCreditBalance = creditBalance > 0.01;
  const [method, setMethod] = useState<string>('CASH');
  const [amount, setAmount] = useState<string>(requireActualAmount ? '' : initialAmount?.toString() || (!isDeposit && outstandingBalance > 0 ? outstandingBalance.toString() : ''));
  const [notes, setNotes] = useState('');
  const [isSplit, setIsSplit] = useState(false);
  const [paymentLines, setPaymentLines] = useState<PaymentLine[]>([]);
  const [auditOverrideReason, setAuditOverrideReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successPaymentId, setSuccessPaymentId] = useState<string | null>(null);
  const [pendingApprovalId, setPendingApprovalId] = useState<string | null>(null);
  const [printStatus, setPrintStatus] = useState<'IDLE' | 'PRINTING' | 'SUCCESS' | 'FAILED'>('IDLE');
  const [reviewOpen, setReviewOpen] = useState(false);
  
  const queryClient = useQueryClient();
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  useEffect(() => {
    if (open) {
      setAmount(requireActualAmount ? '' : initialAmount?.toString() || (!isDeposit && outstandingBalance > 0 ? outstandingBalance.toString() : ''));
      setIsSplit(false);
      setPaymentLines([]);
      setPendingApprovalId(null);
    }
  }, [open, initialAmount, outstandingBalance, isDeposit, requireActualAmount]);

  const triggerPrint = async (paymentId: string, receiptAmount = Number(amount), receiptMethod = method, receiptNotes = notes) => {
    if (!HardwareBridge.isAvailable()) return;
    setPrintStatus('PRINTING');
    try {
      const res = await HardwareBridge.printPaymentReceipt({
        receiptNumber: paymentId,
        guestName: folio?.reservation?.primaryGuest?.firstName + ' ' + folio?.reservation?.primaryGuest?.lastName,
        roomNumber: folio?.reservation?.roomNumber || '',
        folioNumber: folio?.id || '',
        amountPaid: receiptAmount,
        paymentMethod: receiptMethod,
        paymentReference: receiptNotes,
        previousBalance: folio?.balance,
        remainingBalance: folio?.balance - receiptAmount,
        cashierName: 'System',
        currency: folio?.currency || 'NGN',
        propertyName: 'LodgeCore',
        printedAt: new Date().toISOString()
      });
      if (res.success) {
        setPrintStatus('SUCCESS');
      } else {
        toast.error(`Printer Error: ${res.error || 'Unknown error'}`);
        setPrintStatus('FAILED');
      }
    } catch (e: any) {
      toast.error(`Printer Error: ${e.message || String(e)}`);
      setPrintStatus('FAILED');
    }
  };

  const handleSubmit = async (e?: React.FormEvent, approved = false) => {
    e?.preventDefault();
    setIsSubmitting(true);
    setError(null);
    let recordedCount = 0;

    try {
      const entries = isSplit
        ? paymentLines
        : [{ id: generateUUID(), method, amount, notes }];
      if (!entries.length) throw new Error('Add at least one payment method.');
      if (isSplit && entries.some((entry) => entry.method === 'PAYMENT_GATEWAY')) {
        throw new Error('Online gateway payments cannot be split. Use cash, POS, or bank transfer lines.');
      }
      const amounts = entries.map((entry) => Number(entry.amount));
      if (amounts.some((value) => !Number.isFinite(value) || value <= 0)) {
        throw new Error('Each payment amount must be greater than zero.');
      }
      if (entries.some((entry) => ['POS', 'BANK_TRANSFER'].includes(entry.method) && !entry.notes.trim())) {
        throw new Error('Enter a receipt number or transfer reference for each POS or bank transfer line.');
      }
      const totalAmount = amounts.reduce((sum, value) => sum + value, 0);

      if (!isDeposit && outstandingBalance <= 0.01) {
        throw new Error(hasCreditBalance ? 'No payment is due. This folio has available guest credit.' : 'No outstanding balance is due.');
      }

      if (!isDeposit && totalAmount > outstandingBalance + 0.01) {
        throw new Error('Payment amount cannot exceed the outstanding balance');
      }

      if (!approved) {
        setReviewOpen(true);
        return;
      }

      const isGateway = !isSplit && !isDeposit && method === 'PAYMENT_GATEWAY';
      
      let paymentId = null;
      let approvalRequestId: string | null = null;

      if (isGateway) {
        if (isDesktopMode) {
          throw new Error('Online payment gateway is unavailable in offline desktop mode. Use cash, card, transfer, or room-charge settlement.');
        }
        const endpoint = '/api/v1/payments/online/initialize';
        const payload = {
          folioId: folio.id,
          amount: totalAmount,
          currency: folio.currency,
          ...(auditOverrideReason.trim() ? { nightAuditOverrideReason: auditOverrideReason.trim() } : {})
        };

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || data.error || 'Failed to process payment gateway');

        if (data.data?.authorizationUrl) {
          window.location.href = data.data.authorizationUrl;
          return;
        }
        paymentId = data.data?.payment?.id;
      } else {
        for (const entry of entries) {
          const payload = {
            amount: Number(entry.amount),
            currency: folio.currency,
            method: entry.method,
            notes: entry.notes,
            reference: entry.notes || undefined,
            idempotencyKey: generateUUID(),
            ...(eventInvoiceId ? { eventInvoiceId } : {}),
            ...(auditOverrideReason.trim() ? { nightAuditOverrideReason: auditOverrideReason.trim() } : {})
          };
          const res = isDeposit
            ? await provider.folios.addDeposit(folio.id, { ...payload, reference: entry.notes })
            : await provider.folios.addPayment(folio.id, payload);
          if (res === false || res?.success === false) {
            throw new Error(res?.error?.message || res?.error || `Failed to record ${entry.method} payment`);
          }
          paymentId = res.data?.payment?.id || (res.data?.status === 'PENDING_APPROVAL' ? 'pending-approval' : 'pending-sync');
          if (res.data?.status === 'PENDING_APPROVAL') approvalRequestId = res.data.approvalId || 'pending';
          recordedCount += 1;
        }
      }

      await queryClient.invalidateQueries({ queryKey: ['reservation', folio.reservationId] });
      if (approvalRequestId) setPendingApprovalId(approvalRequestId);
      setSuccessPaymentId(paymentId);
      onPaymentSuccess?.();
      if (!approvalRequestId && !isDeposit) {
        triggerPrint(paymentId, totalAmount, isSplit ? 'SPLIT' : method, isSplit ? entries.map((entry) => `${entry.method}: ${entry.notes || 'payment'}`).join(' · ') : notes);
      }
    } catch (err: any) {
      const message = recordedCount > 0
        ? `${err.message || 'A payment line failed'} ${recordedCount} payment${recordedCount === 1 ? '' : 's'} already recorded; verify the folio before retrying the remaining amount.`
        : err.message || 'Failed to record payment';
      setError(message.includes('Night audit') || message.includes('NIGHT_AUDIT')
        ? `${message} Supervisors may enter an override reason below.`
        : message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const paymentMethods = [
    { id: 'CASH', label: 'Cash', icon: Banknote, color: 'text-emerald-300', bg: 'bg-emerald-500/15 border-emerald-400/25', active: 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100' },
    { id: 'POS', label: 'POS Terminal', icon: CreditCard, color: 'text-cyan-300', bg: 'bg-cyan-500/15 border-cyan-400/25', active: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100' },
    { id: 'BANK_TRANSFER', label: 'Bank Transfer', icon: Landmark, color: 'text-violet-300', bg: 'bg-violet-500/15 border-violet-400/25', active: 'border-violet-400/60 bg-violet-500/15 text-violet-100' },
    { id: 'PAYMENT_GATEWAY', label: 'Paystack Online', icon: ArrowUpRight, color: 'text-amber-300', bg: 'bg-amber-500/15 border-amber-400/25', active: 'border-amber-400/60 bg-amber-500/15 text-amber-100' },
  ];

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-[640px] flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<Banknote className="w-5 h-5" />}
          eyebrow={isDeposit ? 'Advance Deposit' : 'Folio Settlement'}
          title={isDeposit ? 'Receive Deposit' : 'Receive Payment'}
          subtitle={`Folio #${folio?.id?.slice(0, 8)?.toUpperCase() || ''}`}
          tone="emerald"
          badge={
            <span className={cn(
              'rounded-xl border px-3 py-1.5 text-xs font-bold tabular-nums',
              hasCreditBalance
                ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                : 'border-white/[0.1] bg-[#14161D] text-[#F8F6F0]',
            )}>
              {hasCreditBalance ? 'Credit ' : 'Due '}
              {folio?.currency} {(hasCreditBalance ? creditBalance : outstandingBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </span>
          }
          onClose={() => onOpenChange(false)}
        />

        <div className="px-6 py-6 relative overflow-y-auto flex-1">
          {error && (
            <FrontDeskModalCallout tone="rose" icon={<AlertCircle className="w-4 h-4" />} className="mb-5">
              {error}
            </FrontDeskModalCallout>
          )}
          {error?.includes('override reason') && (
            <div className="mb-5 space-y-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4">
              <Label className="text-xs font-bold uppercase tracking-wider text-amber-200">Supervisor override reason</Label>
              <Textarea
                value={auditOverrideReason}
                onChange={(e) => setAuditOverrideReason(e.target.value)}
                placeholder="Explain why this guest payment must be processed during audit (minimum 10 characters)"
                disabled={isSubmitting}
                className={FRONTDESK_TEXTAREA_CLASS}
              />
            </div>
          )}

          {!successPaymentId ? (
            <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.06] px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-white">Payment allocation</p>
                  <p className="text-xs text-slate-400">Use split payment when the guest pays with more than one method.</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSubmitting}
                  className="rounded-xl border-white/[0.12] bg-[#14161D] text-zinc-200 hover:bg-white/[0.08] hover:text-[#F8F6F0] shrink-0"
                  onClick={() => {
                    if (isSplit) {
                      setIsSplit(false);
                      setPaymentLines([]);
                    } else {
                      setIsSplit(true);
                      setPaymentLines([{ id: generateUUID(), method, amount, notes }]);
                    }
                  }}
                >
                  {isSplit ? 'Use one method' : 'Split payment'}
                </Button>
              </div>

              {!isSplit ? <>
              {/* Payment Method Selector Grid */}
              <div className="space-y-2.5">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Payment Method</Label>
                <div className="grid grid-cols-2 gap-3">
                  {paymentMethods.filter((m) => (!isDeposit || m.id !== 'PAYMENT_GATEWAY') && (!isDesktopMode || m.id !== 'PAYMENT_GATEWAY')).map((m) => {
                    const isSelected = method === m.id;
                    const Icon = m.icon;
                    return (
                      <button
                        type="button"
                        key={m.id}
                        disabled={isSubmitting}
                        onClick={() => !isSubmitting && setMethod(m.id)}
                        className={cn(
                          'cursor-pointer rounded-xl border p-4 flex flex-col items-start gap-2.5 text-left transition-all',
                          isSelected
                            ? m.active
                            : 'border-white/[0.08] bg-[#14161D] hover:border-[#E5C17B]/35 hover:bg-white/[0.03]',
                          isSubmitting && 'opacity-50 pointer-events-none'
                        )}
                      >
                        <div className={cn('w-8 h-8 rounded-lg border flex items-center justify-center', m.bg, m.color)}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className={cn('font-semibold text-sm', isSelected ? 'text-white' : 'text-slate-300')}>
                          {m.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Amount Input */}
              <div className="space-y-2.5 bg-[#14161D] p-5 rounded-2xl border border-white/[0.08]">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Amount Received ({folio?.currency}){requireActualAmount ? ' — enter actual amount' : ''}
                </Label>
                <AmountInput
                  decimals={2}
                  currency={folio?.currency === 'NGN' ? '₦' : folio?.currency}
                  max={isDeposit ? undefined : outstandingBalance}
                  value={amount}
                  onValueChange={setAmount}
                  disabled={isSubmitting}
                  required
                  className={`${FRONTDESK_INPUT_CLASS} h-14 text-xl font-bold tabular-nums`}
                />
              </div>

              {/* Notes Input */}
              {method !== 'PAYMENT_GATEWAY' && (
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    {method === 'POS' ? 'POS Receipt Number' : method === 'BANK_TRANSFER' ? 'Transfer Reference' : 'Additional Notes'}
                  </Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={method === 'POS' ? 'e.g. 123456789' : 'Any details to record...'}
                    disabled={isSubmitting}
                    required={method === 'POS' || method === 'BANK_TRANSFER'}
                    className={`${FRONTDESK_TEXTAREA_CLASS} min-h-[92px] resize-none`}
                  />
                </div>
              )}
              </> : (
                <div className="space-y-4">
                  {paymentLines.map((line, index) => (
                    <div key={line.id} className="space-y-3.5 rounded-2xl border border-white/[0.08] bg-[#14161D] p-4">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Payment {index + 1}</Label>
                        {paymentLines.length > 1 && (
                          <Button type="button" variant="ghost" size="sm" disabled={isSubmitting} className="text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 h-7 px-2" onClick={() => setPaymentLines((current) => current.filter((item) => item.id !== line.id))}>Remove</Button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {paymentMethods.filter((item) => item.id !== 'PAYMENT_GATEWAY' && (!isDesktopMode || item.id !== 'PAYMENT_GATEWAY')).map((item) => {
                          const Icon = item.icon;
                          const selected = line.method === item.id;
                          return (
                            <Button
                              key={item.id}
                              type="button"
                              variant="outline"
                              disabled={isSubmitting}
                              onClick={() => setPaymentLines((current) => current.map((entry) => entry.id === line.id ? { ...entry, method: item.id } : entry))}
                              className={cn(
                                'justify-start gap-2 rounded-xl border-white/[0.1] bg-[#111216] text-zinc-300 hover:bg-white/[0.06] hover:text-[#F8F6F0]',
                                selected && 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                              )}
                            >
                              <Icon className="h-4 w-4" />{item.label}
                            </Button>
                          );
                        })}
                      </div>
                      <AmountInput decimals={2} currency={folio?.currency === 'NGN' ? '₦' : folio?.currency} max={isDeposit ? undefined : outstandingBalance} value={line.amount} onValueChange={(value) => setPaymentLines((current) => current.map((entry) => entry.id === line.id ? { ...entry, amount: value } : entry))} disabled={isSubmitting} required className={`${FRONTDESK_INPUT_CLASS} h-12 text-lg font-bold tabular-nums`} />
                      <Textarea value={line.notes} onChange={(event) => setPaymentLines((current) => current.map((entry) => entry.id === line.id ? { ...entry, notes: event.target.value } : entry))} placeholder={line.method === 'POS' ? 'POS receipt number' : line.method === 'BANK_TRANSFER' ? 'Transfer reference' : 'Optional notes'} disabled={isSubmitting} required={line.method === 'POS' || line.method === 'BANK_TRANSFER'} className={`${FRONTDESK_TEXTAREA_CLASS} min-h-[70px] resize-none`} />
                    </div>
                  ))}
                  <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setPaymentLines((current) => [...current, { id: generateUUID(), method: 'CASH', amount: '', notes: '' }])} className="w-full h-10 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]">Add another payment method</Button>
                  <div className="flex justify-between rounded-xl border border-white/[0.08] bg-[#14161D] px-4 py-3 text-sm font-bold text-[#F8F6F0] tabular-nums">
                    <span className="text-slate-400">Total received</span>
                    <span className="text-emerald-300">{folio?.currency} {paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-white/[0.08] flex justify-end gap-3">
                <DialogClose render={
                  <Button type="button" variant="outline" className="h-11 px-5 rounded-xl font-semibold border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white" disabled={isSubmitting}>
                    Cancel
                  </Button>
                } />
                <Button
                  type="submit"
                  disabled={isSubmitting || (isSplit ? !paymentLines.length || paymentLines.some((line) => !line.amount || Number(line.amount) <= 0) : !amount || Number(amount) <= 0)}
                  className="h-11 px-6 rounded-xl font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/40"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : method === 'PAYMENT_GATEWAY' ? (
                    <ArrowUpRight className="w-4 h-4 mr-2" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                  )}
                  {method === 'PAYMENT_GATEWAY' ? 'Initialize Gateway' : 'Record Payment'}
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col items-center justify-center py-6 text-center space-y-5">
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
                <CheckCircle2 className="w-8 h-8" />
              </div>

              <div>
                <h3 className="text-xl font-bold text-white tracking-tight">{pendingApprovalId ? 'Approval requested' : 'Payment Successful'}</h3>
                <p className="text-slate-400 mt-2 text-sm max-w-[300px] mx-auto">
                  {pendingApprovalId ? 'This advance deposit is awaiting approval before it is applied to the folio.' : <>The {isDeposit ? 'deposit' : 'payment'} of <span className="font-bold text-emerald-300 tabular-nums">{folio?.currency} {(isSplit ? paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) : Number(amount)).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> has been securely recorded to the folio.</>}
                </p>
              </div>

              <div className="w-full max-w-sm p-3.5 bg-[#14161D] border border-white/[0.08] rounded-xl flex flex-col items-center gap-2">
                <p className="text-xs font-medium text-slate-300">
                  {pendingApprovalId && 'Awaiting approval-center review'}
                  {!pendingApprovalId && printStatus === 'PRINTING' && 'Printing Payment Receipt...'}
                  {!pendingApprovalId && printStatus === 'SUCCESS' && 'Payment Receipt Printed'}
                  {!pendingApprovalId && printStatus === 'FAILED' && 'Printer Unavailable'}
                  {!pendingApprovalId && printStatus === 'IDLE' && 'Skipped Printing'}
                </p>
                {printStatus === 'FAILED' && successPaymentId && (
                  <Button variant="outline" size="sm" onClick={() => triggerPrint(successPaymentId, isSplit ? paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) : Number(amount), isSplit ? 'SPLIT' : method, isSplit ? paymentLines.map((line) => `${line.method}: ${line.notes || 'payment'}`).join(' · ') : notes)} className="h-8 text-xs rounded-full border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]">
                    Retry Hardware Print
                  </Button>
                )}
              </div>

              <div className="w-full max-w-sm space-y-2.5 pt-2">
                {!HardwareBridge.isAvailable() && (
                  <Button
                    onClick={() => window.open(`/frontdesk/payments/${successPaymentId}/receipt`, '_blank')}
                    className="w-full h-12 rounded-xl font-bold bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] text-sm flex items-center justify-between px-5"
                  >
                    <span className="flex items-center"><Receipt className="w-4 h-4 mr-2.5 text-indigo-200" /> Print A4 Receipt</span>
                    <ChevronRight className="w-4 h-4 text-indigo-200" />
                  </Button>
                )}
                <Button
                  onClick={() => { setSuccessPaymentId(null); onOpenChange(false); }}
                  variant="outline"
                  className="w-full h-12 rounded-xl font-bold border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white"
                >
                  Return to Reservation
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
    <FrontDeskReviewDialog
      open={reviewOpen}
      onOpenChange={setReviewOpen}
      title={isDeposit ? 'Review advance deposit' : 'Review payment'}
      subtitle="Confirm the amount, destination folio, and payment method before posting."
      items={[
        { label: 'Guest', value: `${folio?.reservation?.primaryGuest?.firstName || ''} ${folio?.reservation?.primaryGuest?.lastName || ''}`.trim() || 'Guest' },
        { label: 'Folio', value: `#${folio?.id?.slice(0, 8)?.toUpperCase() || '—'}` },
        { label: 'Amount', value: `${folio?.currency || 'NGN'} ${(isSplit ? paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) : Number(amount) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`, tone: 'positive' },
        { label: 'Method', value: isSplit ? paymentLines.map((line) => line.method.replaceAll('_', ' ')).join(' + ') : method.replaceAll('_', ' ') },
        { label: 'Reference', value: isSplit ? paymentLines.map((line) => line.notes).filter(Boolean).join(' · ') || 'Not supplied' : notes || 'Not supplied' },
      ]}
      note="This action records a financial ledger entry and may be queued for cloud synchronization or approval. Review the details before continuing."
      confirmLabel={isDeposit ? 'Post deposit' : 'Post payment'}
      tone="warning"
      onConfirm={() => handleSubmit(undefined, true)}
    />
    </>
  );
}
