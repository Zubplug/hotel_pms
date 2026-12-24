'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Barcode,
  BarChart3,
  Building2,
  CalendarCheck2,
  CreditCard,
  Crown,
  Gift,
  LayoutGrid,
  Minus,
  Package,
  PauseCircle,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { computeSpaServiceSelectionPricing } from '@hotel-pms/types';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import {
  formatNaira,
  formatTimeShort,
  SPA_DELIVERY_MODE_LABELS,
  type SpaDeliveryMode,
} from '@/lib/spa/phase2-types';
import {
  calculateSpaCheckoutSummary,
  calculateSpaDiscountAmount,
  evaluateSpaVoucher,
  previewSpaPointsRedemption,
  type SpaLoyaltyProgramSummary,
} from '@/lib/spa/pos-utils';
import { readOfflineShift, saveOfflineShift } from '@/lib/desktop/workspaces';
import { ProductCatalogCard, ServiceCatalogCard } from './components/PosCatalogCard';
import { PosCheckoutModal } from './components/PosCheckoutModal';
import { PosDashboardPanel } from './components/PosDashboardPanel';
import { PosHeldOrdersDrawer } from './components/PosHeldOrdersDrawer';
import { PosReceiptModal } from './components/PosReceiptModal';
import { PosShiftModal } from './components/PosShiftModal';
import { PosWalkInGuestModal } from './components/PosWalkInGuestModal';
import type {
  ActiveShiftInfo,
  CartItem,
  DiscoverySection,
  HeldTransaction,
  InHouseGuestRow,
  PosMembershipPlanRow,
  PosMetrics,
  PosPackageTemplateRow,
  PosPropertyInfo,
  PosRetailRow,
  PosServiceRow,
  PosTherapistRow,
  PromoVoucherRow,
  ReceiptLoyaltyInfo,
  RecentOrderRow,
  SplitPaymentLeg,
  UnpaidAppointmentRow,
} from './components/types';

const DEFAULT_METRICS: PosMetrics = {
  todaySales: 0,
  transactionCount: 0,
  servicesSold: 0,
  productsSold: 0,
  avgTicket: 0,
  outstandingBalances: 0,
  unpaidCount: 0,
  walkInCount: 0,
  appointmentCount: 0,
  paymentMethodBreakdown: {},
};

function matchesDept(svc: PosServiceRow, section: DiscoverySection): boolean {
  const dept = (svc.department || 'SPA').toUpperCase();
  const type = (svc.serviceType || '').toUpperCase();
  if (section === 'ALL') return true;
  if (section === 'SPA') {
    return dept === 'SPA' || dept === 'WELLNESS' || (!['SALON', 'BARBER', 'NAILS', 'BEAUTY', 'MAKEUP'].includes(dept));
  }
  if (section === 'SALON') {
    return dept === 'SALON' || dept === 'BEAUTY' || dept === 'MAKEUP' || ['HAIR', 'MAKEUP', 'LASH_BROW', 'WAXING', 'AESTHETIC'].includes(type);
  }
  if (section === 'BARBER') {
    return dept === 'BARBER' || type === 'BARBER';
  }
  if (section === 'NAILS') {
    return dept === 'NAILS' || type === 'NAIL';
  }
  return true;
}

export default function SpaPosPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();

  const [section, setSection] = useState<DiscoverySection>('ALL');
  const [loading, setLoading] = useState(true);
  const [operatingMode, setOperatingMode] = useState<'STANDALONE' | 'HOTEL_INTEGRATED'>('STANDALONE');
  const [property, setProperty] = useState<PosPropertyInfo | null>(null);
  const [locationId, setLocationId] = useState('');
  const [locationName, setLocationName] = useState('');
  const [services, setServices] = useState<PosServiceRow[]>([]);
  const [retailProducts, setRetailProducts] = useState<PosRetailRow[]>([]);
  const [therapists, setTherapists] = useState<PosTherapistRow[]>([]);
  const [appointments, setAppointments] = useState<UnpaidAppointmentRow[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrderRow[]>([]);
  const [packages, setPackages] = useState<PosPackageTemplateRow[]>([]);
  const [membershipPlans, setMembershipPlans] = useState<PosMembershipPlanRow[]>([]);
  const [activePackagePurchases, setActivePackagePurchases] = useState<
    Array<{ id: string; packageCode: string; customerName: string; remainingCredits: number; totalCredits: number; spaPackage?: { name: string } }>
  >([]);
  const [activeMemberships, setActiveMemberships] = useState<
    Array<{ id: string; membershipNumber: string; customerName: string; remainingCycleCredits: number; totalCycleCredits: number; plan?: { name: string } }>
  >([]);
  const [metrics, setMetrics] = useState<PosMetrics>(DEFAULT_METRICS);
  const [activeShift, setActiveShift] = useState<ActiveShiftInfo | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [apptStatusFilter, setApptStatusFilter] = useState<'ALL' | 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED'>('ALL');
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'UNPAID' | 'PAID' | 'VOIDED'>('ALL');
  const [barcodeInput, setBarcodeInput] = useState('');

  // Cart & pricing state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountMode, setDiscountMode] = useState<'FIXED' | 'PERCENTAGE'>('FIXED');
  const [discountValue, setDiscountValue] = useState(0);
  const [tipAmount, setTipAmount] = useState(0);
  const [orderNotes, setOrderNotes] = useState('');
  const [linkedAppointmentId, setLinkedAppointmentId] = useState<string | null>(null);
  const [recommendedNotes, setRecommendedNotes] = useState<string[]>([]);

  // Vouchers
  const [vouchers, setVouchers] = useState<PromoVoucherRow[]>([]);
  const [voucherInput, setVoucherInput] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<{ code: string; name: string; discountAmount: number } | null>(null);
  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [voucherSaving, setVoucherSaving] = useState(false);
  const [voucherForm, setVoucherForm] = useState({
    code: '',
    name: '',
    discountType: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED_AMOUNT',
    value: 10,
    minSpend: '',
    maxUses: '',
    expiresAt: '',
  });

  // Customer & Loyalty
  const [guestId, setGuestId] = useState<string | null>(null);
  const [guestQuery, setGuestQuery] = useState('');
  const [guestOptions, setGuestOptions] = useState<
    Array<{
      id: string;
      firstName: string;
      lastName: string;
      phone?: string | null;
      isVip?: boolean;
      notes?: string | null;
      _count?: { spaAppointments?: number };
      spaLoyaltyAccounts?: Array<{ pointsBalance: number; tierName: string; lifetimePointsEarned: number }>;
    }>
  >([]);
  const [selectedGuestMeta, setSelectedGuestMeta] = useState<{ isVip?: boolean; notes?: string | null; visits?: number } | null>(null);
  const [loyaltyProgram, setLoyaltyProgram] = useState<SpaLoyaltyProgramSummary | null>(null);
  const [guestLoyalty, setGuestLoyalty] = useState<{
    guestId: string;
    pointsBalance: number;
    tierName: string;
    lifetimePointsEarned: number;
  } | null>(null);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [requestedRedeemPoints, setRequestedRedeemPoints] = useState('');
  const [customerName, setCustomerName] = useState('Walk-In Guest');
  const [customerPhone, setCustomerPhone] = useState('');
  const [reservationId, setReservationId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [folioId, setFolioId] = useState<string | null>(null);
  const [roomNumber, setRoomNumber] = useState('');
  const [hotelQuery, setHotelQuery] = useState('');
  const [inHouseGuests, setInHouseGuests] = useState<InHouseGuestRow[]>([]);

  // Settlement
  const [payments, setPayments] = useState<SplitPaymentLeg[]>([{ method: 'CASH', amount: 0, reference: null }]);
  const [allowPartial, setAllowPartial] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);

  // Modals / Drawers
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<RecentOrderRow | null>(null);
  const [receiptLoyalty, setReceiptLoyalty] = useState<ReceiptLoyaltyInfo>(null);

  // Refund / Void modal
  const [refundTarget, setRefundTarget] = useState<RecentOrderRow | null>(null);
  const [refundMode, setRefundMode] = useState<'REFUND' | 'PARTIAL' | 'VOID'>('REFUND');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  // Collect Balance modal
  const [settleTarget, setSettleTarget] = useState<RecentOrderRow | null>(null);
  const [settleMethod, setSettleMethod] = useState<SplitPaymentLeg['method']>('CASH');
  const [settleAmount, setSettleAmount] = useState('');
  const [settleRef, setSettleRef] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);

  // Package / Membership Sell modal
  const [planSaleTarget, setPlanSaleTarget] = useState<
    | { kind: 'PACKAGE'; row: PosPackageTemplateRow }
    | { kind: 'MEMBERSHIP'; row: PosMembershipPlanRow }
    | null
  >(null);
  const [planSaleMethod, setPlanSaleMethod] = useState<string>('CASH');
  const [planSaleBusy, setPlanSaleBusy] = useState(false);

  // Held orders (persisted locally for instant offline + online access)
  const heldStorageKey = `lodgecore_spa_pos_held_${locationId || 'default'}`;
  const [heldOrders, setHeldOrders] = useState<HeldTransaction[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(heldStorageKey);
      if (raw) setHeldOrders(JSON.parse(raw));
    } catch {
      // ignore storage errors
    }
  }, [heldStorageKey]);

  const persistHeld = useCallback(
    (next: HeldTransaction[]) => {
      setHeldOrders(next);
      try {
        localStorage.setItem(heldStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    },
    [heldStorageKey],
  );

  // Check user role permissions for showing refund/void controls (backend always enforces)
  const canRefund = useMemo(() => {
    const role = String(session?.user?.role || '').toUpperCase();
    const perms: string[] = Array.isArray((session?.user as any)?.permissions)
      ? (session?.user as any).permissions
      : [];
    if (['SUPER_ADMIN', 'HOTEL_MANAGER', 'DIRECTOR', 'SPA_MANAGER', 'ADMIN'].includes(role)) return true;
    if (perms.includes('spa.pos.refund')) return true;
    return perms.length === 0; // Let backend enforce if session payload doesn't include perms array
  }, [session]);

  const loadShiftBadge = useCallback(async (locId?: string) => {
    if (isDesktopMode) {
      const local = readOfflineShift('spa-pos', locId || 'default');
      if (local && local.status === 'OPEN') {
        const cashIn = local.cashMovements.filter((m) => m.type === 'CASH_IN').reduce((s, m) => s + m.amount, 0);
        const cashOut = local.cashMovements.filter((m) => m.type === 'CASH_OUT').reduce((s, m) => s + m.amount, 0);
        const expectedCash = local.openingCash + local.cashSalesTotal + cashIn - cashOut - local.refundTotal;
        setActiveShift({
          id: local.id,
          status: local.status,
          cashierName: local.cashierName,
          openedAt: local.openedAt,
          openingCash: local.openingCash,
          expectedCash,
          totalSales: local.cashSalesTotal + local.cardSalesTotal + local.transferSalesTotal + local.roomChargeTotal,
        } as unknown as ActiveShiftInfo);
      } else {
        setActiveShift(null);
      }
      return;
    }
    try {
      const qs = locId ? `?spaLocationId=${encodeURIComponent(locId)}` : '';
      const res = await provider.spa.mutateSetup(`pos/shifts${qs}`, 'GET');
      if (!res.error && res.data) {
        setActiveShift(res.data.activeShift ?? null);
      }
    } catch {
      // non-fatal
    }
  }, [provider, isDesktopMode]);

  const loadWorkspace = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const [res, mbrRes] = await Promise.all([
        provider.spa.getPosWorkspace({ spaLocationId: locationId || null }),
        provider.spa.getMemberships({ spaLocationId: locationId || null }),
      ]);
      if (mbrRes.data) {
        setActivePackagePurchases(
          (mbrRes.data.packagePurchases ?? []).filter((p: any) => p.status === 'ACTIVE' && p.remainingCredits > 0),
        );
        setActiveMemberships(
          (mbrRes.data.memberships ?? []).filter((m: any) => m.status === 'ACTIVE' && m.remainingCycleCredits > 0),
        );
        if (mbrRes.data.packages?.length) setPackages(mbrRes.data.packages);
        if (mbrRes.data.plans?.length) setMembershipPlans(mbrRes.data.plans);
      }
      if (res.error) {
        toast.error(res.error);
      } else if (res.data) {
        const d = res.data;
        setOperatingMode(d.operatingMode || 'STANDALONE');
        if (d.property) setProperty(d.property);
        if (d.location?.id && !locationId) setLocationId(d.location.id);
        if (d.location?.name) setLocationName(d.location.name);
        setServices(d.services ?? []);
        setRetailProducts(d.retailProducts ?? []);
        setTherapists(d.therapists ?? []);
        setAppointments(d.appointments ?? []);
        setRecentOrders(d.recentOrders ?? []);
        setVouchers(d.vouchers ?? []);
        if (d.packages?.length) setPackages(d.packages);
        if (d.membershipPlans?.length) setMembershipPlans(d.membershipPlans);
        if (d.posMetrics) setMetrics(d.posMetrics);
        if (d.loyaltyProgram) setLoyaltyProgram(d.loyaltyProgram);
        void loadShiftBadge(d.location?.id || locationId || undefined);

        if (typeof window !== 'undefined') {
          const apId = new URLSearchParams(window.location.search).get('appointmentId');
          if (apId && d.appointments?.length && cart.length === 0) {
            const matched = (d.appointments as UnpaidAppointmentRow[]).find((a) => a.id === apId);
            if (matched) loadAppointmentIntoCart(matched);
          }
        }
      }
      if (!silent) setLoading(false);
    },
    [provider, locationId, loadShiftBadge], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    void loadWorkspace();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (operatingMode !== 'HOTEL_INTEGRATED') return;
    const h = setTimeout(async () => {
      const res = await provider.spa.searchCustomers(hotelQuery);
      if (res.data?.inHouseGuests) setInHouseGuests(res.data.inHouseGuests);
    }, 180);
    return () => clearTimeout(h);
  }, [operatingMode, hotelQuery, provider]);

  useEffect(() => {
    const q = guestQuery.trim();
    if (!q) {
      setGuestOptions([]);
      return;
    }
    const h = setTimeout(async () => {
      const res = await provider.spa.searchCustomers(q);
      if (res.data?.customers) setGuestOptions((res.data.customers ?? []).slice(0, 8));
    }, 200);
    return () => clearTimeout(h);
  }, [guestQuery, provider]);

  useEffect(() => {
    if (!guestId) {
      setGuestLoyalty(null);
      setUseLoyaltyPoints(false);
      setRequestedRedeemPoints('');
      return;
    }
    let cancelled = false;
    (async () => {
      const res = await provider.spa.getLoyalty({ guestId });
      if (cancelled || res.error || !res.data) return;
      if (res.data.program) setLoyaltyProgram(res.data.program);
      const acc = res.data.accounts?.[0];
      setGuestLoyalty({
        guestId,
        pointsBalance: Number(acc?.pointsBalance ?? 0),
        tierName: acc?.tierName || 'BRONZE',
        lifetimePointsEarned: Number(acc?.lifetimePointsEarned ?? 0),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [guestId, provider]);

  const grossPreDiscount = useMemo(
    () => calculateSpaCheckoutSummary({ items: cart, discountAmount: 0, tipAmount: 0, taxMode: 'INCLUSIVE' }).grossTotal,
    [cart],
  );

  const manualOrVoucherDiscount = useMemo(() => {
    if (appliedVoucher) return appliedVoucher.discountAmount;
    return calculateSpaDiscountAmount({
      grossTotal: grossPreDiscount,
      mode: discountMode,
      value: discountValue,
    });
  }, [appliedVoucher, grossPreDiscount, discountMode, discountValue]);

  const preLoyaltySummary = useMemo(
    () =>
      calculateSpaCheckoutSummary({
        items: cart,
        discountAmount: manualOrVoucherDiscount,
        tipAmount: 0,
        taxMode: 'INCLUSIVE',
      }),
    [cart, manualOrVoucherDiscount],
  );

  const loyaltyPreview = useMemo(() => {
    if (!useLoyaltyPoints || !loyaltyProgram?.isEnabled || !guestLoyalty || guestLoyalty.pointsBalance <= 0) {
      return null;
    }
    return previewSpaPointsRedemption({
      billTotal: preLoyaltySummary.netBeforeTip,
      pointsBalance: guestLoyalty.pointsBalance,
      requestedPoints: requestedRedeemPoints.trim() ? Number(requestedRedeemPoints) : null,
      program: loyaltyProgram,
    });
  }, [useLoyaltyPoints, loyaltyProgram, guestLoyalty, preLoyaltySummary.netBeforeTip, requestedRedeemPoints]);

  const summary = useMemo(
    () =>
      calculateSpaCheckoutSummary({
        items: cart,
        discountAmount: manualOrVoucherDiscount + (loyaltyPreview?.discountAmount ?? 0),
        tipAmount,
        taxMode: 'INCLUSIVE',
      }),
    [cart, manualOrVoucherDiscount, loyaltyPreview?.discountAmount, tipAmount],
  );

  useEffect(() => {
    if (payments.length === 1 && !allowPartial) {
      setPayments([{ ...payments[0], amount: summary.netTotal }]);
    }
  }, [summary.netTotal, allowPartial]); // eslint-disable-line react-hooks/exhaustive-deps

  // Active customer prepaid credits
  const customerPackages = useMemo(() => {
    const n = customerName.trim().toLowerCase();
    if (!n || n === 'walk-in guest') return [];
    return activePackagePurchases.filter((p) => p.customerName.toLowerCase().includes(n));
  }, [activePackagePurchases, customerName]);

  const customerMemberships = useMemo(() => {
    const n = customerName.trim().toLowerCase();
    if (!n || n === 'walk-in guest') return [];
    return activeMemberships.filter((m) => m.customerName.toLowerCase().includes(n));
  }, [activeMemberships, customerName]);

  function resolvePosServiceSelection(svc: PosServiceRow, variantId?: string | null, addonIds?: string[] | null) {
    const variants = svc.variants ?? [];
    const variant = variantId
      ? variants.find((v) => v.id === variantId) ?? null
      : variants.find((v) => v.isDefault) ?? variants[0] ?? null;
    const linkedAddons = (svc.addonLinks ?? [])
      .map((l) => l.addon)
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
    const addons = linkedAddons.filter((a) => (addonIds ?? []).includes(a.id));
    const pricing = computeSpaServiceSelectionPricing({
      basePrice: Number(svc.price),
      baseDurationMinutes: Number(svc.durationMinutes ?? 60),
      baseBufferMinutes: svc.bufferMinutes ?? 0,
      variant: variant
        ? {
            id: variant.id,
            name: variant.name,
            price: Number(variant.price),
            durationMinutes: Number(variant.durationMinutes ?? svc.durationMinutes ?? 60),
            bufferMinutes: variant.bufferMinutes,
          }
        : null,
      addons: addons.map((a) => ({
        id: a.id,
        name: a.name,
        price: Number(a.price),
        durationMinutes: a.durationMinutes,
        bufferMinutes: a.bufferMinutes,
      })),
    });
    return {
      variant,
      variantId: variant?.id ?? null,
      addonIds: addons.map((a) => a.id),
      name: variant ? `${svc.name} — ${variant.name}` : svc.name,
      unitPrice: pricing.unitPrice,
    };
  }

  function updateServiceCartLine(key: string, svc: PosServiceRow, next: { variantId?: string | null; addonIds?: string[] }) {
    setCart((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        const resolved = resolvePosServiceSelection(
          svc,
          next.variantId !== undefined ? next.variantId : line.variantId,
          next.addonIds !== undefined ? next.addonIds : line.addonIds,
        );
        return {
          ...line,
          variantId: resolved.variantId,
          addonIds: resolved.addonIds,
          name: resolved.name,
          unitPrice: resolved.unitPrice,
        };
      }),
    );
  }

  function addServiceToCart(svc: PosServiceRow) {
    const resolved = resolvePosServiceSelection(svc, null, []);
    setCart((prev) => {
      const existing = prev.find(
        (c) =>
          c.kind === 'SERVICE' &&
          c.spaServiceId === svc.id &&
          (c.variantId ?? null) === resolved.variantId &&
          (c.addonIds ?? []).length === 0,
      );
      if (existing) {
        return prev.map((c) => (c.key === existing.key ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          key: `svc-${svc.id}-${resolved.variantId ?? 'base'}-${Date.now()}`,
          kind: 'SERVICE',
          spaServiceId: svc.id,
          posProductId: svc.posProductId ?? null,
          variantId: resolved.variantId,
          addonIds: resolved.addonIds,
          name: resolved.name,
          quantity: 1,
          unitPrice: resolved.unitPrice,
          taxRate: Number(svc.taxRate ?? 0),
          taxTreatment: svc.taxTreatment || 'STANDARD',
        },
      ];
    });
  }

  function addRetailToCart(rp: PosRetailRow) {
    const prodId = rp.posProduct?.id || rp.posProductId;
    const name = rp.posProduct?.name || rp.stockItem?.name || 'Retail Product';
    const unitPrice = Number(rp.retailPrice ?? rp.posProduct?.price ?? 0);
    const maxQty = rp.stockItem ? Number(rp.stockItem.quantityOnHand ?? 0) : Infinity;

    if (rp.stockItem && maxQty <= 0) {
      toast.error(`${name} is out of stock`);
      return;
    }

    setCart((prev) => {
      const existing = prev.find((c) => c.kind === 'RETAIL' && c.posProductId === prodId);
      if (existing) {
        if (existing.quantity + 1 > maxQty) {
          toast.error(`Only ${maxQty} available in stock`);
          return prev;
        }
        return prev.map((c) => (c.key === existing.key ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          key: `ret-${prodId}-${Date.now()}`,
          kind: 'RETAIL',
          posProductId: prodId,
          name,
          quantity: 1,
          unitPrice,
          taxRate: Number(rp.posProduct?.taxRate ?? 0),
          taxTreatment: rp.posProduct?.taxTreatment || 'STANDARD',
        },
      ];
    });
  }

  function loadAppointmentIntoCart(app: UnpaidAppointmentRow) {
    setLinkedAppointmentId(app.id);
    setGuestId(app.guestId ?? null);
    setUseLoyaltyPoints(false);
    setRequestedRedeemPoints('');
    setCustomerName(app.customerName);
    setCustomerPhone(app.customerPhone ?? '');
    setReservationId(app.reservationId ?? null);
    setRoomId(app.roomId ?? null);
    setFolioId(app.folioId ?? null);
    setRoomNumber(app.roomNumberSnapshot || app.roomNumber || '');

    const recs: string[] = [];
    const mapped: CartItem[] = [];
    app.items.forEach((it, i) => {
      if (it.session?.recommendedProductNote) recs.push(it.session.recommendedProductNote);
      const assignedTherapist =
        it.therapist || it.therapists?.find((t) => t.therapist)?.therapist || null;
      mapped.push({
        key: `app-item-${it.id}-${i}`,
        kind: 'SERVICE',
        spaServiceId: it.spaServiceId,
        posProductId: it.service?.posProductId ?? null,
        variantId: it.variantId ?? null,
        addonIds: (it.addonsSnapshot ?? []).map((a) => a.id).filter(Boolean),
        specialistId: assignedTherapist?.id ?? null,
        specialistName: assignedTherapist?.displayName ?? null,
        name: it.variantNameSnapshot
          ? `${it.serviceNameSnapshot || it.service?.name || 'Spa Treatment'} — ${it.variantNameSnapshot}`
          : it.serviceNameSnapshot || it.service?.name || 'Spa Treatment',
        quantity: 1,
        unitPrice: Number(it.unitPrice ?? it.price ?? it.service?.price ?? 0),
        taxRate: Number(it.service?.taxRate ?? 0),
        taxTreatment: it.service?.taxTreatment || 'STANDARD',
      });
      const equipFee = Number(it.equipmentFee ?? it.equipment?.extraFee ?? 0);
      if (equipFee > 0) {
        mapped.push({
          key: `app-equip-${it.id}-${i}`,
          kind: 'SERVICE',
          name: `${it.equipment?.name || 'Equipment'} Add-On Fee`,
          quantity: 1,
          unitPrice: equipFee,
          taxRate: 0,
          taxTreatment: 'EXEMPT',
        });
      }
    });
    const deliveryFee = Number(app.deliveryFee ?? 0);
    if (deliveryFee > 0) {
      const modeLabel =
        SPA_DELIVERY_MODE_LABELS[(app.deliveryMode || 'IN_SPA') as SpaDeliveryMode] ||
        app.deliveryMode ||
        'Callout';
      mapped.push({
        key: `app-delivery-${app.id}`,
        kind: 'SERVICE',
        name: `Delivery / Callout Fee (${modeLabel})`,
        quantity: 1,
        unitPrice: deliveryFee,
        taxRate: 0,
        taxTreatment: 'EXEMPT',
      });
    }
    setCart(mapped);
    setRecommendedNotes(recs);
    if (app.customerType === 'HOTEL_GUEST' && app.folioId) {
      setPayments([{ method: 'ROOM_CHARGE', amount: 0, reference: null }]);
    }
    toast.success(`Loaded appointment for ${app.customerName}`);
  }

  function resetCart() {
    setCart([]);
    setDiscountMode('FIXED');
    setDiscountValue(0);
    setTipAmount(0);
    setOrderNotes('');
    setAppliedVoucher(null);
    setVoucherInput('');
    setLinkedAppointmentId(null);
    setGuestId(null);
    setSelectedGuestMeta(null);
    setGuestLoyalty(null);
    setUseLoyaltyPoints(false);
    setRequestedRedeemPoints('');
    setCustomerName('Walk-In Guest');
    setCustomerPhone('');
    setReservationId(null);
    setRoomId(null);
    setFolioId(null);
    setRoomNumber('');
    setRecommendedNotes([]);
    setAllowPartial(false);
    setPayments([{ method: 'CASH', amount: 0, reference: null }]);
  }

  function handleHoldCart() {
    if (cart.length === 0) {
      toast.error('Add items before holding a transaction');
      return;
    }
    const held: HeldTransaction = {
      id: `hold-${Date.now()}`,
      heldAt: new Date().toISOString(),
      customerName,
      customerPhone,
      guestId,
      reservationId,
      roomId,
      folioId,
      roomNumber,
      linkedAppointmentId,
      cart,
      discountMode,
      discountValue,
      tipAmount,
      notes: orderNotes,
      total: summary.netTotal,
    };
    persistHeld([held, ...heldOrders]);
    resetCart();
    toast.success(`Transaction held for ${held.customerName}`);
  }

  function handleRetrieveHeld(h: HeldTransaction) {
    setCart(h.cart);
    setCustomerName(h.customerName);
    setCustomerPhone(h.customerPhone);
    setGuestId(h.guestId);
    setReservationId(h.reservationId);
    setRoomId(h.roomId);
    setFolioId(h.folioId);
    setRoomNumber(h.roomNumber);
    setLinkedAppointmentId(h.linkedAppointmentId);
    setDiscountMode(h.discountMode);
    setDiscountValue(h.discountValue);
    setTipAmount(h.tipAmount);
    setOrderNotes(h.notes);
    persistHeld(heldOrders.filter((x) => x.id !== h.id));
    setHeldOpen(false);
    toast.success(`Resumed cart for ${h.customerName}`);
  }

  function handleBarcodeScan(e: React.FormEvent) {
    e.preventDefault();
    const code = barcodeInput.trim().toLowerCase();
    if (!code) return;
    const match = retailProducts.find(
      (r) =>
        (r.barcode || '').toLowerCase() === code ||
        (r.posProduct?.itemCode || '').toLowerCase() === code,
    );
    if (!match) {
      toast.error(`No retail item matched barcode "${barcodeInput}"`);
      return;
    }
    addRetailToCart(match);
    setBarcodeInput('');
    toast.success(`Added ${match.posProduct?.name || 'product'} to cart`);
  }

  async function handleApplyVoucher(rawCode?: string) {
    const code = (rawCode ?? voucherInput).trim().toUpperCase();
    if (!code) {
      toast.error('Enter a promo or voucher code');
      return;
    }
    if (cart.length === 0) {
      toast.error('Add at least one item before applying a promo code');
      return;
    }
    const cached = vouchers.find((v) => v.code.toUpperCase() === code);
    if (isDesktopMode) {
      if (!cached) {
        toast.error(`Promo code "${code}" is not in local POS cache`);
        return;
      }
      try {
        const res = evaluateSpaVoucher({
          voucher: {
            code: cached.code,
            name: cached.name,
            discountType: cached.discountType === 'FIXED_AMOUNT' ? 'FIXED_AMOUNT' : 'PERCENTAGE',
            value: Number(cached.value),
            minSpend: cached.minSpend != null ? Number(cached.minSpend) : null,
            maxUses: cached.maxUses ?? null,
            usedCount: cached.usedCount ?? 0,
            expiresAt: cached.expiresAt ? new Date(cached.expiresAt) : null,
            isActive: cached.isActive,
          },
          grossAmount: grossPreDiscount,
        });
        setVoucherInput(res.code);
        setAppliedVoucher({ code: res.code, name: cached.name, discountAmount: res.discountAmount });
        toast.success(`Applied ${res.code} (-${formatNaira(res.discountAmount)})`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to apply promo code');
      }
      return;
    }

    const res = await provider.spa.evaluateVoucher({ code, grossAmount: grossPreDiscount });
    if (res.error || !res.data) {
      toast.error(res.error || 'Promo code cannot be applied');
      return;
    }
    const discount = Number(res.data.evaluation?.discountAmount ?? 0);
    setVoucherInput(code);
    setAppliedVoucher({ code, name: res.data.voucher?.name || code, discountAmount: discount });
    toast.success(`Applied ${code} (-${formatNaira(discount)})`);
  }

  async function handleConfirmCheckout() {
    if (cart.length === 0) return;
    if (useLoyaltyPoints && loyaltyPreview?.reason && loyaltyPreview.pointsUsed === 0) {
      toast.error(loyaltyPreview.reason);
      return;
    }
    setCheckingOut(true);
    const pointsToRedeem =
      useLoyaltyPoints && loyaltyPreview && loyaltyPreview.pointsUsed > 0 ? loyaltyPreview.pointsUsed : undefined;

    const payload = {
      spaLocationId: locationId || undefined,
      appointmentId: linkedAppointmentId,
      guestId: guestId || undefined,
      customerName: customerName.trim() || 'Walk-In Guest',
      customerPhone: customerPhone.trim() || null,
      reservationId,
      roomId,
      folioId,
      roomNumber: roomNumber.trim() || null,
      discountAmount: manualOrVoucherDiscount,
      tipAmount: isDesktopMode ? undefined : tipAmount,
      allowPartial: isDesktopMode ? undefined : allowPartial,
      voucherCode: appliedVoucher?.code || null,
      redeemPoints: pointsToRedeem,
      notes: orderNotes.trim() || null,
      items: cart.map(({ key: _k, ...item }) => item),
      payments: summary.netTotal <= 0 ? [] : payments,
    };

    const res = await provider.spa.checkoutPosOrder(payload);
    setCheckingOut(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    if (isDesktopMode) {
      const local = readOfflineShift('spa-pos', locationId || 'default');
      if (local && local.status === 'OPEN') {
        const legs = summary.netTotal <= 0 ? [] : payments;
        const cashAdd = legs.filter((p) => p.method === 'CASH').reduce((s, p) => s + Number(p.amount || 0), 0);
        const cardAdd = legs.filter((p) => p.method === 'CARD' || p.method === 'POS').reduce((s, p) => s + Number(p.amount || 0), 0);
        const trfAdd = legs.filter((p) => p.method === 'BANK_TRANSFER').reduce((s, p) => s + Number(p.amount || 0), 0);
        const rmAdd = legs.filter((p) => p.method === 'ROOM_CHARGE').reduce((s, p) => s + Number(p.amount || 0), 0);
        saveOfflineShift(
          {
            ...local,
            cashSalesTotal: local.cashSalesTotal + cashAdd,
            cardSalesTotal: local.cardSalesTotal + cardAdd,
            transferSalesTotal: local.transferSalesTotal + trfAdd,
            roomChargeTotal: local.roomChargeTotal + rmAdd,
            transactionCount: local.transactionCount + 1,
          },
          'spa-pos',
          locationId || 'default',
        );
        void loadShiftBadge(locationId);
      }
    }

    toast.success(
      isDesktopMode
        ? 'Checkout completed offline & queued for sync'
        : res.data?.balanceDue > 0.5
          ? `Order saved with ${formatNaira(res.data.balanceDue)} outstanding balance`
          : 'Spa POS checkout completed',
    );
    setCheckoutOpen(false);
    setReceiptLoyalty(res.data?.loyalty ?? null);
    if (res.data?.order) setReceiptOrder(res.data.order);
    resetCart();
    await loadWorkspace(true);
  }

  async function handleRefundSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget || !refundReason.trim()) return;
    setRefundBusy(true);

    if (refundMode === 'REFUND' && isDesktopMode) {
      const res = await provider.spa.refundPosOrder({
        orderId: refundTarget.id,
        reason: refundReason.trim(),
      });
      setRefundBusy(false);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success('Order refunded & stock restored');
      setRefundTarget(null);
      setRefundReason('');
      await loadWorkspace(true);
      return;
    }

    try {
      const res = await provider.spa.mutateSetup('pos/refund', 'POST', {
        orderId: refundTarget.id,
        reason: refundReason.trim(),
        mode: refundMode === 'VOID' ? 'VOID' : 'REFUND',
        amount: refundMode === 'PARTIAL' ? Number(refundAmount) : undefined,
      });
      if (res.error) throw new Error(res.error);
      toast.success(
        refundMode === 'PARTIAL'
          ? `Partial refund of ${formatNaira(Number(refundAmount))} recorded`
          : refundMode === 'VOID'
            ? 'Transaction voided & audited'
            : 'Order refunded & retail stock restored',
      );
      setRefundTarget(null);
      setRefundReason('');
      setRefundAmount('');
      await loadWorkspace(true);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to process refund');
    } finally {
      setRefundBusy(false);
    }
  }

  async function handleSettleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!settleTarget) return;
    setSettleBusy(true);
    try {
      const res = await provider.spa.mutateSetup('pos/settle', 'POST', {
        orderId: settleTarget.id,
        payments: [
          {
            method: settleMethod,
            amount: Number(settleAmount),
            reference: settleRef.trim() || null,
          },
        ],
      });
      if (res.error) throw new Error(res.error);
      const json = res.data || {};
      toast.success(
        json.balanceDue <= 0.5
          ? 'Balance settled in full — order closed!'
          : `Collected payment (${formatNaira(json.balanceDue)} remaining)`,
      );
      setSettleTarget(null);
      setSettleRef('');
      if (json.order) setReceiptOrder(json.order);
      await loadWorkspace(true);
    } catch (err: any) {
      toast.error(err?.message || 'Balance collection failed');
    } finally {
      setSettleBusy(false);
    }
  }

  async function handleSellPlanSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!planSaleTarget) return;
    setPlanSaleBusy(true);
    try {
      const body =
        planSaleTarget.kind === 'PACKAGE'
          ? {
              action: 'SELL_PACKAGE',
              spaLocationId: locationId || undefined,
              spaPackageId: planSaleTarget.row.id,
              guestId: guestId || undefined,
              customerName: customerName.trim() || 'Walk-In Guest',
              customerPhone: customerPhone.trim() || null,
              paymentMethod: planSaleMethod,
              folioId,
              reservationId,
            }
          : {
              action: 'SELL_MEMBERSHIP',
              spaLocationId: locationId || undefined,
              membershipPlanId: planSaleTarget.row.id,
              guestId: guestId || undefined,
              customerName: customerName.trim() || 'Walk-In Guest',
              customerPhone: customerPhone.trim() || null,
              paymentMethod: planSaleMethod,
              folioId,
              reservationId,
            };
      const res = await provider.spa.mutateSetup('memberships', 'POST', body);
      if (res.error) throw new Error(res.error);
      toast.success(`${planSaleTarget.row.name} sold to ${customerName}!`);
      setPlanSaleTarget(null);
      await loadWorkspace(true);
    } catch (err: any) {
      toast.error(err?.message || 'Could not complete plan sale');
    } finally {
      setPlanSaleBusy(false);
    }
  }

  const cartUpsellSuggestions = useMemo(() => {
    const serviceIds = new Set(
      cart.filter((c) => c.kind === 'SERVICE' && c.spaServiceId).map((c) => c.spaServiceId as string),
    );
    if (serviceIds.size === 0) return [];
    const prodIdsInCart = new Set(cart.filter((c) => c.kind === 'RETAIL').map((c) => c.posProductId));
    const seen = new Set<string>();
    const out: Array<{ posProductId: string; productName: string; price: number; reasonNote?: string | null; retailRow: PosRetailRow | null }> = [];
    for (const svc of services) {
      if (!serviceIds.has(svc.id)) continue;
      for (const rec of svc.productRecommendations ?? []) {
        if (prodIdsInCart.has(rec.posProductId) || seen.has(rec.posProductId)) continue;
        seen.add(rec.posProductId);
        const retailRow = retailProducts.find((rp) => (rp.posProduct?.id || rp.posProductId) === rec.posProductId) ?? null;
        out.push({
          posProductId: rec.posProductId,
          productName: rec.posProduct?.name || retailRow?.posProduct?.name || 'Recommended Product',
          price: Number(retailRow?.retailPrice ?? rec.posProduct?.price ?? 0),
          reasonNote: rec.reasonNote,
          retailRow,
        });
      }
    }
    return out;
  }, [cart, services, retailProducts]);

  const serviceCategories = useMemo(() => {
    const cats = new Set<string>();
    services.filter((s) => matchesDept(s, section)).forEach((s) => {
      if (s.category?.name) cats.add(s.category.name);
    });
    return ['ALL', ...Array.from(cats)];
  }, [services, section]);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => {
      if (!matchesDept(s, section)) return false;
      if (categoryFilter !== 'ALL' && s.category?.name !== categoryFilter) return false;
      if (q && !`${s.name} ${s.category?.name || ''} ${s.code || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [services, section, categoryFilter, search]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return retailProducts.filter((r) => {
      if (!q) return true;
      return `${r.posProduct?.name || ''} ${r.brand || ''} ${r.variantLabel || ''} ${r.barcode || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [retailProducts, search]);

  const filteredAppointments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return appointments.filter((a) => {
      if (apptStatusFilter !== 'ALL' && a.status !== apptStatusFilter) return false;
      if (!q) return true;
      return `${a.customerName} ${a.appointmentNumber || ''} ${a.customerPhone || ''}`.toLowerCase().includes(q);
    });
  }, [appointments, apptStatusFilter, search]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recentOrders.filter((o) => {
      if (orderFilter === 'UNPAID' && !['UNPAID', 'PARTIALLY_PAID'].includes(String(o.paymentStatus || ''))) {
        return false;
      }
      if (orderFilter === 'PAID' && (o.status === 'VOIDED' || o.paymentStatus !== 'PAID')) return false;
      if (orderFilter === 'VOIDED' && o.status !== 'VOIDED') return false;
      if (!q) return true;
      return `${o.orderNumber} ${o.displayName || ''}`.toLowerCase().includes(q);
    });
  }, [recentOrders, orderFilter, search]);

  const qtyByServiceId = useMemo(() => {
    const m = new Map<string, number>();
    cart.forEach((c) => {
      if (c.kind === 'SERVICE' && c.spaServiceId) m.set(c.spaServiceId, (m.get(c.spaServiceId) || 0) + c.quantity);
    });
    return m;
  }, [cart]);

  const qtyByProductId = useMemo(() => {
    const m = new Map<string, number>();
    cart.forEach((c) => {
      if (c.kind === 'RETAIL' && c.posProductId) m.set(c.posProductId, (m.get(c.posProductId) || 0) + c.quantity);
    });
    return m;
  }, [cart]);

  const navItems: Array<{ key: DiscoverySection; label: string; icon: React.FC<{ className?: string }>; count?: number }> = [
    { key: 'ALL', label: 'All Services', icon: LayoutGrid, count: services.length },
    { key: 'SPA', label: 'Spa Treatments', icon: Sparkles, count: services.filter((s) => matchesDept(s, 'SPA')).length },
    { key: 'SALON', label: 'Salon & Beauty', icon: Scissors, count: services.filter((s) => matchesDept(s, 'SALON')).length },
    { key: 'BARBER', label: 'Barber', icon: Scissors, count: services.filter((s) => matchesDept(s, 'BARBER')).length },
    { key: 'NAILS', label: 'Nails', icon: Sparkles, count: services.filter((s) => matchesDept(s, 'NAILS')).length },
    { key: 'PRODUCTS', label: 'Products', icon: Package, count: retailProducts.length },
    { key: 'PACKAGES', label: 'Packages', icon: ShoppingBag, count: packages.length },
    { key: 'MEMBERSHIPS', label: 'Memberships', icon: Crown, count: membershipPlans.length },
    { key: 'APPOINTMENTS', label: 'Appointments', icon: CalendarCheck2, count: appointments.length },
    { key: 'ORDERS', label: 'Orders & Unpaid', icon: RotateCcw, count: recentOrders.length },
    { key: 'DASHBOARD', label: 'Dashboard', icon: BarChart3 },
  ];

  const isServiceSection = ['ALL', 'SPA', 'SALON', 'BARBER', 'NAILS'].includes(section);

  return (
    <div className="min-h-[calc(100vh-4rem)] space-y-3 text-slate-100">
      {/* Top Operational Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0c1726] px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500/30 to-[#d4a853]/20 border border-teal-400/30 text-teal-200">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base md:text-lg font-bold tracking-tight text-white">LodgeCore Spa POS</h1>
              {locationName && (
                <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-medium text-slate-300">
                  {locationName}
                </span>
              )}
              {isDesktopMode && (
                <span className="rounded-full border border-teal-500/40 bg-teal-500/15 px-2.5 py-0.5 text-[10px] font-bold text-teal-300">
                  Offline-First
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              Today: <strong className="text-[#e5c176]">{formatNaira(metrics.todaySales)}</strong> · {metrics.transactionCount} sale(s)
              {metrics.unpaidCount > 0 && (
                <span className="text-amber-300"> · {metrics.unpaidCount} unpaid</span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleBarcodeScan} className="relative hidden sm:block">
            <Barcode className="absolute left-3 top-2.5 h-3.5 w-3.5 text-teal-400" />
            <input
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan barcode…"
              className="w-40 lg:w-48 rounded-xl border border-white/10 bg-[#060d17] py-1.5 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
            />
          </form>

          {!isDesktopMode && (
            <button
              type="button"
              onClick={() => setShiftModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                activeShift
                  ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              <Wallet className="h-3.5 w-3.5" />
              {activeShift ? `Shift Open · ${formatNaira(activeShift.expectedCash)}` : 'Open Shift'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setVoucherModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#d4a853]/35 bg-[#d4a853]/10 px-3 py-2 text-xs font-semibold text-[#f0d290] hover:bg-[#d4a853]/20"
          >
            <Tag className="h-3.5 w-3.5" /> Promos
          </button>

          <Link
            href="/spa/reports"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <BarChart3 className="h-3.5 w-3.5" /> Reports
          </Link>

          <button
            type="button"
            onClick={() => void loadWorkspace(true)}
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-white/10"
            title="Refresh POS"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main 3-Section Commercial POS Layout */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 items-start">
        {/* LEFT SECTION: Discovery Navigation Rail */}
        <aside className="lg:col-span-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible rounded-2xl border border-white/[0.08] bg-[#0c1726] p-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setSection(item.key);
                  setCategoryFilter('ALL');
                }}
                className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-teal-500 to-emerald-500 text-slate-950 shadow-md'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {item.label}
                </span>
                {item.count !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      active ? 'bg-slate-950/20 text-slate-950' : 'bg-white/10 text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* CENTER SECTION: Selection Grid / Appointments / Orders / Dashboard */}
        <main className="lg:col-span-6 space-y-3 min-w-0">
          {section !== 'DASHBOARD' && (
            <div className="flex flex-col gap-2 rounded-2xl border border-white/[0.08] bg-[#0c1726] p-3">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search services, products, barcodes, clients, or receipt #…"
                  className="w-full rounded-xl border border-white/10 bg-[#060d17] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
                />
              </div>

              {isServiceSection && serviceCategories.length > 2 && (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {serviceCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                        categoryFilter === cat
                          ? 'border-teal-400/50 bg-teal-500/20 text-teal-200'
                          : 'border-white/10 bg-[#060d17] text-slate-400 hover:text-white'
                      }`}
                    >
                      {cat === 'ALL' ? 'All Categories' : cat}
                    </button>
                  ))}
                </div>
              )}

              {section === 'APPOINTMENTS' && (
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setApptStatusFilter(st)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                        apptStatusFilter === st
                          ? 'border-teal-400/50 bg-teal-500/20 text-teal-200'
                          : 'border-white/10 bg-[#060d17] text-slate-400'
                      }`}
                    >
                      {st === 'ALL' ? 'All Active' : st.replace(/_/g, ' ')}
                    </button>
                  ))}
                </div>
              )}

              {section === 'ORDERS' && (
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'UNPAID', 'PAID', 'VOIDED'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setOrderFilter(st)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                        orderFilter === st
                          ? 'border-teal-400/50 bg-teal-500/20 text-teal-200'
                          : 'border-white/10 bg-[#060d17] text-slate-400'
                      }`}
                    >
                      {st === 'UNPAID' ? 'Unpaid / Partial' : st === 'VOIDED' ? 'Refunded / Void' : st === 'ALL' ? 'All Orders' : 'Paid'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-52 rounded-2xl border border-white/[0.06] bg-[#0c1726]/70 animate-pulse" />
              ))}
            </div>
          ) : section === 'DASHBOARD' ? (
            <PosDashboardPanel
              metrics={metrics}
              activeShift={activeShift}
              appointmentsCount={appointments.length}
              onOpenShift={() => setShiftModalOpen(true)}
              onGoToOrders={() => {
                setSection('ORDERS');
                setOrderFilter('UNPAID');
              }}
            />
          ) : isServiceSection ? (
            filteredServices.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1726]/50 p-12 text-center text-xs text-slate-400">
                No matching services in this category.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {filteredServices.map((svc) => (
                  <ServiceCatalogCard
                    key={svc.id}
                    service={svc}
                    inCartQty={qtyByServiceId.get(svc.id) || 0}
                    onAdd={addServiceToCart}
                  />
                ))}
              </div>
            )
          ) : section === 'PRODUCTS' ? (
            filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1726]/50 p-12 text-center text-xs text-slate-400">
                No retail products found. Manage stock in{' '}
                <Link href="/spa/inventory" className="text-teal-300 underline">
                  Inventory &amp; Retail
                </Link>
                .
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {filteredProducts.map((rp) => (
                  <ProductCatalogCard
                    key={rp.id}
                    product={rp}
                    inCartQty={qtyByProductId.get(rp.posProduct?.id || rp.posProductId) || 0}
                    onAdd={addRetailToCart}
                  />
                ))}
              </div>
            )
          ) : section === 'PACKAGES' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {packages.length === 0 ? (
                  <div className="col-span-full rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400">
                    No active packages configured. Create one in{' '}
                    <Link href="/spa/memberships" className="text-teal-300 underline">
                      Memberships &amp; Packages
                    </Link>
                    .
                  </div>
                ) : (
                  packages.map((pkg) => (
                    <div
                      key={pkg.id}
                      className="rounded-2xl border border-[#d4a853]/30 bg-gradient-to-br from-[#d4a853]/10 to-[#0c1726] p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <span className="rounded-md bg-[#d4a853]/20 px-2 py-0.5 text-[10px] font-bold uppercase text-[#f0d290]">
                          {pkg.packageType.replace(/_/g, ' ')}
                        </span>
                        <h3 className="mt-2 text-sm font-bold text-white">{pkg.name}</h3>
                        <p className="mt-1 text-xs text-slate-400">
                          {pkg.totalCredits} credits · Valid {pkg.validityDays} days
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                        <span className="text-base font-bold text-[#e5c176]">{formatNaira(pkg.price)}</span>
                        <button
                          type="button"
                          onClick={() => setPlanSaleTarget({ kind: 'PACKAGE', row: pkg })}
                          className="rounded-xl bg-[#d4a853] px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-[#e5c176]"
                        >
                          Sell Package
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {activePackagePurchases.length > 0 && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0c1726] p-4 space-y-2">
                  <div className="text-xs font-bold text-white">Active Prepaid Package Credits</div>
                  {activePackagePurchases.slice(0, 8).map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#060d17] px-3 py-2 text-xs">
                      <div>
                        <div className="font-semibold text-white">{p.customerName}</div>
                        <div className="text-[11px] text-teal-300">
                          {p.spaPackage?.name || 'Package'} ({p.packageCode}) · {p.remainingCredits}/{p.totalCredits} left
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await provider.spa.redeemCredit({
                            sourceType: 'PACKAGE',
                            sourceId: p.id,
                            creditsCount: 1,
                            appointmentId: linkedAppointmentId,
                          });
                          if (r.error) toast.error(r.error);
                          else {
                            toast.success(`Redeemed 1 credit from ${p.packageCode}`);
                            await loadWorkspace(true);
                          }
                        }}
                        className="rounded-lg bg-teal-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-teal-400"
                      >
                        Redeem 1
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : section === 'MEMBERSHIPS' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {membershipPlans.length === 0 ? (
                  <div className="col-span-full rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400">
                    No active VIP membership plans yet. Create one in{' '}
                    <Link href="/spa/memberships" className="text-teal-300 underline">
                      Memberships &amp; Packages
                    </Link>
                    .
                  </div>
                ) : (
                  membershipPlans.map((plan) => (
                    <div
                      key={plan.id}
                      className="rounded-2xl border border-indigo-400/30 bg-gradient-to-br from-indigo-500/10 to-[#0c1726] p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-200">
                          <Crown className="h-3 w-3" /> {plan.billingCycle}
                        </span>
                        <h3 className="mt-2 text-sm font-bold text-white">{plan.name}</h3>
                        <p className="mt-1 text-xs text-slate-400">
                          {plan.includedCreditsPerCycle} credits/cycle · {Number(plan.discountPercent)}% perk discount
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                        <span className="text-base font-bold text-indigo-200">{formatNaira(plan.price)}</span>
                        <button
                          type="button"
                          onClick={() => setPlanSaleTarget({ kind: 'MEMBERSHIP', row: plan })}
                          className="rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-400"
                        >
                          Enroll VIP
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {activeMemberships.length > 0 && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0c1726] p-4 space-y-2">
                  <div className="text-xs font-bold text-white">Active Member Credits</div>
                  {activeMemberships.slice(0, 8).map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#060d17] px-3 py-2 text-xs">
                      <div>
                        <div className="font-semibold text-white">{m.customerName}</div>
                        <div className="text-[11px] text-indigo-300">
                          {m.plan?.name || 'Membership'} ({m.membershipNumber}) · {m.remainingCycleCredits}/{m.totalCycleCredits} left
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await provider.spa.redeemCredit({
                            sourceType: 'MEMBERSHIP',
                            sourceId: m.id,
                            creditsCount: 1,
                            appointmentId: linkedAppointmentId,
                          });
                          if (r.error) toast.error(r.error);
                          else {
                            toast.success(`Redeemed 1 credit from ${m.membershipNumber}`);
                            await loadWorkspace(true);
                          }
                        }}
                        className="rounded-lg bg-indigo-500 px-3 py-1 text-[11px] font-bold text-white hover:bg-indigo-400"
                      >
                        Redeem 1
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : section === 'APPOINTMENTS' ? (
            <div className="space-y-2.5">
              {filteredAppointments.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-xs text-slate-400">
                  No unpaid appointments matching your filter.
                </div>
              ) : (
                filteredAppointments.map((app) => {
                  const total =
                    app.items.reduce(
                      (s, it) =>
                        s +
                        Number(it.unitPrice ?? it.price ?? it.service?.price ?? 0) +
                        Number(it.equipmentFee ?? it.equipment?.extraFee ?? 0),
                      0,
                    ) + Number(app.deliveryFee ?? 0);
                  const staffNames = Array.from(
                    new Set(
                      app.items.flatMap((it) => {
                        const list = (it.therapists ?? [])
                          .map((t) => t.therapist?.displayName)
                          .filter(Boolean) as string[];
                        if (list.length) return list;
                        return it.therapist?.displayName ? [it.therapist.displayName] : [];
                      }),
                    ),
                  );
                  return (
                    <div
                      key={app.id}
                      className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border p-4 ${
                        linkedAppointmentId === app.id
                          ? 'border-teal-400 bg-teal-500/10'
                          : 'border-white/[0.08] bg-[#0c1726]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">{app.customerName}</span>
                          <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                            {app.status}
                          </span>
                          {app.appointmentNumber && (
                            <span className="font-mono text-[10px] text-slate-400">{app.appointmentNumber}</span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          {formatTimeShort(app.scheduledStart)} · {app.items.map((i) => i.serviceNameSnapshot || i.service?.name).join(', ')}
                          {staffNames.length ? ` · ${staffNames.join(', ')}` : ''}
                          {app.customerType === 'HOTEL_GUEST' && (app.roomNumberSnapshot || app.roomNumber)
                            ? ` · Rm ${app.roomNumberSnapshot || app.roomNumber}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-sm font-bold text-[#e5c176]">{formatNaira(total)}</span>
                        <button
                          type="button"
                          onClick={() => loadAppointmentIntoCart(app)}
                          className="rounded-xl bg-teal-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400"
                        >
                          {linkedAppointmentId === app.id ? 'Loaded' : 'Load Bill'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            /* ORDERS & UNPAID */
            <div className="space-y-2.5">
              {filteredOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-xs text-slate-400">
                  No orders matching this filter.
                </div>
              ) : (
                filteredOrders.map((ord) => {
                  const total = Number(ord.total || 0);
                  const paid = (ord.payments ?? [])
                    .filter((p) => p.status === 'CONFIRMED' || p.status === 'PAID')
                    .reduce((s, p) => s + Number(p.amount || 0), 0);
                  const due = Math.max(0, total - paid);
                  const isUnpaid =
                    ord.status !== 'VOIDED' &&
                    (due > 0.5 || ord.paymentStatus === 'UNPAID' || ord.paymentStatus === 'PARTIALLY_PAID');

                  return (
                    <div
                      key={ord.id}
                      className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-white/[0.08] bg-[#0c1726] p-4"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-white">{ord.orderNumber}</span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              ord.status === 'VOIDED'
                                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                : isUnpaid
                                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {ord.status === 'VOIDED' ? 'VOIDED' : ord.paymentStatus || ord.status}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          {ord.displayName || 'Walk-In Guest'} · {new Date(ord.createdAt).toLocaleString()}
                          {ord.serverStaff ? ` · ${ord.serverStaff.firstName}` : ''}
                        </div>
                        {isUnpaid && (
                          <div className="mt-0.5 text-[11px] font-semibold text-amber-300">
                            Paid {formatNaira(paid)} · Balance due {formatNaira(due)}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-white">{formatNaira(total)}</span>
                        {isUnpaid && !isDesktopMode && (
                          <button
                            type="button"
                            onClick={() => {
                              setSettleTarget(ord);
                              setSettleAmount(String(Math.round(due * 100) / 100));
                              setSettleMethod('CASH');
                            }}
                            className="rounded-lg bg-amber-400 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300"
                          >
                            Collect Balance
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReceiptLoyalty(null);
                            setReceiptOrder(ord);
                          }}
                          className="rounded-lg border border-white/15 p-2 text-slate-300 hover:bg-white/10"
                          title="Print / View Receipt"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        {ord.status !== 'VOIDED' && canRefund && (
                          <button
                            type="button"
                            onClick={() => {
                              setRefundTarget(ord);
                              setRefundMode('REFUND');
                              setRefundAmount(String(Math.round(paid * 100) / 100));
                              setRefundReason('');
                            }}
                            className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                          >
                            Refund / Void
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </main>

        {/* RIGHT SECTION: Current Transaction / Cart */}
        <aside className="lg:col-span-4 lg:sticky lg:top-4 flex flex-col rounded-2xl border border-white/[0.08] bg-[#0c1726] p-4 space-y-3 shadow-xl">
          {/* Cart Header */}
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-teal-400" />
              <h2 className="text-sm font-bold text-white">
                Current Bill
                {cart.length > 0 && (
                  <span className="ml-1.5 rounded-full bg-teal-500/20 px-2 py-0.5 text-[10px] text-teal-200">
                    {cart.reduce((s, c) => s + c.quantity, 0)}
                  </span>
                )}
              </h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setHeldOpen(true)}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/10"
              >
                Held ({heldOrders.length})
              </button>
              {cart.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleHoldCart}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
                    title="Pause / hold transaction"
                  >
                    <PauseCircle className="h-3 w-3" /> Hold
                  </button>
                  <button
                    type="button"
                    onClick={resetCart}
                    className="rounded-lg px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-500/10"
                    title="Clear cart"
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Customer Selector */}
          <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#060d17] p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                <User className="h-3.5 w-3.5 text-teal-400" />
                {customerName}
                {selectedGuestMeta?.isVip && (
                  <span className="rounded bg-[#d4a853]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#f0d290]">VIP</span>
                )}
              </span>
              <div className="flex items-center gap-1.5">
                {!isDesktopMode && (
                  <button
                    type="button"
                    onClick={() => setWalkInOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-teal-400/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-200 hover:bg-teal-500/20"
                  >
                    <UserPlus className="h-3 w-3" /> New
                  </button>
                )}
                {(guestId || folioId) && (
                  <button
                    type="button"
                    onClick={() => {
                      setGuestId(null);
                      setSelectedGuestMeta(null);
                      setGuestLoyalty(null);
                      setFolioId(null);
                      setReservationId(null);
                      setRoomNumber('');
                      setCustomerName('Walk-In Guest');
                      setCustomerPhone('');
                    }}
                    className="text-[10px] text-slate-400 hover:text-rose-300"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                value={guestQuery}
                onChange={(e) => setGuestQuery(e.target.value)}
                placeholder="Search customer by name, phone, email…"
                className="w-full rounded-lg border border-white/10 bg-[#0c1726] py-1.5 pl-8 pr-2.5 text-[11px] text-white placeholder:text-slate-500"
              />
              {guestOptions.length > 0 && (
                <div className="mt-1 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-white/10 bg-[#0c1726] p-1">
                  {guestOptions.map((g) => {
                    const acc = g.spaLoyaltyAccounts?.[0];
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setGuestId(g.id);
                          setSelectedGuestMeta({
                            isVip: g.isVip,
                            notes: g.notes,
                            visits: g._count?.spaAppointments,
                          });
                          setCustomerName(`${g.firstName} ${g.lastName}`.trim());
                          setCustomerPhone(g.phone ?? '');
                          setGuestQuery('');
                          setGuestOptions([]);
                        }}
                        className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] hover:bg-white/10"
                      >
                        <span className="truncate font-medium text-white">
                          {g.firstName} {g.lastName}
                          {g.phone ? <span className="ml-1 text-slate-400">{g.phone}</span> : null}
                        </span>
                        <span className="shrink-0 text-[#e5c176] font-semibold">
                          {acc ? `${acc.pointsBalance} pts` : 'New'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedGuestMeta?.notes && (
              <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-[10px] text-amber-200">
                Note: {selectedGuestMeta.notes}
              </div>
            )}

            {(customerPackages.length > 0 || customerMemberships.length > 0) && (
              <div className="rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-2.5 py-1.5 text-[10px] text-indigo-200">
                Prepaid entitlement available:{' '}
                <strong>
                  {customerPackages.reduce((s, p) => s + p.remainingCredits, 0) +
                    customerMemberships.reduce((s, m) => s + m.remainingCycleCredits, 0)}{' '}
                  credit(s)
                </strong>{' '}
                — redeem from Packages/Memberships before charging!
              </div>
            )}

            {guestLoyalty && loyaltyProgram?.isEnabled && (
              <div className="flex items-center justify-between rounded-lg border border-[#d4a853]/30 bg-[#d4a853]/10 px-2.5 py-1 text-[10px]">
                <span className="inline-flex items-center gap-1 text-[#f0d290]">
                  <Gift className="h-3 w-3" /> {guestLoyalty.tierName}
                </span>
                <span className="font-bold text-[#f0d290]">
                  {guestLoyalty.pointsBalance.toLocaleString()} pts ({formatNaira(guestLoyalty.pointsBalance * Number(loyaltyProgram.nairaPerPoint || 0))})
                </span>
              </div>
            )}

            {operatingMode === 'HOTEL_INTEGRATED' && (
              <div className="space-y-1 pt-1 border-t border-white/[0.06]">
                <div className="flex items-center justify-between text-[10px] text-indigo-300">
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3 w-3" /> Hotel Room Folio
                  </span>
                  {folioId && <span className="font-bold text-emerald-300">Linked: Rm {roomNumber}</span>}
                </div>
                <input
                  value={hotelQuery}
                  onChange={(e) => setHotelQuery(e.target.value)}
                  placeholder="Lookup checked-in guest or room #…"
                  className="w-full rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1 text-[11px] text-white placeholder:text-slate-500"
                />
                {hotelQuery.trim().length > 0 && inHouseGuests.length > 0 && (
                  <div className="max-h-20 space-y-1 overflow-y-auto">
                    {inHouseGuests.map((g) => (
                      <button
                        key={g.reservationId}
                        type="button"
                        onClick={() => {
                          setGuestId(g.guestId ?? null);
                          setCustomerName(g.customerName);
                          setCustomerPhone(g.customerPhone ?? '');
                          setReservationId(g.reservationId);
                          setRoomId(g.roomId ?? null);
                          setFolioId(g.folioId ?? null);
                          setRoomNumber(g.roomNumber);
                          setHotelQuery('');
                        }}
                        className="flex w-full items-center justify-between rounded-md bg-[#0c1726] px-2 py-1 text-[11px] hover:bg-white/10"
                      >
                        <span className="text-white">{g.customerName}</span>
                        <span className="text-indigo-300">Rm {g.roomNumber}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="max-h-[300px] space-y-2 overflow-y-auto pr-0.5">
            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-10 text-center text-xs text-slate-500">
                Tap any treatment, salon service, barber cut, or retail product to start a bill.
              </div>
            ) : (
              cart.map((item) => {
                const svc =
                  item.kind === 'SERVICE' && item.spaServiceId
                    ? services.find((s) => s.id === item.spaServiceId)
                    : undefined;
                const variants = svc?.variants ?? [];
                const addons = (svc?.addonLinks ?? [])
                  .map((l) => l.addon)
                  .filter((a): a is NonNullable<typeof a> => Boolean(a));
                return (
                  <div key={item.key} className="rounded-xl border border-white/[0.08] bg-[#060d17] p-2.5 text-xs space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-white leading-snug">{item.name}</div>
                        <div className="text-[10px] text-slate-400">
                          <span className={item.kind === 'RETAIL' ? 'text-indigo-300' : 'text-teal-300'}>{item.kind}</span> ·{' '}
                          {formatNaira(item.unitPrice)} each
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((r) => (r.key === item.key ? { ...r, quantity: r.quantity - 1 } : r))
                                .filter((r) => r.quantity > 0),
                            )
                          }
                          className="rounded-md border border-white/10 p-1 text-slate-300 hover:bg-white/10"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center font-bold text-white">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev.map((r) => (r.key === item.key ? { ...r, quantity: r.quantity + 1 } : r)),
                            )
                          }
                          className="rounded-md border border-white/10 p-1 text-slate-300 hover:bg-white/10"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((r) => r.key !== item.key))}
                          className="ml-0.5 text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Specialist Assignment for Service lines */}
                    {item.kind === 'SERVICE' && therapists.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <UserCheck className="h-3 w-3 text-teal-400 shrink-0" />
                        <select
                          value={item.specialistId || ''}
                          onChange={(e) => {
                            const th = therapists.find((t) => t.id === e.target.value);
                            setCart((prev) =>
                              prev.map((r) =>
                                r.key === item.key
                                  ? { ...r, specialistId: th?.id ?? null, specialistName: th?.displayName ?? null }
                                  : r,
                              ),
                            );
                          }}
                          className="flex-1 rounded-lg border border-white/10 bg-[#0c1726] px-2 py-1 text-[10px] text-slate-200"
                        >
                          <option value="">Assign therapist / stylist / barber…</option>
                          {therapists.map((th) => (
                            <option key={th.id} value={th.id}>
                              {th.displayName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Variants & Add-ons */}
                    {svc && (variants.length > 0 || addons.length > 0) && (
                      <div className="space-y-1">
                        {variants.length > 0 && (
                          <select
                            value={item.variantId ?? ''}
                            onChange={(e) => updateServiceCartLine(item.key, svc, { variantId: e.target.value || null })}
                            className="w-full rounded-lg border border-white/10 bg-[#0c1726] px-2 py-1 text-[10px] text-slate-100"
                          >
                            {variants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name} ({formatNaira(Number(v.price))})
                              </option>
                            ))}
                          </select>
                        )}
                        {addons.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {addons.map((ad) => {
                              const checked = (item.addonIds ?? []).includes(ad.id);
                              return (
                                <label
                                  key={ad.id}
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${
                                    checked
                                      ? 'border-teal-400/50 bg-teal-500/15 text-teal-200'
                                      : 'border-white/10 bg-[#0c1726] text-slate-400'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    className="h-2.5 w-2.5"
                                    onChange={(e) => {
                                      const cur = item.addonIds ?? [];
                                      updateServiceCartLine(item.key, svc, {
                                        addonIds: e.target.checked ? [...cur, ad.id] : cur.filter((id) => id !== ad.id),
                                      });
                                    }}
                                  />
                                  {ad.name} (+{formatNaira(Number(ad.price))})
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* 1-Click Upsells */}
          {(recommendedNotes.length > 0 || cartUpsellSuggestions.length > 0) && (
            <div className="rounded-xl border border-teal-500/25 bg-teal-500/[0.08] p-2.5 space-y-1.5 text-[11px]">
              <div className="font-semibold text-teal-200 flex items-center gap-1">
                <Sparkles className="h-3 w-3" /> Recommended Add-Ons
              </div>
              {recommendedNotes.map((n, i) => (
                <div key={i} className="text-teal-200/80">• {n}</div>
              ))}
              {cartUpsellSuggestions.slice(0, 2).map((up) => (
                <div key={up.posProductId} className="flex items-center justify-between gap-2 rounded-lg bg-[#060d17] px-2 py-1">
                  <span className="truncate text-white">{up.productName}</span>
                  <button
                    type="button"
                    onClick={() =>
                      addRetailToCart(
                        up.retailRow || {
                          id: up.posProductId,
                          posProductId: up.posProductId,
                          retailPrice: up.price,
                          posProduct: { id: up.posProductId, name: up.productName, price: up.price },
                        },
                      )
                    }
                    className="shrink-0 rounded bg-teal-500 px-2 py-0.5 text-[10px] font-bold text-slate-950"
                  >
                    + {formatNaira(up.price)}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Adjustments & Totals */}
          <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#060d17] p-3 text-xs">
            {/* Voucher */}
            <div className="flex items-center gap-1.5">
              <input
                value={voucherInput}
                onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                placeholder="Promo code…"
                disabled={Boolean(appliedVoucher)}
                className="flex-1 rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1 font-mono text-[11px] uppercase text-white disabled:opacity-60"
              />
              {appliedVoucher ? (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedVoucher(null);
                    setVoucherInput('');
                  }}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300"
                >
                  Clear
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleApplyVoucher()}
                  className="rounded-lg border border-[#d4a853]/40 bg-[#d4a853]/15 px-2.5 py-1 text-[11px] font-semibold text-[#f0d290]"
                >
                  Apply
                </button>
              )}
            </div>

            {/* Discount (% or Fixed) & Tip */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Discount</span>
                  <div className="flex rounded overflow-hidden border border-white/10">
                    <button
                      type="button"
                      disabled={Boolean(appliedVoucher)}
                      onClick={() => setDiscountMode('FIXED')}
                      className={`px-1.5 py-0.5 text-[9px] font-bold ${discountMode === 'FIXED' ? 'bg-teal-500 text-slate-950' : 'text-slate-400'}`}
                    >
                      ₦
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(appliedVoucher)}
                      onClick={() => setDiscountMode('PERCENTAGE')}
                      className={`px-1.5 py-0.5 text-[9px] font-bold ${discountMode === 'PERCENTAGE' ? 'bg-teal-500 text-slate-950' : 'text-slate-400'}`}
                    >
                      %
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={discountMode === 'PERCENTAGE' ? 100 : undefined}
                  value={discountValue}
                  disabled={Boolean(appliedVoucher)}
                  onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value)))}
                  className="w-full rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1 text-right text-white disabled:opacity-60"
                />
              </div>
              {!isDesktopMode && (
                <div className="space-y-1">
                  <span className="block text-[10px] text-slate-400">Specialist Tip (₦)</span>
                  <input
                    type="number"
                    min={0}
                    value={tipAmount}
                    onChange={(e) => setTipAmount(Math.max(0, Number(e.target.value)))}
                    className="w-full rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1 text-right text-emerald-300"
                  />
                </div>
              )}
            </div>

            {loyaltyProgram?.isEnabled && guestLoyalty && guestLoyalty.pointsBalance > 0 && cart.length > 0 && (
              <label className="flex items-center justify-between gap-2 rounded-lg border border-[#d4a853]/25 bg-[#d4a853]/5 px-2.5 py-1.5 text-[11px] cursor-pointer">
                <span className="inline-flex items-center gap-1.5 text-[#f0d290]">
                  <input
                    type="checkbox"
                    checked={useLoyaltyPoints}
                    onChange={(e) => {
                      setUseLoyaltyPoints(e.target.checked);
                      if (!e.target.checked) setRequestedRedeemPoints('');
                    }}
                    className="accent-[#d4a853]"
                  />
                  Redeem Loyalty Points
                </span>
                {loyaltyPreview && loyaltyPreview.pointsUsed > 0 && (
                  <span className="font-bold text-emerald-300">-{formatNaira(loyaltyPreview.discountAmount)}</span>
                )}
              </label>
            )}

            <div className="space-y-1 border-t border-white/[0.08] pt-2 text-[11px]">
              <div className="flex justify-between text-slate-400">
                <span>Services</span>
                <span>{formatNaira(summary.serviceSubtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Products</span>
                <span>{formatNaira(summary.retailSubtotal)}</span>
              </div>
              {summary.discount > 0 && (
                <div className="flex justify-between text-amber-300">
                  <span>Discount</span>
                  <span>-{formatNaira(summary.discount)}</span>
                </div>
              )}
              {summary.taxAmount > 0 && (
                <div className="flex justify-between text-slate-400">
                  <span>Taxes</span>
                  <span>{formatNaira(summary.taxAmount)}</span>
                </div>
              )}
              {summary.tipAmount > 0 && (
                <div className="flex justify-between text-emerald-300">
                  <span>Tip</span>
                  <span>+{formatNaira(summary.tipAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-white/10 pt-2 text-base font-bold text-white">
                <span>Total Payable</span>
                <span className="text-[#e5c176]">{formatNaira(summary.netTotal)}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => {
              if (payments.length === 1) {
                setPayments([{ ...payments[0], amount: summary.netTotal }]);
              }
              setCheckoutOpen(true);
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-teal-500 to-emerald-400 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-teal-950/50 transition hover:brightness-110 disabled:opacity-40"
          >
            <CreditCard className="h-4 w-4" />
            Proceed to Checkout ({formatNaira(summary.netTotal)})
          </button>
        </aside>
      </div>

      {/* Modals & Drawers */}
      <PosCheckoutModal
        open={checkoutOpen}
        customerName={customerName}
        customerPhone={customerPhone}
        roomNumber={roomNumber}
        folioId={folioId}
        operatingMode={operatingMode}
        cart={cart}
        summary={summary}
        loyaltyPointsUsed={loyaltyPreview?.pointsUsed ?? 0}
        loyaltyDiscount={loyaltyPreview?.discountAmount ?? 0}
        voucherCode={appliedVoucher?.code ?? null}
        payments={payments}
        onPaymentsChange={setPayments}
        allowPartial={allowPartial}
        onAllowPartialChange={setAllowPartial}
        orderNotes={orderNotes}
        onOrderNotesChange={setOrderNotes}
        submitting={checkingOut}
        isDesktopMode={isDesktopMode}
        onClose={() => setCheckoutOpen(false)}
        onConfirm={() => void handleConfirmCheckout()}
      />

      <PosReceiptModal
        order={receiptOrder}
        property={property}
        locationName={locationName}
        loyalty={receiptLoyalty}
        isDesktopMode={isDesktopMode}
        onClose={() => {
          setReceiptOrder(null);
          setReceiptLoyalty(null);
        }}
      />

      <PosShiftModal
        open={shiftModalOpen}
        locationId={locationId}
        onClose={() => setShiftModalOpen(false)}
        onShiftChanged={() => {
          void loadShiftBadge(locationId || undefined);
          void loadWorkspace(true);
        }}
      />

      <PosHeldOrdersDrawer
        open={heldOpen}
        heldOrders={heldOrders}
        onClose={() => setHeldOpen(false)}
        onRetrieve={handleRetrieveHeld}
        onDelete={(id) => persistHeld(heldOrders.filter((h) => h.id !== id))}
      />

      <PosWalkInGuestModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        onCreated={(g) => {
          setGuestId(g.id);
          setCustomerName(g.name);
          setCustomerPhone(g.phone);
        }}
      />

      {/* Refund / Partial Refund / Void Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleRefundSubmit}
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c1726] p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h3 className="text-base font-bold text-white">Refund / Void #{refundTarget.orderNumber}</h3>
                <p className="text-[11px] text-slate-400">Audited reversal — original record is preserved.</p>
              </div>
              <button type="button" onClick={() => setRefundTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(['REFUND', 'PARTIAL', 'VOID'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={isDesktopMode && m !== 'REFUND'}
                  onClick={() => setRefundMode(m)}
                  className={`rounded-lg border py-2 font-semibold transition disabled:opacity-40 ${
                    refundMode === m
                      ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                      : 'border-white/10 bg-[#060d17] text-slate-400'
                  }`}
                >
                  {m === 'REFUND' ? 'Full Refund' : m === 'PARTIAL' ? 'Partial' : 'Void'}
                </button>
              ))}
            </div>

            {refundMode === 'PARTIAL' && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Refund Amount (₦)</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 font-bold text-white"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Required Audit Reason</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Explain why this refund or void is being authorized…"
                className="w-full rounded-xl border border-white/10 bg-[#060d17] p-3 text-white"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="rounded-xl border border-white/10 px-4 py-2 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={refundBusy}
                className="rounded-xl bg-rose-500 px-4 py-2 font-bold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {refundBusy ? 'Processing…' : 'Confirm Reversal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Collect Outstanding Balance Modal */}
      {settleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSettleSubmit}
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c1726] p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h3 className="text-base font-bold text-white">Collect Balance · #{settleTarget.orderNumber}</h3>
                <p className="text-[11px] text-slate-400">{settleTarget.displayName || 'Guest'}</p>
              </div>
              <button type="button" onClick={() => setSettleTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Payment Method</label>
                <select
                  value={settleMethod}
                  onChange={(e) => setSettleMethod(e.target.value as SplitPaymentLeg['method'])}
                  className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white"
                >
                  <option value="CASH">Cash</option>
                  <option value="POS">POS / Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="MOBILE_PAYMENT">Mobile Pay</option>
                  {operatingMode === 'HOTEL_INTEGRATED' && settleTarget.folioId && (
                    <option value="ROOM_CHARGE">Room Folio</option>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Amount (₦)</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 font-bold text-white"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Reference (optional)</label>
              <input
                value={settleRef}
                onChange={(e) => setSettleRef(e.target.value)}
                placeholder="Transfer / POS auth reference"
                className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className="rounded-xl border border-white/10 px-4 py-2 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={settleBusy}
                className="rounded-xl bg-amber-400 px-4 py-2 font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
              >
                {settleBusy ? 'Recording…' : 'Record Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sell Package / Membership Modal */}
      {planSaleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSellPlanSubmit}
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c1726] p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  Sell {planSaleTarget.kind === 'PACKAGE' ? 'Package' : 'VIP Membership'}
                </h3>
                <p className="text-[11px] text-teal-300">{planSaleTarget.row.name}</p>
              </div>
              <button type="button" onClick={() => setPlanSaleTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#060d17] p-3 flex justify-between items-center">
              <span className="text-slate-400">Buyer: <strong className="text-white">{customerName}</strong></span>
              <span className="text-base font-bold text-[#e5c176]">{formatNaira(planSaleTarget.row.price)}</span>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Payment Method</label>
              <select
                value={planSaleMethod}
                onChange={(e) => setPlanSaleMethod(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white"
              >
                <option value="CASH">Cash</option>
                <option value="POS">POS / Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="MOBILE_PAYMENT">Mobile Payment</option>
                {operatingMode === 'HOTEL_INTEGRATED' && folioId && (
                  <option value="ROOM_CHARGE">Hotel Room Folio</option>
                )}
              </select>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPlanSaleTarget(null)}
                className="rounded-xl border border-white/10 px-4 py-2 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={planSaleBusy}
                className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
              >
                {planSaleBusy ? 'Issuing…' : 'Complete Sale & Issue Credits'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Promo Voucher Management Modal */}
      {voucherModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#0c1726] p-5 text-xs space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Tag className="h-4 w-4 text-[#d4a853]" />
                Spa Promo &amp; Voucher Codes
              </h3>
              <button type="button" onClick={() => setVoucherModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setVoucherSaving(true);
                const res = await provider.spa.createVoucher({
                  spaLocationId: locationId || null,
                  code: voucherForm.code.trim().toUpperCase(),
                  name: voucherForm.name.trim(),
                  discountType: voucherForm.discountType,
                  value: Number(voucherForm.value),
                  minSpend: voucherForm.minSpend ? Number(voucherForm.minSpend) : null,
                  maxUses: voucherForm.maxUses ? Number(voucherForm.maxUses) : null,
                  expiresAt: voucherForm.expiresAt ? new Date(`${voucherForm.expiresAt}T23:59:59Z`).toISOString() : null,
                });
                setVoucherSaving(false);
                if (res.error) {
                  toast.error(res.error);
                  return;
                }
                toast.success(`Promo code ${res.data?.voucher?.code || voucherForm.code} created`);
                setVoucherForm({ code: '', name: '', discountType: 'PERCENTAGE', value: 10, minSpend: '', maxUses: '', expiresAt: '' });
                await loadWorkspace(true);
              }}
              className="grid grid-cols-1 gap-2 rounded-xl border border-white/[0.08] bg-[#060d17] p-3.5 sm:grid-cols-3"
            >
              <input
                required
                placeholder="Code (RELAX15)"
                value={voucherForm.code}
                onChange={(e) => setVoucherForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1.5 font-mono uppercase text-white"
              />
              <input
                required
                placeholder="Campaign Name"
                value={voucherForm.name}
                onChange={(e) => setVoucherForm((f) => ({ ...f, name: e.target.value }))}
                className="sm:col-span-2 rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1.5 text-white"
              />
              <select
                value={voucherForm.discountType}
                onChange={(e) =>
                  setVoucherForm((f) => ({ ...f, discountType: e.target.value as 'PERCENTAGE' | 'FIXED_AMOUNT' }))
                }
                className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1.5 text-white"
              >
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED_AMOUNT">Fixed Naira (₦)</option>
              </select>
              <input
                type="number"
                min={1}
                required
                value={voucherForm.value}
                onChange={(e) => setVoucherForm((f) => ({ ...f, value: Number(e.target.value) }))}
                className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1.5 text-white"
              />
              <input
                type="number"
                min={0}
                placeholder="Min Spend (opt)"
                value={voucherForm.minSpend}
                onChange={(e) => setVoucherForm((f) => ({ ...f, minSpend: e.target.value }))}
                className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1.5 text-white"
              />
              <input
                type="number"
                min={1}
                placeholder="Max Uses (opt)"
                value={voucherForm.maxUses}
                onChange={(e) => setVoucherForm((f) => ({ ...f, maxUses: e.target.value }))}
                className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1.5 text-white"
              />
              <input
                type="date"
                value={voucherForm.expiresAt}
                onChange={(e) => setVoucherForm((f) => ({ ...f, expiresAt: e.target.value }))}
                className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1.5 text-white"
              />
              <button
                type="submit"
                disabled={voucherSaving}
                className="rounded-lg bg-[#d4a853] px-3 py-1.5 font-bold text-slate-950 hover:bg-[#e5c176] disabled:opacity-50"
              >
                {voucherSaving ? 'Saving…' : '+ Create Promo'}
              </button>
            </form>

            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {vouchers.length === 0 ? (
                <p className="py-4 text-center text-slate-500">No promo vouchers created yet.</p>
              ) : (
                vouchers.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#060d17] px-3 py-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#e5c176]">{v.code}</span>
                        <span className="font-medium text-white">{v.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {v.discountType === 'PERCENTAGE' ? `${Number(v.value)}% off` : `${formatNaira(v.value)} off`}
                        {v.minSpend ? ` · Min ${formatNaira(v.minSpend)}` : ''} · Used {v.usedCount ?? 0}
                        {v.maxUses ? `/${v.maxUses}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {v.isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoucherModalOpen(false);
                            void handleApplyVoucher(v.code);
                          }}
                          className="rounded-lg bg-teal-500/20 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/30"
                        >
                          Apply
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await provider.spa.toggleVoucher({ id: v.id, isActive: !v.isActive });
                          if (res.error) {
                            toast.error(res.error);
                            return;
                          }
                          await loadWorkspace(true);
                        }}
                        className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10"
                      >
                        {v.isActive ? 'Pause' : 'Enable'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
