'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Barcode,
  BarChart3,
  Building2,
  CalendarCheck2,
  Clock,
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
import { useBarcodeScanner } from '@/lib/spa/useBarcodeScanner';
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
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { PosBarcodeAssignModal, type QuickAddProductInput } from './PosBarcodeAssignModal';
import { PosCartReviewModal } from './PosCartReviewModal';
import { ProductCatalogCard, ServiceCatalogCard } from './PosCatalogCard';
import { PosCheckoutModal } from './PosCheckoutModal';
import { PosDashboardPanel } from './PosDashboardPanel';
import { PosHeldOrdersDrawer } from './PosHeldOrdersDrawer';
import { PosReceiptModal } from './PosReceiptModal';
import { PosShiftModal } from './PosShiftModal';
import { PosWalkInGuestModal } from './PosWalkInGuestModal';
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
} from './types';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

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

function isPosBeautyMaintenance(svc: PosServiceRow): boolean {
  const dept = (svc.department || '').toUpperCase();
  const type = (svc.serviceType || '').toUpperCase();
  if (dept === 'BARBER' || type === 'BARBER') return false;
  if (dept === 'NAILS' || type === 'NAIL' || type === 'LASH_BROW') return true;
  const hay = `${svc.name || ''} ${svc.category?.name || ''}`;
  return /\b(pedicure|pedi|manicure|mani|mani\s*[-&/]\s*pedi|cuticle\s+care|callus|foot\s+spa|hand\s+spa|gel\s+polish|shellac|fix(?:ing)?\s+(?:of\s+)?nails?|nail\s+fix\w*|nail\s+repair\w*|nail\s+ext\w*|nail\s+art|nail\s+design\w*|nail\s+overlay\w*|acrylics?|builder\s+gel|biab|poly\s*gel|gel\s*[- ]?x|soft\s*gel|hard\s*gel|soak\s*[- ]?off|infill|refill\s+nails?|french\s+tip\w*|dip\s+powder|chrome\s+nails?|press\s*[- ]?on|lash|lashes|eyelash|eyelashes|brow|brows|eyebrow|eyebrows|microblad\w*|brow\s*tint\w*|lash\s*tint\w*|brow\s+lamination|lash\s+lift|beauty\s*(?:&|and)\s*maintenance|nail\s+studio|nail\s+care|nails)\b/i.test(
    hay,
  );
}

function matchesDept(svc: PosServiceRow, section: DiscoverySection): boolean {
  const dept = (svc.department || 'SPA').toUpperCase();
  const type = (svc.serviceType || '').toUpperCase();
  if (section === 'ALL') return true;
  if (section === 'NAILS') {
    return isPosBeautyMaintenance(svc);
  }
  if (section === 'SPA') {
    return !isPosBeautyMaintenance(svc) && (dept === 'SPA' || dept === 'WELLNESS' || (!['SALON', 'BARBER', 'NAILS', 'BEAUTY', 'MAKEUP'].includes(dept)));
  }
  if (section === 'SALON') {
    return !isPosBeautyMaintenance(svc) && (dept === 'SALON' || dept === 'BEAUTY' || dept === 'MAKEUP' || ['HAIR', 'MAKEUP', 'WAXING', 'AESTHETIC'].includes(type));
  }
  if (section === 'BARBER') {
    return dept === 'BARBER' || type === 'BARBER';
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
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [apptStatusFilter, setApptStatusFilter] = useState<'ALL' | 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED'>('ALL');
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'UNPAID' | 'PAID' | 'VOIDED'>('ALL');
  const [productCategoryFilter, setProductCategoryFilter] = useState<string>('ALL');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [unmatchedBarcode, setUnmatchedBarcode] = useState<string | null>(null);
  const [assigningBarcode, setAssigningBarcode] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  // Cart & pricing state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountMode, setDiscountMode] = useState<'FIXED' | 'PERCENTAGE'>('FIXED');
  const [discountValue, setDiscountValue] = useState(0);
  const [tipAmount, setTipAmount] = useState(0);
  const [orderNotes, setOrderNotes] = useState('');
  const [linkedAppointmentId, setLinkedAppointmentId] = useState<string | null>(null);
  const [recommendedNotes, setRecommendedNotes] = useState<string[]>([]);

  // Vouchers & E-Gift Cards
  const [vouchers, setVouchers] = useState<PromoVoucherRow[]>([]);
  const [voucherInput, setVoucherInput] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<{ code: string; name: string; discountAmount: number } | null>(null);
  const [appliedGiftCard, setAppliedGiftCard] = useState<{
    code: string;
    spaLocationId: string;
    remainingBalance: number;
    appliedAmount: number;
    currency?: string;
  } | null>(null);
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
  const [cartReviewOpen, setCartReviewOpen] = useState(false);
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

  // Strict fail-closed check: receptionists/cashiers may apply existing promos, not create them.
  const canManagePromos = useMemo(() => {
    const role = String(session?.user?.role || '').toUpperCase();
    const isAdminFlag = Boolean(
      (session?.user as any)?.isSuperAdmin || (session?.user as any)?.isLodgeCoreAdmin,
    );
    const perms: string[] = Array.isArray((session?.user as any)?.permissions)
      ? (session?.user as any).permissions
      : [];
    if (isAdminFlag) return true;
    if (['SUPER_ADMIN', 'HOTEL_MANAGER', 'DIRECTOR', 'SPA_MANAGER', 'ADMIN', 'OWNER'].includes(role)) {
      return true;
    }
    return perms.includes('spa.promos.manage') || perms.includes('spa.pos.manage');
  }, [session]);

  const loadShiftBadge = useCallback(async (locId?: string) => {
    try {
      const res = await provider.spa.getShiftOverview({ spaLocationId: locId || null });
      if (!res.error && res.data) {
        setActiveShift(res.data.activeShift ?? null);
      }
    } catch {
      // non-fatal
    }
  }, [provider]);

  const hasCatalogData =
    services.length > 0 || retailProducts.length > 0 || appointments.length > 0 || recentOrders.length > 0;
  useSpaPageLoading(loading && !hasCatalogData);

  const loadWorkspace = useCallback(
    async (silent = false) => {
      const cacheKey = `spa_pos_register_${locationId || 'default'}`;
      type RegisterCachePayload = {
        operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
        property: PosPropertyInfo | null;
        locationId: string;
        locationName: string;
        services: PosServiceRow[];
        retailProducts: PosRetailRow[];
        therapists: PosTherapistRow[];
        appointments: UnpaidAppointmentRow[];
        recentOrders: RecentOrderRow[];
        vouchers: PromoVoucherRow[];
        packages: PosPackageTemplateRow[];
        membershipPlans: PosMembershipPlanRow[];
        activePackagePurchases: Array<{
          id: string;
          packageCode: string;
          customerName: string;
          remainingCredits: number;
          totalCredits: number;
          spaPackage?: { name: string };
        }>;
        activeMemberships: Array<{
          id: string;
          membershipNumber: string;
          customerName: string;
          remainingCycleCredits: number;
          totalCycleCredits: number;
          plan?: { name: string };
        }>;
        metrics: PosMetrics | null;
        loyaltyProgram: SpaLoyaltyProgramSummary | null;
      };

      const cached = !silent ? getSpaViewCache<RegisterCachePayload>(cacheKey) : null;
      if (cached) {
        setOperatingMode(cached.operatingMode);
        if (cached.property) setProperty(cached.property);
        if (cached.locationId && !locationId) setLocationId(cached.locationId);
        if (cached.locationName) setLocationName(cached.locationName);
        setServices(cached.services);
        setRetailProducts(cached.retailProducts);
        setTherapists(cached.therapists);
        setAppointments(cached.appointments);
        setRecentOrders(cached.recentOrders);
        setVouchers(cached.vouchers);
        if (cached.packages.length) setPackages(cached.packages);
        if (cached.membershipPlans.length) setMembershipPlans(cached.membershipPlans);
        setActivePackagePurchases(cached.activePackagePurchases);
        setActiveMemberships(cached.activeMemberships);
        if (cached.metrics) setMetrics(cached.metrics);
        if (cached.loyaltyProgram) setLoyaltyProgram(cached.loyaltyProgram);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }

      const [res, mbrRes] = await Promise.all([
        provider.spa.getPosWorkspace({ spaLocationId: locationId || null }),
        provider.spa.getMemberships({ spaLocationId: locationId || null }),
      ]);
      const nextActivePkg = mbrRes.data
        ? (mbrRes.data.packagePurchases ?? []).filter((p: any) => p.status === 'ACTIVE' && p.remainingCredits > 0)
        : (cached?.activePackagePurchases ?? []);
      const nextActiveMbr = mbrRes.data
        ? (mbrRes.data.memberships ?? []).filter((m: any) => m.status === 'ACTIVE' && m.remainingCycleCredits > 0)
        : (cached?.activeMemberships ?? []);
      if (mbrRes.data) {
        setActivePackagePurchases(nextActivePkg);
        setActiveMemberships(nextActiveMbr);
        if (mbrRes.data.packages?.length) setPackages(mbrRes.data.packages);
        if (mbrRes.data.plans?.length) setMembershipPlans(mbrRes.data.plans);
      }
      if (res.error) {
        if (!silent && !cached) toast.error(res.error);
      } else if (res.data) {
        const d = res.data;
        const resolvedLocId = d.location?.id || locationId || '';
        const resolvedLocName = d.location?.name || '';
        const nextPackages = d.packages?.length
          ? d.packages
          : (mbrRes.data?.packages ?? cached?.packages ?? []);
        const nextPlans = d.membershipPlans?.length
          ? d.membershipPlans
          : (mbrRes.data?.plans ?? cached?.membershipPlans ?? []);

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

        const cachePayload: RegisterCachePayload = {
          operatingMode: d.operatingMode || 'STANDALONE',
          property: d.property ?? null,
          locationId: resolvedLocId,
          locationName: resolvedLocName,
          services: d.services ?? [],
          retailProducts: d.retailProducts ?? [],
          therapists: d.therapists ?? [],
          appointments: d.appointments ?? [],
          recentOrders: d.recentOrders ?? [],
          vouchers: d.vouchers ?? [],
          packages: nextPackages,
          membershipPlans: nextPlans,
          activePackagePurchases: nextActivePkg,
          activeMemberships: nextActiveMbr,
          metrics: d.posMetrics ?? null,
          loyaltyProgram: d.loyaltyProgram ?? null,
        };
        setSpaViewCache(cacheKey, cachePayload);
        if (resolvedLocId && resolvedLocId !== locationId) {
          setSpaViewCache(`spa_pos_register_${resolvedLocId}`, cachePayload);
        }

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
    setAppliedGiftCard(null);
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
    const raw = barcodeInput.trim();
    const code = raw.toLowerCase();
    if (!code) return;
    const match = retailProducts.find(
      (r) =>
        (r.barcode || '').toLowerCase() === code ||
        (r.posProduct?.itemCode || '').toLowerCase() === code,
    );
    if (!match) {
      if (raw.toUpperCase().startsWith('GIFT-')) {
        toast.info(`Gift card detected: ${raw.toUpperCase()} — redeem during checkout.`);
        return;
      }
      setUnmatchedBarcode(raw);
      return;
    }
    addRetailToCart(match);
    setBarcodeInput('');
    toast.success(`Added ${match.posProduct?.name || 'product'} to cart`);
  }

  async function handleAssignBarcode(product: PosRetailRow, addToCart: boolean) {
    const newCode = (unmatchedBarcode || '').trim();
    if (!newCode) return;
    setAssigningBarcode(true);
    const res = await provider.spa.updateRetailBarcode({
      retailProductId: product.id,
      stockItemId: product.stockItemId || product.stockItem?.id || null,
      posProductId: product.posProductId || product.posProduct?.id || null,
      barcode: newCode,
    });
    setAssigningBarcode(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }

    const updatedProduct: PosRetailRow = {
      ...product,
      barcode: newCode,
      posProduct: product.posProduct
        ? { ...product.posProduct, itemCode: newCode }
        : product.posProduct,
    };

    setRetailProducts((prev) =>
      prev.map((r) => (r.id === product.id ? updatedProduct : r)),
    );
    setUnmatchedBarcode(null);
    setBarcodeInput('');
    toast.success(
      isDesktopMode
        ? `Barcode updated offline for ${product.posProduct?.name || 'product'} & queued for Cloud sync`
        : `Barcode updated for ${product.posProduct?.name || 'product'}`,
    );
    if (addToCart) {
      addRetailToCart(updatedProduct);
    }
  }

  async function handleQuickCreateProduct(input: QuickAddProductInput, addToCart: boolean) {
    setAssigningBarcode(true);
    const res = await provider.spa.upsertInventoryItem({
      spaLocationId: locationId || undefined,
      name: input.name,
      barcode: input.barcode,
      baseUnit: 'UNIT',
      stockType: 'SELLABLE',
      costPrice: 0,
      retailPrice: input.retailPrice,
      initialQuantity: input.initialQuantity,
      brand: input.brand || null,
      variantLabel: input.variantLabel || null,
      trackBatches: false,
      sellInPos: true,
      isSellableOnline: false,
    });
    setAssigningBarcode(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }

    const createdStockId = res.data?.stockItem?.id || res.data?.id || `quick-${Date.now()}`;
    const refreshed = await provider.spa.getPosWorkspace({ spaLocationId: locationId || undefined });
    let matched: PosRetailRow | undefined;
    if (!refreshed.error && Array.isArray(refreshed.data?.retailProducts)) {
      const nextList = refreshed.data.retailProducts as PosRetailRow[];
      setRetailProducts(nextList);
      matched = nextList.find(
        (r) =>
          (r.barcode || '').toLowerCase() === input.barcode.toLowerCase() ||
          r.stockItemId === createdStockId,
      );
    }

    setUnmatchedBarcode(null);
    setBarcodeInput('');
    toast.success(
      isDesktopMode
        ? `Draft product "${input.name}" saved offline & queued for Admin review`
        : `Draft product "${input.name}" created (hidden from online store)`,
    );

    if (addToCart && matched) {
      addRetailToCart(matched);
    }
  }

  function tryScanFromSearch(query: string): boolean {
    const code = query.trim().toLowerCase();
    if (!code) return false;
    const match = retailProducts.find(
      (r) =>
        (r.barcode || '').toLowerCase() === code ||
        (r.posProduct?.itemCode || '').toLowerCase() === code,
    );
    if (!match) return false;
    addRetailToCart(match);
    setSearch('');
    toast.success(`Scanned & added ${match.posProduct?.name || 'product'}`);
    return true;
  }

  // Global physical barcode scanner listener (works 100% offline with any USB/Bluetooth HID scanner).
  useBarcodeScanner({
    paused: Boolean(unmatchedBarcode || checkoutOpen || cartReviewOpen || shiftModalOpen || walkInOpen),
    onScan: (rawCode) => {
      const code = rawCode.trim();
      const lower = code.toLowerCase();
      if (!code) return;
      const match = retailProducts.find(
        (r) =>
          (r.barcode || '').toLowerCase() === lower ||
          (r.posProduct?.itemCode || '').toLowerCase() === lower,
      );
      if (match) {
        addRetailToCart(match);
        setBarcodeInput('');
        toast.success(`Scanned & added ${match.posProduct?.name || 'product'}`);
        return;
      }
      if (code.toUpperCase().startsWith('GIFT-')) {
        setBarcodeInput(code.toUpperCase());
        toast.info(`Gift card detected: ${code.toUpperCase()} — redeem during checkout.`);
        return;
      }
      setUnmatchedBarcode(code);
    },
  });

  // Keyboard shortcuts for desktop POS counters (F2 Search, F4 Hold, F8 Cart/Checkout, F9 Barcode)
  const shortcutStateRef = useRef({
    cartLength: 0,
    hasOpenShift: false,
    hold: () => {},
  });
  shortcutStateRef.current = {
    cartLength: cart.length,
    hasOpenShift: Boolean(activeShift),
    hold: handleHoldCart,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F9') {
        e.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (shortcutStateRef.current.cartLength > 0) {
          shortcutStateRef.current.hold();
        } else {
          toast.info('Add items to cart before holding');
        }
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (shortcutStateRef.current.cartLength === 0) {
          toast.info('Cart is empty — add an item first');
        } else if (!shortcutStateRef.current.hasOpenShift) {
          setShiftModalOpen(true);
          toast.warning('Open a cashier shift before checkout');
        } else {
          setCartReviewOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

  async function handleApplyGiftCard(rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      toast.error('Enter an E-Gift Card code to apply.');
      return;
    }
    const res = await provider.spa.getGiftCards();
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const list: any[] = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
        ? res.data.items
        : Array.isArray(res.data?.cards)
          ? res.data.cards
          : [];
    const match = list.find((c) => String(c.code || '').trim().toUpperCase() === code);
    if (!match) {
      toast.error(`Gift card "${code}" was not found.`);
      return;
    }
    const status = String(match.status || '').toUpperCase();
    const balance = Number(match.remainingBalance ?? match.balance ?? match.amount ?? 0);
    if (status === 'REDEEMED' || status === 'VOIDED' || status === 'CANCELLED' || balance <= 0) {
      toast.error(`Gift card "${code}" has no remaining balance (${status || 'EMPTY'}).`);
      return;
    }
    if (summary.netTotal <= 0) {
      toast.error('Add items or load a bill before applying a gift card.');
      return;
    }
    const appliedAmount = Math.min(balance, summary.netTotal);
    setAppliedGiftCard({
      code,
      spaLocationId: String(match.spaLocationId || locationId || ''),
      remainingBalance: balance,
      appliedAmount,
      currency: match.currency || 'NGN',
    });
    const remainingDue = Math.max(0, Math.round((summary.netTotal - appliedAmount) * 100) / 100);
    if (payments.length === 1) {
      setPayments([{ ...payments[0], amount: remainingDue }]);
    }
    toast.success(`Applied ${code} (-${formatNaira(appliedAmount)})`);
  }

  async function handleConfirmCheckout() {
    if (cart.length === 0) return;
    if (!activeShift) {
      toast.error('Open a cashier shift before processing payments.');
      return;
    }
    if (therapists.length > 0 && !linkedAppointmentId) {
      const missingStaffLine = cart.find((line) => {
        if (line.kind !== 'SERVICE' || !line.spaServiceId || line.specialistId) return false;
        const svc = services.find((s) => s.id === line.spaServiceId);
        return Boolean(svc && (svc.requiredTherapists ?? 1) >= 1 && !svc.isConsultation);
      });
      if (missingStaffLine) {
        toast.error(`Assign a specialist to "${missingStaffLine.name}" in Cart Review before checkout.`);
        setCheckoutOpen(false);
        setCartReviewOpen(true);
        return;
      }
    }
    if (useLoyaltyPoints && loyaltyPreview?.reason && loyaltyPreview.pointsUsed === 0) {
      toast.error(loyaltyPreview.reason);
      return;
    }
    setCheckingOut(true);
    const pointsToRedeem =
      useLoyaltyPoints && loyaltyPreview && loyaltyPreview.pointsUsed > 0 ? loyaltyPreview.pointsUsed : undefined;

    const giftCardDiscount = appliedGiftCard ? Math.min(appliedGiftCard.appliedAmount, summary.netTotal) : 0;
    const effectiveNetTotal = Math.max(0, Math.round((summary.netTotal - giftCardDiscount) * 100) / 100);
    const giftCardNote = appliedGiftCard
      ? `E-Gift Card: ${appliedGiftCard.code} (-${formatNaira(giftCardDiscount)})`
      : '';
    const mergedNotes = [orderNotes.trim(), giftCardNote].filter(Boolean).join(' | ');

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
      discountAmount: manualOrVoucherDiscount + giftCardDiscount,
      tipAmount: isDesktopMode ? undefined : tipAmount,
      allowPartial: isDesktopMode ? undefined : allowPartial,
      voucherCode: appliedVoucher?.code || null,
      redeemPoints: pointsToRedeem,
      notes: mergedNotes || null,
      items: cart.map(({ key: _k, ...item }) => item),
      payments: effectiveNetTotal <= 0 ? [] : payments,
    };

    const res = await provider.spa.checkoutPosOrder(payload);
    if (res.error) {
      setCheckingOut(false);
      toast.error(res.error);
      return;
    }

    if (appliedGiftCard && giftCardDiscount > 0) {
      const redeemRes = await provider.spa.redeemGiftCard({
        spaLocationId: appliedGiftCard.spaLocationId || locationId || undefined,
        code: appliedGiftCard.code,
        amount: giftCardDiscount,
        ref: res.data?.order?.orderNumber || linkedAppointmentId || null,
      });
      if (redeemRes.error) {
        toast.warning(`Order saved, but gift card balance update needs review: ${redeemRes.error}`);
      }
    }

    setCheckingOut(false);
    void loadShiftBadge(locationId);

    if (linkedAppointmentId) {
      setAppointments((prev) => prev.filter((a) => a.id !== linkedAppointmentId));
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
      if (
        q &&
        !`${s.name} ${s.category?.name || ''} ${s.code || ''} ${s.department || ''} ${s.serviceType || ''} ${s.isConsultation ? 'consultation' : ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [services, section, categoryFilter, search]);

  const deriveProductCategory = (r: PosRetailRow): string => {
    const raw = `${r.posProduct?.name || ''} ${r.stockItem?.name || ''} ${r.brand || ''} ${r.variantLabel || ''}`.toLowerCase();
    if (/serum|oil|elixir|argan|jojoba|essential/.test(raw)) return 'Oils & Serums';
    if (/perfume|fragrance|cologne|eau de|mist|scent|oud|parfum|body spray/.test(raw)) return 'Perfume & Fragrance';
    if (/shampoo|conditioner|hair|scalp|braid|pomade|edge|beard|loc/.test(raw)) return 'Haircare';
    if (/cream|lotion|cleanser|toner|face|facial|mask|spf|sunscreen|moistur|retinol|vitamin c|glycolic|exfoliat|acne|lip|eye/.test(raw)) {
      return 'Skincare & Face';
    }
    if (/body|wash|scrub|butter|soap|bath|gel|salt|sponge|loofah|deodorant/.test(raw)) return 'Body & Bath';
    if (/makeup|brush|nail|polish|wax|razor|trimmer|comb|clipper|lash|brow|towel/.test(raw)) return 'Grooming & Beauty';
    return 'Wellness & Other';
  };

  const productCategories = useMemo(() => {
    const counts = new Map<string, number>();
    retailProducts.forEach((r) => {
      const cat = deriveProductCategory(r);
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    });
    const order = [
      'Skincare & Face',
      'Body & Bath',
      'Oils & Serums',
      'Perfume & Fragrance',
      'Haircare',
      'Grooming & Beauty',
      'Wellness & Other',
    ];
    const items = order.filter((c) => counts.has(c)).map((c) => ({ label: c, count: counts.get(c) ?? 0 }));
    return [{ label: 'ALL', count: retailProducts.length }, ...items];
  }, [retailProducts]);

  const productBrands = useMemo(() => {
    const brands = new Set<string>();
    retailProducts.forEach((r) => {
      if (r.brand?.trim()) brands.add(r.brand.trim());
    });
    return ['ALL', ...Array.from(brands).sort()];
  }, [retailProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return retailProducts.filter((r) => {
      if (productCategoryFilter !== 'ALL' && deriveProductCategory(r) !== productCategoryFilter) return false;
      if (brandFilter !== 'ALL' && (r.brand?.trim() || '') !== brandFilter) return false;
      if (!q) return true;
      return `${r.posProduct?.name || ''} ${r.posProduct?.itemCode || ''} ${r.stockItem?.name || ''} ${r.brand || ''} ${r.variantLabel || ''} ${r.barcode || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [retailProducts, productCategoryFilter, brandFilter, search]);

  const filteredAppointments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return appointments.filter((a) => {
      const ps = String((a as any).paymentStatus || '').toUpperCase();
      if (ps === 'PAID' || Boolean((a as any).posOrderId)) return false;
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

  const spaCount = services.filter((s) => matchesDept(s, 'SPA')).length;
  const salonCount = services.filter((s) => matchesDept(s, 'SALON')).length;
  const barberCount = services.filter((s) => matchesDept(s, 'BARBER')).length;
  const nailsCount = services.filter((s) => matchesDept(s, 'NAILS')).length;
  const consultCount = services.filter((s) => matchesDept(s, 'CONSULTATIONS')).length;

  const popularItems = useMemo(() => {
    const freq = new Map<string, number>();
    for (const o of recentOrders) {
      if (o.status === 'VOIDED') continue;
      for (const it of o.items ?? []) {
        const key = String(it.productName || '').trim().toLowerCase();
        if (key) freq.set(key, (freq.get(key) || 0) + Number(it.quantity || 1));
      }
    }
    const entries: Array<{ key: string; label: string; kind: 'SERVICE' | 'PRODUCT'; count: number; svc?: PosServiceRow; rp?: PosRetailRow }> = [];
    for (const svc of services) {
      const c = freq.get(svc.name.trim().toLowerCase()) || 0;
      if (c > 0) entries.push({ key: `s-${svc.id}`, label: svc.name, kind: 'SERVICE', count: c, svc });
    }
    for (const rp of retailProducts) {
      const title = (rp.posProduct?.name || rp.stockItem?.name || '').trim();
      const c = freq.get(title.toLowerCase()) || 0;
      if (c > 0) entries.push({ key: `p-${rp.id}`, label: title, kind: 'PRODUCT', count: c, rp });
    }
    return entries.sort((a, b) => b.count - a.count).slice(0, 6);
  }, [recentOrders, services, retailProducts]);

  const awaitingPaymentCount = useMemo(
    () =>
      appointments.filter((a) => {
        const ps = String((a as any).paymentStatus || '').toUpperCase();
        return ps !== 'PAID' && !Boolean((a as any).posOrderId);
      }).length,
    [appointments],
  );

  const navItems: Array<{ key: DiscoverySection; label: string; icon: React.FC<{ className?: string }>; count?: number }> = [
    { key: 'PRODUCTS', label: 'Products', icon: Package, count: retailProducts.length },
    { key: 'APPOINTMENTS', label: 'Awaiting Payment', icon: CalendarCheck2, count: awaitingPaymentCount },
    ...(packages.length > 0 ? [{ key: 'PACKAGES' as const, label: 'Packages', icon: ShoppingBag, count: packages.length }] : []),
    ...(membershipPlans.length > 0 ? [{ key: 'MEMBERSHIPS' as const, label: 'Memberships', icon: Crown, count: membershipPlans.length }] : []),
    { key: 'ORDERS', label: 'Orders & Unpaid', icon: RotateCcw, count: recentOrders.length },
    { key: 'DASHBOARD', label: 'Dashboard', icon: BarChart3 },
  ];

  const isServiceSection = false;

  const cartCount = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);

  return (
    <div className="min-h-[calc(100vh-4rem)] w-full min-w-0 max-w-full space-y-2.5 overflow-x-hidden pb-24 text-slate-100 lg:pb-6">
      {/* Compact Command Bar (never duplicates the shell header or clips on 1024-1280px screens) */}
      <header className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-[#0b1523]/95 px-3 py-2.5 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-[#07101c] px-2.5 py-1.5 text-[11px]">
            <span className="text-slate-400">Today</span>
            <strong className="font-bold text-[#e5c176] tabular-nums">{formatNaira(metrics.todaySales)}</strong>
            <span className="hidden text-slate-500 sm:inline">· {metrics.transactionCount} sale{metrics.transactionCount === 1 ? '' : 's'}</span>
            {metrics.unpaidCount > 0 && (
              <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                {metrics.unpaidCount} unpaid
              </span>
            )}
          </div>
          {isDesktopMode && (
            <span className="hidden items-center gap-1 rounded-full border border-teal-500/35 bg-teal-500/12 px-2 py-0.5 text-[10px] font-bold text-teal-300 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
              Offline
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <form onSubmit={handleBarcodeScan} className="relative hidden sm:block">
            <Barcode className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#d894a3]" />
            <input
              ref={barcodeInputRef}
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan barcode…"
              className="h-9 w-36 rounded-xl border border-white/10 bg-[#07101c] pl-8 pr-8 text-xs text-white placeholder:text-slate-500 focus:border-[#d894a3]/55 focus:outline-none md:w-44"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/10 bg-white/[0.05] px-1 py-0.5 font-mono text-[9px] text-slate-400">
              F9
            </kbd>
          </form>

          <button
            type="button"
            onClick={() => setShiftModalOpen(true)}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-semibold transition sm:text-xs ${
              activeShift
                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                : 'border-amber-400/35 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20'
            }`}
          >
            <Wallet className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">
              {activeShift ? `Shift · ${formatNaira(activeShift.expectedCash)}` : 'Open Shift'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setVoucherModalOpen(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#d4a853]/35 bg-[#d4a853]/10 px-3 text-[11px] font-semibold text-[#f0d290] transition hover:bg-[#d4a853]/20 sm:text-xs"
          >
            <Tag className="h-3.5 w-3.5 shrink-0" />
            <span>Promos</span>
          </button>

          <button
            type="button"
            onClick={() => setCartReviewOpen(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#d894a3]/45 bg-[#d894a3]/15 px-3 text-[11px] font-bold text-[#f0c0ca] transition hover:bg-[#d894a3]/25 lg:hidden"
          >
            <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
            <span>Cart</span>
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#d894a3] px-1 text-[10px] font-bold text-[#15080d] tabular-nums">
              {cartCount}
            </span>
          </button>
        </div>
      </header>

      {/* Main 2-Column World-Class POS Layout (Catalog Fluid + Fixed Right Cart) */}
      <div className="grid grid-cols-1 min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_336px] xl:grid-cols-[minmax(0,1fr)_372px]">
        {/* LEFT/CENTER: Horizontal Tabs + Search + Dense Touch Catalog Grid */}
        <main className="min-w-0 space-y-2.5">
          {/* Sleek Horizontal Category Strip */}
          <div className="flex min-w-0 gap-1.5 overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#0b1523] p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                  className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-semibold transition sm:text-xs ${
                    active
                      ? 'bg-gradient-to-r from-[#e2a4b2] to-[#c97e90] text-[#14070c] shadow-sm'
                      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{item.label}</span>
                  {item.count !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none ${
                        active ? 'bg-[#14070c]/20 text-[#14070c]' : 'bg-white/[0.08] text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {section !== 'DASHBOARD' && (
            <div className="flex flex-col gap-2 rounded-2xl border border-white/[0.07] bg-[#0b1523] p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  ref={searchInputRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && search.trim()) {
                      if (tryScanFromSearch(search)) {
                        e.preventDefault();
                      }
                    }
                  }}
                  placeholder="Search treatments, products, barcodes, clients, or receipt #…"
                  className="h-10 w-full rounded-xl border border-white/10 bg-[#060d17] pl-9 pr-14 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none sm:text-[13px]"
                />
                <kbd className="pointer-events-none hidden absolute right-3 top-1/2 -translate-y-1/2 rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
                  F2
                </kbd>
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

              {(section === 'PRODUCTS' || section === 'ALL') && productCategories.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {productCategories.map(({ label, count }) => {
                    const active = productCategoryFilter === label;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setProductCategoryFilter(label)}
                        className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition ${
                          active
                            ? 'border-teal-400/60 bg-teal-500/20 text-teal-100 shadow-[0_0_0_1px_rgba(45,212,191,0.2)]'
                            : 'border-white/10 bg-[#060d17] text-slate-400 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        <span>{label === 'ALL' ? 'All Products' : label}</span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                            active ? 'bg-teal-400/25 text-teal-100' : 'bg-white/[0.06] text-slate-400'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {(section === 'PRODUCTS' || section === 'ALL') && productBrands.length > 2 && (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {productBrands.map((brand) => (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => setBrandFilter(brand)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                        brandFilter === brand
                          ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
                          : 'border-white/10 bg-[#060d17] text-slate-400 hover:text-white'
                      }`}
                    >
                      {brand === 'ALL' ? 'All Brands' : brand}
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
            <SpaContentSkeleton variant="cards" rows={6} />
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
            filteredServices.length === 0 && (section !== 'ALL' || filteredProducts.length === 0) ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1726]/50 p-12 text-center text-xs text-slate-400">
                No matching active services{section === 'ALL' ? ' or products' : ''} in this category.
              </div>
            ) : (
              <div className="space-y-5">
                {section === 'ALL' && !search.trim() && popularItems.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#e5c176]">
                      Frequently Sold
                    </p>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {popularItems.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            if (item.svc) addServiceToCart(item.svc);
                            else if (item.rp) addRetailToCart(item.rp);
                          }}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#d4a853]/30 bg-[#d4a853]/10 px-3 py-1.5 text-xs font-medium text-[#f5dda4] transition hover:bg-[#d4a853]/20"
                        >
                          <span className="truncate max-w-[160px]">{item.label}</span>
                          <span className="rounded-full bg-black/30 px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
                            ×{item.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {filteredServices.length > 0 && (
                  <div className="space-y-2.5">
                    {section === 'ALL' && (
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        <span>Active Services ({filteredServices.length})</span>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
                      {filteredServices.map((svc) => (
                        <ServiceCatalogCard
                          key={svc.id}
                          service={svc}
                          inCartQty={qtyByServiceId.get(svc.id) || 0}
                          onAdd={addServiceToCart}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {section === 'ALL' && filteredProducts.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <span>Retail Products ({filteredProducts.length})</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
                      {filteredProducts.map((rp) => (
                        <ProductCatalogCard
                          key={rp.id}
                          product={rp}
                          inCartQty={qtyByProductId.get(rp.posProduct?.id || rp.posProductId) || 0}
                          onAdd={addRetailToCart}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          ) : section === 'PRODUCTS' ? (
            filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1726]/50 p-12 text-center text-xs text-slate-400">
                No active retail products found. Ask your Spa manager to enable products or restock items.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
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
                    No active packages configured yet.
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
                    No active VIP membership plans configured yet.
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
                  const isConsult = app.items.some((it) => {
                    const n = `${it.serviceNameSnapshot || ''} ${it.service?.name || ''}`.toLowerCase();
                    return Boolean((it.service as any)?.isConsultation) || n.includes('consult');
                  });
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
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              isConsult
                                ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                                : 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                            }`}
                          >
                            {isConsult ? 'Consultation' : 'Appointment'}
                          </span>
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

        {/* RIGHT SECTION (Desktop): Fixed-Width Sticky Cart Panel */}
        <aside className="hidden min-w-0 flex-col space-y-3 rounded-2xl border border-white/[0.08] bg-[#0b1523] p-4 shadow-2xl lg:sticky lg:top-3 lg:flex">
          {/* Cart Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#d894a3]/15 text-[#f0c0ca]">
                <ShoppingBag className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <span>Current Bill</span>
                  {cartCount > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#e2a4b2] px-1.5 text-[10px] font-bold text-[#14070c] tabular-nums">
                      {cartCount}
                    </span>
                  )}
                </h2>
                <p className="truncate text-[11px] text-slate-400">
                  {cartCount === 0 ? 'Empty bill' : `${cart.length} line item${cart.length === 1 ? '' : 's'}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHeldOpen(true)}
              className="shrink-0 rounded-xl border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.09]"
            >
              Held ({heldOrders.length})
            </button>
          </div>

          {/* Compact Customer Chip */}
          <button
            type="button"
            onClick={() => setCartReviewOpen(true)}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#07101c] px-3 py-2.5 text-left transition hover:border-[#d894a3]/45"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <User className="h-4 w-4 shrink-0 text-[#d894a3]" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-white">{customerName}</span>
                  {selectedGuestMeta?.isVip && (
                    <span className="shrink-0 rounded bg-[#d4a853]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#f0d290]">
                      VIP
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-slate-400">
                  {folioId && roomNumber ? `Hotel Room ${roomNumber}` : customerPhone || 'Tap to link guest / folio'}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-lg bg-[#d894a3]/10 px-2 py-1 text-[10px] font-semibold text-[#f0c0ca]">
              Edit
            </span>
          </button>

          {/* Compact Line Items Preview */}
          <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-0.5">
            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#07101c]/60 px-3 py-10 text-center text-xs text-slate-500">
                Scan or tap a retail product, or load an appointment awaiting payment.
              </div>
            ) : (
              cart.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#07101c] px-3 py-2.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setCartReviewOpen(true)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-semibold text-white">{item.name}</div>
                    <div className="mt-0.5 truncate text-[11px] text-[#e5c176] tabular-nums">
                      {formatNaira(item.unitPrice * item.quantity)}
                      {item.specialistName ? (
                        <span className="text-slate-400"> · {item.specialistName}</span>
                      ) : null}
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((r) => (r.key === item.key ? { ...r, quantity: r.quantity - 1 } : r))
                            .filter((r) => r.quantity > 0),
                        )
                      }
                      aria-label="Decrease quantity"
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] text-slate-200 hover:bg-white/[0.1]"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center text-xs font-bold text-white tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((r) => (r.key === item.key ? { ...r, quantity: r.quantity + 1 } : r)),
                        )
                      }
                      aria-label="Increase quantity"
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] text-slate-200 hover:bg-white/[0.1]"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Compact Totals */}
          <div className="space-y-1.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 text-[11px]">
            <div className="flex justify-between text-slate-400">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatNaira(summary.serviceSubtotal + summary.retailSubtotal)}</span>
            </div>
            {summary.discount > 0 && (
              <div className="flex justify-between text-amber-300">
                <span>Discount</span>
                <span className="tabular-nums">-{formatNaira(summary.discount)}</span>
              </div>
            )}
            {summary.taxAmount > 0 && (
              <div className="flex justify-between text-slate-400">
                <span>Taxes</span>
                <span className="tabular-nums">{formatNaira(summary.taxAmount)}</span>
              </div>
            )}
            {summary.tipAmount > 0 && (
              <div className="flex justify-between text-emerald-300">
                <span>Tip</span>
                <span className="tabular-nums">+{formatNaira(summary.tipAmount)}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-white/[0.08] pt-2 text-sm font-bold text-white">
              <span>Total</span>
              <span className="text-[#e5c176] tabular-nums">{formatNaira(summary.netTotal)}</span>
            </div>
          </div>

          {/* Desktop CTAs */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setCartReviewOpen(true)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#d894a3]/40 bg-[#d894a3]/12 py-2.5 text-xs font-semibold text-[#f0c0ca] transition hover:bg-[#d894a3]/22"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              {cartCount > 0 ? `Review & Edit Cart (${cartCount})` : 'Customer / Review Cart'}
            </button>

            {!activeShift && (
              <Link
                href="/spa-pos/shift"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 py-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                <Clock className="h-3.5 w-3.5" />
                Open shift required before checkout
              </Link>
            )}

            <button
              type="button"
              disabled={cart.length === 0 || !activeShift}
              onClick={() => {
                if (!activeShift) {
                  toast.error('Open a cashier shift before processing payments.');
                  return;
                }
                if (payments.length === 1) {
                  setPayments([{ ...payments[0], amount: summary.netTotal }]);
                }
                setCheckoutOpen(true);
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] py-3 text-xs font-bold text-[#15080d] shadow-lg shadow-black/30 transition hover:brightness-105 disabled:opacity-40"
            >
              <CreditCard className="h-3.5 w-3.5" />
              {!activeShift ? 'Open Shift to Checkout' : `Checkout (${formatNaira(summary.netTotal)})`}
            </button>

            {cart.length > 0 && (
              <div className="flex items-center justify-between px-1 pt-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={handleHoldCart}
                  className="inline-flex items-center gap-1 font-medium text-amber-300 hover:text-amber-200"
                >
                  <PauseCircle className="h-3 w-3" /> Hold Bill
                </button>
                <button
                  type="button"
                  onClick={resetCart}
                  className="font-medium text-rose-400 hover:text-rose-300"
                >
                  Clear Cart
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* MOBILE STICKY BOTTOM CART BAR */}
      <div className="fixed inset-x-3 bottom-3 z-30 lg:hidden">
        <button
          type="button"
          onClick={() => setCartReviewOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#d894a3]/40 bg-[#0c1624]/95 px-4 py-3 text-left shadow-2xl shadow-black/70 backdrop-blur-xl transition active:scale-[0.99]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#d894a3] to-[#c47a8b] text-[#15080d]">
              <ShoppingBag className="h-5 w-5" />
              {cartCount > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#e5c176] px-1 text-[10px] font-bold text-[#15080d] ring-2 ring-[#0c1624] tabular-nums">
                  {cartCount}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-white">
                {cartCount > 0
                  ? `${cartCount} item${cartCount === 1 ? '' : 's'} · ${customerName}`
                  : `Cart Empty · ${customerName}`}
              </div>
              <div className="truncate text-[11px] text-[#e5c176] font-semibold tabular-nums">
                {cartCount > 0 ? formatNaira(summary.netTotal) : 'Tap to link guest or view held bills'}
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded-xl bg-white/[0.08] px-3 py-1.5 text-[11px] font-bold text-[#f0c0ca]">
            {cartCount > 0 ? 'Review' : 'Open'}
          </span>
        </button>
      </div>

      {/* Modals & Drawers */}
      <PosCartReviewModal
        open={cartReviewOpen}
        onOpenChange={setCartReviewOpen}
        cart={cart}
        services={services}
        therapists={therapists}
        customerName={customerName}
        customerPhone={customerPhone}
        guestId={guestId}
        folioId={folioId}
        roomNumber={roomNumber}
        selectedGuestMeta={selectedGuestMeta}
        guestQuery={guestQuery}
        onGuestQueryChange={setGuestQuery}
        guestOptions={guestOptions}
        onSelectGuest={(g) => {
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
        onResetCustomer={() => {
          setGuestId(null);
          setSelectedGuestMeta(null);
          setGuestLoyalty(null);
          setFolioId(null);
          setReservationId(null);
          setRoomNumber('');
          setCustomerName('Walk-In Guest');
          setCustomerPhone('');
        }}
        onOpenWalkIn={() => setWalkInOpen(true)}
        hotelQuery={hotelQuery}
        onHotelQueryChange={setHotelQuery}
        inHouseGuests={inHouseGuests}
        onSelectInHouseGuest={(g) => {
          setGuestId(g.guestId ?? null);
          setCustomerName(g.customerName);
          setCustomerPhone(g.customerPhone ?? '');
          setReservationId(g.reservationId);
          setRoomId(g.roomId ?? null);
          setFolioId(g.folioId ?? null);
          setRoomNumber(g.roomNumber);
          setHotelQuery('');
        }}
        operatingMode={operatingMode}
        isDesktopMode={isDesktopMode}
        customerPackagesCount={customerPackages.reduce((s, p) => s + p.remainingCredits, 0)}
        customerMembershipsCount={customerMemberships.reduce((s, m) => s + m.remainingCycleCredits, 0)}
        guestLoyalty={guestLoyalty}
        loyaltyProgram={loyaltyProgram}
        useLoyaltyPoints={useLoyaltyPoints}
        onUseLoyaltyPointsChange={(checked) => {
          setUseLoyaltyPoints(checked);
          if (!checked) setRequestedRedeemPoints('');
        }}
        loyaltyPreview={loyaltyPreview}
        recommendedNotes={recommendedNotes}
        cartUpsellSuggestions={cartUpsellSuggestions}
        onAddUpsell={(up) =>
          addRetailToCart(
            up.retailRow || {
              id: up.posProductId,
              posProductId: up.posProductId,
              retailPrice: up.price,
              posProduct: { id: up.posProductId, name: up.productName, price: up.price },
            },
          )
        }
        voucherInput={voucherInput}
        onVoucherInputChange={setVoucherInput}
        appliedVoucher={appliedVoucher}
        onApplyVoucher={() => void handleApplyVoucher()}
        onClearVoucher={() => {
          setAppliedVoucher(null);
          setVoucherInput('');
        }}
        discountMode={discountMode}
        onDiscountModeChange={setDiscountMode}
        discountValue={discountValue}
        onDiscountValueChange={setDiscountValue}
        tipAmount={tipAmount}
        onTipAmountChange={setTipAmount}
        summary={summary}
        onUpdateQty={(key, delta) =>
          setCart((prev) =>
            prev
              .map((r) => (r.key === key ? { ...r, quantity: r.quantity + delta } : r))
              .filter((r) => r.quantity > 0),
          )
        }
        onRemoveItem={(key) => setCart((prev) => prev.filter((r) => r.key !== key))}
        onAssignSpecialist={(key, specialistId) => {
          const th = therapists.find((t) => t.id === specialistId);
          setCart((prev) =>
            prev.map((r) =>
              r.key === key ? { ...r, specialistId: th?.id ?? null, specialistName: th?.displayName ?? null } : r,
            ),
          );
        }}
        onUpdateServiceLine={updateServiceCartLine}
        onHoldCart={handleHoldCart}
        onClearCart={resetCart}
        onProceedToCheckout={() => {
          if (!activeShift) {
            toast.error('Open a cashier shift before processing payments.');
            return;
          }
          if (payments.length === 1) {
            setPayments([{ ...payments[0], amount: summary.netTotal }]);
          }
          setCartReviewOpen(false);
          setCheckoutOpen(true);
        }}
      />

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
        appliedGiftCard={appliedGiftCard}
        onApplyGiftCard={handleApplyGiftCard}
        onRemoveGiftCard={() => {
          setAppliedGiftCard(null);
          if (payments.length === 1) {
            setPayments([{ ...payments[0], amount: summary.netTotal }]);
          }
        }}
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

      <PosBarcodeAssignModal
        open={Boolean(unmatchedBarcode)}
        scannedBarcode={unmatchedBarcode || ''}
        retailProducts={retailProducts}
        saving={assigningBarcode}
        onCancel={() => {
          setUnmatchedBarcode(null);
          setBarcodeInput('');
        }}
        onAssign={handleAssignBarcode}
        onQuickCreate={handleQuickCreateProduct}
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
                <SpaSelect
                  size="sm"
                  value={settleMethod}
                  onValueChange={(val) => setSettleMethod(val as SplitPaymentLeg['method'])}
                  options={[
                    { value: 'CASH', label: 'Cash' },
                    { value: 'POS', label: 'POS / Card' },
                    { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                    { value: 'MOBILE_PAYMENT', label: 'Mobile Pay' },
                    ...(operatingMode === 'HOTEL_INTEGRATED' && settleTarget.folioId
                      ? [{ value: 'ROOM_CHARGE', label: 'Room Folio' }]
                      : []),
                  ]}
                  searchable={false}
                  aria-label="Settlement payment method"
                />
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
              <SpaSelect
                size="sm"
                value={planSaleMethod}
                onValueChange={(val) => setPlanSaleMethod(val)}
                options={[
                  { value: 'CASH', label: 'Cash' },
                  { value: 'POS', label: 'POS / Card' },
                  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                  { value: 'MOBILE_PAYMENT', label: 'Mobile Payment' },
                  ...(operatingMode === 'HOTEL_INTEGRATED' && folioId
                    ? [{ value: 'ROOM_CHARGE', label: 'Hotel Room Folio' }]
                    : []),
                ]}
                searchable={false}
                aria-label="Plan sale payment method"
              />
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

            {canManagePromos && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!canManagePromos) {
                    toast.error('Only a Spa Manager or Admin can create promo codes.');
                    return;
                  }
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
                <SpaSelect
                  size="sm"
                  value={voucherForm.discountType}
                  onValueChange={(val) =>
                    setVoucherForm((f) => ({ ...f, discountType: val as 'PERCENTAGE' | 'FIXED_AMOUNT' }))
                  }
                  options={[
                    { value: 'PERCENTAGE', label: 'Percentage (%)' },
                    { value: 'FIXED_AMOUNT', label: 'Fixed Naira (₦)' },
                  ]}
                  searchable={false}
                  aria-label="Voucher discount type"
                />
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
            )}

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
                      {canManagePromos ? (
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
                      ) : !v.isActive ? (
                        <span className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-semibold uppercase text-slate-500">
                          Paused
                        </span>
                      ) : null}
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
