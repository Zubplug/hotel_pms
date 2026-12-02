'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { Button } from '@/components/ui/button';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Shirt, Loader2, Search, Phone } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatRoomNumber } from '@/lib/format-room';
import { goBack } from '@/lib/frontdesk-navigation';
import { toast } from 'sonner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  FrontDeskHeroHeader,
  FrontDeskPanel,
} from '@/components/frontdesk/frontdesk-ui';
import {
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
} from '@/components/frontdesk/frontdesk-modal-shell';

export default function NewLaundryOrderPage() {
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const router = useRouter();
  
  const [items, setItems] = useState<any[]>([]);
  const [selectedItems, setSelectedItems] = useState<Record<string, number>>({});
  
  const [customerType, setCustomerType] = useState<'IN_HOUSE' | 'WALK_IN'>('IN_HOUSE');

  const [reservations, setReservations] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedReservation, setSelectedReservation] = useState<any>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  
  const [walkInDetails, setWalkInDetails] = useState({ firstName: '', lastName: '', phone: '', email: '' });
  const [matchingGuest, setMatchingGuest] = useState<any>(null);
  const searchTimeout = useRef<NodeJS.Timeout | null>(null);

  const [serviceType, setServiceType] = useState('STANDARD');
  const [loading, setLoading] = useState(false);
  const [fetchingGuests, setFetchingGuests] = useState(false);
  const [searchingWalkIn, setSearchingWalkIn] = useState(false);
  
  useEffect(() => {
    if (!propertyId) return;
    provider.laundry.getItems(propertyId)
      .then(res => setItems(res.data || []));
      
    setFetchingGuests(true);
    provider.reservations.list(propertyId, { status: 'CHECKED_IN', pageSize: 200 })
      .then(res => {
         setReservations(res.data?.items || res.data || []);
      })
      .catch(console.error)
      .finally(() => setFetchingGuests(false));
  }, [propertyId]);

  const filteredReservations = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const activeStays = reservations.filter(r => {
      if (r.status !== 'CHECKED_IN') return false;
      const checkOut = new Date(r.checkOut || r.reservationRooms?.[0]?.checkOut || 0);
      return !Number.isNaN(checkOut.getTime()) && checkOut >= today;
    });

    if (!searchQuery) return activeStays;
    return activeStays.filter(r => {
      const name = `${r.primaryGuest?.firstName} ${r.primaryGuest?.lastName}`.toLowerCase();
      const room = formatRoomNumber(r.reservationRooms?.[0]?.room?.number || r.roomNumber).toLowerCase();
      const query = searchQuery.toLowerCase();
      return name.includes(query) || room.includes(query);
    });
  }, [reservations, searchQuery]);

  const handleSelectReservation = (res: any) => {
    setSelectedReservation(res);
    setSearchQuery(`${formatRoomNumber(res.reservationRooms?.[0]?.room?.number || res.roomNumber) || 'N/A'} - ${res.primaryGuest?.firstName} ${res.primaryGuest?.lastName}`);
    setShowDropdown(false);
  };

  const handleWalkInPhoneChange = (phone: string) => {
      setWalkInDetails(prev => ({ ...prev, phone }));
      setMatchingGuest(null);
      if (searchTimeout.current) clearTimeout(searchTimeout.current);

      if (phone.length >= 6) {
          setSearchingWalkIn(true);
          searchTimeout.current = setTimeout(async () => {
              try {
                  // Use the provider which searches local SQLite first, then falls back to cloud
                  const res = await provider.guests.search(phone);
                  if (res?.data && res.data.length > 0) {
                      const guest = res.data[0];
                      setMatchingGuest(guest);
                      setWalkInDetails({
                          firstName: guest.firstName,
                          lastName: guest.lastName || '',
                          phone: guest.phone,
                          email: guest.email || ''
                      });
                  }
              } catch (e) {
                  console.error(e);
              } finally {
                  setSearchingWalkIn(false);
              }
          }, 600);
      }
  };

  const getMultiplier = (type: string) => {
    if (type === 'EXPRESS') return 1.5;
    if (type === 'DRY_CLEAN') return 2.0;
    return 1.0;
  };

  const currentTotal = items.reduce((acc, item) => {
    const qty = selectedItems[item.id] || 0;
    let base = Number(item.basePrice);
    
    // Apply service rules if they exist on the item
    if (item.servicePricingRules && item.servicePricingRules[serviceType]) {
        const rule = item.servicePricingRules[serviceType];
        if (rule.type === 'FIXED') base = rule.amount;
        else if (rule.type === 'MULTIPLIER') base = base * rule.value;
    } else {
        base = base * getMultiplier(serviceType);
    }
    
    return acc + (qty * base);
  }, 0);

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    
    if (customerType === 'IN_HOUSE' && !selectedReservation) { toast.error('Please select a guest'); return; }
    if (customerType === 'WALK_IN') {
        if (!walkInDetails.firstName || !walkInDetails.phone) {
            toast.error('First Name and Phone are required for walk-ins');
            return;
        }
    }

    const orderItems = Object.entries(selectedItems)
      .filter(([_, qty]) => qty > 0)
      .map(([itemId, quantity]) => ({ itemId, quantity }));

    if (orderItems.length === 0) { toast.error('Select at least one item'); return; }
    setLoading(true);

    const payload: any = {
      propertyId,
      customerType,
      serviceType,
      items: orderItems
    };

    if (customerType === 'IN_HOUSE') {
        payload.reservationId = selectedReservation.id;
        payload.guestId = selectedReservation.primaryGuestId;
        const roomId = selectedReservation.reservationRooms?.[0]?.roomId;
        if (roomId) payload.roomId = roomId;
    } else {
        payload.walkInDetails = walkInDetails;
    }

    const res = await provider.laundry.createOrder(payload);

    if (!res.error) {
      const orderId = res.data?.id || res.data?.data?.id;
      if (orderId && provider.hardware.printLaundryDocuments) {
        const selected = Object.entries(selectedItems)
          .filter(([_, qty]) => qty > 0)
          .map(([itemId, quantity]) => ({
            itemId,
            name: items.find((item: any) => item.id === itemId)?.name || 'Laundry item',
            quantity,
          }));
        const multiplier = serviceType === 'EXPRESS' ? 1.5 : serviceType === 'DRY_CLEAN' ? 2 : 1;
        const total = selected.reduce((sum, line) => {
          const item = items.find((candidate: any) => candidate.id === line.itemId);
          return sum + (Number(item?.basePrice || 0) * Number(line.quantity) * multiplier);
        }, 0);
        await provider.hardware.printLaundryDocuments({
          orderNumber: String(orderId).slice(0, 8).toUpperCase(),
          guestName: customerType === 'IN_HOUSE'
            ? `${selectedReservation.primaryGuest?.firstName || ''} ${selectedReservation.primaryGuest?.lastName || ''}`.trim()
            : `${walkInDetails.firstName} ${walkInDetails.lastName}`.trim(),
          roomNumber: customerType === 'IN_HOUSE' ? selectedReservation.reservationRooms?.[0]?.room?.number : null,
          serviceType,
          items: selected,
          total,
          currency: 'NGN',
          requestedAt: new Date().toISOString(),
        });
      }
      router.push('/laundry');
    } else {
      toast.error(res.error || 'Failed to create order');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] pb-20">
      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest Services · Ticket Intake"
          title="New Laundry Order"
          description="Attach garment pressing or dry-cleaning charges to an in-house room or walk-in customer folio."
          pulseTone="cyan"
          statusBadge={formatCurrency(currentTotal, 'NGN')}
          actions={
            <button
              type="button"
              onClick={() => goBack(router, '/laundry')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Dashboard
            </button>
          }
        />

        <FrontDeskPanel
          eyebrow="Order Builder"
          title="Customer & Garment Selection"
          icon={<Shirt className="w-4 h-4" />}
          tone="cyan"
        >
          <form onSubmit={handleSubmit} className="space-y-7">
            <div className="flex gap-1 p-1 bg-[#09090B] border border-white/[0.08] rounded-xl w-full max-w-sm">
              <button
                type="button"
                onClick={() => setCustomerType('IN_HOUSE')}
                className={`flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg transition-all ${
                  customerType === 'IN_HOUSE' ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                In-House Guest
              </button>
              <button
                type="button"
                onClick={() => setCustomerType('WALK_IN')}
                className={`flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg transition-all ${
                  customerType === 'WALK_IN' ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                Walk-In
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {customerType === 'IN_HOUSE' ? (
                <div className="space-y-2 relative">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">Guest / Room Search</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                    <input
                      type="text"
                      placeholder="Search room or guest name..."
                      className={`${FRONTDESK_INPUT_CLASS} h-11 pl-10 pr-10`}
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSelectedReservation(null);
                        setShowDropdown(true);
                      }}
                      onFocus={() => setShowDropdown(true)}
                      onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
                    />
                    {fetchingGuests && (
                      <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 text-cyan-400 w-4 h-4 animate-spin" />
                    )}
                  </div>

                  {showDropdown && filteredReservations.length > 0 && (
                    <div className="absolute z-20 w-full mt-1 bg-[#111216] border border-white/[0.12] rounded-xl shadow-2xl shadow-black/80 max-h-60 overflow-y-auto divide-y divide-white/[0.06]">
                      {filteredReservations.map(res => (
                        <div
                          key={res.id}
                          className="px-4 py-3 hover:bg-cyan-500/15 cursor-pointer flex justify-between items-center transition-colors"
                          onClick={() => handleSelectReservation(res)}
                        >
                          <span className="font-semibold text-white text-sm">{res.primaryGuest?.firstName} {res.primaryGuest?.lastName}</span>
                          <span className="font-mono text-xs bg-white/[0.06] border border-white/[0.08] px-2 py-0.5 rounded text-cyan-200">{formatRoomNumber(res.reservationRooms?.[0]?.room?.number || res.roomNumber) || 'N/A'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5 relative">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 flex justify-between">
                      <span>Phone Number</span>
                      {matchingGuest && <span className="text-cyan-200 text-[11px] bg-cyan-500/15 border border-cyan-400/25 px-2 py-0.5 rounded-full">Existing Guest Found</span>}
                    </label>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                      <input
                        type="tel"
                        required
                        placeholder="Enter phone number..."
                        className={`${FRONTDESK_INPUT_CLASS} h-11 pl-10 pr-10`}
                        value={walkInDetails.phone}
                        onChange={(e) => handleWalkInPhoneChange(e.target.value)}
                      />
                      {searchingWalkIn && <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 text-cyan-400 w-4 h-4 animate-spin" />}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">First Name</label>
                      <input
                        type="text"
                        required
                        disabled={!!matchingGuest}
                        className={`${FRONTDESK_INPUT_CLASS} h-11 disabled:opacity-60`}
                        value={walkInDetails.firstName}
                        onChange={(e) => setWalkInDetails(prev => ({ ...prev, firstName: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">Last Name (Optional)</label>
                      <input
                        type="text"
                        disabled={!!matchingGuest}
                        className={`${FRONTDESK_INPUT_CLASS} h-11 disabled:opacity-60`}
                        value={walkInDetails.lastName}
                        onChange={(e) => setWalkInDetails(prev => ({ ...prev, lastName: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">Service Type</label>
                <Select value={serviceType} onValueChange={(val) => setServiceType(val || 'STANDARD')}>
                  <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                    <SelectItem value="STANDARD" className="focus:bg-white/[0.08] focus:text-white">Standard (Regular Price)</SelectItem>
                    <SelectItem value="EXPRESS" className="focus:bg-white/[0.08] focus:text-white">Express (50% Surcharge)</SelectItem>
                    <SelectItem value="DRY_CLEAN" className="focus:bg-white/[0.08] focus:text-white">Dry Clean (100% Surcharge)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-white/[0.08]">
                <label className="block text-base font-bold text-white">Laundry Items</label>
                <span className="font-bold text-slate-400 text-base">
                  Total: <span className="text-cyan-300 text-xl tabular-nums">{formatCurrency(currentTotal, 'NGN')}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {items.map(item => {
                  const qty = selectedItems[item.id] || 0;
                  const isSelected = qty > 0;

                  let displayPrice = Number(item.basePrice);
                  if (item.servicePricingRules && item.servicePricingRules[serviceType]) {
                    const rule = item.servicePricingRules[serviceType];
                    if (rule.type === 'FIXED') displayPrice = rule.amount;
                    else if (rule.type === 'MULTIPLIER') displayPrice = displayPrice * rule.value;
                  } else {
                    displayPrice = displayPrice * getMultiplier(serviceType);
                  }

                  return (
                    <div
                      key={item.id}
                      className={`border p-4 rounded-2xl flex justify-between items-center transition-colors ${
                        isSelected
                          ? 'border-cyan-400/45 bg-cyan-500/10'
                          : 'border-white/[0.08] bg-[#09090B]'
                      }`}
                    >
                      <div>
                        <p className={`font-bold text-sm ${isSelected ? 'text-cyan-200' : 'text-white'}`}>{item.name}</p>
                        <p className="text-xs font-medium text-slate-400 mt-0.5 tabular-nums">
                          {formatCurrency(displayPrice, item.currency)}
                          {serviceType !== 'STANDARD' && (
                            <span className="text-[11px] text-amber-300 ml-2">({serviceType.replace('_', ' ')})</span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Button type="button" variant="outline" size="sm" className="h-8 w-8 p-0 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.1]" onClick={() => setSelectedItems({ ...selectedItems, [item.id]: Math.max(0, qty - 1) })}>-</Button>
                        <span className="font-bold w-6 text-center text-white tabular-nums">{qty}</span>
                        <Button type="button" variant="outline" size="sm" className="h-8 w-8 p-0 rounded-xl border-cyan-400/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/30" onClick={() => setSelectedItems({ ...selectedItems, [item.id]: qty + 1 })}>+</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.08] flex justify-end">
              <Button type="submit" disabled={loading} className="h-12 px-8 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold shadow-lg shadow-cyan-950/50 text-base">
                {loading ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : <CheckCircle2 className="w-5 h-5 mr-2" />}
                Place Order ({formatCurrency(currentTotal, 'NGN')})
              </Button>
            </div>
          </form>
        </FrontDeskPanel>
      </div>
    </div>
  );
}
