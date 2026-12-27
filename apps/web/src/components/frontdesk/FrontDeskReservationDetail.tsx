'use client';

import { useState } from 'react';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FrontDeskCheckInDialog } from './FrontDeskCheckInDialog';
import { FrontDeskEditReservationDialog } from './FrontDeskEditReservationDialog';
import { FrontDeskReassignRoomDialog } from './FrontDeskReassignRoomDialog';
import { FrontDeskCancelReservationDialog } from './FrontDeskCancelReservationDialog';
import { NoShowActions } from '../reservations/NoShowActions';
import { FrontDeskAddPaymentDialog } from './FrontDeskAddPaymentDialog';
import { FrontDeskExtendStayDialog } from './FrontDeskExtendStayDialog';
import { FrontDeskEarlyCheckInDialog, FrontDeskLateCheckOutDialog } from './FrontDeskStayTimingDialog';
import { FrontDeskPrioritiesAlertDialog } from './FrontDeskPrioritiesAlertDialog';
import { PRIORITY_META, parseGuestAlert, type ReservationPriorityTypeValue } from '@/lib/guest-alerts';
import { Crown, Sunrise, Sunset, ShieldAlert, Flag } from 'lucide-react';
import { FrontDeskQuickCheckoutDialog } from './FrontDeskQuickCheckoutDialog';
import { FrontDeskReceiptDialog } from './FrontDeskReceiptDialog';
import { FrontDeskDiscountModal } from './FrontDeskDiscountModal';
import { FrontDeskComplimentaryModal } from './FrontDeskComplimentaryModal';
import { FrontDeskAddPartyMemberDialog } from './FrontDeskAddPartyMemberDialog';
import { PaymentCorrectionDialog } from './PaymentCorrectionDialog';
import { FolioSection } from '../reservations/FolioSection';
import { FrontDeskCardInformationSection } from './FrontDeskCardInformationSection';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { toast } from 'sonner';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import { formatRoomNumber } from '@/lib/format-room';
import { getFolioBalance } from '@/lib/finance/folio-balance';
import { LogIn, User, MapPin, CalendarClock, CreditCard, Receipt, LogOut, ChevronDown, Edit3, XCircle, Loader2, Percent, Gift, Building2, BedDouble } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';

interface FrontDeskReservationDetailProps {
  reservation: any;
  /** Set true when rendered inside the Night Audit module */
  darkMode?: boolean;
  /** Hide all operational controls when rendered from a management audit view. */
  readOnly?: boolean;
}

const STATUS_DARK: Record<string, string> = {
  CHECKED_IN:  'border-sky-400/30 bg-sky-400/10 text-sky-300',
  CHECKED_OUT: 'border-slate-600/30 bg-slate-600/10 text-slate-400',
  CONFIRMED:   'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  CANCELLED:   'border-rose-400/30 bg-rose-400/10 text-rose-300',
  NO_SHOW:     'border-amber-400/30 bg-amber-400/10 text-amber-300',
};

const STATUS_LIGHT: Record<string, string> = {
  CHECKED_IN:  'bg-blue-100 text-blue-800 border-blue-200',
  CHECKED_OUT: 'bg-slate-100 text-slate-800 border-slate-200',
  CONFIRMED:   'bg-emerald-100 text-emerald-800 border-emerald-200',
  CANCELLED:   'bg-red-100 text-red-800 border-red-200',
};

export function FrontDeskReservationDetail({ reservation, darkMode = false, readOnly = false }: FrontDeskReservationDetailProps) {
  const queryClient = useQueryClient();
  const { provider } = useLodgeCoreProvider();
  const [isCheckInDialogOpen, setIsCheckInDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isReassignDialogOpen, setIsReassignDialogOpen] = useState(false);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [isAddPaymentOpen, setIsAddPaymentOpen] = useState(false);
  const [isExtendStayOpen, setIsExtendStayOpen] = useState(false);
  const [isEarlyCheckInOpen, setIsEarlyCheckInOpen] = useState(false);
  const [isPrioritiesAlertOpen, setIsPrioritiesAlertOpen] = useState(false);
  const [isLateCheckOutOpen, setIsLateCheckOutOpen] = useState(false);
  const [isCheckoutCorrectionOpen, setIsCheckoutCorrectionOpen] = useState(false);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [isQuickCheckoutOpen, setIsQuickCheckoutOpen] = useState(false);
  const [isDiscountOpen, setIsDiscountOpen] = useState(false);
  const [isComplimentaryOpen, setIsComplimentaryOpen] = useState(false);
  const [correctionPayment, setCorrectionPayment] = useState<any>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isAddPartyMemberOpen, setIsAddPartyMemberOpen] = useState(false);

  const resRoom = reservation.reservationRooms?.[0];
  const room = resRoom?.room;
  const guest = reservation.primaryGuest;
  const corporateAccount = reservation.corporateAccount;
  const folio = reservation.folio || reservation.folios?.[0];
  const websitePromotion = reservation.ratePlanSnapshot?.promotion;
  const party = reservation.party;

  const { data: creditsData } = useQuery({
    queryKey: ['guest-credits', guest?.id],
    queryFn: async () => {
      if (!guest?.id || !reservation.propertyId) return { availableCredit: 0 };
      const res = await provider.guestCredits.list(reservation.propertyId);
      const rows = Array.isArray(res)
        ? res
        : Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res?.credits)
            ? res.credits
            : [];
      const guestCredit = rows.find((c: any) => c.guestId === guest.id);
      return { availableCredit: guestCredit?.availableAmount || 0 };
    },
    enabled: !!guest?.id && !!reservation.propertyId,
  });
  const availableCredit = creditsData?.availableCredit || 0;

  // Always derive the position from the authoritative counters. The cached
  // balance can be stale after an offline advance and must never decide
  // whether a guest owes money.
  const balance = (reservation.folios || (folio ? [folio] : [])).reduce(
    (total: number, item: any) => total + getFolioBalance(item).signedBalance,
    0,
  );
  const canCheckIn = reservation.status === 'CONFIRMED' && room;
  const canCheckOut = reservation.status === 'CHECKED_IN';
  const canAddPayment = ['CONFIRMED', 'CHECKED_IN'].includes(reservation.status) && !!folio && folio.type !== 'CITY_LEDGER';
  const canExtendStay = reservation.status === 'CHECKED_IN';
  const canReassignRoom = ['CONFIRMED', 'CHECKED_IN'].includes(reservation.status);
  const canEditReservation = reservation.status === 'CONFIRMED';
  const hasPostedCharges = (reservation.folios || []).some((item: any) =>
    (item.items || []).some((folioItem: any) => ['CHARGE', 'TAX'].includes(folioItem.type) && !folioItem.voidedAt),
  );
  const canCorrectCheckout = reservation.status === 'CHECKED_IN' && !hasPostedCharges && !!resRoom?.checkOut;
  const canCancelReservation = reservation.status === 'CONFIRMED';
  const canManageReservation = canEditReservation || canReassignRoom || canCancelReservation || canCorrectCheckout;
  const hasRoomAdjustment = Boolean(resRoom && (
    resRoom.discountType === 'COMPLIMENTARY' || resRoom.discountType === 'FIXED_AMOUNT' ||
    resRoom.discountType === 'PERCENTAGE' || Number(resRoom.discountAmount || 0) > 0 ||
    Number(resRoom.discountPercent || 0) > 0
  ));
  const canAddRoomAdjustment = Boolean(resRoom) && !hasRoomAdjustment;
  const canRequestDiscount = Boolean(resRoom) && resRoom.discountType !== 'COMPLIMENTARY';

  const latestPayment = folio?.payments
    ?.filter((p: any) => p.status === 'COMPLETED' || p.status === 'REFUNDED')
    .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];

  const handlePrintReceipt = async () => {
    if (!latestPayment) return;
    if (HardwareBridge.isAvailable()) {
      setIsPrinting(true);
      try {
        const res = await HardwareBridge.printPaymentReceipt({
          receiptNumber: latestPayment.reference || latestPayment.id.substring(0, 8).toUpperCase(),
          guestName: guest ? `${guest.firstName} ${guest.lastName}` : 'Guest',
          roomNumber: formatRoomNumber(room?.number) || 'N/A',
          folioNumber: folio?.id?.substring(0, 8).toUpperCase() || '',
          amountPaid: Math.abs(Number(latestPayment.amount)),
          paymentMethod: latestPayment.method || 'CASH',
          paymentReference: latestPayment.reference || latestPayment.providerTransactionId,
          previousBalance: balance + Math.abs(Number(latestPayment.amount)),
          remainingBalance: balance,
          cashierName: latestPayment.receivedByName || 'Front Desk',
          currency: folio?.currency || 'NGN',
          propertyName: reservation.property?.name || 'LodgeCore',
          propertyAddress: reservation.property?.address,
          printedAt: new Date().toISOString(),
        });
        if (res?.success) showActionSuccess({ title: 'Receipt printed successfully', description: 'The guest receipt is ready.' });
        else toast.error(`Printer error: ${res?.error || 'Unknown error'}`);
      } catch (e: any) {
        toast.error(`Printer error: ${e?.message || String(e)}`);
      } finally {
        setIsPrinting(false);
      }
    } else {
      setIsReceiptOpen(true);
    }
  };

  const formatCurrency = (amount: number, currency?: string | null) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: currency || 'NGN', maximumFractionDigits: 0 }).format(amount);

  /* ── Rate calculation (shared) ─────────────────────────────────── */
  const hasCorporateRate = resRoom?.corporateRateAmount !== null && resRoom?.corporateRateAmount !== undefined;
  const baseRate = Number(hasCorporateRate ? resRoom?.corporateRateAmount : resRoom?.rateAmount || 0);
  const rateCurrency = resRoom?.corporateRateCurrency || resRoom?.currency || reservation.currency || 'NGN';
  const isPendingDiscount = typeof resRoom?.discountApprovalId === 'string' && resRoom.discountApprovalId.startsWith('PENDING:');
  let deductionAmount = 0;
  let deductionLabel = '';
  let isComplimentaryRate = false;

  if (isPendingDiscount && resRoom?.discountType === 'FIXED_AMOUNT') {
    deductionAmount = Number(resRoom?.discountAmount || 0); deductionLabel = 'Pending Fixed Discount';
  } else if (isPendingDiscount && resRoom?.discountType === 'PERCENTAGE') {
    const pct = Number(resRoom?.discountPercent || 0);
    deductionAmount = baseRate * (pct / 100); deductionLabel = `Pending ${pct}% Discount`;
  } else if (isPendingDiscount) {
    deductionLabel = 'Discount Pending Approval';
  } else if (resRoom?.discountType === 'COMPLIMENTARY') {
    isComplimentaryRate = true;
    const compAmount = Number(resRoom?.discountAmount || 0);
    deductionAmount = compAmount > 0 ? compAmount : baseRate;
    deductionLabel = compAmount > 0 ? 'Partial Comp' : 'Full Comp';
  } else if (resRoom?.discountType === 'FIXED_AMOUNT' || (!resRoom?.discountType && Number(resRoom?.discountAmount || 0) > 0)) {
    deductionAmount = Number(resRoom?.discountAmount || 0); deductionLabel = 'Fixed Discount';
  } else if (resRoom?.discountType === 'PERCENTAGE' || (!resRoom?.discountType && Number(resRoom?.discountPercent || 0) > 0)) {
    const pct = Number(resRoom?.discountPercent || 0);
    deductionAmount = baseRate * (pct / 100); deductionLabel = `${pct}% Discount`;
  }
  const finalRate = Math.max(0, baseRate - deductionAmount);
  const hasDeduction = deductionAmount > 0;

  if (readOnly) {
    const guestName = [guest?.firstName, guest?.lastName].filter(Boolean).join(' ') || 'Guest name unavailable';
    const roomLabel = room?.number ? `Room ${formatRoomNumber(room.number)}` : 'Unassigned';
    const reservationFolioBalance = folio ? getFolioBalance(folio).signedBalance : balance;

    return (
      <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-5 sm:px-6" style={{ background: '#060b18' }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]/85">Read-only reservation record</p>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white">{guestName}</h2>
            <p className="mt-1 text-sm text-slate-500">Confirmation #{reservation.confirmationNumber || reservation.id?.slice(0, 8).toUpperCase() || 'N/A'}</p>
          </div>
          <Badge variant="outline" className={`rounded-full border px-4 py-1.5 text-sm font-bold ${STATUS_DARK[reservation.status] ?? 'border-slate-600/30 bg-slate-600/10 text-slate-400'}`}>
            {String(reservation.status || 'UNKNOWN').replace(/_/g, ' ')}
          </Badge>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Room', roomLabel],
            ['Check-in', resRoom?.checkIn ? format(new Date(resRoom.checkIn), 'dd MMM yyyy') : 'N/A'],
            ['Check-out', resRoom?.checkOut ? format(new Date(resRoom.checkOut), 'dd MMM yyyy') : 'N/A'],
            ['Folio balance', formatCurrency(reservationFolioBalance, folio?.currency || reservation.currency)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-4">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">{label}</p>
              <p className="mt-2 text-sm font-bold text-slate-200">{value}</p>
            </div>
          ))}
        </div>

        {websitePromotion && Number(websitePromotion.discountAmount || 0) > 0 && (
          <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/[.06] p-5">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-emerald-300">Website promotion applied</p>
            <p className="mt-2 text-sm font-semibold text-emerald-100">{websitePromotion.name} · {websitePromotion.code}</p>
            <p className="mt-1 text-xs text-emerald-200/80">{Number(websitePromotion.discountBps || 0) / 100}% discount · {formatCurrency(Number(websitePromotion.discountAmount || 0), reservation.currency)} saved on the original stay.</p>
            <p className="mt-2 text-xs text-slate-400">Extensions are priced separately and do not silently reuse the promotion.</p>
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-5">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Guest contact</p>
            <p className="mt-2 text-sm font-semibold text-slate-200">{guest?.phone || 'No phone provided'}</p>
            <p className="mt-1 text-sm text-slate-400">{guest?.email || 'No email provided'}</p>
          </div>
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-5">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Audit access</p>
            <p className="mt-2 text-sm text-slate-300">This reservation is available for review only.</p>
            <p className="mt-1 text-xs text-slate-500">Operational actions, including no-show refunds, remain available from Front Desk.</p>
          </div>
        </div>
      </div>
    );
  }

  /* ── Sub-dialog block (shared across both themes) ───────────────── */
  const subDialogs = (
    <>
      {isCheckInDialogOpen && <FrontDeskCheckInDialog reservationId={reservation.id} propertyId={reservation.propertyId} open={isCheckInDialogOpen} onOpenChange={setIsCheckInDialogOpen} />}
      {isEditDialogOpen && <FrontDeskEditReservationDialog reservation={reservation} open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen} />}
      {isReassignDialogOpen && <FrontDeskReassignRoomDialog reservation={reservation} open={isReassignDialogOpen} onOpenChange={setIsReassignDialogOpen} />}
      {isCancelDialogOpen && <FrontDeskCancelReservationDialog reservation={reservation} open={isCancelDialogOpen} onOpenChange={setIsCancelDialogOpen} />}
      {isAddPaymentOpen && folio && <FrontDeskAddPaymentDialog folio={folio} mode="deposit" open={isAddPaymentOpen} onOpenChange={setIsAddPaymentOpen} />}
      {isExtendStayOpen && <FrontDeskExtendStayDialog reservation={reservation} open={isExtendStayOpen} onOpenChange={setIsExtendStayOpen} />}
      {isEarlyCheckInOpen && <FrontDeskEarlyCheckInDialog reservation={reservation} open={isEarlyCheckInOpen} onOpenChange={setIsEarlyCheckInOpen} />}
      {isPrioritiesAlertOpen && (
        <FrontDeskPrioritiesAlertDialog
          open={isPrioritiesAlertOpen}
          onOpenChange={setIsPrioritiesAlertOpen}
          reservationId={reservation.id}
          guestId={guest?.id || reservation.primaryGuestId}
          guestName={`${guest?.firstName || ''} ${guest?.lastName || ''}`.trim() || 'Guest'}
          initialPriorities={reservation.priorities || []}
          initialAlert={parseGuestAlert(guest?.preferences)}
          onSaved={() => queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] })}
        />
      )}
      {isLateCheckOutOpen && <FrontDeskLateCheckOutDialog reservation={reservation} open={isLateCheckOutOpen} onOpenChange={setIsLateCheckOutOpen} />}
      {isCheckoutCorrectionOpen && <FrontDeskExtendStayDialog reservation={reservation} open={isCheckoutCorrectionOpen} onOpenChange={setIsCheckoutCorrectionOpen} correctionMode />}
      {isReceiptOpen && latestPayment && (
        <FrontDeskReceiptDialog paymentId={latestPayment.id} open={isReceiptOpen} onOpenChange={setIsReceiptOpen}
          localData={{
            receiptId: latestPayment.reference || `RCPT-${latestPayment.id.substring(0, 8).toUpperCase()}`,
            property: reservation.property || { name: 'LodgeCore' },
            guest: guest ? { name: `${guest.firstName} ${guest.lastName}`, email: guest.email } : null,
            reservation: { confirmationNumber: reservation.confirmationNumber, roomNumber: formatRoomNumber(room?.number) || 'Unassigned', checkIn: reservation.checkIn, checkOut: reservation.checkOut },
            folio: { id: folio.id, totalCharges: Number(folio.totalCharges || 0), totalPayments: Number(folio.totalPayments || 0), balance: Number(folio.balance || 0) },
            payment: { ...latestPayment, date: latestPayment.createdAt, amount: Number(latestPayment.amount), providerTransactionId: latestPayment.providerTransactionId || latestPayment.reference },
          }}
        />
      )}
      {isQuickCheckoutOpen && <FrontDeskQuickCheckoutDialog open={isQuickCheckoutOpen} onOpenChange={setIsQuickCheckoutOpen} propertyId={reservation.propertyId} initialReservation={reservation} />}
      {isDiscountOpen && resRoom && (
        <FrontDeskDiscountModal isOpen={isDiscountOpen} targetType="RESERVATION_ROOM" targetId={resRoom.id} targetTotal={Number(resRoom.rateAmount || 0)}
          existingDiscount={{ type: resRoom.discountType, amount: Number(resRoom.discountAmount || 0), percent: Number(resRoom.discountPercent || 0), approvalId: resRoom.discountApprovalId, reason: resRoom.discountReason }}
          onClose={() => setIsDiscountOpen(false)}
          onSuccess={() => { queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] }); setIsDiscountOpen(false); }} />
      )}
      {isComplimentaryOpen && resRoom && (
        <FrontDeskComplimentaryModal isOpen={isComplimentaryOpen} targetType="RESERVATION_ROOM" targetId={resRoom.id} targetTotal={Number(resRoom.rateAmount || 0)}
          onClose={() => setIsComplimentaryOpen(false)}
          onSuccess={() => { queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] }); setIsComplimentaryOpen(false); }} />
      )}
      {correctionPayment && (
        <PaymentCorrectionDialog
          open={Boolean(correctionPayment)}
          onOpenChange={(open) => { if (!open) setCorrectionPayment(null); }}
          payment={correctionPayment}
          onSubmitted={() => {
            setCorrectionPayment(null);
            queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] });
          }}
        />
      )}
      {party && <FrontDeskAddPartyMemberDialog partyId={party.id} propertyId={reservation.propertyId} open={isAddPartyMemberOpen} onClose={() => setIsAddPartyMemberOpen(false)} onSuccess={() => queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] })} />}
    </>
  );

  const partyPanel = party ? (
    <div className={`rounded-2xl border p-5 ${darkMode ? 'border-cyan-300/15 bg-cyan-300/[.04]' : 'border-cyan-200 bg-cyan-50'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className={`text-[9px] font-bold uppercase tracking-[.18em] ${darkMode ? 'text-cyan-300' : 'text-cyan-700'}`}>Payer-led party · {party.reference}</p><h3 className={`mt-1 text-base font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>Lead payer billing control</h3><p className={`mt-1 text-xs ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>Each guest keeps an independent reservation and checkout. Room and POS charges route to the lead payer folio.</p></div>
        {!readOnly && <button onClick={() => setIsAddPartyMemberOpen(true)} className="rounded-xl bg-[#E5C17B] px-3 py-2 text-xs font-bold text-[#09090B]">Add guest</button>}
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">{(party.reservations || []).map((member: any) => <div key={member.id} className={`rounded-xl border px-3 py-2 ${darkMode ? 'border-white/10 bg-black/10' : 'border-cyan-100 bg-white'}`}><div className="flex items-center justify-between gap-2"><span className={`text-sm font-semibold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>{member.primaryGuest?.firstName} {member.primaryGuest?.lastName}</span><span className={`text-[10px] font-bold ${member.partyRole === 'LEAD_PAYER' ? 'text-[#E5C17B]' : darkMode ? 'text-slate-500' : 'text-slate-500'}`}>{member.partyRole === 'LEAD_PAYER' ? 'PAYER' : member.status?.replace(/_/g, ' ')}</span></div><p className="mt-1 text-[11px] text-slate-500">Room {member.reservationRooms?.[0]?.room?.number || 'Unassigned'} · {member.confirmationNumber || member.id?.slice(0, 8)}</p></div>)}</div>
    </div>
  ) : null;

  /* ══════════════════════════════════════════════════════════════════
     DARK MODE — Night Audit
  ══════════════════════════════════════════════════════════════════ */
  if (darkMode) {
    const GLASS = { background: '#111216' };
    const GLASS_BORDER = 'border border-white/[0.08] shadow-lg shadow-black/20';
    const statusCls = STATUS_DARK[reservation.status] ?? 'border-white/[0.12] bg-white/[0.05] text-slate-300';
    return (
      <div className="mx-auto max-w-[1440px] space-y-6 py-2">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">Reservation Detail</p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-black tracking-tight text-white tabular-nums">#{reservation.id.slice(0, 8).toUpperCase()}</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-400">Created on {format(new Date(reservation.createdAt), 'PPP')}</p>
          </div>
          <Badge variant="outline" className={`rounded-full border px-4 py-1.5 text-xs sm:text-sm font-bold ${statusCls}`}>{reservation.status.replace(/_/g, ' ')}</Badge>
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left */}
          <div className="space-y-4 lg:sticky lg:top-6 lg:col-span-4 lg:self-start">
            {partyPanel}
            {/* Guest card */}
            <div className={`overflow-hidden rounded-[20px] ${GLASS_BORDER}`} style={GLASS}>
              <div className="flex items-center gap-4 border-b border-white/[0.06] px-6 py-5" style={{ background: 'rgba(255,255,255,0.03)' }}>
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white" style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}>
                  {guest?.firstName?.[0]}{guest?.lastName?.[0]}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-white">{guest?.firstName} {guest?.lastName}</h3>
                    {guest?.isVip && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#E5C17B]/40 bg-[#E5C17B]/15 px-2 py-0.5 text-[10px] font-bold text-[#E5C17B]">
                        <Crown className="h-2.5 w-2.5" /> VIP{guest?.vipLevel ? ` · ${guest.vipLevel}` : ''}
                      </span>
                    )}
                    {Array.isArray(reservation.priorities) && reservation.priorities.map((p: any) => {
                      const meta = PRIORITY_META[p?.type as ReservationPriorityTypeValue];
                      if (!meta || (p.type === 'VIP' && guest?.isVip)) return null;
                      return (
                        <span
                          key={p.type}
                          title={p.reason || meta.label}
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.className}`}
                        >
                          {meta.shortLabel}
                        </span>
                      );
                    })}
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-slate-500"><User className="h-3 w-3" /> Guest</p>
                </div>
              </div>
              <div className="px-6 py-4 space-y-3">
                {(() => {
                  const alert = parseGuestAlert(guest?.preferences);
                  if (!alert.hasAlert) return null;
                  const isDnr = alert.isDoNotRent;
                  return (
                    <div
                      className={`rounded-xl border p-3 text-xs space-y-1 ${
                        isDnr
                          ? 'border-rose-500/50 bg-rose-500/15 text-rose-100'
                          : alert.level === 'CAUTION'
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
                            : 'border-sky-500/35 bg-sky-500/10 text-sky-100'
                      }`}
                    >
                      <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[10px]">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        {isDnr ? 'Do Not Rent Flag' : alert.level === 'CAUTION' ? 'Caution Alert' : 'Guest Info Alert'}
                      </p>
                      {alert.reason && <p className="leading-relaxed">{alert.reason}</p>}
                    </div>
                  );
                })()}
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Contact</p>
                  <p className="mt-1.5 text-sm font-semibold text-slate-300">{guest?.phone || 'No phone provided'}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{guest?.email || 'No email'}</p>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setIsPrioritiesAlertOpen(true)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.08] transition"
                  >
                    <Flag className="h-3.5 w-3.5 text-[#E5C17B]" /> Priorities &amp; Guest Alert
                  </button>
                )}
                {(reservation.specialRequests || guest?.notes || reservation.internalNotes) && (
                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-3 space-y-1.5">
                    <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-amber-300">Preferences & Notes</p>
                    {reservation.specialRequests && (
                      <p className="text-xs text-slate-200"><span className="text-slate-400">Request:</span> {reservation.specialRequests}</p>
                    )}
                    {guest?.notes && (
                      <p className="text-xs text-slate-200"><span className="text-slate-400">Guest note:</span> {guest.notes}</p>
                    )}
                    {reservation.internalNotes && (
                      <p className="text-xs text-slate-300"><span className="text-slate-400">Staff note:</span> {reservation.internalNotes}</p>
                    )}
                  </div>
                )}
              </div>
              {availableCredit > 0 && (
                <div className="border-t border-white/[0.06] px-6 py-4 flex items-center justify-between">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-blue-400">Available credit</p>
                    <p className="font-bold text-white text-sm">{formatCurrency(availableCredit, folio?.currency)}</p>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-blue-400">Available for new stay</span>
                </div>
              )}
            </div>
            {/* Corporate */}
            {corporateAccount ? (
              <div className={`rounded-[20px] p-5 ${GLASS_BORDER} border-[#E5C17B]/25`} style={{ background: 'rgba(229,193,123,0.06)' }}>
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]"><Building2 className="h-4 w-4" /></span>
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-[#E5C17B]/85">Corporate Reservation</p>
                    <p className="font-bold text-white">{corporateAccount.name}</p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {[['Account Code', corporateAccount.code || 'N/A'], ['Deposit Policy', corporateAccount.depositPolicy === 'WAIVED' ? 'Waived' : 'Required']].map(([lbl, val]) => (
                    <div key={String(lbl)}>
                      <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[#E5C17B]/70">{String(lbl)}</p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-300">{String(val)}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : reservation.corporateAccountId ? (
              <div className={`rounded-[20px] p-5 ${GLASS_BORDER} border-amber-400/20`} style={{ background: 'rgba(245,158,11,0.07)' }}>
                <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-amber-400/70">Corporate Link Missing Offline</p>
                <p className="mt-1.5 text-sm text-amber-300/80">Sync corporate accounts before checking in this reservation.</p>
              </div>
            ) : null}
            {/* Stay info */}
            <div className={`rounded-[20px] ${GLASS_BORDER}`} style={GLASS}>
              <div className="space-y-5 px-5 py-5">
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Room Assignment</p>
                  <div className="mt-2 flex items-center gap-2">
                    <BedDouble className="h-5 w-5 text-sky-400" />
                    <span className="text-xl font-bold text-white">Room {formatRoomNumber(room?.number) || 'Unassigned'}</span>
                    {room && <span className="text-sm text-slate-500">({room.roomType?.name})</span>}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[['Check-In', resRoom?.checkIn], ['Check-Out', resRoom?.checkOut]].map(([lbl, d]) => (
                    <div key={String(lbl)} className="rounded-xl border border-white/[0.05] bg-white/[0.03] p-3 text-center">
                      <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">{String(lbl)}</p>
                      <p className="mt-1.5 text-sm font-bold text-white">{d ? format(new Date(String(d)), 'MMM d, yyyy') : 'N/A'}</p>
                    </div>
                  ))}
                </div>
                {/* Rate */}
                <div className="border-t border-white/[0.05] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Rate Details</p>
                    {canAddRoomAdjustment && (
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => setIsDiscountOpen(true)} className="flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 text-[10px] font-bold text-slate-400 transition-colors hover:text-slate-200"><Percent className="h-3 w-3" /> Discount</button>
                        <button onClick={() => setIsComplimentaryOpen(true)} className="flex h-7 items-center gap-1 rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-2.5 text-[10px] font-bold text-emerald-400 transition-colors hover:bg-emerald-400/20"><Gift className="h-3 w-3" /> Comp</button>
                      </div>
                    )}
                  </div>
                  <div className="space-y-2.5 rounded-xl border border-white/[0.05] bg-white/[0.025] p-4">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-500">{hasCorporateRate ? 'Corporate Nightly Rate' : 'Base Nightly Rate'}</span>
                      <span className="font-bold text-slate-300">{formatCurrency(baseRate, rateCurrency)}</span>
                    </div>
                    {hasDeduction && (
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-1.5">
                          <span className={`font-bold ${isComplimentaryRate ? 'text-emerald-300' : 'text-sky-300'}`}>{deductionLabel}</span>
                          {resRoom?.discountReason && <span className="max-w-[110px] truncate text-[10px] text-slate-600" title={resRoom.discountReason}>({resRoom.discountReason})</span>}
                        </div>
                        <span className={`font-bold ${isComplimentaryRate ? 'text-emerald-300' : 'text-sky-300'}`}>-{formatCurrency(deductionAmount)}</span>
                      </div>
                    )}
                    {isPendingDiscount && <p className="text-[10px] font-semibold text-amber-400">Pending night-audit approval — provisional rate shown</p>}
                    <div className="flex items-center justify-between border-t border-white/[0.06] pt-3">
                      <span className="text-sm font-bold text-white">Effective Rate</span>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-2xl font-black tabular-nums text-white">{formatCurrency(finalRate)}</span>
                        <span className="text-[10px] font-bold uppercase text-slate-500">/ night</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            {/* Actions */}
            <div className="space-y-2.5">
              <p className="ml-1 text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Quick Actions</p>
              {canCheckIn && <button onClick={() => setIsCheckInDialogOpen(true)} className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-base font-bold text-white" style={{ background: 'linear-gradient(135deg,#059669,#10b981)' }}><LogIn className="h-5 w-5" /> Check In</button>}
              {canCheckOut && <button onClick={() => setIsQuickCheckoutOpen(true)} className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-base font-bold text-white" style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}><LogOut className="h-5 w-5" /> Check Out</button>}
              <div className="grid grid-cols-2 gap-2">
                {canAddPayment && <button onClick={() => setIsAddPaymentOpen(true)} className={`flex h-12 items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.04] text-sm font-semibold text-slate-300 transition-all hover:bg-white/[0.07] ${!canExtendStay ? 'col-span-2' : ''}`}><CreditCard className="h-4 w-4" /> Receive Payment</button>}
                {canExtendStay && <button onClick={() => setIsExtendStayOpen(true)} className={`flex h-12 items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.04] text-sm font-semibold text-slate-300 transition-all hover:bg-white/[0.07] ${!canAddPayment ? 'col-span-2' : ''}`}><CalendarClock className="h-4 w-4" /> Extend Stay</button>}
                {reservation.status === 'CONFIRMED' && (
                  <button
                    onClick={() => setIsEarlyCheckInOpen(true)}
                    className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl border border-[#E5C17B]/30 bg-[#E5C17B]/[0.07] text-xs font-semibold text-[#E5C17B] transition-all hover:bg-[#E5C17B]/[0.14]"
                  >
                    <Sunrise className="h-3.5 w-3.5" />
                    Early Check-In
                    {reservation.earlyCheckIn ? ' · Applied ✓' : ''}
                  </button>
                )}
                {reservation.status === 'CHECKED_IN' && (
                  <button
                    onClick={() => setIsLateCheckOutOpen(true)}
                    className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/[0.08] text-xs font-semibold text-sky-300 transition-all hover:bg-sky-500/[0.15]"
                  >
                    <Sunset className="h-3.5 w-3.5" />
                    Late Check-Out
                    {reservation.lateCheckOut ? ' · Applied ✓' : ''}
                  </button>
                )}
                {latestPayment && <button onClick={handlePrintReceipt} disabled={isPrinting} className={`${canAddPayment || canExtendStay ? 'col-span-2' : ''} flex h-12 items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.04] text-sm font-semibold text-slate-300 disabled:opacity-50`}>{isPrinting ? <><Loader2 className="h-4 w-4 animate-spin" /> Printing…</> : <><Receipt className="h-4 w-4" /> Print Receipt</>}</button>}
                {canManageReservation && (
                  <DropdownMenu>
                    <DropdownMenuTrigger className="col-span-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#14161D] text-sm font-semibold text-zinc-200 transition-all hover:border-[#E5C17B]/35 hover:bg-[#191C26] hover:text-[#F8F6F0]">Manage Reservation <ChevronDown className="h-4 w-4" /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 rounded-xl border border-white/[0.12] bg-[#111216] text-[#F8F6F0] p-2 shadow-[0_24px_64px_rgba(0,0,0,0.85)]">
                      {canEditReservation && <DropdownMenuItem className="cursor-pointer rounded-lg p-3 font-medium text-slate-200 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:text-white" onClick={() => setIsEditDialogOpen(true)}><Edit3 className="mr-2 h-4 w-4 text-slate-400" /> Edit Details</DropdownMenuItem>}
                      {canCorrectCheckout && <DropdownMenuItem className="cursor-pointer rounded-lg p-3 font-medium text-slate-200 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:text-white" onClick={() => setIsCheckoutCorrectionOpen(true)}><Edit3 className="mr-2 h-4 w-4 text-amber-300" /> Correct future checkout</DropdownMenuItem>}
                      {canRequestDiscount && <DropdownMenuItem className="cursor-pointer rounded-lg p-3 font-medium text-slate-200 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:text-white" onClick={() => setIsDiscountOpen(true)}><Percent className="mr-2 h-4 w-4 text-slate-400" /> {hasRoomAdjustment ? 'Replace Discount' : 'Apply Discount'}</DropdownMenuItem>}
                      {canAddRoomAdjustment && <>
                        <DropdownMenuItem className="cursor-pointer rounded-lg p-3 font-medium text-slate-200 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:text-white" onClick={() => setIsComplimentaryOpen(true)}><Gift className="mr-2 h-4 w-4 text-emerald-400" /> Set as Complimentary</DropdownMenuItem>
                      </>}
                      {canReassignRoom && <DropdownMenuItem className="cursor-pointer rounded-lg p-3 font-medium text-slate-200 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:text-white" onClick={() => setIsReassignDialogOpen(true)}><MapPin className="mr-2 h-4 w-4 text-slate-400" /> Reassign Room</DropdownMenuItem>}
                      {canCancelReservation && <>
                        <DropdownMenuSeparator className="my-2 bg-white/[0.08]" />
                        <DropdownMenuItem className="cursor-pointer rounded-lg p-3 font-semibold text-rose-300 hover:bg-rose-500/15 focus:bg-rose-500/15 focus:text-rose-200" onClick={() => setIsCancelDialogOpen(true)}><XCircle className="mr-2 h-4 w-4" /> Cancel Reservation</DropdownMenuItem>
                      </>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          </div>
          {/* Right */}
          <div className="min-w-0 lg:col-span-8">
            <div className={`flex h-full flex-col overflow-hidden rounded-[20px] ${GLASS_BORDER}`} style={GLASS}>
              <div className="flex-1 space-y-6 p-6">
                {(reservation.status === 'CONFIRMED' || reservation.status === 'NO_SHOW') && (
                  <NoShowActions reservation={reservation} onUpdated={() => queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] })} />
                )}
                <FolioSection reservation={reservation} darkMode onCorrectPayment={setCorrectionPayment} />
                <FrontDeskCardInformationSection reservation={reservation} />
              </div>
            </div>
          </div>
        </div>
        {subDialogs}
      </div>
    );
  }

  /* ══════════════════════════════════════════════════════════════════
     LIGHT MODE — Frontdesk (original design preserved exactly)
  ══════════════════════════════════════════════════════════════════ */
  const getStatusColor = (status: string) => STATUS_LIGHT[status] ?? 'bg-slate-100 text-slate-800 border-slate-200';

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex justify-between items-end mb-6">
        <div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tight">Folio #{reservation.id.slice(0, 8).toUpperCase()}</h2>
          <p className="text-slate-500 font-medium">Created on {format(new Date(reservation.createdAt), 'PPP')}</p>
        </div>
        <Badge variant="outline" className={`px-4 py-1.5 rounded-full font-bold text-sm shadow-sm ${getStatusColor(reservation.status)}`}>{reservation.status}</Badge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-4 space-y-6">
          <Card className="rounded-3xl border-slate-200 shadow-sm overflow-hidden bg-white">
            <div className="bg-slate-50 p-6 border-b border-slate-100 flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-xl uppercase">{guest?.firstName?.[0]}{guest?.lastName?.[0]}</div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">{guest?.firstName} {guest?.lastName}</h3>
                <p className="text-slate-500 text-sm flex items-center gap-1.5"><User className="w-3.5 h-3.5" /> Guest</p>
              </div>
            </div>
            <CardContent className="p-6 space-y-4">
              <div>
                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Contact</p>
                <p className="font-medium text-slate-700">{guest?.phone || 'No phone provided'}</p>
                <p className="text-sm text-slate-500">{guest?.email || 'No email'}</p>
              </div>
            </CardContent>
            {availableCredit > 0 && (
              <div className="px-6 py-4 border-t border-slate-100 bg-blue-50/50 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-blue-600 mb-0.5">Available credit</p>
                  <p className="font-bold text-slate-800">{formatCurrency(availableCredit, folio?.currency)}</p>
                </div>
                <span className="text-xs font-bold text-blue-700">Available for new stay</span>
              </div>
            )}
          </Card>

          {corporateAccount ? (
            <Card className="rounded-3xl border-[#E5C17B]/25 shadow-sm bg-[#E5C17B]/[0.06]">
              <CardContent className="p-6 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-[#E5C17B]/15 p-2 text-[#E5C17B] border border-[#E5C17B]/25"><Building2 className="h-5 w-5" /></div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#E5C17B]">Corporate Reservation</p>
                    <p className="font-bold text-[#F8F6F0]">{corporateAccount.name}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div><p className="text-xs font-bold uppercase tracking-wider text-[#E5C17B]/75">Account Code</p><p className="font-semibold text-[#F8F6F0]">{corporateAccount.code || 'N/A'}</p></div>
                  <div><p className="text-xs font-bold uppercase tracking-wider text-[#E5C17B]/75">Deposit Policy</p><p className="font-semibold text-[#F8F6F0]">{corporateAccount.depositPolicy === 'WAIVED' ? 'Waived' : 'Required'}</p></div>
                </div>
              </CardContent>
            </Card>
          ) : reservation.corporateAccountId ? (
            <Card className="rounded-3xl border-amber-200 shadow-sm bg-amber-50">
              <CardContent className="p-6">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-600">Corporate Link Missing Offline</p>
                <p className="mt-1 text-sm font-medium text-amber-900">Sync corporate accounts before checking in this reservation.</p>
              </CardContent>
            </Card>
          ) : null}

          {websitePromotion && Number(websitePromotion.discountAmount || 0) > 0 && (
            <Card className="rounded-3xl border-emerald-200 bg-emerald-50 shadow-sm">
              <CardContent className="p-6 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Website promotion applied</p>
                <p className="font-bold text-emerald-900">{websitePromotion.name} · {websitePromotion.code}</p>
                <p className="text-sm text-emerald-800">{Number(websitePromotion.discountBps || 0) / 100}% discount · {formatCurrency(Number(websitePromotion.discountAmount || 0), reservation.currency)} saved on the original stay.</p>
                <p className="text-xs text-slate-600">Extensions are priced separately and do not silently reuse the promotion.</p>
              </CardContent>
            </Card>
          )}

          <Card className="rounded-3xl border-slate-200 shadow-sm bg-white">
            <CardContent className="p-6 space-y-6">
              <div>
                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Room Assignment</p>
                <div className="flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-blue-500" />
                  <span className="text-xl font-bold text-slate-900">Room {formatRoomNumber(room?.number) || 'Unassigned'}</span>
                  {room && <span className="text-sm text-slate-500 font-medium">({room.roomType?.name})</span>}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div><p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Check-In</p><p className="font-bold text-slate-800">{resRoom?.checkIn ? format(new Date(resRoom.checkIn), 'MMM d, yyyy') : 'N/A'}</p></div>
                <div><p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Check-Out</p><p className="font-bold text-slate-800">{resRoom?.checkOut ? format(new Date(resRoom.checkOut), 'MMM d, yyyy') : 'N/A'}</p></div>
              </div>
              <div className="pt-5 border-t border-slate-100 mt-5">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Rate Details</p>
                    {canRequestDiscount && (
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" className="h-8 rounded-lg font-bold text-xs border-slate-200 hover:bg-slate-50" onClick={() => setIsDiscountOpen(true)}><Percent className="w-3.5 h-3.5 mr-1 text-slate-500" /> {hasRoomAdjustment ? 'Replace Discount' : 'Discount'}</Button>
                        {canAddRoomAdjustment && <Button variant="outline" size="sm" className="h-8 rounded-lg font-bold text-xs border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={() => setIsComplimentaryOpen(true)}><Gift className="w-3.5 h-3.5 mr-1" /> Comp</Button>}
                      </div>
                    )}
                </div>
                <div className="bg-slate-50/50 rounded-2xl p-4 border border-slate-100/60 space-y-3">
                  <div className="flex justify-between items-center text-sm">
                    <span className="font-medium text-slate-500">{hasCorporateRate ? 'Corporate Nightly Rate' : 'Base Nightly Rate'}</span>
                    <span className="font-bold text-slate-700">{formatCurrency(baseRate, rateCurrency)}</span>
                  </div>
                  {hasDeduction && (
                    <div className="flex justify-between items-center text-sm">
                      <div className="flex items-center gap-2">
                        <span className={`font-bold ${isComplimentaryRate ? 'text-emerald-600' : 'text-blue-600'}`}>{deductionLabel}</span>
                        {resRoom?.discountReason && <span className="text-xs text-slate-400 truncate max-w-[120px]" title={resRoom.discountReason}>({resRoom.discountReason})</span>}
                      </div>
                      <span className={`font-bold ${isComplimentaryRate ? 'text-emerald-600' : 'text-blue-600'}`}>-{formatCurrency(deductionAmount)}</span>
                    </div>
                  )}
                  {isPendingDiscount && <div className="text-xs font-semibold text-amber-600">Pending night-audit approval — provisional rate shown</div>}
                  <div className="pt-3 border-t border-slate-200/60 flex justify-between items-center">
                    <span className="font-bold text-slate-900">Effective Rate</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black text-slate-900 tracking-tight">{formatCurrency(finalRate)}</span>
                      <span className="text-xs font-bold text-slate-400 uppercase">/ night</span>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider ml-1">Quick Actions</p>
            {canCheckIn && <Button onClick={() => setIsCheckInDialogOpen(true)} className="w-full h-14 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-lg shadow-sm"><LogIn className="w-5 h-5 mr-2" /> Check In</Button>}
            {canCheckOut && <Button onClick={() => setIsQuickCheckoutOpen(true)} className="w-full h-14 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-lg shadow-sm"><LogOut className="w-5 h-5 mr-2" /> Check Out</Button>}
            <div className="grid grid-cols-2 gap-3">
              {canAddPayment && <Button variant="outline" className="h-12 rounded-xl font-semibold border-slate-200" onClick={() => setIsAddPaymentOpen(true)}><CreditCard className="w-4 h-4 mr-2" /> Receive Payment</Button>}
              {canExtendStay && <Button variant="outline" className="h-12 rounded-xl font-semibold border-slate-200" onClick={() => setIsExtendStayOpen(true)}><CalendarClock className="w-4 h-4 mr-2" /> Extend Stay</Button>}
              {latestPayment && <Button variant="outline" disabled={isPrinting} className={`${canAddPayment || canExtendStay ? 'col-span-2' : ''} h-12 rounded-xl font-semibold border-slate-200`} onClick={handlePrintReceipt}>{isPrinting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Printing...</> : <><Receipt className="w-4 h-4 mr-2" /> Print Receipt</>}</Button>}
              {canManageReservation && (
                <DropdownMenu>
                  <DropdownMenuTrigger className="col-span-2 h-12 rounded-xl font-semibold border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-sm shadow-sm transition-colors w-full">Manage Reservation <ChevronDown className="w-4 h-4 ml-2" /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 p-2 rounded-xl border-slate-200 shadow-xl">
                    {canEditReservation && <DropdownMenuItem className="rounded-lg p-3 cursor-pointer font-medium" onClick={() => setIsEditDialogOpen(true)}><Edit3 className="w-4 h-4 mr-2 text-slate-500" /> Edit Details</DropdownMenuItem>}
                    {canCorrectCheckout && <DropdownMenuItem className="rounded-lg p-3 cursor-pointer font-medium" onClick={() => setIsCheckoutCorrectionOpen(true)}><Edit3 className="w-4 h-4 mr-2 text-amber-600" /> Correct future checkout</DropdownMenuItem>}
                    {canRequestDiscount && <DropdownMenuItem className="rounded-lg p-3 cursor-pointer font-medium" onClick={() => setIsDiscountOpen(true)}><Percent className="w-4 h-4 mr-2 text-slate-500" /> {hasRoomAdjustment ? 'Replace Discount' : 'Apply Discount'}</DropdownMenuItem>}
                    {canAddRoomAdjustment && <>
                      <DropdownMenuItem className="rounded-lg p-3 cursor-pointer font-medium" onClick={() => setIsComplimentaryOpen(true)}><Gift className="w-4 h-4 mr-2 text-emerald-600" /> Set as Complimentary</DropdownMenuItem>
                    </>}
                    {canReassignRoom && <DropdownMenuItem className="rounded-lg p-3 cursor-pointer font-medium" onClick={() => setIsReassignDialogOpen(true)}><MapPin className="w-4 h-4 mr-2 text-slate-500" /> Reassign Room</DropdownMenuItem>}
                    {canCancelReservation && <>
                      <DropdownMenuSeparator className="my-2" />
                      <DropdownMenuItem className="rounded-lg p-3 cursor-pointer text-red-600 font-semibold focus:text-red-700 focus:bg-red-50" onClick={() => setIsCancelDialogOpen(true)}><XCircle className="w-4 h-4 mr-2" /> Cancel Reservation</DropdownMenuItem>
                    </>}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-8">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden h-full flex flex-col">
            <div className="p-8 flex-1 bg-slate-50 space-y-8">
              {partyPanel}
              {(reservation.status === 'CONFIRMED' || reservation.status === 'NO_SHOW') && (
                <NoShowActions reservation={reservation} onUpdated={() => queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] })} />
              )}
              <FolioSection reservation={reservation} onCorrectPayment={setCorrectionPayment} />
              <FrontDeskCardInformationSection reservation={reservation} />
            </div>
          </div>
        </div>
      </div>
      {subDialogs}
    </div>
  );
}
