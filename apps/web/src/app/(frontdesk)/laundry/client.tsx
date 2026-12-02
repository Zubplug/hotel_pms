'use client';

import { useState, useEffect } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { Button } from '@/components/ui/button';
import { Shirt, CheckCircle2, Clock, ArrowLeft, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import { formatRoomNumber } from '@/lib/format-room';
import {
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
  FrontDeskPanel,
  FrontDeskEmptyState,
} from '@/components/frontdesk/frontdesk-ui';

export function LaundryDashboardClient({ managementMode = false }: { managementMode?: boolean }) {
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const router = useRouter();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchOrders = async () => {
    if (!propertyId) return;
    setLoading(true);
    try {
      const res = await provider.laundry.getOrders(propertyId);
      setOrders(res.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [propertyId]);

  if (!propertyId) {
    return (
      <div className="min-h-screen bg-[#060b16] p-8 text-center text-slate-400">
        Please select a property to view Laundry.
      </div>
    );
  }

  const pending = orders.filter(o => o.status === 'PENDING').length;
  const washing = orders.filter(o => o.status === 'WASHING').length;
  const ready = orders.filter(o => o.status === 'READY').length;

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

  const renderStatus = (status: string) => {
    switch (status) {
      case 'PENDING':
        return <span className="border border-amber-400/30 bg-amber-500/15 text-amber-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full"><Clock className="w-3 h-3"/> Pending</span>;
      case 'WASHING':
        return <span className="border border-indigo-400/30 bg-indigo-500/15 text-indigo-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full"><Shirt className="w-3 h-3"/> Washing</span>;
      case 'READY':
        return <span className="border border-emerald-400/30 bg-emerald-500/15 text-emerald-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full"><CheckCircle2 className="w-3 h-3"/> Ready</span>;
      default:
        return <span className="border border-white/[0.12] bg-white/[0.06] text-slate-300 font-semibold text-xs px-2.5 py-0.5 rounded-full">{status}</span>;
    }
  };

  return (
    <div className="min-h-screen bg-[#060b16] text-slate-100 pb-20">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest Services · Textile Operations"
          title="Laundry Operations"
          description="Monitor pickup, washing, pressing, and folio settlement across active guest and walk-in tickets."
          pulseTone="cyan"
          statusBadge={loading ? 'Refreshing tickets' : `${orders.length} active ticket${orders.length === 1 ? '' : 's'}`}
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              {!managementMode && (
                <button
                  type="button"
                  onClick={() => goBack(router, '/frontdesk')}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" /> Front Desk
                </button>
              )}
              <Button
                onClick={() => router.push(managementMode ? '/management/laundry/catalog' : '/laundry/catalog')}
                variant="outline"
                className="h-9 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white text-xs font-semibold"
              >
                <Shirt className="w-4 h-4 mr-1.5 text-cyan-300" /> Catalog
              </Button>
              {!managementMode && (
                <Button
                  onClick={() => router.push('/laundry/orders/new')}
                  className="h-9 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold shadow-lg shadow-cyan-950/50"
                >
                  <Plus className="w-4 h-4 mr-1.5" /> New Order
                </Button>
              )}
            </div>
          }
        />

        {/* KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FrontDeskMetricTile icon={<Clock className="w-4 h-4" />} label="Pending" value={pending} tone="amber" helper="Awaiting collection or wash" />
          <FrontDeskMetricTile icon={<Shirt className="w-4 h-4" />} label="Washing" value={washing} tone="indigo" helper="In processing pipeline" />
          <FrontDeskMetricTile icon={<CheckCircle2 className="w-4 h-4" />} label="Ready / Done" value={ready} tone="emerald" href={managementMode ? '/management/laundry/orders' : '/laundry/orders'} helper="Click to view all orders" />
        </div>

        {/* Recent Orders List */}
        <FrontDeskPanel
          eyebrow="Work Queue"
          title="Recent Laundry Orders"
          subtitle="Live textile service queue"
          icon={<Shirt className="w-4 h-4" />}
          tone="cyan"
          action={
            <Link
              href={managementMode ? '/management/laundry/orders' : '/laundry/orders'}
              className="text-xs font-bold text-cyan-300 hover:text-cyan-200 transition-colors"
            >
              View All Orders -&gt;
            </Link>
          }
        >
          <div className="space-y-3">
            {orders.length === 0 ? (
              <FrontDeskEmptyState
                icon={<Shirt className="w-7 h-7 text-slate-400" />}
                title="No recent laundry orders found"
                description="Create a new order for an in-house guest or walk-in customer."
              />
            ) : (
              orders.slice(0, 15).map((order) => {
                const guestName = order.reservation?.primaryGuest
                  ? `${order.reservation.primaryGuest.firstName} ${order.reservation.primaryGuest.lastName}`
                  : (order.guest ? `${order.guest.firstName} ${order.guest.lastName}` : 'Unknown Guest');
                const initials = guestName.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase();

                return (
                  <div key={order.id} className="group bg-[#060b16] border border-white/[0.08] hover:border-cyan-400/35 transition-all rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="flex items-center gap-3.5 flex-1 min-w-0">
                      <div className="w-11 h-11 shrink-0 rounded-xl bg-cyan-500/15 border border-cyan-400/25 text-cyan-200 flex items-center justify-center font-bold text-sm">
                        {initials}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-start gap-2">
                          <h3 className="font-bold text-white truncate">{guestName}</h3>
                          <span className="font-mono text-xs font-bold text-slate-200 bg-white/[0.06] border border-white/[0.08] px-2.5 py-0.5 rounded-lg shrink-0">
                            {formatRoomNumber(order.room?.number) || 'Walk-In'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 mt-1.5">
                          <span className="text-xs font-medium text-slate-400">{order.serviceType.replace('_', ' ')}</span>
                          <span className="text-slate-600 text-xs">•</span>
                          <span className="text-xs font-bold text-emerald-300 tabular-nums">{formatCurrency(Number(order.totalAmount), order.currency)}</span>
                          <span className="text-slate-600 text-xs">•</span>
                          {renderStatus(order.status)}
                        </div>
                        <p className="mt-1.5 truncate text-xs font-medium text-cyan-300/90" title={itemSummary(order)}>{itemSummary(order)}</p>
                      </div>
                    </div>

                    {!managementMode && (
                      <div className="shrink-0 sm:pl-3 sm:border-l sm:border-white/[0.08]">
                        <Button size="sm" variant="outline" className="w-full sm:w-auto rounded-xl px-4 border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white" onClick={() => router.push(`/laundry/orders/detail?id=${order.id}`)}>
                          Manage
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </FrontDeskPanel>
      </div>
    </div>
  );
}
