'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogClose } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Loader2, CreditCard, Banknote, Landmark, Receipt, CheckCircle2, ChevronRight, AlertCircle, ArrowUpRight } from 'lucide-react';
import { cn, generateUUID } from '@/lib/utils';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
    { id: 'CASH', label: 'Cash', icon: Banknote, color: 'text-emerald-600', bg: 'bg-emerald-100', border: 'border-emerald-200' },
    { id: 'POS', label: 'POS Terminal', icon: CreditCard, color: 'text-blue-600', bg: 'bg-blue-100', border: 'border-blue-200' },
    { id: 'BANK_TRANSFER', label: 'Bank Transfer', icon: Landmark, color: 'text-purple-600', bg: 'bg-purple-100', border: 'border-purple-200' },
    { id: 'PAYMENT_GATEWAY', label: 'Paystack Online', icon: ArrowUpRight, color: 'text-orange-600', bg: 'bg-orange-100', border: 'border-orange-200' },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[650px] p-0 overflow-hidden bg-slate-50/50 rounded-2xl flex flex-col max-h-[90vh]">
        <div className="bg-white px-6 pt-6 pb-4 border-b border-slate-100 relative shrink-0">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
                <Banknote className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle className="text-xl">Receive Payment</DialogTitle>
                <DialogDescription className="text-slate-500 mt-1">
                  Process transaction for Folio <span className="font-mono text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">#{folio?.id?.slice(0,8)?.toUpperCase()}</span>
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          
          {/* Balance Chip */}
          <div className="absolute top-6 right-6 text-right">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">{hasCreditBalance ? 'Credit available' : 'Balance due'}</p>
            <p className={cn('font-black text-xl tracking-tight', hasCreditBalance ? 'text-emerald-700' : 'text-slate-800')}>
              {folio?.currency} {(hasCreditBalance ? creditBalance : outstandingBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        <div className="px-6 py-6 bg-slate-50/50 relative overflow-y-auto flex-1">
          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-100 text-red-700 rounded-xl flex items-start gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-500" />
              <p className="text-sm font-medium leading-relaxed">{error}</p>
            </div>
          )}
          {error?.includes('override reason') && <div className="mb-6 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4"><Label className="text-amber-900">Supervisor override reason</Label><Textarea value={auditOverrideReason} onChange={(e) => setAuditOverrideReason(e.target.value)} placeholder="Explain why this guest payment must be processed during audit (minimum 10 characters)" disabled={isSubmitting} /></div>}

          {!successPaymentId ? (
            <form onSubmit={handleSubmit} className="space-y-6">
              
              <div className="flex items-center justify-between rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-slate-700">Payment allocation</p>
                  <p className="text-xs text-slate-500">Use split payment when the guest pays with more than one method.</p>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={isSubmitting} onClick={() => {
                  if (isSplit) {
                    setIsSplit(false);
                    setPaymentLines([]);
                  } else {
                    setIsSplit(true);
                    setPaymentLines([{ id: generateUUID(), method, amount, notes }]);
                  }
                }}>
                  {isSplit ? 'Use one method' : 'Split payment'}
                </Button>
              </div>

              {!isSplit ? <>
              {/* Payment Method Selector Grid */}
              <div className="space-y-3">
                <Label className="text-sm font-bold text-slate-700">Payment Method</Label>
                <div className="grid grid-cols-2 gap-3">
                    {paymentMethods.filter((m) => (!isDeposit || m.id !== 'PAYMENT_GATEWAY') && (!isDesktopMode || m.id !== 'PAYMENT_GATEWAY')).map((m) => {
                    const isSelected = method === m.id;
                    const Icon = m.icon;
                    return (
                      <div 
                        key={m.id}
                        onClick={() => !isSubmitting && setMethod(m.id)}
                        className={cn(
                          "cursor-pointer rounded-xl border p-4 flex flex-col items-start gap-3 transition-all",
                          isSelected 
                            ? `border-${m.bg.split('-')[1]}-500 bg-white shadow-[0_0_0_2px] shadow-${m.bg.split('-')[1]}-100` 
                            : "border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300",
                          isSubmitting && "opacity-50 pointer-events-none"
                        )}
                      >
                        <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center", m.bg, m.color)}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className={cn("font-semibold text-sm", isSelected ? "text-slate-900" : "text-slate-600")}>
                          {m.label}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Amount Input */}
              <div className="space-y-3 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <Label className="text-sm font-bold text-slate-700">Amount Received ({folio?.currency}){requireActualAmount ? ' — enter actual amount' : ''}</Label>
                <div>
                  <AmountInput
                    decimals={2}
                    currency={folio?.currency === 'NGN' ? '₦' : folio?.currency}
                    max={isDeposit ? undefined : outstandingBalance}
                    value={amount}
                    onValueChange={setAmount}
                    disabled={isSubmitting}
                    required
                    className="h-14 text-xl font-bold bg-slate-50 border-slate-200 rounded-xl focus-visible:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Notes Input */}
              {method !== 'PAYMENT_GATEWAY' && (
                <div className="space-y-3">
                  <Label className="text-sm font-bold text-slate-700">
                    {method === 'POS' ? 'POS Receipt Number' : method === 'BANK_TRANSFER' ? 'Transfer Reference' : 'Additional Notes'}
                  </Label>
                  <Textarea 
                    value={notes} 
                    onChange={(e) => setNotes(e.target.value)} 
                    placeholder={method === 'POS' ? 'e.g. 123456789' : 'Any details to record...'}
                    disabled={isSubmitting}
                    required={method === 'POS' || method === 'BANK_TRANSFER'}
                    className="min-h-[100px] resize-none rounded-xl border-slate-200 bg-white focus-visible:ring-emerald-500"
                  />
                </div>
              )}
              </> : (
                <div className="space-y-4">
                  {paymentLines.map((line, index) => (
                    <div key={line.id} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <div className="flex items-center justify-between">
                        <Label className="text-sm font-bold text-slate-700">Payment {index + 1}</Label>
                        {paymentLines.length > 1 && <Button type="button" variant="ghost" size="sm" disabled={isSubmitting} onClick={() => setPaymentLines((current) => current.filter((item) => item.id !== line.id))}>Remove</Button>}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {paymentMethods.filter((item) => item.id !== 'PAYMENT_GATEWAY' && (!isDesktopMode || item.id !== 'PAYMENT_GATEWAY')).map((item) => {
                          const Icon = item.icon;
                          const selected = line.method === item.id;
                          return <Button key={item.id} type="button" variant="outline" disabled={isSubmitting} onClick={() => setPaymentLines((current) => current.map((entry) => entry.id === line.id ? { ...entry, method: item.id } : entry))} className={cn('justify-start gap-2', selected && 'border-emerald-500 bg-emerald-50 text-emerald-700')}><Icon className="h-4 w-4" />{item.label}</Button>;
                        })}
                      </div>
                      <AmountInput decimals={2} currency={folio?.currency === 'NGN' ? '₦' : folio?.currency} max={isDeposit ? undefined : outstandingBalance} value={line.amount} onValueChange={(value) => setPaymentLines((current) => current.map((entry) => entry.id === line.id ? { ...entry, amount: value } : entry))} disabled={isSubmitting} required className="h-12 text-lg font-bold bg-slate-50 border-slate-200 rounded-xl" />
                      <Textarea value={line.notes} onChange={(event) => setPaymentLines((current) => current.map((entry) => entry.id === line.id ? { ...entry, notes: event.target.value } : entry))} placeholder={line.method === 'POS' ? 'POS receipt number' : line.method === 'BANK_TRANSFER' ? 'Transfer reference' : 'Optional notes'} disabled={isSubmitting} required={line.method === 'POS' || line.method === 'BANK_TRANSFER'} className="min-h-[70px] resize-none rounded-xl border-slate-200" />
                    </div>
                  ))}
                  <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setPaymentLines((current) => [...current, { id: generateUUID(), method: 'CASH', amount: '', notes: '' }])} className="w-full">Add another payment method</Button>
                  <div className="flex justify-between rounded-xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-700"><span>Total received</span><span>{folio?.currency} {paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
                <DialogClose render={
                  <Button type="button" variant="outline" className="h-12 px-6 rounded-xl font-semibold border-slate-200" disabled={isSubmitting}>
                    Cancel
                  </Button>
                } />
                <Button 
                  type="submit" 
                  disabled={isSubmitting || (isSplit ? !paymentLines.length || paymentLines.some((line) => !line.amount || Number(line.amount) <= 0) : !amount || Number(amount) <= 0)}
                  className="h-12 px-8 rounded-xl font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                  ) : method === 'PAYMENT_GATEWAY' ? (
                    <ArrowUpRight className="w-5 h-5 mr-2" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 mr-2" />
                  )}
                  {method === 'PAYMENT_GATEWAY' ? 'Initialize Gateway' : 'Record Payment'}
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col items-center justify-center py-8 text-center space-y-6">
              <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center shadow-inner relative">
                <div className="absolute inset-0 rounded-full border-4 border-emerald-50 animate-ping"></div>
                <CheckCircle2 className="w-10 h-10 text-emerald-600 relative z-10" />
              </div>
              
              <div>
                <h3 className="text-2xl font-bold text-slate-900 tracking-tight">{pendingApprovalId ? 'Approval requested' : 'Payment Successful'}</h3>
                <p className="text-slate-500 mt-2 text-sm max-w-[280px] mx-auto">
                  {pendingApprovalId ? 'This advance deposit is awaiting approval before it is applied to the folio.' : <>The {isDeposit ? 'deposit' : 'payment'} of <span className="font-bold text-slate-700">{folio?.currency} {(isSplit ? paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) : Number(amount)).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> has been securely recorded to the folio.</>}
                </p>
              </div>

              <div className="w-full max-w-sm mt-2 mb-4 p-4 bg-slate-50 border border-slate-100 rounded-xl flex flex-col items-center gap-2">
                <p className="text-sm font-medium text-slate-600">
                  {pendingApprovalId && 'Awaiting approval-center review'}
                  {!pendingApprovalId && printStatus === 'PRINTING' && 'Printing Payment Receipt...'}
                  {!pendingApprovalId && printStatus === 'SUCCESS' && 'Payment Receipt Printed'}
                  {!pendingApprovalId && printStatus === 'FAILED' && 'Printer Unavailable'}
                  {!pendingApprovalId && printStatus === 'IDLE' && 'Skipped Printing'}
                </p>
                {printStatus === 'FAILED' && successPaymentId && (
                  <Button variant="outline" size="sm" onClick={() => triggerPrint(successPaymentId, isSplit ? paymentLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) : Number(amount), isSplit ? 'SPLIT' : method, isSplit ? paymentLines.map((line) => `${line.method}: ${line.notes || 'payment'}`).join(' · ') : notes)} className="h-8 text-xs rounded-full">
                    Retry Hardware Print
                  </Button>
                )}
              </div>
              
              <div className="w-full max-w-sm space-y-3 pt-4">
                {!HardwareBridge.isAvailable() && (
                  <Button 
                    onClick={() => window.open(`/frontdesk/payments/${successPaymentId}/receipt`, '_blank')} 
                    className="w-full h-14 rounded-xl font-bold bg-slate-900 hover:bg-slate-800 text-lg flex items-center justify-between px-6"
                  >
                    <span className="flex items-center"><Receipt className="w-5 h-5 mr-3 text-slate-400" /> Print A4 Receipt</span>
                    <ChevronRight className="w-5 h-5 text-slate-400" />
                  </Button>
                )}
                <Button 
                  onClick={() => { setSuccessPaymentId(null); onOpenChange(false); }} 
                  variant="outline" 
                  className="w-full h-14 rounded-xl font-bold border-slate-200 text-slate-600"
                >
                  Return to Reservation
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
