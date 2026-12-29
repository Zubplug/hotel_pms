'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { format } from 'date-fns';
import { PlusCircle, Wallet, ArrowRightLeft, CornerDownRight, Printer, Receipt, TrendingUp } from 'lucide-react';
import { AddPaymentDialog } from './AddPaymentDialog';
import { FrontDeskAddPaymentDialog } from '../frontdesk/FrontDeskAddPaymentDialog';
import { FrontDeskQuickCheckoutDialog } from '../frontdesk/FrontDeskQuickCheckoutDialog';
import { usePathname } from 'next/navigation';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { formatRoomNumber } from '@/lib/format-room';
import { getFolioBalance } from '@/lib/finance/folio-balance';
import { GuestFolioTransferDialog } from './GuestFolioTransferDialog';

export function FolioSection({ reservation, readOnly = false, darkMode = false, onCorrectPayment }: { reservation: any; readOnly?: boolean; darkMode?: boolean; onCorrectPayment?: (payment: any) => void }) {
  const pathname = usePathname();
  const isFrontDesk = pathname.startsWith('/frontdesk');
  const isDarkReservation = darkMode || pathname.startsWith('/reservations');
  const [isAddPaymentOpen, setIsAddPaymentOpen] = useState(false);
  const [isCheckOutOpen, setIsCheckOutOpen] = useState(false);
  const [isGuestFolioTransferOpen, setIsGuestFolioTransferOpen] = useState(false);
  
  

  // For MVP, we assume 1 folio per reservation
  const folio = reservation.folios?.[0];

  if (!folio) {
    return (
      <Card className="mt-6 border-dashed">
        <CardContent className="p-8 text-center text-muted-foreground">
          No folio initialized for this reservation yet.
        </CardContent>
      </Card>
    );
  }

  const formatCurrency = (amount: number | string) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: folio.currency || 'NGN' }).format(Number(amount));
  };

  const isClosed = folio.status === 'CLOSED';

  const totalCharges = Number(folio.totalCharges || 0);
  // totalPayments is the persisted source of truth for money received. Advance
  // deposits are included when they are recorded locally and when they sync;
  // adding credit amounts here would count every deposit twice.
  const totalPayments = Number(folio.totalPayments || 0);
  const position = getFolioBalance(folio);
  const outstandingBalance = position.debit;
  const hasDebt = outstandingBalance > 0.01;
  const folioAvailableCredit = Number(folio.availableCredit || 0);
  const availableCreditAmount = Math.max(folioAvailableCredit, position.credit);
  const folioSurface = isDarkReservation
    ? 'reservation-folio-dark border-white/[0.08] bg-[#101b2f] text-slate-100 shadow-2xl shadow-black/30'
    : 'border-slate-200 bg-white shadow-lg shadow-slate-200/50';


  // Build a set of payment IDs that are the raw "backing" record for an advance
  // deposit credit. These are created simultaneously with the FolioCredit record
  // and should NOT appear as a separate ledger row — the credit row already
  // represents the same money. We match by same idempotencyKey suffix convention
  // (server uses `dep_pay_${key}`) or by same amount + within 10s of the credit.
  const advanceDepositPaymentIds = new Set<string>();
  const findAdvanceDepositPayment = (credit: any) => (folio.payments || []).find((payment: any) => {
    const exactDepositLink = credit.idempotencyKey
      && payment.idempotencyKey === `dep_pay_${credit.idempotencyKey}`;
    const creditTime = new Date(credit.createdAt || 0).getTime();
    const paymentTime = new Date(payment.createdAt || 0).getTime();
    const sameAmount = Math.abs(Number(payment.amount)) === Math.abs(Number(credit.amount));
    const withinWindow = Math.abs(paymentTime - creditTime) < 10000;
    return exactDepositLink || (sameAmount && withinWindow && !credit.idempotencyKey && !payment.idempotencyKey);
  });

  (folio.credits || []).forEach((credit: any) => {
    const payment = findAdvanceDepositPayment(credit);
    if (payment) advanceDepositPaymentIds.add(payment.id);
  });

  // Desktop stores payments in the folio payments collection while some
  // cloud responses also mirror them in items[]. Keep one visible row per
  // payment so offline and online reservation details agree.
  // Exclude PAYMENT-type items that duplicate a credit row (e.g. offline items
  // written alongside the credit in TransactionsJson). Voided folio items are
  // retained by the API for audit history but must not appear in the active
  // guest ledger or contribute to the displayed transaction count.
  const ledgerItems = [
    ...(folio.items || []).filter((item: any) => !item.voidedAt && (item.type !== 'PAYMENT' || item.source === 'CITY_LEDGER')),
    ...(folio.payments || [])
      .filter((payment: any) => !advanceDepositPaymentIds.has(payment.id))
      .map((payment: any) => ({
        id: 'payment-' + payment.id,
        amount: Number(payment.amount || 0) * -1,
        type: 'PAYMENT',
        description: payment.description || (payment.method === 'GUEST_CREDIT' ? 'Applied guest credit' : `${payment.method || 'Folio'} payment`),
        createdAt: payment.createdAt,
        status: payment.status,
        method: payment.method,
        reference: payment.reference,
        paymentId: payment.id,
      })),
    ...(folio.credits || []).map((credit: any) => ({
      id: 'credit-' + credit.id,
      amount: Number(credit.amount || 0) * -1,
      type: credit.type || 'ADVANCE_DEPOSIT',
      description: (credit.type === 'CREDIT_ADJUSTMENT' ? 'Folio credit' : 'Advance deposit')
        + (credit.method ? ' (' + credit.method + ')' : '')
        + (credit.reference ? ' — ' + credit.reference : ''),
      createdAt: credit.createdAt,
      creditStatus: credit.status,
      creditRemainingAmount: credit.remainingAmount,
      paymentId: findAdvanceDepositPayment(credit)?.id,
      advanceDepositPayment: findAdvanceDepositPayment(credit),
    })),
  ].sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  const dateKey = (value: any) => {
    if (!value) return null;
    if (typeof value === 'string') {
      const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
      if (match) return match[1];
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  };
  const currentBusinessDate = dateKey(reservation.property?.businessDate || reservation.businessDate || folio.property?.businessDate);
  const canCorrectAdvanceDeposit = (item: any, payment: any) => {
    if (item.type !== 'ADVANCE_DEPOSIT' || !payment || payment.status !== 'COMPLETED') return false;
    // A deposit may only be corrected before any part of its credit is used.
    if (!['AVAILABLE', 'PENDING_SYNC'].includes(String(item.creditStatus).toUpperCase())
      || Number(item.creditRemainingAmount) < Number(item.amount * -1) - 0.01) return false;
    // Deposit corrections are same-business-day controls. Once the date rolls,
    // the deposit is part of the closed accounting record and is not editable.
    const depositBusinessDate = dateKey((folio.credits || []).find((credit: any) => `credit-${credit.id}` === item.id)?.businessDate);
    return Boolean(currentBusinessDate && (payment.businessDate || reservation.businessDate) && dateKey(payment.businessDate || reservation.businessDate) === currentBusinessDate
      && (!depositBusinessDate || depositBusinessDate === currentBusinessDate));
  };

  const findLinkedPayment = (item: any) => item.paymentId
    ? folio.payments.find((payment: any) => payment.id === item.paymentId) || null
    : null;

  const printFolio = async () => {
    const transactions = ledgerItems.map((entry: any) => ({
      date: new Date(entry.createdAt || 0).toISOString(),
      description: entry.description || transactionLabel(entry.type),
      reference: entry.reference || null,
      debitAmount: Number(entry.amount || 0) > 0 ? Number(entry.amount) : 0,
      creditAmount: Number(entry.amount || 0) < 0 ? Math.abs(Number(entry.amount)) : 0,
      runningBalance: 0,
    }));
    const guestName = reservation.primaryGuest
      ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`
      : 'Guest';
    const roomNumber = formatRoomNumber(reservation.reservationRooms?.[0]?.room?.number) || 'N/A';

    if (isFrontDesk && HardwareBridge.isAvailable()) {
      const result = await HardwareBridge.printGuestFolio({
        guestName,
        roomNumber,
        folioNumber: folio.id.substring(0, 8).toUpperCase(),
        arrivalDate: reservation.checkIn,
        departureDate: reservation.checkOut,
        transactions,
        totalCharges,
        totalPayments,
        balanceDue: Number(folio.balance || 0),
        currency: folio.currency || 'NGN',
        propertyName: reservation.property?.name || '',
        printedAt: new Date().toISOString(),
      });
      if (!result?.error) return;
    }
    window.print();
  };

  const renderItemActions = (item: any) => {
    if (readOnly) return null;
    const linkedPayment = findLinkedPayment(item);
    if (!linkedPayment) {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            onClick={printFolio}
          >
            <Printer className="mr-1 h-3 w-3" /> Print folio
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {(linkedPayment.status === 'COMPLETED' || linkedPayment.status === 'REFUNDED') && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-blue-700 hover:bg-blue-50 hover:text-blue-800"
            onClick={async () => {
              if (isFrontDesk) {
                try {
                  await HardwareBridge.printPaymentReceipt({
                    receiptNumber: linkedPayment.reference || linkedPayment.id.substring(0, 8).toUpperCase(),
                    guestName: reservation.primaryGuest ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}` : 'Guest',
                    roomNumber: formatRoomNumber(reservation.reservationRooms?.[0]?.room?.number) || 'N/A',
                    folioNumber: folio.id.substring(0, 8).toUpperCase(),
                    amountPaid: Math.abs(Number(linkedPayment.amount)),
                    paymentMethod: linkedPayment.method || 'CASH',
                    paymentReference: linkedPayment.reference,
                    previousBalance: 0,
                    remainingBalance: Number(folio.balance),
                    cashierName: 'Staff',
                    currency: folio.currency || 'NGN',
                    propertyName: '',
                    printedAt: new Date().toISOString(),
                  });
                } catch {
                  window.open(`/frontdesk/payments/${linkedPayment.id}/receipt`, '_blank');
                }
              } else {
                window.open(`/payments/${linkedPayment.id}/receipt`, '_blank');
              }
            }}
          >
            <Printer className="mr-1 h-3 w-3" /> Reprint receipt
          </Button>
        )}
        {onCorrectPayment && canCorrectAdvanceDeposit(item, linkedPayment) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-amber-700 hover:bg-amber-50 hover:text-amber-800"
            onClick={() => onCorrectPayment(linkedPayment)}
          >
            Correct advance deposit
          </Button>
        )}
      </div>
    );
  };

  const transactionLabel = (type: string) => ({
    ADVANCE_DEPOSIT: 'Advance payment',
    PAYMENT: 'Payment received',
    CHARGE: 'Charge',
    ROOM_CHARGE: 'Room charge',
    TAX: 'Tax',
    DISCOUNT: 'Discount',
    REFUND: 'Refund',
  }[type] || type.replaceAll('_', ' '));

  return (
    <>
      <Card className={`mt-6 overflow-hidden rounded-2xl ${folioSurface}`}>
        <CardHeader className="flex flex-col gap-5 border-b border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 px-5 py-5 text-white sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
              <Receipt className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <CardTitle className="text-lg font-bold sm:text-xl">
                {folio.type === 'CITY_LEDGER' ? 'Corporate Shared Folio' : 'Folio Ledger'}
              </CardTitle>
              <p className="mt-0.5 truncate text-xs text-slate-300">
                {folio.type === 'CITY_LEDGER' ? 'Shared charges, payments and credits for this corporate account' : 'Charges, payments and credits for this stay'}
              </p>
            </div>
            <Badge className="shrink-0 border-white/20 bg-white/10 text-white uppercase" variant="outline">
              {folio.type === 'CITY_LEDGER' ? 'CORPORATE SHARED' : folio.status}
            </Badge>
          </div>
          {!readOnly && <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">
            {!isClosed && folio.type !== 'CITY_LEDGER' && (
              <>
                {isFrontDesk ? (
                  <Button
                    size="sm"
                    className="whitespace-nowrap bg-white text-slate-900 hover:bg-slate-100 shrink-0"
                    onClick={() => setIsAddPaymentOpen(true)}
                  >
                    <Wallet className="w-4 h-4 mr-2" /> Receive Payment
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="whitespace-nowrap bg-white text-slate-900 hover:bg-slate-100 shrink-0"
                    onClick={() => setIsAddPaymentOpen(true)}
                  >
                    <PlusCircle className="w-4 h-4 mr-2" /> Add Payment
                  </Button>
                )}
              </>
            )}
            {isFrontDesk && reservation.status === 'CHECKED_IN' && !isClosed && (
              <Button
                size="sm"
                variant="outline"
                className="whitespace-nowrap shrink-0 border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                onClick={() => setIsCheckOutOpen(true)}
              >
                <ArrowRightLeft className="w-4 h-4 mr-2" /> Check Out
              </Button>
            )}
            {isFrontDesk && !isClosed && folio.type !== 'CITY_LEDGER' && availableCreditAmount > 0.01 && (
              <Button size="sm" variant="outline" className="whitespace-nowrap shrink-0 border-cyan-200/40 bg-cyan-400/10 text-cyan-100 hover:bg-cyan-400/20 hover:text-white" onClick={() => setIsGuestFolioTransferOpen(true)}>
                <ArrowRightLeft className="mr-2 h-4 w-4" /> Transfer credit
              </Button>
            )}
          </div>}
        </CardHeader>
        <CardContent className="p-0">
          <div className={`border-b p-4 sm:p-6 ${isDarkReservation ? 'border-white/[0.08] bg-[#172437]' : 'bg-slate-50'}`}>
            <div className={`rounded-2xl border p-5 shadow-sm ${hasDebt ? 'border-rose-400/35 bg-rose-500/[0.14]' : 'border-emerald-400/25 bg-emerald-500/[0.12]'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className={`text-xs font-bold uppercase tracking-[0.16em] ${hasDebt ? 'text-rose-300' : 'text-emerald-300'}`}>{hasDebt ? 'Debt outstanding' : 'Fully Settled'}</p>
                  {hasDebt && <p className="mt-1 text-3xl font-black tracking-tight tabular-nums text-rose-200 sm:text-4xl">{formatCurrency(outstandingBalance)}</p>}
                </div>
                <Badge className={`px-3 py-1 ${hasDebt ? 'border-rose-300/35 bg-rose-500/20 text-rose-200' : 'border-emerald-300/25 bg-emerald-500/15 text-emerald-200'}`} variant="outline">
                  {hasDebt ? 'Payment required' : 'No balance due'}
                </Badge>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className={`rounded-xl border p-4 ${isDarkReservation ? 'border-white/[0.08] bg-white/[0.04]' : 'border-slate-200 bg-white'}`}>
                <div className="flex items-center gap-2 text-slate-400"><TrendingUp className="h-4 w-4" /><p className="text-xs font-bold uppercase tracking-wider">Charges</p></div>
                <p className={`mt-2 text-xl font-bold tabular-nums ${isDarkReservation ? 'text-white' : 'text-slate-900'}`}>{formatCurrency(totalCharges)}</p>
              </div>
              <div className={`rounded-xl border p-4 ${isDarkReservation ? 'border-emerald-300/20 bg-emerald-300/[0.08]' : 'border-emerald-100 bg-emerald-50/60'}`}>
                <div className="flex items-center gap-2 text-emerald-300"><Wallet className="h-4 w-4" /><p className="text-xs font-bold uppercase tracking-wider">Payments received</p></div>
                <p className="mt-2 text-xl font-bold tabular-nums text-emerald-300">{formatCurrency(totalPayments)}</p>
              </div>
              <div className={`rounded-xl border p-4 ${isDarkReservation ? 'border-sky-300/20 bg-sky-300/[0.08]' : 'border-blue-100 bg-blue-50/60'}`}>
                <div className={`flex items-center gap-2 ${isDarkReservation ? 'text-sky-300' : 'text-blue-700'}`}><CornerDownRight className="h-4 w-4" /><p className="text-xs font-bold uppercase tracking-wider">{isClosed ? 'Settlement state' : 'Credit available'}</p></div>
                <p className={`mt-2 text-xl font-bold tabular-nums ${isDarkReservation ? 'text-sky-200' : 'text-blue-700'}`}>{isClosed ? 'Closed' : formatCurrency(availableCreditAmount)}</p>
                {isClosed && <p className="mt-1 text-xs text-slate-400">No further credit actions</p>}
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div><h3 className={`font-bold ${isDarkReservation ? 'text-white' : 'text-slate-900'}`}>Transaction history</h3><p className="text-xs text-slate-400">{ledgerItems.length} posted transaction{ledgerItems.length === 1 ? '' : 's'}</p></div>
              <span className="text-xs font-medium text-slate-400">All amounts in {folio.currency || 'NGN'}</span>
            </div>
            <div className={`hidden overflow-x-auto rounded-xl border md:block ${isDarkReservation ? 'border-white/[0.08]' : 'border-slate-200'}`}>
            <table className="w-full min-w-[920px] table-auto text-left text-sm">
              <thead className={`border-b text-[11px] font-bold uppercase tracking-wider ${isDarkReservation ? 'border-white/[0.08] bg-[#111d31] text-slate-500' : 'bg-slate-50 text-slate-500'}`}>
                <tr>
                  <th className="w-36 px-4 py-3">Date</th>
                  <th className="w-[44%] min-w-[320px] px-4 py-3">Transaction</th>
                  <th className={`w-36 px-4 py-3 text-right ${isDarkReservation ? 'text-rose-300' : 'text-rose-700'}`}>Debit</th>
                  <th className={`w-36 px-4 py-3 text-right ${isDarkReservation ? 'text-emerald-300' : 'text-emerald-700'}`}>Credit</th>
                  {!readOnly && <th className="w-40 px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className={`divide-y ${isDarkReservation ? 'divide-white/[0.06] bg-[#0f1b2e]' : 'divide-slate-100 bg-white'}`}>
                {ledgerItems.length === 0 ? (
                  <tr>
                    <td colSpan={readOnly ? 4 : 5} className="px-6 py-8 text-center text-muted-foreground">
                      No transactions recorded.
                    </td>
                  </tr>
                ) : (
                  ledgerItems.map((item: any) => {
                    const isDebit = item.amount > 0;
                    const absAmount = Math.abs(item.amount);

                    return (
                      <tr key={item.id} className={`transition-colors ${isDarkReservation ? 'hover:bg-white/[0.035]' : 'hover:bg-blue-50/40'}`}>
                        <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-500">
                          {format(new Date(item.createdAt), 'MMM d, h:mm a')}
                        </td>
                        <td className="min-w-0 px-4 py-4">
                          <div className="flex min-w-0 items-center gap-2">
                          <Badge variant={item.type === 'CHARGE' ? 'outline' : item.type === 'PAYMENT' ? 'default' : 'secondary'} className="shrink-0 whitespace-nowrap text-[10px]">
                            {transactionLabel(item.type)}
                          </Badge>
                          <p className={`min-w-0 flex-1 whitespace-normal break-normal font-medium leading-5 ${isDarkReservation ? 'text-slate-200' : 'text-slate-800'}`} title={item.description}>{item.description}</p>
                          {item.creditStatus && <Badge variant="secondary" className="shrink-0 text-[10px]">{item.creditStatus}</Badge>}
                          </div>
                        </td>
                        <td className={`whitespace-nowrap px-4 py-4 text-right font-bold tabular-nums ${isDarkReservation ? 'text-rose-300' : 'text-rose-700'}`}>
                          {isDebit ? formatCurrency(absAmount) : '—'}
                        </td>
                        <td className={`whitespace-nowrap px-4 py-4 text-right font-bold tabular-nums ${isDarkReservation ? 'text-emerald-300' : 'text-emerald-700'}`}>
                          {isDebit ? '—' : formatCurrency(absAmount)}
                        </td>
                        {!readOnly && <td className="w-40 px-4 py-4"><div className="flex justify-end">{renderItemActions(item)}</div></td>}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            </div>
            <div className="space-y-3 md:hidden">
              {ledgerItems.length === 0 ? <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No transactions recorded.</div> : ledgerItems.map((item: any) => {
                const isDebit = item.amount > 0;
                const absAmount = Math.abs(item.amount);
                return <div key={item.id} className={`rounded-xl border p-4 shadow-sm ${isDarkReservation ? 'border-white/[0.08] bg-[#0f1b2e]' : 'border-slate-200 bg-white'}`}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><Badge variant={item.type === 'CHARGE' ? 'outline' : item.type === 'PAYMENT' ? 'default' : 'secondary'} className="text-[10px]">{transactionLabel(item.type)}</Badge><p className={`mt-2 font-semibold ${isDarkReservation ? 'text-slate-100' : 'text-slate-900'}`}>{item.description}</p><p className="mt-1 text-xs text-slate-500">{format(new Date(item.createdAt), 'MMM d, yyyy · h:mm a')}</p></div><div className="shrink-0 text-right"><p className={`text-[10px] font-bold uppercase tracking-wider ${isDebit ? 'text-rose-300' : 'text-emerald-300'}`}>{isDebit ? 'Debit' : 'Credit'}</p><p className={`text-lg font-black tabular-nums ${isDebit ? 'text-rose-300' : 'text-emerald-300'}`}>{formatCurrency(absAmount)}</p></div></div>
                  {!readOnly && <div className="mt-3 border-t pt-3">{renderItemActions(item)}</div>}
                </div>;
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {!readOnly && <>
      {/* Dialogs */}
      {pathname.startsWith('/frontdesk') ? (
        <FrontDeskAddPaymentDialog 
          open={isAddPaymentOpen} 
          onOpenChange={setIsAddPaymentOpen} 
          folio={folio}
          mode={isFrontDesk ? 'deposit' : 'payment'}
          onPaymentSuccess={() => window.location.reload()}
        />
      ) : (
        <AddPaymentDialog 
          open={isAddPaymentOpen} 
          onOpenChange={setIsAddPaymentOpen} 
          folio={folio} 
        />
      )}
      
      {pathname.startsWith('/frontdesk') && (
        <FrontDeskQuickCheckoutDialog
          open={isCheckOutOpen}
          onOpenChange={setIsCheckOutOpen}
          propertyId={reservation.propertyId}
          initialReservation={reservation}
        />
      )}
      {isFrontDesk && (
        <GuestFolioTransferDialog
          open={isGuestFolioTransferOpen}
          onOpenChange={setIsGuestFolioTransferOpen}
          sourceFolioId={folio.id}
          availableCredit={availableCreditAmount}
          currency={folio.currency || 'NGN'}
          onSubmitted={() => window.location.reload()}
        />
      )}
      </>}
    </>
  );
}
