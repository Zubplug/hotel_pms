'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Barcode,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  CreditCard,
  Gift,
  Minus,
  Package,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Sparkles,
  Tag,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { computeSpaServiceSelectionPricing } from '@hotel-pms/types';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { HardwareBridge, toReceiptPrintData } from '@/lib/desktop/HardwareBridge';
import {
  formatNaira,
  formatTimeShort,
  SPA_DELIVERY_MODE_LABELS,
  type SpaDeliveryMode,
} from '@/lib/spa/phase2-types';
import {
  calculateSpaCheckoutSummary,
  evaluateSpaVoucher,
  previewSpaPointsRedemption,
  type SpaCartLineInput,
  type SpaLoyaltyProgramSummary,
  type SpaSplitPaymentInput,
} from '@/lib/spa/pos-utils';

type PosServiceRow = {
  id: string;
  name: string;
  code?: string | null;
  durationMinutes?: number;
  bufferMinutes?: number | null;
  requiredTherapists?: number;
  imageUrl?: string | null;
  price: string | number;
  taxRate?: string | number;
  taxTreatment?: string;
  posProductId?: string | null;
  category?: { id: string; name: string } | null;
  variants?: Array<{
    id: string;
    name: string;
    code?: string | null;
    price: string | number;
    durationMinutes?: number;
    bufferMinutes?: number | null;
    isDefault?: boolean;
  }>;
  addonLinks?: Array<{
    addonId?: string;
    addon?: {
      id: string;
      name: string;
      price: string | number;
      durationMinutes?: number | null;
      bufferMinutes?: number | null;
    } | null;
  }>;
  productRecommendations?: Array<{
    posProductId: string;
    reasonNote?: string | null;
    posProduct?: {
      id: string;
      name: string;
      price: string | number;
      itemCode?: string | null;
      image?: string | null;
      imageUrl?: string | null;
    } | null;
  }>;
};

type PosRetailRow = {
  id: string;
  posProductId: string;
  stockItemId?: string | null;
  barcode?: string | null;
  imageUrl?: string | null;
  retailPrice: string | number;
  posProduct?: {
    id: string;
    name: string;
    itemCode?: string | null;
    image?: string | null;
    imageUrl?: string | null;
    price: string | number;
    taxRate?: string | number;
    taxTreatment?: string;
  };
  stockItem?: { id: string; name: string; baseUnit: string; quantityOnHand: string | number };
};

type UnpaidAppointmentRow = {
  id: string;
  appointmentNumber?: string;
  guestId?: string | null;
  customerType: string;
  customerName: string;
  customerPhone?: string | null;
  reservationId?: string | null;
  roomId?: string | null;
  folioId?: string | null;
  roomNumberSnapshot?: string | null;
  roomNumber?: string | null;
  deliveryMode?: string | null;
  deliveryAddress?: string | null;
  deliveryFee?: string | number | null;
  status: string;
  scheduledStart: string;
  items: Array<{
    id: string;
    spaServiceId: string;
    variantId?: string | null;
    variantNameSnapshot?: string | null;
    addonsSnapshot?: Array<{ id: string; name?: string; price?: number }> | null;
    serviceNameSnapshot?: string | null;
    unitPrice?: string | number;
    price?: string | number;
    equipmentFee?: string | number | null;
    service?: {
      id: string;
      name: string;
      imageUrl?: string | null;
      price: string | number;
      taxRate?: string | number;
      taxTreatment?: string;
      posProductId?: string | null;
    };
    therapist?: { displayName: string } | null;
    therapists?: Array<{ therapist?: { displayName: string } | null }> | null;
    equipment?: { id: string; name: string; extraFee?: string | number | null } | null;
    session?: { recommendedProductNote?: string | null } | null;
  }>;
};

type RecentOrderRow = {
  id: string;
  orderNumber: string;
  displayName?: string | null;
  status: string;
  total: string | number;
  discount?: string | number;
  createdAt: string;
  items?: Array<{ id: string; productName: string; quantity: string | number; unitPrice: string | number; total: string | number }>;
  payments?: Array<{ id: string; method: string; amount: string | number; status: string }>;
};

type InHouseGuestRow = {
  reservationId: string;
  guestId: string;
  customerName: string;
  customerPhone?: string | null;
  roomId?: string | null;
  roomNumber: string;
  folioId?: string | null;
};

type WorkTab = 'TREATMENTS' | 'PRODUCTS' | 'PACKAGES' | 'APPOINTMENTS' | 'ORDERS';

type PromoVoucherRow = {
  id: string;
  code: string;
  name: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT' | string;
  value: string | number;
  minSpend?: string | number | null;
  maxUses?: number | null;
  usedCount?: number;
  expiresAt?: string | null;
  isActive: boolean;
};

export default function SpaPosPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [tab, setTab] = useState<WorkTab>('TREATMENTS');
  const [loading, setLoading] = useState(true);
  const [operatingMode, setOperatingMode] = useState<'STANDALONE' | 'HOTEL_INTEGRATED'>('STANDALONE');
  const [locationId, setLocationId] = useState('');
  const [services, setServices] = useState<PosServiceRow[]>([]);
  const [retailProducts, setRetailProducts] = useState<PosRetailRow[]>([]);
  const [appointments, setAppointments] = useState<UnpaidAppointmentRow[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrderRow[]>([]);
  const [activePackagePurchases, setActivePackagePurchases] = useState<
    Array<{ id: string; packageCode: string; customerName: string; remainingCredits: number; totalCredits: number; spaPackage?: { name: string } }>
  >([]);
  const [activeMemberships, setActiveMemberships] = useState<
    Array<{ id: string; membershipNumber: string; customerName: string; remainingCycleCredits: number; totalCycleCredits: number; plan?: { name: string } }>
  >([]);

  const [search, setSearch] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');

  // Cart & Settlement state
  const [cart, setCart] = useState<Array<SpaCartLineInput & { key: string }>>([]);
  const [discountAmount, setDiscountAmount] = useState(0);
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
  const [linkedAppointmentId, setLinkedAppointmentId] = useState<string | null>(null);
  const [recommendedNotes, setRecommendedNotes] = useState<string[]>([]);
  const [guestId, setGuestId] = useState<string | null>(null);
  const [guestQuery, setGuestQuery] = useState('');
  const [guestOptions, setGuestOptions] = useState<
    Array<{
      id: string;
      firstName: string;
      lastName: string;
      phone?: string | null;
      spaLoyaltyAccounts?: Array<{ pointsBalance: number; tierName: string; lifetimePointsEarned: number }>;
    }>
  >([]);
  const [loyaltyProgram, setLoyaltyProgram] = useState<SpaLoyaltyProgramSummary | null>(null);
  const [guestLoyalty, setGuestLoyalty] = useState<{
    guestId: string;
    pointsBalance: number;
    tierName: string;
    lifetimePointsEarned: number;
  } | null>(null);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [requestedRedeemPoints, setRequestedRedeemPoints] = useState('');
  const [receiptLoyalty, setReceiptLoyalty] = useState<{
    redeemedPoints: number;
    discountAmount: number;
    pointsEarned: number;
    tierName?: string | null;
    pointsBalance?: number | null;
  } | null>(null);
  const [customerName, setCustomerName] = useState('Walk-In Guest');
  const [customerPhone, setCustomerPhone] = useState('');
  const [reservationId, setReservationId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [folioId, setFolioId] = useState<string | null>(null);
  const [roomNumber, setRoomNumber] = useState('');
  const [hotelQuery, setHotelQuery] = useState('');
  const [inHouseGuests, setInHouseGuests] = useState<InHouseGuestRow[]>([]);
  const [payments, setPayments] = useState<SpaSplitPaymentInput[]>([{ method: 'CASH', amount: 0 }]);
  const [checkingOut, setCheckingOut] = useState(false);

  // Receipt / Refund modals
  const [receiptOrder, setReceiptOrder] = useState<RecentOrderRow | null>(null);

  const loadWorkspace = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const [res, mbrRes] = await Promise.all([
        provider.spa.getPosWorkspace({ spaLocationId: locationId || null }),
        provider.spa.getMemberships({ spaLocationId: locationId || null }),
      ]);
      if (mbrRes.data) {
        setActivePackagePurchases((mbrRes.data.packagePurchases ?? []).filter((p: any) => p.status === 'ACTIVE' && p.remainingCredits > 0));
        setActiveMemberships((mbrRes.data.memberships ?? []).filter((m: any) => m.status === 'ACTIVE' && m.remainingCycleCredits > 0));
      }
      if (res.error) {
        toast.error(res.error);
      } else if (res.data) {
        const d = res.data;
        setOperatingMode(d.operatingMode || 'STANDALONE');
        if (d.location?.id && !locationId) setLocationId(d.location.id);
        setServices(d.services ?? []);
        setRetailProducts(d.retailProducts ?? []);
        setAppointments(d.appointments ?? []);
        setRecentOrders(d.recentOrders ?? []);
        setVouchers(d.vouchers ?? []);
        if (d.loyaltyProgram) setLoyaltyProgram(d.loyaltyProgram);

        if (typeof window !== 'undefined') {
          const apId = new URLSearchParams(window.location.search).get('appointmentId');
          if (apId && d.appointments?.length) {
            const matched = (d.appointments as UnpaidAppointmentRow[]).find((a) => a.id === apId);
            if (matched && cart.length === 0) {
              loadAppointmentIntoCart(matched);
            }
          }
        }
      }
      if (!silent) setLoading(false);
    },
    [provider, locationId], // eslint-disable-line react-hooks/exhaustive-deps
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
      if (res.data?.customers) {
        setGuestOptions((res.data.customers ?? []).slice(0, 8));
      }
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

  const preLoyaltySummary = useMemo(
    () =>
      calculateSpaCheckoutSummary({
        items: cart,
        discountAmount,
        taxMode: 'INCLUSIVE',
      }),
    [cart, discountAmount],
  );

  const loyaltyPreview = useMemo(() => {
    if (!useLoyaltyPoints || !loyaltyProgram?.isEnabled || !guestLoyalty || guestLoyalty.pointsBalance <= 0) {
      return null;
    }
    return previewSpaPointsRedemption({
      billTotal: preLoyaltySummary.netTotal,
      pointsBalance: guestLoyalty.pointsBalance,
      requestedPoints: requestedRedeemPoints.trim() ? Number(requestedRedeemPoints) : null,
      program: loyaltyProgram,
    });
  }, [useLoyaltyPoints, loyaltyProgram, guestLoyalty, preLoyaltySummary.netTotal, requestedRedeemPoints]);

  const summary = useMemo(
    () =>
      calculateSpaCheckoutSummary({
        items: cart,
        discountAmount: discountAmount + (loyaltyPreview?.discountAmount ?? 0),
        taxMode: 'INCLUSIVE',
      }),
    [cart, discountAmount, loyaltyPreview?.discountAmount],
  );

  // Keep single payment leg automatically synced to netTotal when there is only 1 leg
  useEffect(() => {
    if (payments.length === 1) {
      setPayments([{ ...payments[0], amount: summary.netTotal }]);
    }
  }, [summary.netTotal]); // eslint-disable-line react-hooks/exhaustive-deps

  function resolvePosServiceSelection(svc: PosServiceRow, variantId?: string | null, addonIds?: string[] | null) {
    const variants = svc.variants ?? [];
    const variant = variantId
      ? variants.find((v) => v.id === variantId) ?? null
      : variants.find((v) => v.isDefault) ?? variants[0] ?? null;
    const linkedAddons = (svc.addonLinks ?? [])
      .map((link) => link.addon)
      .filter((addon): addon is NonNullable<typeof addon> => Boolean(addon));
    const selectedIds = addonIds ?? [];
    const addons = linkedAddons.filter((addon) => selectedIds.includes(addon.id));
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
      addons: addons.map((addon) => ({
        id: addon.id,
        name: addon.name,
        price: Number(addon.price),
        durationMinutes: addon.durationMinutes,
        bufferMinutes: addon.bufferMinutes,
      })),
    });
    return {
      variant,
      addons,
      variantId: variant?.id ?? null,
      addonIds: addons.map((addon) => addon.id),
      name: variant ? `${svc.name} — ${variant.name}` : svc.name,
      unitPrice: pricing.unitPrice,
      durationMinutes: pricing.durationMinutes,
    };
  }

  function updateServiceCartLine(
    key: string,
    svc: PosServiceRow,
    next: { variantId?: string | null; addonIds?: string[] },
  ) {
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
    setCart((prev) => {
      const existing = prev.find((c) => c.kind === 'RETAIL' && c.posProductId === prodId);
      if (existing) {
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

  const cartUpsellSuggestions = useMemo(() => {
    const serviceIdsInCart = new Set(
      cart.filter((c) => c.kind === 'SERVICE' && c.spaServiceId).map((c) => c.spaServiceId as string),
    );
    if (serviceIdsInCart.size === 0) return [];
    const retailProdIdsInCart = new Set(cart.filter((c) => c.kind === 'RETAIL' && c.posProductId).map((c) => c.posProductId));
    const seenProd = new Set<string>();
    const results: Array<{
      posProductId: string;
      productName: string;
      price: number;
      reasonNote?: string | null;
      imageUrl?: string | null;
      retailRow: PosRetailRow | null;
    }> = [];

    for (const svc of services) {
      if (!serviceIdsInCart.has(svc.id)) continue;
      for (const rec of svc.productRecommendations ?? []) {
        if (retailProdIdsInCart.has(rec.posProductId) || seenProd.has(rec.posProductId)) continue;
        seenProd.add(rec.posProductId);
        const retailRow = retailProducts.find((rp) => (rp.posProduct?.id || rp.posProductId) === rec.posProductId) ?? null;
        results.push({
          posProductId: rec.posProductId,
          productName: rec.posProduct?.name || retailRow?.posProduct?.name || 'Recommended Product',
          price: Number(retailRow?.retailPrice ?? rec.posProduct?.price ?? 0),
          reasonNote: rec.reasonNote,
          imageUrl:
            retailRow?.imageUrl ||
            retailRow?.posProduct?.imageUrl ||
            retailRow?.posProduct?.image ||
            rec.posProduct?.imageUrl ||
            rec.posProduct?.image ||
            null,
          retailRow,
        });
      }
    }
    return results;
  }, [cart, services, retailProducts]);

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
    const mapped: Array<SpaCartLineInput & { key: string }> = [];
    app.items.forEach((it, i) => {
      if (it.session?.recommendedProductNote) {
        recs.push(it.session.recommendedProductNote);
      }
      mapped.push({
        key: `app-item-${it.id}-${i}`,
        kind: 'SERVICE',
        spaServiceId: it.spaServiceId,
        posProductId: it.service?.posProductId ?? null,
        variantId: it.variantId ?? null,
        addonIds: (it.addonsSnapshot ?? []).map((addon) => addon.id).filter(Boolean),
        name: it.variantNameSnapshot
          ? `${it.serviceNameSnapshot || it.service?.name || 'Spa Treatment'} — ${it.variantNameSnapshot}`
          : it.service?.name || 'Spa Treatment',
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
      setPayments([{ method: 'ROOM_CHARGE', amount: 0 }]);
    }
    toast.success(`Loaded appointment for ${app.customerName}`);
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
      toast.error('Add at least one item to the cart before applying a promo code');
      return;
    }
    const gross = calculateSpaCheckoutSummary({ items: cart, discountAmount: 0, taxMode: 'INCLUSIVE' }).grossTotal;

    const cached = vouchers.find((v) => v.code.toUpperCase() === code);
    if (isDesktopMode) {
      if (!cached) {
        toast.error(`Promo code "${code}" is not in the local POS cache`);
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
          grossAmount: gross,
        });
        setVoucherInput(res.code);
        setAppliedVoucher({ code: res.code, name: cached.name, discountAmount: res.discountAmount });
        setDiscountAmount(res.discountAmount);
        toast.success(`Applied promo ${res.code} (-${formatNaira(res.discountAmount)})`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to apply promo code');
      }
      return;
    }

    const res = await provider.spa.evaluateVoucher({ code, grossAmount: gross });
    if (res.error || !res.data) {
      toast.error(res.error || 'Promo code cannot be applied');
      return;
    }
    const discount = Number(res.data.evaluation?.discountAmount ?? 0);
    setVoucherInput(code);
    setAppliedVoucher({
      code,
      name: res.data.voucher?.name || code,
      discountAmount: discount,
    });
    setDiscountAmount(discount);
    toast.success(`Applied promo ${code} (-${formatNaira(discount)})`);
  }

  async function handleCheckout() {
    if (cart.length === 0) {
      toast.error('Add at least one treatment or retail product to checkout');
      return;
    }
    if (useLoyaltyPoints && loyaltyPreview?.reason && loyaltyPreview.pointsUsed === 0) {
      toast.error(loyaltyPreview.reason);
      return;
    }
    setCheckingOut(true);
    const pointsToRedeem =
      useLoyaltyPoints && loyaltyPreview && loyaltyPreview.pointsUsed > 0 ? loyaltyPreview.pointsUsed : undefined;
    const res = await provider.spa.checkoutPosOrder({
      spaLocationId: locationId || undefined,
      appointmentId: linkedAppointmentId,
      guestId: guestId || undefined,
      customerName: customerName.trim() || 'Walk-In Guest',
      customerPhone: customerPhone.trim() || null,
      reservationId,
      roomId,
      folioId,
      roomNumber: roomNumber.trim() || null,
      discountAmount,
      voucherCode: appliedVoucher?.code || null,
      redeemPoints: pointsToRedeem,
      items: cart.map(({ key: _k, ...item }) => item),
      payments: summary.netTotal <= 0 ? [] : payments,
    });
    setCheckingOut(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    toast.success(isDesktopMode ? 'Checkout completed offline & queued for sync' : 'Spa POS checkout completed');
    setReceiptLoyalty(res.data?.loyalty ?? null);
    if (res.data?.order) setReceiptOrder(res.data.order);
    setCart([]);
    setDiscountAmount(0);
    setAppliedVoucher(null);
    setVoucherInput('');
    setLinkedAppointmentId(null);
    setGuestId(null);
    setGuestLoyalty(null);
    setUseLoyaltyPoints(false);
    setRequestedRedeemPoints('');
    setRecommendedNotes([]);
    setPayments([{ method: 'CASH', amount: 0 }]);
    await loadWorkspace(true);
  }

  async function handleRefund(orderId: string) {
    const reason = window.prompt('Enter refund reason (required):', 'Customer refund request');
    if (!reason || !reason.trim()) return;
    const res = await provider.spa.refundPosOrder({ orderId, reason: reason.trim() });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Order refunded & retail stock restored');
    await loadWorkspace(true);
  }

  const allRecommendations = useMemo(() => {
    const map = new Map<string, { retail: PosRetailRow; reason: string }>();
    for (const svc of services) {
      for (const rec of svc.productRecommendations ?? []) {
        const retail = retailProducts.find((rp) => rp.posProductId === rec.posProductId);
        if (retail && !map.has(retail.posProductId)) {
          map.set(retail.posProductId, {
            retail,
            reason: rec.reasonNote || `Recommended with ${svc.name}`,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [services, retailProducts]);

  const paidTotal = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const balanceDue = Math.max(0, summary.netTotal - paidTotal);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-teal-400" />
            <h1 className="text-xl font-bold text-white">Unified Spa POS &amp; Checkout</h1>
            {isDesktopMode && (
              <span className="rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                Offline-First
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Sell massage services &amp; retail products in one cart with separated revenue accounting (4150 Service / 4160 Retail) and split or room-folio settlement.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <form onSubmit={handleBarcodeScan} className="relative">
            <Barcode className="absolute left-3 top-2.5 h-3.5 w-3.5 text-teal-400" />
            <input
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan barcode & Enter…"
              className="rounded-xl border border-slate-700 bg-slate-900 py-1.5 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500"
            />
          </form>
          <button
            type="button"
            onClick={() => setVoucherModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
          >
            <Tag className="h-3.5 w-3.5" /> Promos ({vouchers.filter((v) => v.isActive).length})
          </button>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Main 2-Column POS Layout */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* LEFT: 5 Work Areas */}
        <div className="xl:col-span-7 space-y-4">
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-800 bg-slate-900/70 p-1.5 text-xs">
            {(
              [
                { key: 'TREATMENTS', label: 'Treatments', count: services.length, icon: Sparkles },
                { key: 'PRODUCTS', label: 'Retail Products', count: retailProducts.length, icon: Package },
                { key: 'APPOINTMENTS', label: 'Appointments', count: appointments.length, icon: CalendarCheck2 },
                { key: 'PACKAGES', label: 'Upsells & Packages', count: allRecommendations.length, icon: Wallet },
                { key: 'ORDERS', label: 'Receipts & Refunds', count: recentOrders.length, icon: RotateCcw },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 font-semibold transition ${
                    tab === t.key ? 'bg-teal-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${tab === t.key ? 'bg-slate-950/20' : 'bg-slate-800'}`}>
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter catalog, appointments, or receipts…"
              className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-10 pr-4 text-xs text-slate-100"
            />
          </div>

          {loading ? (
            <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/40 text-sm text-slate-400">
              Loading Spa POS catalog…
            </div>
          ) : tab === 'TREATMENTS' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {services
                .filter((s) => !search.trim() || s.name.toLowerCase().includes(search.toLowerCase()))
                .map((svc) => (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => addServiceToCart(svc)}
                    className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 text-left transition hover:border-teal-500/50 hover:bg-slate-900"
                  >
                    {svc.imageUrl && (
                      <div className="relative h-28 w-full overflow-hidden border-b border-slate-800 bg-slate-950">
                        <img
                          src={svc.imageUrl}
                          alt={svc.name}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                        {(svc.requiredTherapists ?? 1) > 1 && (
                          <span className="absolute right-2 top-2 rounded-full bg-indigo-950/90 px-2 py-0.5 text-[10px] font-bold text-indigo-200 ring-1 ring-indigo-400/40">
                            {svc.requiredTherapists} Therapists
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex flex-1 flex-col justify-between p-4 w-full">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-teal-400">
                          <span>{svc.category?.name || 'Treatment'} • {svc.durationMinutes || 60}m</span>
                          {!svc.imageUrl && (svc.requiredTherapists ?? 1) > 1 && (
                            <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] text-indigo-300">
                              {svc.requiredTherapists} Therapists
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-sm font-bold text-white">{svc.name}</div>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-sm font-bold text-teal-300">{formatNaira(svc.price)}</span>
                        <span className="rounded-lg bg-teal-500/20 px-2 py-0.5 text-[10px] font-semibold text-teal-300">+ Add</span>
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          ) : tab === 'PRODUCTS' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {retailProducts.length === 0 ? (
                <div className="col-span-full rounded-2xl border border-dashed border-slate-800 p-10 text-center text-xs text-slate-400">
                  No retail products listed yet. Add retail oils or skincare in{' '}
                  <Link href="/spa/inventory" className="text-teal-300 underline">
                    Inventory &amp; Retail
                  </Link>
                  .
                </div>
              ) : (
                retailProducts
                  .filter((r) => {
                    const name = (r.posProduct?.name || r.stockItem?.name || '').toLowerCase();
                    const q = search.toLowerCase();
                    return !q || name.includes(q) || (r.barcode || '').toLowerCase().includes(q);
                  })
                  .map((rp) => {
                    const qty = Number(rp.stockItem?.quantityOnHand ?? 0);
                    const imgSrc = rp.imageUrl || rp.posProduct?.imageUrl || rp.posProduct?.image || null;
                    return (
                      <button
                        key={rp.id}
                        type="button"
                        onClick={() => addRetailToCart(rp)}
                        className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 text-left transition hover:border-teal-500/50 hover:bg-slate-900"
                      >
                        {imgSrc && (
                          <div className="h-28 w-full overflow-hidden border-b border-slate-800 bg-slate-950">
                            <img
                              src={imgSrc}
                              alt={rp.posProduct?.name || rp.stockItem?.name || 'Retail Product'}
                              className="h-full w-full object-cover"
                            />
                          </div>
                        )}
                        <div className="flex flex-1 flex-col justify-between p-4 w-full">
                          <div>
                            <div className="flex items-center justify-between text-[10px] font-semibold uppercase">
                              <span className="text-indigo-300">Retail SKU</span>
                              <span className={qty <= 0 ? 'text-rose-400' : 'text-slate-400'}>
                                {qty} {rp.stockItem?.baseUnit || 'in stock'}
                              </span>
                            </div>
                            <div className="mt-1 text-sm font-bold text-white">
                              {rp.posProduct?.name || rp.stockItem?.name}
                            </div>
                            {rp.barcode && <div className="mt-0.5 font-mono text-[10px] text-slate-500">{rp.barcode}</div>}
                          </div>
                          <div className="mt-3 flex items-center justify-between">
                            <span className="text-sm font-bold text-indigo-300">{formatNaira(rp.retailPrice)}</span>
                            <span className="rounded-lg bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                              + Add
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })
              )}
            </div>
          ) : tab === 'APPOINTMENTS' ? (
            <div className="space-y-2.5">
              {appointments.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center text-xs text-slate-400">
                  No unpaid appointments ready for checkout.
                </div>
              ) : (
                appointments.map((app) => {
                  const itemsTotal = app.items.reduce(
                    (s, it) =>
                      s +
                      Number(it.unitPrice ?? it.price ?? it.service?.price ?? 0) +
                      Number(it.equipmentFee ?? it.equipment?.extraFee ?? 0),
                    0,
                  );
                  const total = itemsTotal + Number(app.deliveryFee ?? 0);
                  const therapistNames = Array.from(
                    new Set(
                      app.items.flatMap((it) => {
                        const list = (it.therapists ?? [])
                          .map((t) => t.therapist?.displayName)
                          .filter(Boolean) as string[];
                        if (list.length > 0) return list;
                        return it.therapist?.displayName ? [it.therapist.displayName] : [];
                      }),
                    ),
                  );
                  return (
                    <div
                      key={app.id}
                      className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">{app.customerName}</span>
                          <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-teal-300">
                            {app.status}
                          </span>
                          {app.deliveryMode && app.deliveryMode !== 'IN_SPA' && (
                            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              {SPA_DELIVERY_MODE_LABELS[app.deliveryMode as SpaDeliveryMode] || app.deliveryMode}
                              {Number(app.deliveryFee ?? 0) > 0 ? ` +${formatNaira(app.deliveryFee ?? 0)}` : ''}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          {formatTimeShort(app.scheduledStart)} • {app.items.map((i) => i.service?.name).join(', ')}
                          {therapistNames.length > 0 ? ` • ${therapistNames.join(', ')}` : ''}
                          {app.customerType === 'HOTEL_GUEST' && (app.roomNumberSnapshot || app.roomNumber)
                            ? ` • Hotel Rm ${app.roomNumberSnapshot || app.roomNumber}`
                            : ''}
                          {app.deliveryAddress ? ` • ${app.deliveryAddress}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-teal-300">{formatNaira(total)}</span>
                        <button
                          type="button"
                          onClick={() => loadAppointmentIntoCart(app)}
                          className="rounded-xl bg-teal-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400"
                        >
                          Load Bill
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : tab === 'PACKAGES' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Sparkles className="h-4 w-4 text-teal-400" />
                  Recommended Post-Treatment Retail Upsells
                </h2>
                {allRecommendations.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Configure treatment-to-product upsells in Inventory &amp; Retail to surface 1-click suggestions here.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {allRecommendations.map(({ retail, reason }) => (
                      <button
                        key={retail.posProductId}
                        type="button"
                        onClick={() => addRetailToCart(retail)}
                        className="flex items-center justify-between rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-left hover:bg-teal-500/20"
                      >
                        <div>
                          <div className="text-xs font-bold text-white">{retail.posProduct?.name}</div>
                          <div className="text-[11px] text-teal-200">{reason}</div>
                        </div>
                        <span className="text-xs font-bold text-teal-300">{formatNaira(retail.retailPrice)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Prepaid Credits Ready to Redeem</h2>
                  <Link href="/spa/memberships" className="text-xs font-semibold text-teal-300 hover:text-teal-200">
                    Manage &amp; Sell Plans →
                  </Link>
                </div>
                {activePackagePurchases.length === 0 && activeMemberships.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No active prepaid packages or memberships found. Sell one in{' '}
                    <Link href="/spa/memberships" className="text-teal-300 underline">Memberships &amp; Packages</Link>.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activePackagePurchases.map((p) => (
                      <div key={p.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs">
                        <div>
                          <div className="font-semibold text-white">{p.customerName}</div>
                          <div className="text-[11px] text-teal-300">
                            {p.spaPackage?.name || 'Package'} ({p.packageCode}) • {p.remainingCredits}/{p.totalCredits} left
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
                          className="rounded-lg bg-teal-500 px-3 py-1 font-bold text-slate-950 hover:bg-teal-400"
                        >
                          Redeem 1 Credit
                        </button>
                      </div>
                    ))}
                    {activeMemberships.map((m) => (
                      <div key={m.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs">
                        <div>
                          <div className="font-semibold text-white">{m.customerName}</div>
                          <div className="text-[11px] text-indigo-300">
                            {m.plan?.name || 'Membership'} ({m.membershipNumber}) • {m.remainingCycleCredits}/{m.totalCycleCredits} left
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
                          className="rounded-lg bg-indigo-500 px-3 py-1 font-bold text-white hover:bg-indigo-400"
                        >
                          Redeem 1 Credit
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white">{ord.orderNumber}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          ord.status === 'VOIDED'
                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {ord.status}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {ord.displayName || 'Guest'} • {new Date(ord.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">{formatNaira(ord.total)}</span>
                    <button
                      type="button"
                      onClick={() => setReceiptOrder(ord)}
                      className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
                      title="Print Receipt"
                    >
                      <Printer className="h-3.5 w-3.5" />
                    </button>
                    {ord.status !== 'VOIDED' && (
                      <button
                        type="button"
                        onClick={() => void handleRefund(ord.id)}
                        className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                      >
                        Refund
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* RIGHT: Cart & Split Settlement */}
        <div className="xl:col-span-5 flex flex-col rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-teal-400" />
              <h2 className="text-sm font-bold text-white">Checkout Cart</h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setLinkedAppointmentId(null);
                  setRecommendedNotes([]);
                }}
                className="text-xs text-rose-400 hover:text-rose-300"
              >
                Clear Cart
              </button>
            )}
          </div>

          {/* Therapist Upsell Notes & 1-Click Treatment-to-Product Suggestions */}
          {(recommendedNotes.length > 0 || cartUpsellSuggestions.length > 0) && (
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-xs text-teal-200 space-y-2">
              {recommendedNotes.length > 0 && (
                <div>
                  <div className="font-semibold">Therapist Recommended Products:</div>
                  <ul className="mt-1 list-disc pl-4">
                    {recommendedNotes.map((n, idx) => (
                      <li key={idx}>{n}</li>
                    ))}
                  </ul>
                </div>
              )}
              {cartUpsellSuggestions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold flex items-center gap-1 text-teal-200">
                    <Sparkles className="h-3.5 w-3.5" /> Suggested Home-Care Upsells (1-Click Add):
                  </div>
                  <div className="space-y-1">
                    {cartUpsellSuggestions.map((up) => (
                      <div
                        key={up.posProductId}
                        className="flex items-center justify-between gap-2 rounded-lg border border-teal-500/30 bg-slate-950/70 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {up.imageUrl && (
                            <img
                              src={up.imageUrl}
                              alt={up.productName}
                              className="h-7 w-7 shrink-0 rounded-md border border-slate-800 object-cover"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-white">{up.productName}</div>
                            {up.reasonNote && <div className="truncate text-[10px] text-teal-300/80">{up.reasonNote}</div>}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (up.retailRow) {
                              addRetailToCart(up.retailRow);
                            } else {
                              addRetailToCart({
                                id: up.posProductId,
                                posProductId: up.posProductId,
                                retailPrice: up.price,
                                posProduct: { id: up.posProductId, name: up.productName, price: up.price },
                              });
                            }
                            toast.success(`Added ${up.productName} to bill`);
                          }}
                          className="shrink-0 rounded-md bg-teal-500 px-2 py-1 text-[10px] font-bold text-slate-950 hover:bg-teal-400"
                        >
                          + Add {formatNaira(up.price)}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Customer / Hotel Guest Folio Binding */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-300">
                <User className="h-3.5 w-3.5 text-teal-400" />
                Customer &amp; Loyalty Profile
              </div>
              {guestId && (
                <button
                  type="button"
                  onClick={() => {
                    setGuestId(null);
                    setGuestLoyalty(null);
                    setUseLoyaltyPoints(false);
                    setRequestedRedeemPoints('');
                  }}
                  className="text-[10px] text-slate-400 hover:text-rose-300"
                >
                  Unlink Profile
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={guestQuery}
                onChange={(e) => setGuestQuery(e.target.value)}
                placeholder="Search registered guest by name, phone or email for points…"
                className="w-full rounded-lg border border-slate-800 bg-slate-900 py-1.5 pl-8 pr-2.5 text-[11px] text-slate-100 placeholder:text-slate-500"
              />
              {guestOptions.length > 0 && (
                <div className="mt-1 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-1">
                  {guestOptions.map((g) => {
                    const acc = g.spaLoyaltyAccounts?.[0];
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setGuestId(g.id);
                          setCustomerName(`${g.firstName} ${g.lastName}`.trim());
                          setCustomerPhone(g.phone ?? '');
                          setGuestQuery('');
                          setGuestOptions([]);
                        }}
                        className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] hover:bg-slate-800"
                      >
                        <span className="font-medium text-white">
                          {g.firstName} {g.lastName}
                          {g.phone ? <span className="ml-1.5 text-slate-400">{g.phone}</span> : null}
                        </span>
                        <span className="text-amber-300 font-semibold">
                          {acc ? `${acc.pointsBalance.toLocaleString()} pts (${acc.tierName})` : 'New Wallet'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {guestLoyalty && loyaltyProgram?.isEnabled && (
              <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-amber-200 font-medium">
                  <Gift className="h-3.5 w-3.5 text-amber-400" />
                  {loyaltyProgram.programName} ({guestLoyalty.tierName})
                </span>
                <span className="font-bold text-amber-300">
                  {guestLoyalty.pointsBalance.toLocaleString()} pts (
                  {formatNaira(guestLoyalty.pointsBalance * Number(loyaltyProgram.nairaPerPoint || 0))})
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer Name"
                className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-100"
              />
              <input
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Phone (optional)"
                className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-100"
              />
            </div>

            {operatingMode === 'HOTEL_INTEGRATED' && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] text-indigo-300">
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3 w-3" /> Hotel Room Charge Lookup
                  </span>
                  {folioId && <span className="font-bold text-emerald-300">Linked: Room {roomNumber}</span>}
                </div>
                <input
                  type="text"
                  value={hotelQuery}
                  onChange={(e) => setHotelQuery(e.target.value)}
                  placeholder="Find checked-in guest by room # or name…"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                />
                {hotelQuery.trim().length > 0 && inHouseGuests.length > 0 && (
                  <div className="max-h-24 space-y-1 overflow-y-auto">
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
                        className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-left hover:border-indigo-500/40"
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
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
                Select treatments or retail products on the left to build a bill.
              </div>
            ) : (
              cart.map((item) => {
                const svc =
                  item.kind === 'SERVICE' && item.spaServiceId
                    ? services.find((s) => s.id === item.spaServiceId)
                    : undefined;
                const variants = svc?.variants ?? [];
                const linkedAddons = (svc?.addonLinks ?? [])
                  .map((link) => link.addon)
                  .filter((addon): addon is NonNullable<typeof addon> => Boolean(addon));
                const defaultVariantId = variants.find((v) => v.isDefault)?.id ?? variants[0]?.id ?? '';
                return (
                <div key={item.key} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="truncate font-semibold text-white">{item.name}</div>
                    {svc && (variants.length > 0 || linkedAddons.length > 0) && (
                      <div className="mt-1.5 space-y-1.5">
                        {variants.length > 0 && (
                          <select
                            value={item.variantId ?? defaultVariantId}
                            onChange={(e) =>
                              updateServiceCartLine(item.key, svc, { variantId: e.target.value || null })
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px] text-slate-100"
                          >
                            {variants.map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {variant.name} ({formatNaira(Number(variant.price))})
                              </option>
                            ))}
                          </select>
                        )}
                        {linkedAddons.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {linkedAddons.map((addon) => {
                              const checked = (item.addonIds ?? []).includes(addon.id);
                              return (
                                <label
                                  key={addon.id}
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] ${checked ? 'border-teal-500/60 bg-teal-500/15 text-teal-200' : 'border-slate-700 bg-slate-900 text-slate-400'}`}
                                >
                                  <input
                                    type="checkbox"
                                    className="h-2.5 w-2.5"
                                    checked={checked}
                                    onChange={(e) => {
                                      const current = item.addonIds ?? [];
                                      const nextIds = e.target.checked
                                        ? [...current, addon.id]
                                        : current.filter((id) => id !== addon.id);
                                      updateServiceCartLine(item.key, svc, { addonIds: nextIds });
                                    }}
                                  />
                                  {addon.name} (+{formatNaira(Number(addon.price))})
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-400">
                      <span className={item.kind === 'RETAIL' ? 'text-indigo-300' : 'text-teal-300'}>{item.kind}</span> •{' '}
                      {formatNaira(item.unitPrice)} each
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((r) => (r.key === item.key ? { ...r, quantity: r.quantity - 1 } : r))
                            .filter((r) => r.quantity > 0),
                        )
                      }
                      className="rounded-lg border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center font-bold text-white">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.map((r) => (r.key === item.key ? { ...r, quantity: r.quantity + 1 } : r)))
                      }
                      className="rounded-lg border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCart((prev) => prev.filter((r) => r.key !== item.key))}
                      className="ml-1 text-rose-400 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                );
              })
            )}
          </div>

          {/* Totals Breakdown */}
          <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Service Subtotal (GL 4150)</span>
              <span>{formatNaira(summary.serviceSubtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Retail Subtotal (GL 4160)</span>
              <span>{formatNaira(summary.retailSubtotal)}</span>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={voucherInput}
                  onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                  placeholder="Promo code (e.g. RELAX15)"
                  disabled={Boolean(appliedVoucher)}
                  className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] uppercase text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
                />
                {appliedVoucher ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedVoucher(null);
                      setVoucherInput('');
                      setDiscountAmount(0);
                    }}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                  >
                    Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleApplyVoucher()}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    Apply
                  </button>
                )}
              </div>
              {appliedVoucher && (
                <div className="flex items-center justify-between text-[11px] text-amber-300">
                  <span>
                    Voucher <strong>{appliedVoucher.code}</strong> ({appliedVoucher.name})
                  </span>
                  <span>-{formatNaira(appliedVoucher.discountAmount)}</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Discount / Promo</span>
              <input
                type="number"
                min="0"
                value={discountAmount}
                disabled={Boolean(appliedVoucher)}
                onChange={(e) => setDiscountAmount(Math.max(0, Number(e.target.value)))}
                className="w-24 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-right text-slate-100 disabled:opacity-60"
              />
            </div>

            {loyaltyProgram?.isEnabled && guestLoyalty && guestLoyalty.pointsBalance > 0 && cart.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-amber-200">
                    <input
                      type="checkbox"
                      checked={useLoyaltyPoints}
                      onChange={(e) => {
                        setUseLoyaltyPoints(e.target.checked);
                        if (!e.target.checked) setRequestedRedeemPoints('');
                      }}
                      className="h-3.5 w-3.5 accent-amber-400"
                    />
                    Apply Loyalty Points
                  </label>
                  <span className="text-[11px] text-amber-300">
                    {guestLoyalty.pointsBalance.toLocaleString()} pts avail.
                  </span>
                </div>
                {useLoyaltyPoints && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={guestLoyalty.pointsBalance}
                        value={requestedRedeemPoints}
                        onChange={(e) => setRequestedRedeemPoints(e.target.value)}
                        placeholder={`Max needed (${loyaltyPreview?.maxRedeemablePoints ?? guestLoyalty.pointsBalance} pts)`}
                        className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-amber-100 placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => setRequestedRedeemPoints('')}
                        className="rounded-lg border border-amber-500/35 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20"
                      >
                        Max
                      </button>
                    </div>
                    {loyaltyPreview && loyaltyPreview.pointsUsed > 0 && (
                      <div className="flex items-center justify-between text-[11px] text-emerald-300">
                        <span>
                          Using <strong>{loyaltyPreview.pointsUsed.toLocaleString()} pts</strong> (
                          {(guestLoyalty.pointsBalance - loyaltyPreview.pointsUsed).toLocaleString()} pts kept)
                        </span>
                        <span>-{formatNaira(loyaltyPreview.discountAmount)}</span>
                      </div>
                    )}
                    {loyaltyPreview?.reason && (
                      <div className="text-[11px] text-amber-300/90">{loyaltyPreview.reason}</div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-between border-t border-slate-800 pt-2 text-base font-bold text-white">
              <span>Net Payable</span>
              <span className="text-teal-300">{formatNaira(summary.netTotal)}</span>
            </div>
          </div>

          {/* Split Payments Builder */}
          {summary.netTotal <= 0 && loyaltyPreview && loyaltyPreview.pointsUsed > 0 ? (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              100% covered by <strong>{loyaltyPreview.pointsUsed.toLocaleString()}</strong> loyalty points — ₦0 cash/card required.
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">Payment Tender / Split Allocation</span>
                <button
                  type="button"
                  onClick={() => setPayments((p) => [...p, { method: 'POS', amount: balanceDue }])}
                  className="text-[11px] font-semibold text-teal-300 hover:text-teal-200"
                >
                  + Split Payment
                </button>
              </div>
              {payments.map((leg, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={leg.method}
                    onChange={(e) =>
                      setPayments((p) => p.map((row, i) => (i === idx ? { ...row, method: e.target.value as any } : row)))
                    }
                    className="rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-slate-100"
                  >
                    <option value="CASH">Cash</option>
                    <option value="POS">Card / POS</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="MOBILE_PAYMENT">Mobile Pay</option>
                    {operatingMode === 'HOTEL_INTEGRATED' && <option value="ROOM_CHARGE">Hotel Room Charge</option>}
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={leg.amount}
                    onChange={(e) =>
                      setPayments((p) =>
                        p.map((row, i) => (i === idx ? { ...row, amount: Number(e.target.value) } : row)),
                      )
                    }
                    className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-right font-semibold text-white"
                  />
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPayments((p) => p.filter((_, i) => i !== idx))}
                      className="rounded-lg border border-slate-800 p-2 text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={checkingOut || cart.length === 0}
            onClick={() => void handleCheckout()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-500 py-3 text-sm font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {checkingOut
              ? 'Processing Settlement…'
              : summary.netTotal <= 0 && loyaltyPreview && loyaltyPreview.pointsUsed > 0
                ? `Complete 100% Points Checkout (${loyaltyPreview.pointsUsed.toLocaleString()} pts)`
                : `Complete Sale (${formatNaira(summary.netTotal)})`}
          </button>
        </div>
      </div>

      {/* Receipt Modal */}
      {receiptOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-950 p-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="font-bold text-white">Receipt #{receiptOrder.orderNumber}</div>
              <button
                type="button"
                onClick={() => {
                  setReceiptOrder(null);
                  setReceiptLoyalty(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2">
              <div className="text-slate-400">Customer: {receiptOrder.displayName || 'Walk-In Guest'}</div>
              <div className="divide-y divide-slate-800 border-y border-slate-800 py-2">
                {(receiptOrder.items ?? []).map((it, i) => (
                  <div key={i} className="flex justify-between py-1 text-slate-200">
                    <span>
                      {Number(it.quantity)}× {it.productName}
                    </span>
                    <span>{formatNaira(it.total)}</span>
                  </div>
                ))}
              </div>
              <div className="flex justify-between font-bold text-white text-sm pt-1">
                <span>Total Paid</span>
                <span className="text-teal-300">{formatNaira(receiptOrder.total)}</span>
              </div>
              {(receiptOrder.payments ?? []).map((p, i) => (
                <div key={i} className="flex justify-between text-[11px] text-slate-400">
                  <span>{p.method}</span>
                  <span>{formatNaira(p.amount)}</span>
                </div>
              ))}
              {receiptLoyalty && (receiptLoyalty.redeemedPoints > 0 || receiptLoyalty.pointsEarned > 0) && (
                <div className="mt-2 space-y-1 rounded-xl border border-amber-500/25 bg-amber-500/10 p-2.5 text-[11px]">
                  {receiptLoyalty.redeemedPoints > 0 && (
                    <div className="flex justify-between text-amber-200">
                      <span>Points Redeemed</span>
                      <span>
                        -{receiptLoyalty.redeemedPoints.toLocaleString()} pts (-{formatNaira(receiptLoyalty.discountAmount)})
                      </span>
                    </div>
                  )}
                  {receiptLoyalty.pointsEarned > 0 && (
                    <div className="flex justify-between text-emerald-300">
                      <span>Points Earned ({receiptLoyalty.tierName || 'BRONZE'})</span>
                      <span>+{receiptLoyalty.pointsEarned.toLocaleString()} pts</span>
                    </div>
                  )}
                  {receiptLoyalty.pointsBalance != null && (
                    <div className="flex justify-between font-bold text-white">
                      <span>Wallet Balance</span>
                      <span>{Number(receiptLoyalty.pointsBalance).toLocaleString()} pts</span>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (isDesktopMode && HardwareBridge.isAvailable()) {
                    try {
                      await HardwareBridge.printReceipt(
                        toReceiptPrintData({
                          ...receiptOrder,
                          outletName: 'LodgeCore Spa POS',
                        }),
                      );
                      const paidCash = (receiptOrder.payments ?? []).some((p) => p.method === 'CASH');
                      if (paidCash) {
                        await HardwareBridge.openCashDrawer().catch(() => {});
                      }
                      toast.success('Sent receipt to thermal printer');
                      return;
                    } catch {
                      // Fall back to standard browser print dialog if printer bridge fails
                    }
                  }
                  window.print();
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 py-2 font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" /> Print
              </button>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="flex-1 rounded-xl bg-teal-500 py-2 font-bold text-slate-950"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Promo Voucher Management Modal */}
      {voucherModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-950 p-5 text-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Tag className="h-4 w-4 text-amber-300" />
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
              className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 sm:grid-cols-3"
            >
              <input
                type="text"
                required
                placeholder="Code (e.g. RELAX15)"
                value={voucherForm.code}
                onChange={(e) => setVoucherForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono uppercase text-slate-100"
              />
              <input
                type="text"
                required
                placeholder="Campaign Name"
                value={voucherForm.name}
                onChange={(e) => setVoucherForm((f) => ({ ...f, name: e.target.value }))}
                className="sm:col-span-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <select
                value={voucherForm.discountType}
                onChange={(e) =>
                  setVoucherForm((f) => ({ ...f, discountType: e.target.value as 'PERCENTAGE' | 'FIXED_AMOUNT' }))
                }
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED_AMOUNT">Fixed Naira (₦)</option>
              </select>
              <input
                type="number"
                min={1}
                required
                placeholder="Value"
                value={voucherForm.value}
                onChange={(e) => setVoucherForm((f) => ({ ...f, value: Number(e.target.value) }))}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <input
                type="number"
                min={0}
                placeholder="Min Spend (optional)"
                value={voucherForm.minSpend}
                onChange={(e) => setVoucherForm((f) => ({ ...f, minSpend: e.target.value }))}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <input
                type="number"
                min={1}
                placeholder="Max Uses (optional)"
                value={voucherForm.maxUses}
                onChange={(e) => setVoucherForm((f) => ({ ...f, maxUses: e.target.value }))}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <input
                type="date"
                value={voucherForm.expiresAt}
                onChange={(e) => setVoucherForm((f) => ({ ...f, expiresAt: e.target.value }))}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <button
                type="submit"
                disabled={voucherSaving}
                className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
              >
                {voucherSaving ? 'Saving…' : '+ Create Promo'}
              </button>
            </form>

            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {vouchers.length === 0 ? (
                <p className="py-4 text-center text-slate-500">No promo vouchers created yet.</p>
              ) : (
                vouchers.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-amber-300">{v.code}</span>
                        <span className="font-medium text-white">{v.name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] ${
                            v.isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {v.isActive ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {v.discountType === 'PERCENTAGE' ? `${Number(v.value)}% off` : `${formatNaira(v.value)} off`}
                        {v.minSpend ? ` • Min ${formatNaira(v.minSpend)}` : ''}
                        {v.maxUses ? ` • Used ${v.usedCount ?? 0}/${v.maxUses}` : ` • Used ${v.usedCount ?? 0}`}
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
                          className="rounded-lg border border-teal-500/40 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/25"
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
                          toast.success(`Voucher ${v.code} ${!v.isActive ? 'activated' : 'paused'}`);
                          await loadWorkspace(true);
                        }}
                        className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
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
