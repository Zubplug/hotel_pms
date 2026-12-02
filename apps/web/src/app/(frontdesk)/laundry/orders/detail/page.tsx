'use client';

import { useState, useEffect } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { Button } from '@/components/ui/button';
import { useSearchParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Shirt, CheckCircle2, Clock, Truck, CreditCard, Banknote, Receipt, AlertTriangle, Printer } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { goBack } from '@/lib/frontdesk-navigation';
import { toast } from 'sonner';
import {
  FrontDeskHeroHeader,
  FrontDeskPanel,
  FrontDeskStatusBadge,
} from '@/components/frontdesk/frontdesk-ui';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from '@/components/frontdesk/frontdesk-modal-shell';

export default function ManageLaundryOrderPage() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get('id');
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const router = useRouter();
  
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [processingPayment, setProcessingPayment] = useState(false);
  const [deliveryConfirmationOpen, setDeliveryConfirmationOpen] = useState(false);
  const [paymentConfirmationOpen, setPaymentConfirmationOpen] = useState(false);
  const [successDialog, setSuccessDialog] = useState({
    open: false,
    title: '',
    description: ''
  });

  const amountValue = (value: unknown) => {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
  };

  const itemUnitPrice = (item: any) => amountValue(
    item.priceAtTime ?? item.unitPrice ?? item.UnitPrice ?? item.price ?? 0
  );

  const displayItems = (items: any[] = []) => Object.values(items.reduce((groups: Record<string, any>, item: any) => {
    const key = String(item.itemId || item.item?.id || item.item?.name || item.id);
    const existing = groups[key];
    if (existing) {
      existing.quantity += Number(item.quantity || 0);
      existing.totalPrice += amountValue(item.totalPrice ?? item.total ?? 0);
    } else {
      groups[key] = { ...item, quantity: Number(item.quantity || 0), totalPrice: amountValue(item.totalPrice ?? item.total ?? 0) };
    }
    return groups;
  }, {}));

  const fetchOrder = async () => {
    if (!propertyId) return;
    setLoading(true);
    // Fetch all and filter, since we don't have a single-order endpoint in the provider interface yet
    const res = await provider.laundry.getOrders(propertyId);
    if (res.data) {
      const found = res.data.find((o: any) => o.id === orderId);
      setOrder(found || null);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchOrder();
  }, [propertyId, orderId]);

  const handleUpdateStatus = async (status: string) => {
    if (!order) return;
    setUpdating(true);
    try {
      const res = await provider.laundry.updateOrderStatus(order.id, status);
      if (!res.error) {
        await fetchOrder();
        setSuccessDialog({
          open: true,
          title: 'Status updated',
          description: `The laundry order is now ${status.toLowerCase()}.`
        });
      } else {
        toast.error(res.error || 'Failed to update status');
      }
    } finally {
      setUpdating(false);
    }
  };

  const handlePrint = async () => {
    if (!order || !provider.hardware.printLaundryDocuments) return;
    const result = await provider.hardware.printLaundryDocuments({
      orderNumber: String(order.id).slice(0, 8).toUpperCase(),
      guestName: `${order.reservation?.primaryGuest?.firstName || order.guest?.firstName || ''} ${order.reservation?.primaryGuest?.lastName || order.guest?.lastName || ''}`.trim(),
      roomNumber: order.room?.number || null,
      serviceType: order.serviceType,
      items: displayItems(order.items).map((item: any) => ({ name: item.item?.name || item.itemName || 'Laundry item', quantity: item.quantity })),
      total: amountValue(order.totalAmount),
      currency: order.currency || 'NGN',
      requestedAt: order.requestedAt || order.createdAt,
      isReprint: true,
    });
    if (result?.error) toast.error(result.error);
  };

  const handleDeliver = async () => {
    if (!order) return;
    setDeliveryConfirmationOpen(false);
    setUpdating(true);
    try {
      const res = await provider.laundry.deliverOrder(order.id);
      if (!res.error) {
        await fetchOrder();
        setSuccessDialog({
          open: true,
          title: 'Order delivered',
          description: 'The laundry order was delivered and the folio was charged successfully.'
        });
      } else {
        toast.error(res.error || 'Failed to deliver order');
      }
    } finally {
      setUpdating(false);
    }
  };

  const handleSettlePayment = async () => {
    if (!order?.folioItem?.folio) return;
    const folio = order.folioItem.folio;
    
    if (amountValue(folio.balance) <= 0) { toast.info('Folio is already fully paid.'); return; }
    
    setProcessingPayment(true);
    try {
      const data = await provider.folios.addPayment(folio.id, {
        amount: amountValue(folio.balance),
        currency: folio.currency,
        method: paymentMethod,
        idempotencyKey: `laundry_pay_${order.id}_${Date.now()}`,
        notes: 'Walk-in laundry payment settled via frontdesk'
      });
      if (data && data.success !== false && !data.error) {
        setPaymentConfirmationOpen(false);
        await fetchOrder();
        setSuccessDialog({
          open: true,
          title: 'Payment recorded',
          description: 'The payment was recorded successfully and the folio has been updated.'
        });
      } else {
        toast.error(data?.error?.message || data?.error || 'Failed to process payment');
      }
    } catch (e: any) {
      toast.error(e?.message || 'Unable to process payment');
    } finally {
      setProcessingPayment(false);
    }
  };

  if (!propertyId) return <div className="min-h-screen bg-[#060b16] p-8 text-center text-slate-400">Select property</div>;

  if (loading) return <div className="min-h-screen bg-[#060b16] flex justify-center items-center p-20"><Loader2 className="w-8 h-8 animate-spin text-cyan-400" /></div>;
  if (!order) return <div className="min-h-screen bg-[#060b16] p-20 text-center text-slate-400">Order not found</div>;

  return (
    <div className="min-h-screen bg-[#060b16] text-slate-100 pb-20">
      <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest Services · Ticket Control"
          title="Manage Order"
          description="Advance order preparation milestones, trigger delivery folio posting, or settle walk-in charges."
          pulseTone="cyan"
          statusBadge={formatCurrency(amountValue(order.totalAmount), order.currency)}
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => goBack(router, '/laundry')}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors"
              >
                <ArrowLeft className="w-4 h-4" /> Back
              </button>
              {provider.hardware.printLaundryDocuments && (
                <Button onClick={handlePrint} variant="outline" size="sm" className="h-9 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]">
                  <Printer className="w-4 h-4 mr-2" /> Print ticket
                </Button>
              )}
            </div>
          }
        />

        <FrontDeskPanel
          eyebrow="Ticket Status"
          title="Fulfillment Workflow"
          icon={<Shirt className="w-4 h-4" />}
          tone="cyan"
          bodyClassName="space-y-6"
        >
          <div className="flex flex-wrap justify-between items-center gap-4 pb-5 border-b border-white/[0.08]">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Status</span>
              <FrontDeskStatusBadge status={order.status} />
            </div>
            <div className="flex flex-wrap gap-2">
              {order.status === 'PENDING' && (
                <Button onClick={() => handleUpdateStatus('COLLECTED')} disabled={updating} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl">
                  {updating ? <Loader2 className="w-4 h-4 animate-spin mr-2"/> : <Clock className="w-4 h-4 mr-2"/>} Collect
                </Button>
              )}
              {order.status === 'COLLECTED' && (
                <Button onClick={() => handleUpdateStatus('WASHING')} disabled={updating} className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl">
                  {updating ? <Loader2 className="w-4 h-4 animate-spin mr-2"/> : <Shirt className="w-4 h-4 mr-2"/>} Start Washing
                </Button>
              )}
              {order.status === 'WASHING' && (
                <Button onClick={() => handleUpdateStatus('READY')} disabled={updating} className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl">
                  {updating ? <Loader2 className="w-4 h-4 animate-spin mr-2"/> : <CheckCircle2 className="w-4 h-4 mr-2"/>} Mark Ready
                </Button>
              )}
              {order.status === 'READY' && (
                <Button onClick={() => setDeliveryConfirmationOpen(true)} disabled={updating} className="bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl px-6 h-11 font-bold shadow-lg shadow-cyan-950/50">
                  {updating ? <Loader2 className="w-4 h-4 animate-spin mr-2"/> : <Truck className="w-4 h-4 mr-2"/>} Deliver & Charge
                </Button>
              )}
            </div>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Items</h2>
            <div className="space-y-2.5">
              {displayItems(order.items).map((item: any) => (
                <div key={item.id} className="flex justify-between items-center p-4 bg-[#060b16] rounded-xl border border-white/[0.08]">
                  <span className="font-semibold text-white">{item.quantity}x {item.item?.name || item.itemName || 'Unnamed laundry item'}</span>
                  <span className="font-semibold text-cyan-200 tabular-nums">{formatCurrency(itemUnitPrice(item), order.currency)}</span>
                </div>
              ))}
            </div>
          </div>

          {order.customerType === 'WALK_IN' && order.status === 'DELIVERED' && order.folioItem?.folio && (
            <div className="p-5 bg-cyan-500/[0.06] rounded-2xl border border-cyan-400/25 space-y-5">
              <h2 className="text-base font-bold text-cyan-200 flex items-center gap-2">
                <Receipt className="w-4 h-4" /> Walk-In Folio Settlement
              </h2>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-4 bg-[#060b16] rounded-xl border border-white/[0.08]">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Charges</p>
                  <p className="text-lg font-extrabold text-white mt-1 tabular-nums">{formatCurrency(amountValue(order.folioItem.folio.totalCharges), order.folioItem.folio.currency)}</p>
                </div>
                <div className="p-4 bg-[#060b16] rounded-xl border border-white/[0.08]">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Paid</p>
                  <p className="text-lg font-extrabold text-emerald-300 mt-1 tabular-nums">{formatCurrency(amountValue(order.folioItem.folio.totalPayments), order.folioItem.folio.currency)}</p>
                </div>
                <div className="p-4 bg-[#060b16] rounded-xl border border-cyan-400/35 col-span-2">
                  <p className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider">Balance Due</p>
                  <p className="text-xl font-black text-cyan-200 mt-1 tabular-nums">{formatCurrency(amountValue(order.folioItem.folio.balance), order.folioItem.folio.currency)}</p>
                </div>
              </div>

              {amountValue(order.folioItem.folio.balance) > 0 ? (
                <div className="flex flex-col sm:flex-row sm:items-end gap-4 p-4 bg-[#060b16] rounded-xl border border-white/[0.08]">
                  <div className="flex-1 space-y-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-300">Payment Method</label>
                    <Select value={paymentMethod} onValueChange={(val) => setPaymentMethod(val || 'CASH')}>
                      <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                        <SelectItem value="CASH" className="focus:bg-white/[0.08] focus:text-white">Cash</SelectItem>
                        <SelectItem value="POS" className="focus:bg-white/[0.08] focus:text-white">POS / Card Terminal</SelectItem>
                        <SelectItem value="CARD" className="focus:bg-white/[0.08] focus:text-white">Online Card</SelectItem>
                        <SelectItem value="BANK_TRANSFER" className="focus:bg-white/[0.08] focus:text-white">Bank Transfer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    onClick={() => setPaymentConfirmationOpen(true)}
                    disabled={processingPayment}
                    className="h-11 px-6 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl"
                  >
                    {processingPayment ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Banknote className="w-4 h-4 mr-2" />}
                    Record Payment
                  </Button>
                </div>
              ) : (
                <FrontDeskModalCallout tone="emerald" icon={<CheckCircle2 className="w-4 h-4" />}>
                  Folio Fully Settled
                </FrontDeskModalCallout>
              )}
            </div>
          )}
        </FrontDeskPanel>
      </div>

      <Dialog open={deliveryConfirmationOpen} onOpenChange={setDeliveryConfirmationOpen}>
        <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-lg`}>
          <FrontDeskModalHeader
            icon={<Truck className="h-5 w-5" />}
            eyebrow="Folio Charge Posting"
            title="Confirm laundry delivery"
            subtitle="The order will be marked delivered and posted to the guest folio."
            tone="cyan"
            onClose={() => setDeliveryConfirmationOpen(false)}
          />
          <div className="space-y-4 p-6">
            <div className="rounded-2xl border border-white/[0.08] bg-[#060b16] p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Order summary</span>
                <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">READY</span>
              </div>
              <div className="space-y-2">
                {displayItems(order.items).map((item: any) => (
                  <div key={String(item.itemId || item.id)} className="flex justify-between gap-3 text-sm">
                    <span className="font-medium text-slate-200">{item.quantity}× {item.item?.name || item.itemName || 'Laundry item'}</span>
                    <span className="font-semibold tabular-nums text-white">{formatCurrency(item.totalPrice || itemUnitPrice(item) * item.quantity, order.currency)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-white/[0.08] pt-3">
                <span className="font-bold text-slate-300">Charge to folio</span>
                <span className="text-xl font-black tabular-nums text-cyan-300">{formatCurrency(amountValue(order.totalAmount), order.currency)}</span>
              </div>
            </div>
            <FrontDeskModalCallout tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
              This action records the delivery and creates the laundry charge. Confirm that the items have been handed to the guest.
            </FrontDeskModalCallout>
          </div>
          <DialogFooter className="border-t border-white/[0.08] bg-[#080e1c] px-6 py-4 gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setDeliveryConfirmationOpen(false)} disabled={updating} className="rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]">Cancel</Button>
            <Button className="rounded-xl bg-cyan-600 text-white hover:bg-cyan-500 font-bold" onClick={handleDeliver} disabled={updating}>
              {updating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Truck className="mr-2 h-4 w-4" />}Confirm delivery & charge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paymentConfirmationOpen} onOpenChange={setPaymentConfirmationOpen}>
        <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-md`}>
          <FrontDeskModalHeader
            icon={<CreditCard className="h-5 w-5" />}
            eyebrow="Settlement Confirmation"
            title="Confirm payment"
            subtitle="Confirm you received the laundry payment before posting to folio."
            tone="cyan"
            onClose={() => setPaymentConfirmationOpen(false)}
          />
          <div className="p-6">
            <div className="rounded-xl border border-cyan-400/25 bg-[#060b16] p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">Payment method</span>
                <span className="font-bold text-white">{paymentMethod.replace('_', ' ')}</span>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-white/[0.08] pt-3">
                <span className="font-semibold text-slate-300">Amount to record</span>
                <span className="text-xl font-black text-cyan-300 tabular-nums">
                  {formatCurrency(amountValue(order.folioItem?.folio?.balance), order.folioItem?.folio?.currency || order.currency)}
                </span>
              </div>
            </div>
          </div>
          <DialogFooter className="border-t border-white/[0.08] bg-[#080e1c] px-6 py-4 gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setPaymentConfirmationOpen(false)} disabled={processingPayment} className="rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]">
              Cancel
            </Button>
            <Button
              className="rounded-xl bg-cyan-600 text-white hover:bg-cyan-500 font-bold"
              onClick={async () => {
                await handleSettlePayment();
              }}
              disabled={processingPayment}
            >
              {processingPayment ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Confirm payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={successDialog.open}
        onOpenChange={open => setSuccessDialog(current => ({ ...current, open }))}
      >
        <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-md text-center`}>
          <div className="p-6 flex flex-col items-center space-y-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/30 bg-emerald-500/15">
              <CheckCircle2 className="h-8 w-8 text-emerald-300" />
            </div>
            <h3 className="text-xl font-bold text-white">{successDialog.title}</h3>
            <p className="text-sm text-slate-400">{successDialog.description}</p>
            <Button
              className="w-full h-11 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 font-bold"
              onClick={() => setSuccessDialog(current => ({ ...current, open: false }))}
            >
              Done
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
