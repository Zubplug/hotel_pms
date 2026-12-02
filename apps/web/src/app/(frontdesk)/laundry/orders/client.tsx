'use client';

import { useState, useEffect } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { Button } from '@/components/ui/button';
import { Loader2, ArrowLeft, Shirt, CheckCircle2, Clock, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import { formatRoomNumber } from '@/lib/format-room';
import {
  FrontDeskHeroHeader,
  FrontDeskPanel,
} from '@/components/frontdesk/frontdesk-ui';

export function LaundryOrdersClient({ managementMode = false }: { managementMode?: boolean }) {
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const router = useRouter();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const itemSummary = (order: any) => {
    const items = Array.isArray(order.items) ? order.items : [];
    if (!items.length) return 'No items recorded';
    const grouped = items.reduce((result: Record<string, number>, item: any) => {
      const name = item.item?.name || item.itemName || 'Laundry item';
      result[name] = (result[name] || 0) + Number(item.quantity || 0);
      return result;
    }, {});
    return Object.entries(grouped).map(([name, quantity]) => `${quantity}× ${name}`).join(', ');
  };

  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    provider.laundry.getOrders(propertyId)
      .then(res => setOrders(res.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [propertyId]);

  const renderStatus = (status: string) => {
    switch (status) {
      case 'PENDING':
        return <span className="border border-amber-400/30 bg-amber-500/15 text-amber-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full w-fit"><Clock className="w-3 h-3"/> Pending</span>;
      case 'WASHING':
        return <span className="border border-indigo-400/30 bg-indigo-500/15 text-indigo-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full w-fit"><Shirt className="w-3 h-3"/> Washing</span>;
      case 'READY':
        return <span className="border border-emerald-400/30 bg-emerald-500/15 text-emerald-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full w-fit"><CheckCircle2 className="w-3 h-3"/> Ready</span>;
      default:
        return <span className="border border-white/[0.12] bg-white/[0.06] text-slate-300 font-semibold text-xs px-2.5 py-0.5 rounded-full w-fit">{status}</span>;
    }
  };

  if (!propertyId) return <div className="min-h-screen bg-[#060b16] p-8 text-center text-slate-400">Select property</div>;

  return (
    <div className="min-h-screen bg-[#060b16] text-slate-100 pb-20">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest Services · Archive"
          title="All Laundry Orders"
          description="Complete roster of in-house and walk-in laundry service tickets."
          pulseTone="cyan"
          statusBadge={`${orders.length} order${orders.length === 1 ? '' : 's'}`}
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => goBack(router, managementMode ? '/management/laundry' : '/laundry')}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors"
              >
                <ArrowLeft className="w-4 h-4" /> Back to Dashboard
              </button>
              {!managementMode && (
                <Button onClick={() => router.push('/laundry/orders/new')} className="h-9 rounded-xl px-4 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold">
                  <Plus className="w-4 h-4 mr-1.5" /> New Order
                </Button>
              )}
            </div>
          }
        />

        <FrontDeskPanel
          eyebrow="Orders"
          title="Service Tickets"
          icon={<Shirt className="w-4 h-4" />}
          tone="cyan"
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#060b16] border-b border-white/[0.08] text-slate-400 uppercase text-[11px] font-semibold tracking-wider">
                <tr>
                  <th className="px-6 py-3.5">Room</th>
                  <th className="px-6 py-3.5">Guest</th>
                  <th className="px-6 py-3.5">Service</th>
                  <th className="px-6 py-3.5">Items</th>
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5">Total</th>
                  {!managementMode && <th className="px-6 py-3.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {loading ? (
                  <tr><td colSpan={managementMode ? 6 : 7} className="text-center p-12"><Loader2 className="w-8 h-8 animate-spin mx-auto text-cyan-400" /></td></tr>
                ) : orders.map(order => (
                  <tr key={order.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-6 py-4 font-bold text-white font-mono">{formatRoomNumber(order.room?.number) || 'Walk-In'}</td>
                    <td className="px-6 py-4 font-medium text-slate-200">
                      {order.reservation?.primaryGuest
                        ? `${order.reservation.primaryGuest.firstName} ${order.reservation.primaryGuest.lastName}`
                        : (order.guest ? `${order.guest.firstName} ${order.guest.lastName}` : 'Unknown')}
                    </td>
                    <td className="px-6 py-4 font-semibold text-slate-300">{order.serviceType.replace('_', ' ')}</td>
                    <td className="max-w-xs px-6 py-4 text-slate-300"><p className="truncate" title={itemSummary(order)}>{itemSummary(order)}</p></td>
                    <td className="px-6 py-4">{renderStatus(order.status)}</td>
                    <td className="px-6 py-4 font-bold text-emerald-300 tabular-nums">{formatCurrency(Number(order.totalAmount), order.currency)}</td>
                    {!managementMode && (
                      <td className="px-6 py-4 text-right">
                        <Button variant="outline" size="sm" className="rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={() => router.push(`/laundry/orders/detail?id=${order.id}`)}>
                          Manage
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FrontDeskPanel>
      </div>
    </div>
  );
}
