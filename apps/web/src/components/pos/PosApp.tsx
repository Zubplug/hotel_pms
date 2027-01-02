'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Image from 'next/image';
import {
  ShoppingCart, Search, Trash2, Plus, Minus, User, Utensils,
  Loader2, CreditCard, Banknote, LayoutGrid,
  ChefHat, Scissors, X, Building2, Send, Flame, Lock, Printer,
  Calculator, Sparkles, Star, Package2, PanelRightClose, PanelRightOpen, AlertTriangle, Ban, Bell, Monitor, MonitorX
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { HardwareBridge, toReceiptPrintData } from '@/lib/desktop/HardwareBridge';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { formatCurrency, generateUUID } from '@/lib/utils';
import { formatRoomNumber } from '@/lib/format-room';
import { TerminalAuthScreen } from '@/components/pos/TerminalAuthScreen';
import { MyShiftBankModal } from '@/components/pos/MyShiftBankModal';
import { FrontDeskDropdown } from '@/components/frontdesk/FrontDeskDropdown';
import { EmergencyCashBankModal } from '@/components/pos/EmergencyCashBankModal';
import { AutoLockScreen } from '@/components/pos/AutoLockScreen';
import { CategoryTileGrid } from '@/components/pos/CategoryTileGrid';
import { ProductCardStepper } from '@/components/pos/ProductCardStepper';
// PosStaffStrip removed from header — orders accessible via sidebar
import { ChargeModal } from '@/components/pos/ChargeModal';

import { ActionSuccessModal } from '@/components/pos/ActionSuccessModal';
import { WaiterTicketsModal } from '@/components/pos/WaiterTicketsModal';
import { MySalesModal } from '@/components/pos/MySalesModal';
import { MyOrdersModal } from '@/components/pos/MyOrdersModal';
import { ActiveOrdersModal } from '@/components/pos/ActiveOrdersModal';
import { OnlineOrdersPanel } from '@/components/pos/OnlineOrdersPanel';
import { OnlineOrderAlertModal } from '@/components/pos/OnlineOrderAlertModal';
import { TableMap } from '@/components/pos/TableMap';
import { ModifierSelectionModal } from '@/components/pos/ModifierSelectionModal';
import { CheckSplitModal } from '@/components/pos/CheckSplitModal';
import { KotPanel } from '@/components/pos/KotPanel';
import { PosSidebar } from '@/components/pos/PosSidebar';
import { PrinterSettingsView } from '@/components/pos/PrinterSettingsView';
import { SyncCenterPanel } from '@/components/sync/SyncCenterPanel';
import FiredItemActionsModal from '@/components/pos/FiredItemActionsModal';
import { ManagerOverrideModal } from '@/components/pos/ManagerOverrideModal';
import { RoomServiceAlertModal } from '@/components/pos/RoomServiceAlertModal';
import { PosCalculatorModal } from '@/components/pos/PosCalculatorModal';
import { PosTableTransferModal } from '@/components/pos/PosTableTransferModal';
import { PosOrderMergeModal } from '@/components/pos/PosOrderMergeModal';
import { CashierControlCenter } from '@/components/pos/CashierControlCenter';

const POS_RETURN_PRESERVE_OPERATOR_KEY = 'lodgecore_pos_return_preserve_operator';
import { playRoomServiceChime, stopAllChimes, unlockAudio } from '@/lib/pos/soundEffects';

import { usePosOnlineStatus } from '@/lib/pos/usePosOnlineStatus';
import { useLicenseGuard } from '@/lib/pos/useLicenseGuard';
import { usePropertySuspensionGuard } from '@/lib/auth/usePropertySuspensionGuard';
import { WorkspaceAccessBlockedScreen } from '@/components/shared/WorkspaceAccessBlockedScreen';
import { OfflineSyncQueue } from '@/lib/pos/OfflineSyncQueue';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { readAcknowledgements, rememberAcknowledgement } from '@/lib/notifications/acknowledgement-store';
import { invokeDesktop } from '@/lib/desktop/IpcBridge';

type OrderItemModifier = { id: string; name: string; price: number };

type OrderItem = {
  id: string;
  productId: string;
  name: string;
  price: number;
  staffPricePercent?: number;
  quantity: number;    // total quantity (firedQty + pendingQty)
  firedQty: number;   // how many have been sent to kitchen
  pendingQty: number; // how many are still unsent
  taxRate: number;
  course?: number;
  kitchenStatus?: string;
  checkId?: string | null;
  station?: string; // KITCHEN | BAR | DIRECT | NONE
  fired?: boolean;  // true when firedQty === quantity (fully sent)
  modifiers?: OrderItemModifier[];
};

const POS_NOTIFICATION_TYPES = new Set([
  'SHIFT_APPROVED',
  'SHIFT_RETURNED',
  'SHIFT_APPROVED_WITH_VARIANCE',
  'POS_SYNC_RECOVERY_REQUIRED',
]);

const VOID_ORDER_REASONS = [
  'Customer changed mind',
  'Incorrect order entry',
  'Duplicate order',
  'Item unavailable',
  'Service recovery',
];

function projectReceiptForCheck(receipt: any, checkId: string | undefined, checks: any[]) {
  if (!checkId) return receipt;
  const check = checks.find((candidate: any) => (candidate.id ?? candidate.Id) === checkId);
  if (!check) return receipt;
  const items = (receipt.items || []).filter((item: any) => (item.checkId ?? item.CheckId) === checkId);
  const subtotal = items.reduce((sum: number, item: any) => sum + Number(item.unitPrice ?? item.price ?? 0) * Number(item.quantity ?? 0), 0);
  const taxAmount = items.reduce((sum: number, item: any) => sum + Number(item.taxAmount ?? item.tax ?? 0), 0);
  const total = items.reduce((sum: number, item: any) => sum + Number(item.total ?? 0), 0);
  return {
    ...receipt,
    orderNumber: `${receipt.orderNumber || receipt.orderId}-${check.checkNumber || 'CHECK'}`,
    items,
    subtotal,
    taxAmount,
    serviceCharge: 0,
    tipAmount: 0,
    total,
  };
}

function isPosNotification(notification: any): boolean {
  const notificationType = String(notification?.notificationType || '').toUpperCase();
  if (!POS_NOTIFICATION_TYPES.has(notificationType)) return false;
  let metadata = notification?.metadata;
  if (!metadata && notification?.metadataJson) {
    try { metadata = JSON.parse(notification.metadataJson); } catch { metadata = {}; }
  }
  return String(metadata?.shiftType || '').toUpperCase() === 'POS';
}

function getNotificationMetadata(notification: any): any {
  if (notification?.metadata) return notification.metadata;
  if (notification?.metadataJson) {
    try { return JSON.parse(notification.metadataJson); } catch { return {}; }
  }
  return {};
}

function isAutomaticPosRecovery(notification: any): boolean {
  if (String(notification?.notificationType || '').toUpperCase() !== 'POS_SYNC_RECOVERY_REQUIRED') return false;
  return String(getNotificationMetadata(notification)?.recoveryState || 'AUTOMATIC_RETRY').toUpperCase() !== 'ACTION_REQUIRED';
}

function escapePrintHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character] || character));
}

function formatBusinessDate(value: unknown): string {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

type ViewMode = 'menu' | 'tables';

export default function PosApp() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();
  const [terminalPropertyId, setTerminalPropertyId] = useState('');
  const sessionPropertyId = (session?.user as any)?.propertyId || '';
  const propertyId = isDesktopMode ? (terminalPropertyId || sessionPropertyId) : sessionPropertyId;
  const router = useRouter();

  // ── Core state ────────────────────────────────────────────────────
  const [viewMode, setViewMode] = useState<ViewMode>('menu');
  const [cartOpen, setCartOpen] = useState(true);
  const [activeCategory, setActiveCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // ── Table / session context ───────────────────────────────────────
  const [activeTableId, setActiveTableId] = useState<string | null>(null);
  const [activeTableName, setActiveTableName] = useState<string | null>(null);
  const [tableRefreshTrigger, setTableRefreshTrigger] = useState<number>(0);
  const [guestCount, setGuestCount] = useState(2);
  const [sessionContext, setSessionContext] = useState<any | null>(null);
  const [terminalStatus, setTerminalStatus] = useState<any | null>(null);
  // A desktop terminal is provisioned for exactly one outlet. Keep that
  // identity independent from the operator session so the catalog and staff
  // list cannot change when a waiter signs in.
  const terminalOutletId = isDesktopMode ? String(terminalStatus?.outletId || '').trim() : '';
  const [posSessionId, setPosSessionId] = useState<string>('');
  const [bankingModel, setBankingModel] = useState<string>('CENTRAL_CASHIER');
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
  const [activeCheckId, setActiveCheckId] = useState<string | null>(null);
  const [orderChecks, setOrderChecks] = useState<any[]>([]);
  const [orderItemsForSplit, setOrderItemsForSplit] = useState<any[]>([]);

  // ── Operator ──────────────────────────────────────────────────────
  const [activeOperator, setActiveOperator] = useState<any | null>(null);
  const [operatorToken, setOperatorToken] = useState<string | null>(null);
  const operatorSwitchOverride = useRef(false);
  const [showSwitchPad, setShowSwitchPad] = useState(false);
  const [showPostActionLockPrompt, setShowPostActionLockPrompt] = useState(false);
  const [showMySales, setShowMySales] = useState(false);
  const [itemToModify, setItemToModify] = useState<any | null>(null);
  const [showShiftBank, setShowShiftBank] = useState(false);
  const [showEmergencyModal, setShowEmergencyModal] = useState(false);
  const [showMyOrders, setShowMyOrders] = useState(false);
  const [showActiveOrders, setShowActiveOrders] = useState(false);
  const [showOnlineOrders, setShowOnlineOrders] = useState(false);
  const [showChargeModal, setShowChargeModal] = useState(false);
  const [showVoidOrderModal, setShowVoidOrderModal] = useState(false);
  const [isVoidingOrder, setIsVoidingOrder] = useState(false);
  const [voidOrderReason, setVoidOrderReason] = useState('');

  const [isPrintingCustomerReceipt, setIsPrintingCustomerReceipt] = useState(false);
  const [isPrintingBreakfastEntitlements, setIsPrintingBreakfastEntitlements] = useState(false);
  const [activeOrderType, setActiveOrderType] = useState<string>('TABLE');
  const [activeDisplayName, setActiveDisplayName] = useState<string>('');
  const [customerDisplayEnabled, setCustomerDisplayEnabled] = useState(false);
  const [customerDisplaySupported, setCustomerDisplaySupported] = useState(false);
  const [customerDisplayReason, setCustomerDisplayReason] = useState('');
  const [customerDisplayPayment, setCustomerDisplayPayment] = useState<{ amount: number; change: number; method: string } | null>(null);

  // Authentication identifies the operator; an open POS shift authorizes
  // financial and production actions. Never let the workspace appear usable
  // while the terminal is authenticated but shiftless.
  const hasOpenPosShift = Boolean(posSessionId && operatorToken);
  const operatorRole = String(
    activeOperator?.role || activeOperator?.position || activeOperator?.posRole || '',
  ).toUpperCase().replace(/[^A-Z]/g, '');
  // Role routing is local-first. Explicit capabilities allow an authorised
  // manager or POS cashier to use the cashier workspace without granting it
  // to every manager account automatically.
  const isCashierWorkspace = [
    'CASHIER',
    'POSCASHIER',
    'GENERALCASHIER',
    'CENTRALCASHIER',
  ].includes(operatorRole)
    || activeOperator?.canOpenPosBank === true
    || activeOperator?.canReconcilePos === true;
  const requireOpenPosShift = useCallback(() => {
    if (hasOpenPosShift) return true;
    toast.error('Open an approved POS shift before creating orders or taking payments.');
    setShowSwitchPad(true);
    return false;
  }, [hasOpenPosShift]);

  const [showKitchenModal, setShowKitchenModal] = useState(false);
  const [showPrinterSettings, setShowPrinterSettings] = useState(false);
  const [showSyncCenter, setShowSyncCenter] = useState(false);
  const [showTableTransfer, setShowTableTransfer] = useState(false);
  const [showOrderMerge, setShowOrderMerge] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);

  // Pool Operations is available only to terminals attached to a pool-type
  // outlet. The outlet's saved type is authoritative; the POS terminal type
  // must not make the pool link appear on restaurant, bar, or club outlets.
  const outletType = String(sessionContext?.outlet?.type || terminalStatus?.outletType || '').trim().toUpperCase();
  const terminalType = String(terminalStatus?.terminalType || '').trim().toUpperCase();
  const isPoolOutlet =
    ['POOL', 'RECREATION', 'SWIMMING_POOL', 'SWIMMING_POOL_OUTLET'].includes(outletType) ||
    terminalType === 'POOL_POS';
  const isRestaurantTerminal = isDesktopMode
    && ['RESTAURANT_POS', 'BAR_POS'].includes(terminalType)
    && !isPoolOutlet
    && terminalStatus?.onlineOrdersEnabled === true;

  const lockOperator = useCallback(() => {
    operatorSwitchOverride.current = true;
    setActiveOperator(null);
    setOperatorToken(null);
    // Reset transient workstation state before another staff member signs in.
    // This prevents the next operator from inheriting the previous operator's
    // open modal, cart, selected order, or customer-display state.
    setCart([]);
    setCurrentOrderId(null);
    setActiveCheckId(null);
    setOrderChecks([]);
    setActiveTableId(null);
    setActiveTableName(null);
    setActiveOrderType('TABLE');
    setActiveDisplayName('');
    setViewMode('menu');
    setModifierTarget(null);
    setItemToModify(null);
    setShowMySales(false);
    setShowShiftBank(false);
    setShowEmergencyModal(false);
    setShowMyOrders(false);
    setShowActiveOrders(false);
    setShowOnlineOrders(false);
    setOnlineOrderAlert(null);
    stopOnlineOrderChime();
    setShowChargeModal(false);
    setShowVoidOrderModal(false);
    setShowKitchenModal(false);
    setShowPrinterSettings(false);
    setShowSyncCenter(false);
    setShowTableTransfer(false);
    setShowOrderMerge(false);
    setShowCalculator(false);
    setShowRoomServiceAlert(false);
    setShowSplitModal(false);
    setSuccessDialog(null);
    setCustomerDisplayPayment(null);
    setIsVoidingOrder(false);
    localStorage.removeItem('lodgecore_pos_operator_token');
    // Clear the trusted offline operator context as well as the React state.
    // The POS session/till remains open; only the staff identity is locked.
    void provider.auth.lock?.();
    setShowSwitchPad(true);
  }, [provider.auth]);

  // ── Modals ────────────────────────────────────────────────────────
  const [modifierTarget, setModifierTarget] = useState<any | null>(null);
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [successDialog, setSuccessDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    meta?: Array<{ label: string; value: string }>;
    statusText?: string;
  } | null>(null);

  // ── Room Service Notifications ───────────────────────────────────
  const [pendingRoomServiceOrders, setPendingRoomServiceOrders] = useState<any[]>([]);
  const [showRoomServiceAlert, setShowRoomServiceAlert] = useState(false);
  const [pendingRoomServiceCount, setPendingRoomServiceCount] = useState(0);
  const openRoomServiceOnLogin = useRef(false);
  const seenRoomServiceIds = useRef<Set<string>>(new Set());
  const roomServiceChimeTimer = useRef<number | null>(null);
  // A poll can finish after an acknowledgement request and contain the old
  // SUBMITTED row. Keep acknowledgements separate from `seen` so a stale
  // response cannot resurrect the modal or its chime.
  const [acknowledgedRoomServiceIds] = useState<Set<string>>(() => readAcknowledgements('pos-room-service'));
  const [offlineBookingNotification, setOfflineBookingNotification] = useState<any | null>(null);
  const offlineBookingChimeTimer = useRef<number | null>(null);
  const [acknowledgedOfflineBookingNotificationIds] = useState<Set<string>>(() => readAcknowledgements('pos-booking'));
  const [pendingOnlineOrderCount, setPendingOnlineOrderCount] = useState(0);
  const [onlineOrderAlert, setOnlineOrderAlert] = useState<any | null>(null);
  const seenOnlineOrderIds = useRef<Set<string>>(new Set());
  const onlineOrdersPrimed = useRef(false);
  const onlineOrderChimeTimer = useRef<number | null>(null);

  const stopOnlineOrderChime = useCallback(() => {
    if (onlineOrderChimeTimer.current !== null) {
      window.clearInterval(onlineOrderChimeTimer.current);
      onlineOrderChimeTimer.current = null;
    }
    stopAllChimes();
  }, []);

  const startOnlineOrderChime = useCallback(() => {
    stopOnlineOrderChime();
    void playRoomServiceChime();
    onlineOrderChimeTimer.current = window.setInterval(() => void playRoomServiceChime(), 5000);
  }, [stopOnlineOrderChime]);

  const stopRoomServiceChime = useCallback(() => {
    if (roomServiceChimeTimer.current !== null) {
      window.clearInterval(roomServiceChimeTimer.current);
      roomServiceChimeTimer.current = null;
    }
    stopAllChimes();
  }, []);

  const startRoomServiceChime = useCallback(() => {
    stopRoomServiceChime();
    void playRoomServiceChime();
    roomServiceChimeTimer.current = window.setInterval(() => {
      void playRoomServiceChime();
    }, 5000);
  }, [stopRoomServiceChime]);

  const pollRoomServiceOrders = useCallback(async () => {
    try {
      // Before login, only request the non-sensitive count. Order details and
      // guest information are loaded after operator authentication.
      if (!activeOperator) {
        if (propertyId && provider.system?.getPendingRoomServiceOrderSummary) {
          const summary = await provider.system.getPendingRoomServiceOrderSummary(propertyId);
          setPendingRoomServiceCount(Number(summary?.data?.count || 0));
        }
        return;
      }
      let orders: any[] = [];

      if (isDesktopMode) {
        // Desktop POS must remain fully usable without the cloud. The bridge
        // reads the synced room-service orders from SQLite and acknowledgement
        // writes the local KOT/outbox transaction through the same provider.
        const localResult = await provider.pos.getActiveOrders(
          posSessionId || '',
          operatorToken || '',
          'room_service'
        );
        if (localResult.error) return;
        orders = (localResult.data || []).filter(
          (order: any) => order.orderType === 'ROOM_SERVICE' && order.status === 'SUBMITTED'
        );
      } else {
        // Browser POS uses the authenticated cloud endpoint. property scope is
        // taken from the verified operator token on the server.
        if (!operatorToken) return;
        const res = await fetch(
          `/api/v1/room-service/orders?status=SUBMITTED`,
          { headers: { Authorization: `Bearer ${operatorToken}` } }
        );
        if (!res.ok) return;
        const json = await res.json();
        orders = json?.data?.orders || [];
      }

      // Detect genuinely new arrivals (not yet seen)
      orders = orders.filter(o => !acknowledgedRoomServiceIds.has(o.id));
      const newOrders = orders.filter(o => !seenRoomServiceIds.current.has(o.id));
      if (newOrders.length > 0) {
        newOrders.forEach(o => seenRoomServiceIds.current.add(o.id));
        // Keep alerting until the order is acknowledged or rejected.
        void unlockAudio().then(() => startRoomServiceChime()).catch(() => startRoomServiceChime());
        setShowRoomServiceAlert(true);
      }
      setPendingRoomServiceOrders(orders);
      setPendingRoomServiceCount(orders.length);
      if (openRoomServiceOnLogin.current && orders.length > 0) {
        setShowRoomServiceAlert(true);
        openRoomServiceOnLogin.current = false;
      }
    } catch {
      // Polling errors are non-critical — suppress silently
    }
  }, [acknowledgedRoomServiceIds, activeOperator, isDesktopMode, operatorToken, posSessionId, propertyId, provider.pos, provider.system, startRoomServiceChime]);

  useEffect(() => {
    if (pendingRoomServiceOrders.length === 0) stopRoomServiceChime();
  }, [pendingRoomServiceOrders.length, stopRoomServiceChime]);

  useEffect(() => stopRoomServiceChime, [stopRoomServiceChime]);

  useEffect(() => {
    pollRoomServiceOrders();
    const interval = setInterval(pollRoomServiceOrders, 20_000);
    return () => clearInterval(interval);
  }, [pollRoomServiceOrders]);

  const stopOfflineBookingChime = useCallback(() => {
    if (offlineBookingChimeTimer.current !== null) {
      window.clearInterval(offlineBookingChimeTimer.current);
      offlineBookingChimeTimer.current = null;
    }
    stopAllChimes();
  }, []);

  const startOfflineBookingChime = useCallback(() => {
    stopOfflineBookingChime();
    void playRoomServiceChime();
    offlineBookingChimeTimer.current = window.setInterval(() => {
      void playRoomServiceChime();
    }, 5000);
  }, [stopOfflineBookingChime]);

  const pollOfflineBookingNotifications = useCallback(async () => {
    if (!isDesktopMode || !activeOperator || !propertyId || !provider.system?.getOfflineBookingNotifications) return;
    try {
      const result = await provider.system.getOfflineBookingNotifications(propertyId);
      const next = (result?.data || []).find(isPosNotification);
      if (!next || acknowledgedOfflineBookingNotificationIds.has(next.id)) return;
      if (offlineBookingNotification?.id !== next.id) {
        void unlockAudio();
        startOfflineBookingChime();
      }
      setOfflineBookingNotification(next);
    } catch {
      // Offline notification polling must never interrupt POS operations.
    }
  }, [acknowledgedOfflineBookingNotificationIds, activeOperator, isDesktopMode, offlineBookingNotification?.id, propertyId, provider.system, startOfflineBookingChime]);

  useEffect(() => {
    void pollOfflineBookingNotifications();
    const interval = window.setInterval(() => void pollOfflineBookingNotifications(), 10000);
    return () => {
      window.clearInterval(interval);
      stopOfflineBookingChime();
    };
  }, [pollOfflineBookingNotifications, stopOfflineBookingChime]);

  // Commerce orders are already paid and are injected into the local POS by
  // the desktop sync worker. Poll the local queue so an operator gets an
  // alert without requiring cloud connectivity or a page refresh.
  const pollOnlineOrders = useCallback(async () => {
    if (!isRestaurantTerminal || !activeOperator || !operatorToken) return;
    try {
      const result = await provider.pos.getActiveOrders(posSessionId || '', operatorToken, 'online_orders');
      if (result.error) return;
      const orders = (result.data || []).filter((order: any) => !['COMPLETED', 'CLOSED', 'VOIDED', 'CANCELLED'].includes(String(order.status || '').toUpperCase()));
      setPendingOnlineOrderCount(orders.length);
      const incoming = orders.filter((order: any) => !seenOnlineOrderIds.current.has(order.id));
      if (!onlineOrdersPrimed.current) {
        orders.forEach((order: any) => seenOnlineOrderIds.current.add(order.id));
        onlineOrdersPrimed.current = true;
        return;
      }
      if (incoming.length > 0) {
        incoming.forEach((order: any) => seenOnlineOrderIds.current.add(order.id));
        void unlockAudio();
        startOnlineOrderChime();
        const first = incoming[0];
        setOnlineOrderAlert(first);
        toast.info(incoming.length > 1 ? `${incoming.length} new online orders` : `New online order ${first.orderNumber || ''}`, {
          description: 'Payment received. Review the order and start preparation.',
          duration: 10000,
          action: { label: 'Open orders', onClick: () => setShowOnlineOrders(true) },
        });
      }
    } catch {
      // Local polling is best-effort and must never interrupt order entry.
    }
  }, [activeOperator, isRestaurantTerminal, operatorToken, posSessionId, provider.pos, startOnlineOrderChime]);

  useEffect(() => {
    void pollOnlineOrders();
    const interval = window.setInterval(() => void pollOnlineOrders(), 10000);
    return () => window.clearInterval(interval);
  }, [pollOnlineOrders]);

  useEffect(() => stopOnlineOrderChime, [stopOnlineOrderChime]);

  const acknowledgeOfflineBookingNotification = useCallback(async () => {
    if (!offlineBookingNotification) return;
    const notificationId = offlineBookingNotification.id;
    acknowledgedOfflineBookingNotificationIds.add(notificationId);
    rememberAcknowledgement('pos-booking', notificationId);
    window.dispatchEvent(new CustomEvent('lodgecore:offline-notification-acknowledged', { detail: { id: notificationId } }));
    stopOfflineBookingChime();
    setOfflineBookingNotification(null);
    try {
      const result = await provider.system?.acknowledgeOfflineBookingNotification?.(
        propertyId,
        notificationId,
      );
      if (result?.error || result?.success === false) {
        toast.error(result.error || 'Could not acknowledge notification');
        return;
      }
    } catch (error: any) {
      toast.error(error?.message || 'Could not acknowledge notification');
    }
  }, [acknowledgedOfflineBookingNotificationIds, offlineBookingNotification, propertyId, provider.system, stopOfflineBookingChime]);

  const startPosShiftRecovery = useCallback(() => {
    if (!offlineBookingNotification) return;
    const metadata = getNotificationMetadata(offlineBookingNotification);
    if (!metadata.orderId) {
      void acknowledgeOfflineBookingNotification();
      return;
    }
    localStorage.setItem('lodgecore_pos_recovery_order_id', String(metadata.orderId));
    localStorage.setItem('lodgecore_pos_recovery_notification_id', String(offlineBookingNotification.id));
    // Bind the pending recovery hand-off to the operator who owns the failed
    // payment. This prevents a different cashier logging in on the same
    // terminal from inheriting a recovery attempt left in local storage.
    if (metadata.operatorId) {
      localStorage.setItem('lodgecore_pos_recovery_operator_id', String(metadata.operatorId));
    }
    stopOfflineBookingChime();
    // The new shift must be selected through the normal operator PIN/shift
    // flow. No payment is recreated here.
    lockOperator();
  }, [acknowledgeOfflineBookingNotification, lockOperator, offlineBookingNotification, stopOfflineBookingChime]);

  useEffect(() => {
    const handleAcknowledged = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      acknowledgedOfflineBookingNotificationIds.add(id);
      rememberAcknowledgement('pos-booking', id);
      if (offlineBookingNotification?.id === id) {
        stopOfflineBookingChime();
        setOfflineBookingNotification(null);
      }
    };
    window.addEventListener('lodgecore:offline-notification-acknowledged', handleAcknowledged);
    return () => window.removeEventListener('lodgecore:offline-notification-acknowledged', handleAcknowledged);
  }, [acknowledgedOfflineBookingNotificationIds, offlineBookingNotification?.id, stopOfflineBookingChime]);

  // ── Orders ────────────────────────────────────────────────────────
  const [myActiveOrders, setMyActiveOrders] = useState<any[]>([]);

  const refreshActiveOrders = useCallback(async () => {
    if (!posSessionId || !operatorToken) return;
    try {
      const res = await provider.pos.getActiveOrders(posSessionId, operatorToken, 'my_orders');
      if (!res.error && res.data) {
        setMyActiveOrders(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch active orders', err);
    }
  }, [posSessionId, operatorToken, provider.pos]);

  // ── Audit & Resilience hooks ──────────────────────────────────────
  const { isOnline, syncPending } = usePosOnlineStatus({ onBackOnline: refreshActiveOrders });
  const { isExpired, isRevoked, restrictedMode } = useLicenseGuard({ sessionContext, terminalStatus });
  const suspensionGuard = usePropertySuspensionGuard(sessionContext?.propertyId);

  useEffect(() => {
    if (!isDesktopMode) return;
    let cancelled = false;
    const loadTerminalStatus = async () => {
      try {
        const status = await provider.system?.getTerminalStatus?.();
        if (!cancelled) {
          setTerminalStatus(status);
          if ((status as any)?.propertyId) setTerminalPropertyId((status as any).propertyId);
        }
      } catch {
        // The POS operator screen will remain available once terminal context is ready.
      }
    };

    void loadTerminalStatus();
    // Read the local terminal projection periodically so an assignment or
    // removal made in the cloud takes effect without restarting the POS.
    const interval = window.setInterval(() => void loadTerminalStatus(), 30000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [isDesktopMode, provider]);


  useEffect(() => {
    refreshActiveOrders();
    // Poll every 15 seconds
    const interval = setInterval(refreshActiveOrders, 15000);
    return () => clearInterval(interval);
  }, [refreshActiveOrders]);

  useEffect(() => {
    if (tableRefreshTrigger) {
      refreshActiveOrders();
    }
  }, [tableRefreshTrigger, refreshActiveOrders]);

  // ─────────────────────────────────────────────────────────────────
  // Load products / categories + restore session context
  // ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!propertyId || (isDesktopMode && !terminalOutletId)) {
      if (isDesktopMode && terminalStatus?.registrationState === 'UNREGISTERED') {
        setIsLoading(false);
      }
      return;
    }
    const fetchData = async () => {
      try {
        const configuredBankingModel = (session as any)?.user?.bankingModel;
        if (configuredBankingModel) setBankingModel(configuredBankingModel);
        // Desktop catalog scope comes only from the provisioned terminal. Do
        // not fall back to a property-wide query: that makes a newly
        // provisioned Pool Bar appear correct before login and then disappear
        // when the authenticated session reloads the catalog.
        const activeOutletId = isDesktopMode
          ? terminalOutletId
          : (localStorage.getItem('lodgecore_pos_outlet_id') || '').trim() || undefined;
        const [prodRes, catRes] = await Promise.all([
          provider.pos.getProducts(propertyId, activeOutletId),
          provider.pos.getCategories(propertyId, activeOutletId),
        ]);
        if (prodRes.data) {
          setProducts((prodRes.data || []).map((product: any) => ({
            ...product,
            id: product.id ?? product.Id,
            name: product.name ?? product.Name ?? 'Unnamed product',
            categoryId: product.categoryId ?? product.CategoryId ?? '',
            // Desktop returns the cached image as a data URL. Never pass the
            // local Windows cache path to the WebView because <img> cannot
            // render filesystem paths and will show a broken-image state.
            image: product.offlineImage ?? (isDesktopMode ? null : product.image ?? product.Image ?? null),
            price: Number(product.price ?? product.Price ?? 0),
            staffPricePercent: Math.min(100, Math.max(0, Number(product.staffPricePercent ?? product.StaffPricePercent ?? 100))),
            taxRate: Number(product.taxRate ?? product.TaxRate ?? 0),
          })));
        }
        if (catRes.data) {
          setCategories((catRes.data || []).map((category: any) => ({
            ...category,
            id: category.id ?? category.Id,
            name: category.name ?? category.Name ?? 'Uncategorised',
          })));
        }

        // Browser sessions may restore their own context. Desktop POS must
        // always reopen on the operator switch screen; never restore the last
        // waiter or session after the application is closed/restarted.
        const preserveOperatorForNavigation = isDesktopMode
          && localStorage.getItem(POS_RETURN_PRESERVE_OPERATOR_KEY) === '1';
        if (isDesktopMode && !preserveOperatorForNavigation) {
          localStorage.removeItem('lodgecore_pos_session_id');
          localStorage.removeItem('lodgecore_pos_operator_token');
          setPosSessionId('');
          setActiveOperator(null);
          setOperatorToken(null);
          setSessionContext(null);
        }
        const activeSessionId = (!isDesktopMode || preserveOperatorForNavigation)
          ? ((session as any)?.sessionId || localStorage.getItem('lodgecore_pos_session_id'))
          : null;
        if (activeSessionId) setPosSessionId(activeSessionId);

        if (activeSessionId) {
          try {
            const contextRes = await provider.pos.getSessionContext(activeSessionId);
            if (!contextRes.error && contextRes.data) {
              setSessionContext(contextRes.data);
              if (contextRes.data.bankingModel) setBankingModel(contextRes.data.bankingModel);
              const restoredContextSessionId = contextRes.data.id || contextRes.data.sessionId;
              if (restoredContextSessionId && restoredContextSessionId !== activeSessionId) {
                setPosSessionId(restoredContextSessionId);
                localStorage.setItem('lodgecore_pos_session_id', restoredContextSessionId);
              } else if (!restoredContextSessionId) {
                // The saved ID is stale/closed. Do not let it keep the POS in
                // a phantom session state after restart.
                localStorage.removeItem('lodgecore_pos_session_id');
                setPosSessionId('');
              }
            } else {
              // Keep the trusted session ID during offline/transient context
              // failures. The desktop bridge can recover the authoritative
              // session from SQLite after operator authentication. Clearing
              // this value here makes an active waiter shift look like a new
              // shift after the app is closed and reopened offline.
              console.warn('POS session context unavailable; preserving saved session for offline recovery');
            }
          } catch {
            console.error('Failed to load POS cash bank context');
          }
        }

        const savedToken = (!isDesktopMode || preserveOperatorForNavigation)
          ? localStorage.getItem('lodgecore_pos_operator_token')
          : null;
        if (savedToken) {
           try {
             // Fetch operator independently of the cash bank
             const operatorRes = await provider.pos.getCurrentOperator(activeSessionId || '', savedToken);
             if (!operatorRes.error && operatorRes.data?.staff) {
               setActiveOperator(operatorRes.data.staff);
               setOperatorToken(savedToken);
               const restoredSessionId = operatorRes.data?.operatorSession?.id || activeSessionId;
               if (restoredSessionId) {
               setPosSessionId(restoredSessionId);
               localStorage.setItem('lodgecore_pos_session_id', restoredSessionId);
               }
             } else {
               // Token invalid, clear operator
               setActiveOperator(null);
               setOperatorToken(null);
               localStorage.removeItem('lodgecore_pos_operator_token');
               localStorage.removeItem('lodgecore_pos_session_id');
               setPosSessionId('');
               setSessionContext(null);
             }
           } catch {
             console.error('Failed to load operator');
           }
        } else {
           setActiveOperator(null);
        }
        if (preserveOperatorForNavigation) {
          localStorage.removeItem(POS_RETURN_PRESERVE_OPERATOR_KEY);
        }
      } catch (err) {
        console.error('Failed to fetch POS data', err);
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [isDesktopMode, propertyId, provider, session, terminalOutletId, terminalStatus?.registrationState]);

  // Browser POS may restore an authenticated outlet after login. Desktop does
  // not reload here: its provisioned terminal outlet is already authoritative
  // and must remain stable across operator authentication and shift opening.
  const authenticatedOutletId = sessionContext?.outlet?.id || sessionContext?.outletId || '';
  useEffect(() => {
    if (isDesktopMode || !propertyId || !authenticatedOutletId) return;
    let cancelled = false;

    const reloadOutletCatalog = async () => {
      try {
        const [prodRes, catRes] = await Promise.all([
          provider.pos.getProducts(propertyId, authenticatedOutletId),
          provider.pos.getCategories(propertyId, authenticatedOutletId),
        ]);
        if (cancelled) return;

        if (prodRes.data) {
          setProducts((prodRes.data || []).map((product: any) => ({
            ...product,
            id: product.id ?? product.Id,
            name: product.name ?? product.Name ?? 'Unnamed product',
            categoryId: product.categoryId ?? product.CategoryId ?? '',
            image: product.offlineImage ?? (isDesktopMode ? null : product.image ?? product.Image ?? null),
            price: Number(product.price ?? product.Price ?? 0),
            taxRate: Number(product.taxRate ?? product.TaxRate ?? 0),
          })));
        }
        if (catRes.data) {
          setCategories((catRes.data || []).map((category: any) => ({
            ...category,
            id: category.id ?? category.Id,
            name: category.name ?? category.Name ?? 'Uncategorised',
          })));
        }
      } catch (error) {
        console.warn('Failed to reload POS catalog for the authenticated outlet', error);
      }
    };

    reloadOutletCatalog();
    return () => { cancelled = true; };
  }, [isDesktopMode, propertyId, provider, authenticatedOutletId]);

  // Redirect if no operator logged in (not cash drawer)
  useEffect(() => {
    if (sessionStatus === 'authenticated') {
      const savedToken = localStorage.getItem('lodgecore_pos_operator_token');
      if (!savedToken && !isDesktopMode) setActiveOperator(null);
    }
  }, [sessionStatus, isDesktopMode]);

  // Redirect to device registration if not registered
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const deviceId = localStorage.getItem('lodgecore_pos_device_id');
      
      if (!deviceId && !isDesktopMode) {
        // If not registered and running in a standard web browser, force registration
        router.push('/pos/device-registration');
      }
    }
  }, [router, isDesktopMode]);

  // ─────────────────────────────────────────────────────────────────
  // Cart helpers
  // ─────────────────────────────────────────────────────────────────
  const addToCart = useCallback((product: any, modifiers: OrderItemModifier[] = []) => {
    if (product.stockStatus === 'OUT_OF_STOCK' || product.stockStatus === 'UNMAPPED') return;
    const modifierTotal = modifiers.reduce((s, m) => s + Number(m.price || 0), 0);
    const effectivePrice = Number(product.price) + modifierTotal;
    const itemId = `${product.id}_${Date.now()}`;
    const station: string = product.resolvedStation || product.productionStation || 'KITCHEN';
    // Build a modifier key so Burger+Cheese is separate from plain Burger
    const modKey = modifiers.map(m => m.id).sort().join(',');

    setCart((prev) => {
      // Find any existing item for this product+modifier combo (fired or not)
      const existing = prev.find(
        (i) => i.productId === product.id &&
          (modKey === (i.modifiers ?? []).map((m: any) => m.id).sort().join(','))
      );
      if (existing) {
        // Merge — increase total quantity and pending qty
        return prev.map((item) =>
          item.id === existing.id
            ? {
                ...item,
                quantity: item.quantity + 1,
                pendingQty: (item.pendingQty ?? 0) + 1,
                fired: false, // has pending items now
              }
            : item
        );
      }
      // Brand new item
      return [
        ...prev,
        {
          id: itemId,
          productId: product.id,
          name: product.name,
          price: effectivePrice,
          quantity: 1,
          firedQty: 0,
          pendingQty: 1,
          taxRate: Number(product.taxRate || 0),
          kitchenStatus: 'PENDING',
          station,
          fired: false,
          modifiers,
        },
      ];
    });
  }, []);

  const handleProductTap = (product: any) => {
    // Only show modifier dialog if the product actually has modifiers
    if (product.hasModifiers) {
      setModifierTarget(product);
    } else {
      addToCart(product, []);
    }
  };

  const handleProductDecrement = (productId: string) => {
    setCart((prev) => {
      // Only decrement pending (unsent) qty — never reduce already-fired items
      const target = prev.find(
        (i) => i.productId === productId && (i.pendingQty ?? 0) > 0 && (!i.modifiers || i.modifiers.length === 0)
      );
      if (!target) return prev;

      const newPending = (target.pendingQty ?? 1) - 1;
      const newQty = target.quantity - 1;

      if (newQty <= 0) {
        return prev.filter((i) => i.id !== target.id);
      }
      return prev.map((item) =>
        item.id === target.id
          ? {
              ...item,
              quantity: newQty,
              pendingQty: newPending,
              fired: newPending === 0, // fully fired if nothing pending
            }
          : item
      );
    });
  };

  const handleModifierConfirm = (product: any, selectedModifiers: any[]) => {
    addToCart(product, selectedModifiers);
  };

  const updateQuantity = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id !== itemId) return item;
          const minQty = item.firedQty ?? 0; // cannot remove already-fired items
          const newQty = Math.max(minQty, item.quantity + delta);
          const newPending = Math.max(0, newQty - minQty);
          return {
            ...item,
            quantity: newQty,
            pendingQty: newPending,
            fired: newPending === 0,
          };
        })
        .filter((item) => item.quantity > 0)
    );
  };

  const removeItem = (itemId: string) => {
    setCart((prev) => prev.filter((i) => i.id !== itemId));
  };

  // ─────────────────────────────────────────────────────────────────
  // Table selection
  // ─────────────────────────────────────────────────────────────────
  const loadOrderContext = (order: any, isTableFlow = false) => {
    setCurrentOrderId(order.id);
    setActiveOrderType(order.orderType || (isTableFlow ? 'TABLE' : 'WALK_IN'));
    setActiveDisplayName(order.displayName || '');
    if (order.tableId) {
      setActiveTableId(order.tableId);
      setActiveTableName(order.tableNumber || '');
    } else if (!isTableFlow) {
      setActiveTableId(null);
      setActiveTableName(null);
    }
    
    // MERGED checks remain in the audit trail but are not active waiter bills.
    const checks = (order.checks || []).filter((check: any) => String(check.status ?? check.Status ?? '').toUpperCase() !== 'MERGED');
    setOrderChecks(checks);
    setOrderItemsForSplit(Array.isArray(order.items) ? order.items : []);
    
    let itemsToLoad = Array.isArray(order.items) ? order.items : [];
    if (checks.length > 0) {
      const openCheck = checks.find((c: any) => String(c.status ?? c.Status ?? '').toUpperCase() === 'OPEN');
      if (openCheck) {
        setActiveCheckId(openCheck.id ?? openCheck.Id);
        itemsToLoad = Array.isArray(openCheck.items) ? openCheck.items : itemsToLoad;
        if (isTableFlow) toast.info(`Table ${order.tableNumber} — loaded check ${openCheck.checkNumber}`);
      } else {
        setActiveCheckId(checks[0].id ?? checks[0].Id);
      }
    } else {
      setActiveCheckId(null);
      if (isTableFlow) toast.info(`Table ${order.tableNumber} — existing order loaded`);
    }

    setCart(itemsToLoad.map((i: any) => {
      const productId = i.productId ?? i.ProductId;
      const quantity = Number(i.quantity ?? i.Quantity ?? 0);
      const unitPrice = Number(i.unitPrice ?? i.UnitPrice ?? 0);
      const p = products.find(prod => prod.id === productId);
      return {
        id: i.id ?? i.Id,
        productId,
        name: i.productName ?? i.ProductName ?? 'Item',
        price: unitPrice,
        quantity,
        firedQty: quantity,
        pendingQty: 0,
        taxRate: Number(i.taxRate ?? i.TaxRate ?? 0),
        kitchenStatus: i.kitchenStatus ?? i.KitchenStatus,
        station: p ? (p.resolvedStation || p.productionStation || 'KITCHEN') : 'KITCHEN',
        checkId: i.checkId ?? i.CheckId ?? null,
        fired: true,
        modifiers: i.modifiers ?? i.Modifiers ?? [],
      };
    }).filter((item: OrderItem) => item.productId && item.quantity > 0));
  };

  const handleOrderResume = async (order: any) => {
    // If already active, do nothing
    if (order.id === currentOrderId) return;

    const listedStatus = String(order.status ?? order.Status ?? '').toUpperCase();
    const listedPaymentStatus = String(order.paymentStatus ?? order.PaymentStatus ?? '').toUpperCase();
    if (['PAID', 'REFUNDED'].includes(listedPaymentStatus)
      || ['COMPLETED', 'CLOSED', 'VOIDED', 'CANCELLED'].includes(listedStatus)) {
      toast.info('This order is financially closed and cannot be resumed. Open its receipt from Order History.');
      return;
    }

    try {
      // Fetch the full order (includes items, checks, modifiers)
      const res = await provider.pos.getOrder(order.id);
      if (res.error || !res.data) {
        toast.error('Could not load order details');
        return;
      }
      const fullOrder = res.data;
      const fullStatus = String(fullOrder.status ?? fullOrder.Status ?? '').toUpperCase();
      const fullPaymentStatus = String(fullOrder.paymentStatus ?? fullOrder.PaymentStatus ?? '').toUpperCase();
      const payments = fullOrder.payments ?? fullOrder.Payments ?? [];
      const confirmedPayments = payments.filter((payment: any) =>
        ['CONFIRMED', 'PAID', 'COMPLETED', 'SETTLED'].includes(String(payment.status ?? payment.Status ?? '').toUpperCase())
      );
      const paidAmount = confirmedPayments.reduce((sum: number, payment: any) => sum + Number(payment.amount ?? payment.Amount ?? 0), 0);
      const orderTotal = Number(fullOrder.total ?? fullOrder.Total ?? 0);
      const hasPendingPayment = payments.some((payment: any) =>
        Number(payment.amount ?? payment.Amount ?? 0) > 0
        && ['PENDING', 'PENDING_APPROVAL', 'PENDING_NIGHT_AUDIT'].includes(String(payment.status ?? payment.Status ?? '').toUpperCase())
      ) || ['PENDING', 'PENDING_APPROVAL', 'PENDING_NIGHT_AUDIT'].includes(fullPaymentStatus);
      if (['PAID', 'REFUNDED'].includes(fullPaymentStatus)
        || ['COMPLETED', 'CLOSED', 'VOIDED', 'CANCELLED'].includes(fullStatus)
        || hasPendingPayment
        || (orderTotal > 0 && paidAmount >= orderTotal)) {
        toast.info('This order is financially closed and cannot be resumed. Open its receipt from Order History.');
        return;
      }
      setViewMode('menu');
      loadOrderContext(fullOrder, false);
      toast.success(`Resumed ${fullOrder.tableNumber ? `Table ${fullOrder.tableNumber}` : fullOrder.orderNumber}`);
    } catch (err: any) {
      toast.error('Failed to resume order');
    }
  };

  const handleTableSelect = async (table: any) => {
    setViewMode('menu');
    if (table.currentOrderId) {
      try {
        const res = await provider.pos.getOrder(table.currentOrderId);
        if (res.data) {
          const tableOrder = res.data;
          const tableStatus = String(tableOrder.status ?? tableOrder.Status ?? '').toUpperCase();
          const tablePaymentStatus = String(tableOrder.paymentStatus ?? tableOrder.PaymentStatus ?? '').toUpperCase();
          const tablePayments = tableOrder.payments ?? tableOrder.Payments ?? [];
          const tableConfirmedPayments = tablePayments.filter((payment: any) =>
            ['CONFIRMED', 'PAID', 'COMPLETED', 'SETTLED'].includes(String(payment.status ?? payment.Status ?? '').toUpperCase())
          );
          const tablePaidAmount = tableConfirmedPayments.reduce((sum: number, payment: any) => sum + Number(payment.amount ?? payment.Amount ?? 0), 0);
          const tableTotal = Number(tableOrder.total ?? tableOrder.Total ?? 0);
          const tableHasPendingPayment = tablePayments.some((payment: any) =>
            Number(payment.amount ?? payment.Amount ?? 0) > 0
            && ['PENDING', 'PENDING_APPROVAL', 'PENDING_NIGHT_AUDIT'].includes(String(payment.status ?? payment.Status ?? '').toUpperCase())
          ) || ['PENDING', 'PENDING_APPROVAL', 'PENDING_NIGHT_AUDIT'].includes(tablePaymentStatus);
          if (['PAID', 'REFUNDED'].includes(tablePaymentStatus)
            || ['COMPLETED', 'CLOSED', 'VOIDED', 'CANCELLED'].includes(tableStatus)
            || tableHasPendingPayment
            || (tableTotal > 0 && tablePaidAmount >= tableTotal)) {
            toast.info('This table has a financially closed order. Open its receipt from Order History.');
            return;
          }
          loadOrderContext(tableOrder, true);
        } else {
          toast.error("Failed to load order data");
        }
      } catch (err) {
        console.error("Failed to load order", err);
      }
    } else {
      setCurrentOrderId(null);
      setActiveCheckId(null);
      setOrderChecks([]);
      setOrderItemsForSplit([]);
      setCart([]);
      setActiveTableId(table.id);
      setActiveTableName(table.name);
      setActiveOrderType('TABLE');
      setActiveDisplayName('');
      toast.success(`Table ${table.name} selected`);
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // SEND ORDER — creates new order, fires production batches
  // ─────────────────────────────────────────────────────────────────
  const handleSendOrder = async () => {
    if (!operatorToken) { toast.error('No operator authenticated'); return; }
    if (!requireOpenPosShift()) return;
    if (cart.length === 0) { toast.error('Cart is empty'); return; }
    setIsProcessing(true);
    try {
      const sessionId = (session as any)?.sessionId || localStorage.getItem('lodgecore_pos_session_id');
      const orderData = {
        propertyId,
        outletId: sessionContext?.outlet?.id || sessionContext?.outletId,
        sessionId,
        orderType: activeOrderType,
        displayName: activeDisplayName,
        tableId: activeTableId,
        tableNumber: activeTableName,
        guestCount,
        serverStaffId: activeOperator?.id,
        subtotal,
        taxAmount: tax,
        total,
        items: cart.map((item) => ({
          productId: item.productId,
          productName: item.name,
          quantity: item.pendingQty ?? item.quantity, // only fire pending qty
          unitPrice: item.price,
          taxRate: item.taxRate,
          taxAmount: (() => {
            const lineTotal = item.price * (item.pendingQty ?? item.quantity);
            const taxRate = Number(item.taxRate || 0) / 100;
            const serviceRate = Number(sessionContext?.outlet?.serviceChargeRate || 0) / 100;
            return lineTotal - (lineTotal / (1 + taxRate + serviceRate));
          })(),
          total: item.price * (item.pendingQty ?? item.quantity),
          kitchenStatus: item.kitchenStatus,
          modifiers: item.modifiers ?? [],
        })),
        payments: [],
      };
      const res = await provider.pos.createOrder(orderData, operatorToken);
      if (res.error) throw new Error(res.error);
      const orderId = res.data?.id;
      if (orderId) {
        setCurrentOrderId(orderId);
        setOrderItemsForSplit(cart);
      }
      // Mark all items as fully fired — firedQty = total quantity, pendingQty = 0
      setCart((prev) => prev.map((i) => ({ ...i, fired: true, firedQty: i.quantity, pendingQty: 0 })));
      setTableRefreshTrigger(Date.now());
      const batchCount = res.data?.productionBatches?.length ?? 0;
      toast.success(`Order sent! ${batchCount > 0 ? `${batchCount} production ticket(s) created 🔥` : 'Items queued for service ⚡'}`);
      // The order is safely queued by the offline engine. Let the operator
      // decide whether to keep working or hand the terminal to another user.
      setShowPostActionLockPrompt(true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to send order');
    } finally {
      setIsProcessing(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // FIRE MORE ITEMS — adds new items to existing order
  // ─────────────────────────────────────────────────────────────────
  const handleFireMore = async () => {
    if (!operatorToken) { toast.error('No operator authenticated'); return; }
    if (!requireOpenPosShift()) return;
    if (!currentOrderId) { toast.error('No active order on this table'); return; }
    // Only fire items that have a pending (unsent) qty
    const itemsToFire = cart.filter((i) => (i.pendingQty ?? 0) > 0);
    if (itemsToFire.length === 0) { toast.error('No new items to fire'); return; }
    setIsProcessing(true);
    try {
      const res = await provider.pos.fireItems(currentOrderId, itemsToFire.map((item) => ({
        productId: item.productId,
        productName: item.name,
        quantity: item.pendingQty!, // only fire the pending delta
        unitPrice: item.price,
        taxRate: item.taxRate,
        taxAmount: (() => {
          const lineTotal = item.price * item.pendingQty!;
          const taxRate = Number(item.taxRate || 0) / 100;
          const serviceRate = Number(sessionContext?.outlet?.serviceChargeRate || 0) / 100;
          return lineTotal - (lineTotal / (1 + taxRate + serviceRate));
        })(),
        total: item.price * item.pendingQty!,
        modifiers: item.modifiers ?? [],
      })), operatorToken);
      if (res.error) throw new Error(res.error);
      // After firing: firedQty = total quantity, pendingQty = 0 for all items
      setCart((prev) => prev.map((i) => ({ ...i, fired: true, firedQty: i.quantity, pendingQty: 0 })));
      // Force the All Orders modal to re-query even if Fire More completes
      // within the same millisecond as the previous refresh.
      setTableRefreshTrigger((value) => value + 1);
      const batchCount = res.data?.newBatches?.length ?? 0;
      // KotPrintService (backend background service) is the sole print authority.
      // It picks up QUEUED KOTs within 5 s, routes each KOT to the correct
      // station printer (BAR → bar printer, KITCHEN → kitchen printer),
      // prints the waiter slip on the receipt printer, then marks the KOT
      // as PRINTED so it is never sent twice.
      toast.success(`${itemsToFire.length} item(s) fired! ${batchCount > 0 ? `${batchCount} ticket(s) queued 🔥` : ''}`);
      setShowPostActionLockPrompt(true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to fire items');
    } finally {
      setIsProcessing(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // CHARGE — process payment on existing order
  // ─────────────────────────────────────────────────────────────────
  const handleCharge = async (
    method: string,
    reference?: string,
    roomChargeData?: {
      folioId: string;
      reservationId: string;
      guestName: string;
      roomNumber: string;
      complimentary?: {
        beneficiaryType: 'GUEST' | 'STAFF';
        beneficiaryGuestId?: string;
        beneficiaryStaffId?: string;
        acknowledgedByStaffId: string;
        reason: string;
        settlementType?: 'DUTY_MANAGER' | 'STAFF_PAY_LATER';
      };
    }
  ) => {
    if (!operatorToken) { toast.error('No operator authenticated'); return; }
    if (!requireOpenPosShift()) return;
    if (!currentOrderId) { toast.error('No active order to charge'); return; }
    setIsProcessing(true);
    if (isDesktopMode) {
      void invokeDesktop('customerDisplay.update', {
        state: 'PAYMENT_PROCESSING', items: cart.map((item) => ({ name: item.name, quantity: item.quantity, unitPrice: item.price, total: item.price * item.quantity })),
        subtotal, tax, total, currency: 'NGN', paymentMessage: 'Please wait while your payment is confirmed.'
      });
    }
    try {
      const paymentData: Record<string, any> = {
        method,
        amount: total,
        currency: 'NGN',
        checkId: activeCheckId,
        reference,
      };

      // For ROOM_CHARGE or COMPLIMENTARY settlement, include folio/reservation
      if (roomChargeData) {
        if (roomChargeData.folioId) paymentData.folioId = roomChargeData.folioId;
        if (roomChargeData.reservationId) paymentData.reservationId = roomChargeData.reservationId;
        if (roomChargeData.complimentary) paymentData.complimentary = roomChargeData.complimentary;
      }

      const res = await provider.pos.payOrder(currentOrderId, paymentData, operatorToken);
      if (!res.error) {
        const paymentStatus = String(res.data?.payment?.status ?? res.data?.status ?? '').toUpperCase();
        const pendingApproval = paymentStatus === 'PENDING' || paymentStatus === 'PENDING_NIGHT_AUDIT';
        const paidAmount = total;
        if (!pendingApproval) {
          setCustomerDisplayPayment({ amount: paidAmount, change: 0, method });
          window.setTimeout(() => setCustomerDisplayPayment(null), 6000);
        }
        // Auto print receipt if on desktop
        if (!pendingApproval && HardwareBridge.isAvailable()) {
          try {
             const receiptRes = await provider.pos.getReceipt(currentOrderId);
             if (receiptRes && receiptRes.data) {
                await HardwareBridge.printReceipt(toReceiptPrintData({
                  ...projectReceiptForCheck(receiptRes.data, activeCheckId || undefined, orderChecks),
                  payments: [],
                  paymentMethod: method,
                }, false, true));
             } else if (receiptRes && !receiptRes.error) {
                await HardwareBridge.printReceipt(toReceiptPrintData({
                  ...projectReceiptForCheck(receiptRes, activeCheckId || undefined, orderChecks),
                  payments: [],
                  paymentMethod: method,
                }, false, true));
             }
          } catch(e) {
             console.error('Auto receipt print failed', e);
          }
        }
        
        setCart([]);
        setOrderChecks([]);
        setCurrentOrderId(null);
        setActiveCheckId(null);
        setActiveOrderType('TABLE');
        setActiveDisplayName('');
        setShowChargeModal(false);
        setSuccessDialog(
          method === 'ROOM_CHARGE' && roomChargeData
            ? {
                isOpen: true,
                title: 'Room charge posted',
                message: `${roomChargeData.guestName} · Room ${roomChargeData.roomNumber}`,
                meta: [
                  { label: 'Amount', value: formatCurrency(total) },
                  { label: 'Folio', value: 'Updated successfully' },
                ],
                statusText: isOnline ? undefined : 'Saved offline · will sync automatically',
              }
            : pendingApproval
            ? {
                isOpen: true,
                title: 'Pending approval',
                message: 'This staff pay-later complimentary order remains open until an authorized reviewer approves it.',
                meta: [
                  { label: 'Settlement', value: 'Staff receivable · Pending review' },
                  { label: 'Order', value: 'Not completed' },
                ],
                statusText: isOnline ? 'Awaiting Night Audit or management approval' : 'Saved offline · will sync for approval',
              }
            : {
                isOpen: true,
                title: 'Payment Successful!',
                message: `Payment of ${formatCurrency(total)} via ${method} has been processed successfully.`,
              }
        );
        // Payment and receipt processing are complete (or queued locally for
        // offline printing). Let the operator choose what happens next.
        setShowPostActionLockPrompt(true);
        setTableRefreshTrigger(Date.now());
      } else {
        throw new Error(res.error);
      }
    } catch (err: any) {
      toast.error(err.message || 'Payment failed');
    } finally {
      setIsProcessing(false);
    }
  };


  // Print a customer-facing order receipt before payment. This is a preview
  // of the amount due and must not create a payment or change order status.
  const handlePrintCustomerReceipt = async (checkId?: string) => {
    if (!currentOrderId) { toast.error('No active order to print'); return; }
    if (!HardwareBridge.isAvailable()) { toast.error('Receipt printer is not connected'); return; }

    setIsPrintingCustomerReceipt(true);
    try {
      const receiptRes = await provider.pos.getReceipt(currentOrderId);
      if (receiptRes?.error) throw new Error(receiptRes.error);
      const receipt = receiptRes?.data ?? receiptRes;
      const selectedCheck = checkId ? orderChecks.find((check: any) => (check.id ?? check.Id) === checkId) : null;
      const printableReceipt = projectReceiptForCheck(receipt, checkId, orderChecks);
      await HardwareBridge.printReceipt(toReceiptPrintData({
        ...printableReceipt,
        payments: [],
        paymentMethod: 'UNPAID'
      }));
      toast.success(selectedCheck ? `Check ${selectedCheck.checkNumber} sent to printer` : 'Customer receipt sent to printer');
      setShowPostActionLockPrompt(true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to print customer receipt');
    } finally {
      setIsPrintingCustomerReceipt(false);
    }
  };

  const handlePrintBreakfastEntitlements = useCallback(async () => {
    if (isPrintingBreakfastEntitlements) return;
    setIsPrintingBreakfastEntitlements(true);
    try {
      const result = await provider.pos.getBreakfastEntitlements();
      if (result?.error) {
        toast.error(result.error);
        return;
      }

      const data = result?.data;
      if (!data?.available) {
        toast.warning(data?.reason || 'The breakfast list is unavailable until Night Audit is completed.');
        return;
      }
      const rows = Array.isArray(data.rows) ? data.rows : [];
      if (rows.length === 0) {
        toast.info('No eligible complimentary breakfast covers remain for today.');
        return;
      }

      if (isDesktopMode) {
        const operatorName = activeOperator
          ? `${activeOperator.firstName || ''} ${activeOperator.lastName || ''}`.trim() || activeOperator.name || 'Operator'
          : 'Operator';
        const printResult = await provider.pos.printBreakfastEntitlements({
          ...data,
          rows: rows.map((row: any) => ({ ...row, roomNumber: formatRoomNumber(row.roomNumber) })),
          operatorName,
        });
        if (printResult?.error) {
          toast.error(printResult.error);
          return;
        }
        toast.success('Breakfast entitlement list sent to the desktop printer.');
        return;
      }

      const printWindow = window.open('', '_blank', 'width=960,height=720');
      if (!printWindow) {
        toast.error('Please allow pop-ups to print the breakfast list.');
        return;
      }

      const totalCovers = rows.reduce((sum: number, row: any) => sum + Number(row.remainingCovers || 0), 0);
      const operatorName = activeOperator
        ? `${activeOperator.firstName || ''} ${activeOperator.lastName || ''}`.trim() || activeOperator.name || 'Operator'
        : 'Operator';
      const propertyName = data.propertyName || (session?.user as any)?.propertyName || 'Property';
      const printedAt = new Date().toLocaleString();
      const tableRows = rows.map((row: any, index: number) => `
        <tr>
          <td>${index + 1}</td>
          <td class="room">${escapePrintHtml(formatRoomNumber(row.roomNumber) || '—')}</td>
          <td>${escapePrintHtml(row.guestName || 'Guest')}</td>
          <td class="number">${Number(row.maxCoversAllowed || 0)}</td>
          <td class="number">${Number(row.coversRedeemed || 0)}</td>
          <td class="number strong">${Number(row.remainingCovers || 0)}</td>
        </tr>`).join('');

      printWindow.document.write(`<!doctype html><html><head><title>Complimentary Breakfast List</title>
        <style>
          @page { size: A4 portrait; margin: 16mm; }
          * { box-sizing: border-box; }
          body { margin: 0; color: #172033; font: 13px Arial, sans-serif; }
          .header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #172033; padding-bottom: 16px; }
          h1 { margin: 0 0 6px; font-size: 22px; }
          h2 { margin: 0; color: #4f46e5; font-size: 13px; text-transform: uppercase; letter-spacing: .12em; }
          .meta { color: #64748b; line-height: 1.7; text-align: right; }
          .notice { margin: 18px 0; padding: 11px 13px; border: 1px solid #c7d2fe; background: #eef2ff; border-radius: 6px; color: #3730a3; }
          table { width: 100%; border-collapse: collapse; }
          th { background: #f1f5f9; color: #475569; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; text-align: left; }
          th, td { border-bottom: 1px solid #e2e8f0; padding: 10px 8px; }
          .room { font-weight: 700; }
          .number { text-align: center; }
          .strong { color: #3730a3; font-weight: 700; }
          .summary { display: flex; justify-content: flex-end; gap: 32px; margin-top: 16px; font-weight: 700; }
          .footer { margin-top: 34px; color: #64748b; font-size: 10px; border-top: 1px solid #e2e8f0; padding-top: 10px; }
        </style></head><body>
          <div class="header"><div><h1>${escapePrintHtml(propertyName)}</h1><h2>Complimentary Breakfast Entitlement List</h2></div>
            <div class="meta"><b>Business date</b><br>${escapePrintHtml(formatBusinessDate(data.businessDate))}<br><b>Night Audit source</b><br>${escapePrintHtml(formatBusinessDate(data.auditedBusinessDate))}</div></div>
          <div class="notice">Eligibility was carried forward from the completed Night Audit. Only remaining, unredeemed covers are shown.</div>
          <table><thead><tr><th>#</th><th>Room</th><th>Guest</th><th>Covers allowed</th><th>Redeemed</th><th>Remaining</th></tr></thead><tbody>${tableRows}</tbody></table>
          <div class="summary"><span>${rows.length} eligible guest${rows.length === 1 ? '' : 's'}</span><span>${totalCovers} remaining cover${totalCovers === 1 ? '' : 's'}</span></div>
          <div class="footer">Printed by ${escapePrintHtml(operatorName)} on ${escapePrintHtml(printedAt)}. This is an operational entitlement list; redemption must still be recorded at service.</div>
        </body></html>`);
      printWindow.document.close();
      printWindow.focus();
      printWindow.onafterprint = () => printWindow.close();
      window.setTimeout(() => printWindow.print(), 250);
    } catch (error: any) {
      toast.error(error?.message || 'Could not prepare the breakfast list for printing.');
    } finally {
      setIsPrintingBreakfastEntitlements(false);
    }
  }, [activeOperator, isDesktopMode, isPrintingBreakfastEntitlements, provider.pos, session]);

  // ─────────────────────────────────────────────────────────────────
  // Totals
  // ─────────────────────────────────────────────────────────────────
  const subtotal = cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0), 0);
  const embeddedServiceRate = Number(sessionContext?.outlet?.serviceChargeRate || 0) / 100;
  const tax = cart.reduce(
    (sum, item) => {
      const lineTotal = Number(item.price || 0) * Number(item.quantity || 0);
      const rate = Number(item.taxRate || 0) / 100;
      return sum + (lineTotal - (lineTotal / (1 + rate + embeddedServiceRate)));
    },
    0
  );
  const total = subtotal;

  useEffect(() => {
    if (!isDesktopMode) return;
    void invokeDesktop('customerDisplay.status').then((status: any) => {
      setCustomerDisplayEnabled(Boolean(status?.enabled));
      setCustomerDisplaySupported(Boolean(status?.supported));
      setCustomerDisplayReason(status?.reason || '');
    }).catch((error: any) => setCustomerDisplayReason(error?.message || 'Customer display status unavailable'));
  }, [isDesktopMode]);

  useEffect(() => {
    if (!isDesktopMode || !customerDisplayEnabled) return;
    const state = customerDisplayPayment ? 'PAYMENT_CONFIRMED' : cart.length > 0 ? 'ORDER' : 'IDLE';
    void invokeDesktop('customerDisplay.update', {
      state,
      currency: 'NGN',
      items: cart.map((item) => ({ name: item.name, quantity: item.quantity, unitPrice: item.price, total: item.price * item.quantity })),
      subtotal,
      tax,
      total: customerDisplayPayment?.amount ?? total,
      amountPaid: customerDisplayPayment?.amount ?? 0,
      changeDue: customerDisplayPayment?.change ?? 0,
      paymentMethod: customerDisplayPayment?.method,
      paymentMessage: customerDisplayPayment ? 'Thank you for your payment.' : undefined,
    }).catch(() => undefined);
  }, [cart, customerDisplayEnabled, customerDisplayPayment, isDesktopMode, subtotal, tax, total]);

  const toggleCustomerDisplay = async () => {
    if (!customerDisplaySupported) {
      toast.error(customerDisplayReason || 'Customer display is not available');
      return;
    }
    const next = !customerDisplayEnabled;
    try {
      await invokeDesktop('customerDisplay.setEnabled', { enabled: next });
      setCustomerDisplayEnabled(next);
      toast.success(next ? 'Customer display enabled' : 'Customer display disabled');
    } catch (error: any) {
      toast.error(error?.message || 'Could not update customer display');
    }
  };


  const filteredProducts = products.filter(
    (p) =>
      (activeCategory === 'all' || p.categoryId === activeCategory) &&
      p.name.toLowerCase().includes(search.toLowerCase())
  );

  // Product image gradient — deterministic by name
  const getProductGradient = (name: string) => {
    const gradients = [
      'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
      'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
      'linear-gradient(135deg, #10b981 0%, #059669 100%)',
      'linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)',
      'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
      'linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)',
      'linear-gradient(135deg, #f97316 0%, #ea580c 100%)',
      'linear-gradient(135deg, #14b8a6 0%, #0d9488 100%)',
      'linear-gradient(135deg, #ec4899 0%, #db2777 100%)',
      'linear-gradient(135deg, #84cc16 0%, #65a30d 100%)',
    ];
    const code = name.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    return gradients[code % gradients.length];
  };

  const getProductEmoji = (name: string, category?: string) => {
    const n = (name + (category || '')).toLowerCase();
    if (n.includes('burger') || n.includes('beef'))  return '🍔';
    if (n.includes('pizza'))                          return '🍕';
    if (n.includes('pasta') || n.includes('spaghetti')) return '🍝';
    if (n.includes('chicken'))                        return '🍗';
    if (n.includes('fish') || n.includes('salmon') || n.includes('sea')) return '🐟';
    if (n.includes('salad'))                          return '🥗';
    if (n.includes('soup'))                           return '🍜';
    if (n.includes('steak') || n.includes('grill'))  return '🥩';
    if (n.includes('rice'))                           return '🍚';
    if (n.includes('bread') || n.includes('sandwich') || n.includes('toast')) return '🥪';
    if (n.includes('cake') || n.includes('dessert') || n.includes('sweet')) return '🍰';
    if (n.includes('ice cream'))                      return '🍦';
    if (n.includes('coffee') || n.includes('espresso') || n.includes('latte')) return '☕';
    if (n.includes('tea'))                            return '🍵';
    if (n.includes('juice') || n.includes('smoothie')) return '🧃';
    if (n.includes('water'))                          return '💧';
    if (n.includes('beer') || n.includes('lager'))   return '🍺';
    if (n.includes('wine'))                           return '🍷';
    if (n.includes('cocktail') || n.includes('mojito')) return '🍹';
    if (n.includes('egg'))                            return '🍳';
    if (n.includes('wrap') || n.includes('taco'))    return '🌮';
    if (n.includes('shrimp') || n.includes('prawn')) return '🍤';
    if (n.includes('vegetab') || n.includes('veg'))  return '🥦';
    if (n.includes('fruit'))                          return '🍓';
    if (n.includes('snack') || n.includes('chip'))   return '🍟';
    return '🍽️';
  };

  // ─────────────────────────────────────────────────────────────────
  // Loading screen
  // ─────────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center" style={{ background: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4c1d95 100%)' }}>
        <div className="flex flex-col items-center gap-8">
          {/* Logo mark */}
          <div className="relative">
            <div className="w-28 h-28 rounded-3xl bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center shadow-2xl">
              <Image
                src="/lodgecore-logo.png"
                alt="LodgeCore"
                width={80}
                height={80}
                className="object-contain"
                priority
              />
            </div>
            {/* Pulsing ring */}
            <div className="absolute inset-0 rounded-3xl border-2 border-white/30 animate-ping" style={{ animationDuration: '2s' }} />
          </div>

          {/* Brand name */}
          <div className="flex flex-col items-center gap-1">
            <h1 className="text-3xl font-black text-white tracking-tight">LodgeCore</h1>
            <span className="text-indigo-300 font-bold text-sm uppercase tracking-widest">POS Terminal</span>
          </div>

          {/* Loading bar */}
          <div className="w-48 h-1 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-400 to-violet-400 rounded-full animate-pulse"
              style={{ width: '60%' }}
            />
          </div>
          <p className="text-white/50 text-xs font-medium tracking-wide">Initialising terminal...</p>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────
  // Main layout (Premium Redesign)
  // ─────────────────────────────────────────────────────────────────
  if (!(session?.user as any)?.isLodgeCoreAdmin && suspensionGuard.suspended) {
    return (
      <WorkspaceAccessBlockedScreen
        kind="property_suspended"
        workspaceLabel="LodgeCore POS"
        propertyName={suspensionGuard.propertyName}
        reason={suspensionGuard.suspensionReason}
        suspendedAt={suspensionGuard.suspendedAt}
        isOffline={isDesktopMode}
        onRetry={() => void suspensionGuard.checkNow()}
      />
    );
  }

  return (
    <AutoLockScreen
      isLocked={!activeOperator || showSwitchPad}
      onLock={lockOperator}
    >
      <div className="flex h-screen bg-slate-100 overflow-hidden text-slate-800 font-sans">
        
        {/* 1. Collapsible Sidebar */}
        <PosSidebar
          viewMode={viewMode}
          setViewMode={setViewMode}
          onOpenMyOrders={() => setShowActiveOrders(true)}
          onOpenOnlineOrders={() => setShowOnlineOrders(true)}

          onOpenMySales={() => setShowMySales(true)}
          onOpenCashierCenter={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          onOpenShiftBank={() => setShowShiftBank(true)}
          onOpenKitchen={() => setShowKitchenModal(true)}
          onOpenPrinterSettings={() => setShowPrinterSettings(true)}
          onOpenSyncCenter={() => setShowSyncCenter(true)}
          onOpenTableTransfer={() => setShowTableTransfer(true)}
          onOpenOrderMerge={() => setShowOrderMerge(true)}
          onLock={lockOperator}
          onEmergencyOverride={
            (bankingModel === 'CENTRAL_CASHIER' && !posSessionId)
              ? () => setShowEmergencyModal(true)
              : undefined
          }
          isOnline={isOnline}
          syncPending={syncPending}
          activeOperator={activeOperator}
          isDesktop={isDesktopMode}
          isPoolOutlet={isPoolOutlet}
          pendingRoomServiceCount={pendingRoomServiceOrders.length}
          pendingOnlineOrderCount={pendingOnlineOrderCount}
          isRestaurantTerminal={isRestaurantTerminal}
          isCashierWorkspace={isCashierWorkspace}
          onOpenRoomService={() => setShowRoomServiceAlert(true)}
          onPrintBreakfastEntitlements={() => router.push('/pos/breakfast')}
        />

        {/* Restricted mode overlay */}
        {restrictedMode && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm">
            <div className="bg-white rounded-2xl p-8 max-w-sm text-center shadow-2xl mx-4">
              <div className="text-4xl mb-3">{isRevoked ? '🚫' : '⏰'}</div>
              <h2 className="text-xl font-black text-slate-800 mb-2">
                {isRevoked ? 'Terminal Revoked' : 'License Expired'}
              </h2>
              <p className="text-slate-500 text-sm">
                {isRevoked
                  ? 'This terminal has been deactivated. Contact your manager.'
                  : 'Your LodgeCore license has expired. Please renew to continue.'}
              </p>
            </div>
          </div>
        )}

        {/* 2. Main Workspace */}
        <div className="flex flex-col flex-1 min-w-0 overflow-hidden" style={{ background: '#f8fafc' }}>

          {isCashierWorkspace ? (
            <CashierControlCenter
              provider={provider}
              posSessionId={posSessionId}
              operator={activeOperator}
              bankingModel={bankingModel}
              isOnline={isOnline}
              syncPending={syncPending}
              onOpenShiftBank={() => setShowShiftBank(true)}
              onOpenOrders={() => setShowActiveOrders(true)}
              onOpenSales={() => setShowMySales(true)}
              onOpenSync={() => setShowSyncCenter(true)}
              onOpenCalculator={() => setShowCalculator(true)}
              currentOrderId={currentOrderId}
              cart={cart}
              total={total}
              onOpenCharge={() => setShowChargeModal(true)}
              onPrintReceipt={() => void handlePrintCustomerReceipt()}
              isPrintingReceipt={isPrintingCustomerReceipt}
              onCloseTransaction={() => {
                setCurrentOrderId(null);
                setActiveCheckId(null);
                setOrderChecks([]);
                setOrderItemsForSplit([]);
                setCart([]);
              }}
            />
          ) : (
          <>

          {/* ── Top Bar (Professional Header) ── */}
          {viewMode === 'menu' && (
            <div className="bg-white border-b border-slate-200 shrink-0 z-10" style={{ boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>

              {/* ── Row 1: Context · Search · Actions ── */}
              <div className="flex items-center gap-3 px-4" style={{ height: '52px' }}>

                {/* Left: Outlet + active context */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex flex-col min-w-0 leading-tight">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                      {sessionContext?.outlet?.name || 'POS Terminal'}
                    </span>
                    <span className="text-sm font-black text-slate-800 truncate">
                      {activeOrderType === 'TABLE'
                        ? (activeTableName ? `Table ${activeTableName}` : 'No Table Selected')
                        : (activeDisplayName || activeOrderType.replace(/_/g, ' '))}
                    </span>
                  </div>
                  {currentOrderId && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 uppercase tracking-wide whitespace-nowrap shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Order Active
                    </span>
                  )}
                </div>

                {/* Centre: Search */}
                <div className="relative flex-1 max-w-sm mx-auto">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search menu items…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full h-9 pl-9 pr-3 rounded-lg bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-sm font-medium text-slate-700 placeholder:text-slate-400 transition-shadow"
                  />
                </div>

                {/* Right: Status + Cart toggle */}
                <div className="flex items-center gap-2 shrink-0">
                  {/* Online / Offline pill */}
                  <div className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wide transition-colors ${
                    isOnline
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                      : 'bg-amber-50 border border-amber-200 text-amber-700'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${
                      isOnline ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
                    }`} />
                    {isOnline ? 'Online' : 'Offline'}
                  </div>

                  {isDesktopMode && (
                    <button
                      type="button"
                      onClick={() => setShowCalculator(true)}
                      aria-label="Open calculator"
                      title="Open calculator"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 text-[10px] font-black uppercase tracking-wide text-indigo-700 transition hover:bg-indigo-100"
                    >
                      <Calculator className="h-3.5 w-3.5" />
                      <span className="hidden md:inline">Calculator</span>
                    </button>
                  )}

                  {isDesktopMode && (
                    customerDisplaySupported ? (
                      <button
                        type="button"
                        onClick={() => void toggleCustomerDisplay()}
                        aria-label={`Customer display ${customerDisplayEnabled ? 'on' : 'off'}`}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${customerDisplayEnabled ? 'border-cyan-200 bg-cyan-50 text-cyan-700' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
                        title={`Customer display ${customerDisplayEnabled ? 'on' : 'off'} · Click to toggle`}
                      >
                        {customerDisplayEnabled ? <Monitor className="h-4 w-4" /> : <MonitorX className="h-4 w-4" />}
                      </button>
                    ) : (
                      <span
                        role="img"
                        aria-label="Customer display unavailable"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-300"
                        title={customerDisplayReason || 'Customer display unavailable on this terminal'}
                      >
                        <MonitorX className="h-4 w-4" />
                      </span>
                    )
                  )}

                  {/* Cart toggle */}
                  <button
                    id="pos-cart-toggle"
                    onClick={() => setCartOpen(o => !o)}
                    className={`relative flex items-center justify-center h-9 px-3 rounded-lg border font-semibold text-sm transition-all touch-manipulation ${
                      cartOpen
                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-md shadow-indigo-500/20'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300'
                    }`}
                    title={cartOpen ? 'Hide order panel' : 'Show order panel'}
                  >
                    {cartOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
                    {!cartOpen && cart.length > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center shadow-sm">
                        {cart.length > 9 ? '9+' : cart.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* ── Row 2: Category strip ── */}
              <div className="px-4 pb-2.5">
                <CategoryTileGrid
                  categories={categories}
                  activeCategory={activeCategory}
                  onSelectCategory={setActiveCategory}
                />
              </div>

            </div>
          )}

          {/* ── Content + Cart row ── */}
          <div className="flex flex-1 min-h-0 overflow-hidden">

            {/* Product / Table content */}
            <div className="flex-1 overflow-auto relative p-3">
              {viewMode === 'menu' ? (
                products.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full gap-3">
                    <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center">
                      <Package2 className="w-8 h-8 text-slate-300" />
                    </div>
                    <div className="text-center">
                      <p className="font-bold text-slate-500 text-sm">No products configured</p>
                      <p className="text-xs text-slate-400 mt-1">Add items from the Admin console.</p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2.5 pb-4">
                    {filteredProducts.map((p) => {
                      const emoji = getProductEmoji(p.name, p.category?.name);
                      const qty = cart
                        .filter((i) => i.productId === p.id && (!i.modifiers || i.modifiers.length === 0))
                        .reduce((sum, i) => sum + i.quantity, 0);
                      return (
                        <ProductCardStepper
                          key={p.id}
                          product={{ id: p.id, name: p.name, price: Number(p.price), image: p.image }}
                          quantity={qty}
                          onIncrement={() => handleProductTap(p)}
                          onDecrement={() => handleProductDecrement(p.id)}
                          onClick={() => handleProductTap(p)}
                          emoji={emoji}
                          disabled={p.stockStatus === 'OUT_OF_STOCK' || p.stockStatus === 'UNMAPPED'}
                          stockStatus={p.stockStatus}
                        />
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="h-full rounded-xl overflow-hidden shadow-sm border border-slate-200 bg-white">
                  <TableMap 
                    outletId={sessionContext?.outlet?.id || sessionContext?.outletId || ''} 
                    onTableSelect={handleTableSelect}
                    activeTableId={activeTableId}
                    refreshTrigger={cart.length}
                    operatorToken={operatorToken}
                  />
                </div>
              )}
            </div>

            {/* ── Cart Panel (collapsible) ── */}
            {cartOpen && (
            <div className="flex flex-col w-[300px] xl:w-[320px] shrink-0 relative z-10 bg-white shadow-xl border-l border-slate-200">
              {/* Cart Header */}
              <div className="px-4 pt-4 pb-3 border-b border-slate-100 flex flex-col gap-2.5 bg-white shrink-0">
                <div className="flex items-center justify-between">
                  <div className="flex flex-col min-w-0">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                  {currentOrderId ? 'Order In Progress' : 'New Order'}
                </span>
                <span className="text-base font-black text-slate-800 tracking-tight leading-tight truncate">
                  {activeOrderType === 'TABLE'
                    ? (activeTableName ? `Table ${activeTableName}` : 'Select Table')
                    : (activeDisplayName || activeOrderType.replace('_', ' '))}
                </span>
              </div>
              <button
                onClick={() => setShowActiveOrders(true)}
                className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-50 text-slate-600 hover:bg-slate-100 transition-colors touch-manipulation shrink-0"
                title="Active Orders"
              >
                  <ShoppingCart className="w-4 h-4" />
                </button>
              {currentOrderId && cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handlePrintCustomerReceipt()}
                  disabled={isProcessing || isPrintingCustomerReceipt}
                  className="flex h-8 items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
                  title="Print customer receipt"
                  aria-label="Print customer receipt"
                >
                  {isPrintingCustomerReceipt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                  <span className="text-[10px] font-black uppercase tracking-wide">Receipt</span>
                </button>
              )}
              </div>

              {/* Guests + Actions row */}
              <div className="flex items-center justify-between gap-2">
              <div className="flex items-center bg-slate-50 rounded-full px-1 py-0.5 border border-slate-200">
                <button onClick={() => setGuestCount((g) => Math.max(1, g - 1))} className="w-5 h-5 rounded-full flex items-center justify-center text-slate-500 hover:bg-white transition-all touch-manipulation">
                  <Minus className="w-2.5 h-2.5" />
                </button>
                <div className="flex items-center gap-1 px-1.5">
                  <span className="text-[9px] font-bold text-slate-400 uppercase">Guests</span>
                  <span className="text-xs font-black text-slate-700">{guestCount}</span>
                </div>
                <button onClick={() => setGuestCount((g) => g + 1)} className="w-5 h-5 rounded-full flex items-center justify-center text-slate-500 hover:bg-white transition-all touch-manipulation">
                  <Plus className="w-2.5 h-2.5" />
                </button>
              </div>
              <div className="flex items-center gap-0.5">
                {cart.length > 0 && (
                  <button onClick={() => setShowSplitModal(true)} title="Split Check" className="p-2 text-slate-400 hover:text-indigo-600 rounded-full transition-colors touch-manipulation">
                    <Scissors className="w-3.5 h-3.5" />
                  </button>
                )}
                {currentOrderId && (
                <button onClick={() => { setCurrentOrderId(null); setOrderItemsForSplit([]); setCart([]); setActiveTableId(null); setActiveTableName(null); setActiveOrderType('TABLE'); setActiveDisplayName(''); setTableRefreshTrigger(Date.now()); }} title="Clear Context" className="p-2 text-slate-400 hover:text-amber-600 rounded-full transition-colors touch-manipulation">
                    <Lock className="w-3.5 h-3.5" />
                  </button>
                )}
                <button onClick={() => setCart([])} title="Clear Order" className="p-2 text-slate-400 hover:text-rose-600 rounded-full transition-colors touch-manipulation">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Check Tabs (if multiple) */}
          {orderChecks.length > 0 && (
            <div className="px-5 py-3 border-b border-slate-100 flex gap-2 overflow-x-auto bg-slate-50/50" style={{ scrollbarWidth: 'none' }}>
              {orderChecks.map(check => (
                <div key={check.id} className="flex items-center gap-1 rounded-full bg-white border border-slate-200 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveCheckId(check.id);
                    setCart(check.items.map((i: any) => {
                      const p = products.find(prod => prod.id === i.productId);
                      return {
                        id: i.id,
                        productId: i.productId,
                        name: i.productName,
                        price: Number(i.unitPrice),
                        quantity: i.quantity,
                        taxRate: Number(i.taxRate),
                        kitchenStatus: i.kitchenStatus,
                        station: p ? (p.resolvedStation || p.productionStation || 'KITCHEN') : 'KITCHEN',
                        checkId: i.checkId ?? i.CheckId ?? null,
                        fired: true,
                        modifiers: i.modifiers || [],
                      };
                    }));
                  }}
                  className={`px-4 py-2 text-xs font-bold rounded-full transition-all whitespace-nowrap ${
                    activeCheckId === check.id
                      ? 'bg-slate-800 text-white shadow-md'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Check {check.checkNumber.split('-').pop()} {check.status === 'PAID' ? '✓' : ''}
                </button>
                <button
                  type="button"
                  onClick={(event) => { event.stopPropagation(); handlePrintCustomerReceipt(check.id); }}
                  disabled={isProcessing || isPrintingCustomerReceipt || check.status === 'MERGED'}
                  className="rounded-full p-2 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-40"
                  title={`Print ${check.checkNumber}`}
                  aria-label={`Print ${check.checkNumber}`}
                >
                  <Printer className="h-3.5 w-3.5" />
                </button>
                </div>
              ))}
            </div>
          )}

          {/* Cart Items */}
          <div className="flex-1 overflow-y-auto px-3 py-2" style={{ scrollbarWidth: 'none' }}>
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-3">
                <ShoppingCart className="w-10 h-10 text-slate-200 mb-2" />
                <p className="text-sm font-semibold">Order is empty</p>
                <p className="text-xs text-slate-400">Select items from the menu to begin</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2 py-2">
                {cart.map((item) => {
                  const hasPending = (item.pendingQty ?? 0) > 0;
                  const hasFired = (item.firedQty ?? 0) > 0;

                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col p-3 rounded-xl border transition-all relative group ${
                        hasPending
                          ? 'bg-white border-indigo-200 shadow-sm'
                          : 'bg-slate-50 border-slate-100'
                      }`}
                    >
                      {/* Remove button — only if there are pending items */}
                      {hasPending && (
                        <button
                          onClick={() => removeItem(item.id)}
                          className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white border border-slate-200 text-slate-400 hover:text-rose-500 hover:border-rose-200 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm z-10"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {hasFired && !hasPending && (
                        <button
                          onClick={() => setItemToModify(item)}
                          className="absolute -top-2 -right-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-red-200 text-red-500 text-[10px] font-bold shadow-sm hover:bg-red-50 active:scale-95 transition-all z-10 touch-manipulation"
                          title="Void item"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                          VOID
                        </button>
                      )}

                      {/* Top row: name + total price */}
                      <div className="flex justify-between items-start gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className={`font-bold text-sm leading-tight ${hasPending ? 'text-slate-800' : 'text-slate-600'}`}>
                            {item.name}
                          </span>
                          {(item.modifiers ?? []).length > 0 && (
                            <span className="text-[11px] text-slate-500 mt-0.5 leading-tight">
                              + {item.modifiers!.map((m: any) => m.name).join(', ')}
                            </span>
                          )}
                        </div>
                        <span className={`text-sm font-black shrink-0 ${hasPending ? 'text-slate-900' : 'text-slate-600'}`}>
                          {formatCurrency(item.price * item.quantity)}
                        </span>
                      </div>

                      {/* Status row: sent · pending · station */}
                      <div className="flex items-center gap-2 mt-1.5">
                        {hasFired && (
                          <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-100 rounded-full px-2 py-0.5">
                            {item.firedQty} sent
                          </span>
                        )}
                        {hasPending && (
                          <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 rounded-full px-2 py-0.5">
                            {item.pendingQty} pending
                          </span>
                        )}
                        {item.station && (
                          <span className="text-[9px] font-bold uppercase text-slate-400 tracking-wider ml-auto">
                            {item.station}
                          </span>
                        )}
                      </div>

                      {/* Qty stepper — only shown for items with pending qty */}
                      {hasPending && (
                        <div className="flex justify-between items-center mt-3 pt-2.5 border-t border-slate-100">
                          <span className="text-xs font-semibold text-slate-400">{formatCurrency(item.price)} each</span>
                          <div className="flex items-center gap-3 bg-slate-50 rounded-full px-1 py-1 border border-slate-200">
                            <button
                              onClick={() => updateQuantity(item.id, -1)}
                              disabled={(item.pendingQty ?? 0) <= 0}
                              className="w-6 h-6 flex items-center justify-center rounded-full text-slate-500 hover:bg-white hover:shadow-sm transition-all disabled:opacity-30"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-5 text-center text-xs font-black text-slate-800">{item.quantity}</span>
                            <button
                              onClick={() => updateQuantity(item.id, 1)}
                              className="w-6 h-6 flex items-center justify-center rounded-full text-indigo-600 hover:bg-white hover:shadow-sm transition-all"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Totals & Actions */}
          <div className="px-3 py-3 border-t border-slate-200 bg-slate-50 shrink-0">
            <div className="flex flex-col gap-1 mb-3">
              <div className="flex justify-between text-xs font-medium text-slate-500">
                <span>Items total <span className="text-[10px]">(VAT &amp; service included)</span></span><span>{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between text-xs font-medium text-slate-500">
                <span>VAT included</span><span>{formatCurrency(tax)}</span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-slate-200 mt-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Total</span>
                <span className="font-black text-2xl text-slate-900 tracking-tighter leading-none">{formatCurrency(total)}</span>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {cart.some(item => !item.fired) && (
                <button
                  className="w-full h-11 font-black text-sm tracking-wide text-white rounded-xl shadow-lg transition-all hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 touch-manipulation"
                  style={{ boxShadow: '0 6px 18px rgba(79,70,229,0.25)' }}
                  onClick={currentOrderId ? handleFireMore : handleSendOrder}
                  disabled={isProcessing}
                >
                  {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {currentOrderId ? 'FIRE MORE' : 'SEND ORDER'}
                </button>
              )}
              {currentOrderId && (
                <div className="flex gap-2 w-full">
                  <button
                    className={`flex-1 h-11 font-black text-sm tracking-wide rounded-xl transition-all hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50 flex items-center justify-center gap-2 touch-manipulation ${
                      cart.some(item => !item.fired) 
                        ? 'bg-white border-2 border-indigo-100 text-indigo-600 hover:border-indigo-200' 
                        : 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-lg shadow-emerald-500/25'
                    }`}
                    onClick={() => setShowChargeModal(true)}
                    disabled={isProcessing}
                  >
                    <CreditCard className="w-4 h-4" />
                    CHARGE
                  </button>
                  {/* Void Order — only shown when all items are fully fired (no pending qty) */}
                  {(() => {
                    const allFired = cart.length > 0 && cart.every(i => (i.pendingQty ?? 0) === 0 && (i.firedQty ?? 0) > 0);
                    const allBar   = cart.every(i => (i.station ?? '').toUpperCase() === 'BAR');
                    if (!allFired) return null;
                    return (
                      <button
                        className="h-11 px-4 font-black text-sm tracking-wide rounded-xl transition-all hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50 flex items-center justify-center gap-1.5 touch-manipulation bg-red-50 border-2 border-red-200 text-red-600 hover:bg-red-100 hover:border-red-300"
                        onClick={() => {
                          if (allBar) {
                            // Pure bar order — immediate void, no PIN
                            setShowVoidOrderModal(true);
                          } else {
                            // Kitchen/mixed — needs manager PIN first
                            setShowVoidOrderModal(true);
                          }
                        }}
                        disabled={isProcessing || isVoidingOrder}
                        title={allBar ? 'Void whole order (no PIN required for bar)' : 'Void whole order (manager PIN required)'}
                      >
                        <Ban className="w-4 h-4" />
                        VOID
                      </button>
                    );
                  })()}

                </div>
              )}
            </div>
          </div>
        </div>
        )}

          </div>{/* end content+cart row */}
          </>
          )}
        </div>{/* end main workspace */}

      {/* ══ Modals & Overlays ════════════════════════════════════════ */}

      {/* Post-action operator decision. Offline POS actions are complete
          locally; never force a staff switch without confirmation. */}
      {showPostActionLockPrompt && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md animate-in fade-in duration-200" role="dialog" aria-modal="true" aria-labelledby="post-action-lock-title">
          <div className="w-full max-w-md overflow-hidden rounded-[2rem] border border-white/10 bg-[#101827] shadow-2xl shadow-black/40 animate-in zoom-in-95 duration-200">
            <div className="border-b border-white/[0.07] px-6 pb-5 pt-6">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-400/10 text-emerald-300 ring-1 ring-emerald-300/20">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-300/80">Action completed</p>
                  <h2 id="post-action-lock-title" className="mt-1 text-xl font-black tracking-tight text-white">What would you like to do next?</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-400">The transaction has been saved securely on this offline terminal. You can continue serving or hand the terminal to another operator.</p>
                </div>
              </div>
            </div>
            <div className="grid gap-3 p-6 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setShowPostActionLockPrompt(false)}
                className="order-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5 text-sm font-bold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.08] sm:order-1"
              >
                Continue working
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPostActionLockPrompt(false);
                  lockOperator();
                }}
                className="order-1 flex items-center justify-center gap-2 rounded-2xl bg-indigo-500 px-4 py-3.5 text-sm font-black text-white shadow-lg shadow-indigo-950/40 transition hover:bg-indigo-400 sm:order-2"
              >
                <Lock className="h-4 w-4" />
                Sign out & hand over
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Staff Switch */}
      <TerminalAuthScreen
        authMode="POS_OPERATOR"
        isOpen={!activeOperator || showSwitchPad || (Boolean(activeOperator) && !hasOpenPosShift)}
        cancellable={!!activeOperator && showSwitchPad && hasOpenPosShift}
        outletId={isDesktopMode
          ? terminalOutletId
          : (sessionContext?.outlet?.id || sessionContext?.outletId)}
        onCancel={() => setShowSwitchPad(false)}
        onAuthenticated={(operator: any, token: string, authData?: any) => {
          const normalizedOperator = {
            ...operator,
            id: operator?.id || operator?.Id,
            firstName: operator?.firstName || operator?.FirstName || operator?.name || 'Operator',
            lastName: operator?.lastName || operator?.LastName || '',
            role: operator?.role || operator?.Role || operator?.position || operator?.Position || 'WAITER',
          };
          operatorSwitchOverride.current = true;
          if (authData?.bankingModel) setBankingModel(authData.bankingModel);
          if (!activeOperator || activeOperator.id !== normalizedOperator.id) {
            // Different operator logging in — clear cart context
            setCart([]);
            setCurrentOrderId(null);
            setActiveTableId(null);
            setActiveTableName(null);
            setActiveOrderType('TABLE');
            setActiveDisplayName('');
            setTableRefreshTrigger(Date.now());
          }
          
          // Ensure session ID is up to date in state
          const newSessionId = authData?.posSessionId || authData?.sessionId || localStorage.getItem('lodgecore_pos_session_id');
          if (newSessionId) {
            setPosSessionId(newSessionId);
            localStorage.setItem('lodgecore_pos_session_id', newSessionId);
            provider.pos.getSessionContext(newSessionId).then(res => {
              if (res.data) setSessionContext(res.data);
            });
          } else if (!newSessionId) {
            localStorage.removeItem('lodgecore_pos_session_id');
            setPosSessionId('');
            setSessionContext(null);
          }

          setActiveOperator(normalizedOperator);
          openRoomServiceOnLogin.current = true;
          setOperatorToken(token || null);
          if (token) {
            localStorage.setItem('lodgecore_pos_operator_token', token);
          } else {
            localStorage.removeItem('lodgecore_pos_operator_token');
          }

          const recoveryOrderId = localStorage.getItem('lodgecore_pos_recovery_order_id');
          const recoveryNotificationId = localStorage.getItem('lodgecore_pos_recovery_notification_id');
          const recoveryOperatorId = localStorage.getItem('lodgecore_pos_recovery_operator_id');
          if (recoveryOperatorId && recoveryOperatorId !== normalizedOperator.id) {
            localStorage.removeItem('lodgecore_pos_recovery_order_id');
            localStorage.removeItem('lodgecore_pos_recovery_notification_id');
            localStorage.removeItem('lodgecore_pos_recovery_operator_id');
          } else if (recoveryOrderId && newSessionId && provider.system?.recoverPosShiftLocked) {
            void (async () => {
              const result = await provider.system?.recoverPosShiftLocked?.(propertyId, recoveryOrderId, newSessionId);
              if (result?.success === false || result?.error) {
                toast.error(result?.error || 'The payment could not be queued for the new shift.');
                return;
              }
              localStorage.removeItem('lodgecore_pos_recovery_order_id');
              localStorage.removeItem('lodgecore_pos_recovery_notification_id');
              localStorage.removeItem('lodgecore_pos_recovery_operator_id');
              if (recoveryNotificationId) {
                acknowledgedOfflineBookingNotificationIds.add(recoveryNotificationId);
                rememberAcknowledgement('pos-booking', recoveryNotificationId);
                await provider.system?.acknowledgeOfflineBookingNotification?.(propertyId, recoveryNotificationId);
              }
              stopOfflineBookingChime();
              setOfflineBookingNotification(null);
              await provider.system?.forceSync?.();
              toast.success('Payment recovery queued. The original payment will sync with the new shift.');
            })().catch((error: any) => toast.error(error?.message || 'Payment recovery could not be completed.'));
          }
          setShowSwitchPad(false);
        }}
      />

      {/* Shift Bank Details Modal */}
      {showShiftBank && (
        <MyShiftBankModal
          isOpen={showShiftBank}
          onClose={() => setShowShiftBank(false)}
          posSessionId={posSessionId || ''}
          provider={provider}
          operatorToken={operatorToken || ''}
          currentOperatorId={activeOperator?.id}
          onReconciled={() => {
            // Log out the user once reconciled
            setActiveOperator(null);
            setOperatorToken(null);
            localStorage.removeItem('lodgecore_pos_operator_token');
            localStorage.removeItem('lodgecore_pos_session_id');
            setPosSessionId('');
            setShowSwitchPad(true);
          }}
        />
      )}

      {/* Emergency Bank Modal */}
      {showEmergencyModal && (
        <EmergencyCashBankModal
          isOpen={showEmergencyModal}
          onClose={() => setShowEmergencyModal(false)}
          operatorToken={operatorToken || ''}
          onSuccess={(newSessionId) => {
            setPosSessionId(newSessionId);
            localStorage.setItem('lodgecore_pos_session_id', newSessionId);
            setShowEmergencyModal(false);
            setTableRefreshTrigger(Date.now());
          }}
        />
      )}

      {/* Modifier Selection */}
      <ModifierSelectionModal
        isOpen={!!modifierTarget}
        onClose={() => setModifierTarget(null)}
        product={modifierTarget}
        onConfirm={handleModifierConfirm}
      />

      {/* Check Split */}
      {currentOrderId && (
        <CheckSplitModal
          isOpen={showSplitModal}
          onClose={() => setShowSplitModal(false)}
          orderId={currentOrderId}
          items={orderItemsForSplit.length > 0 ? orderItemsForSplit : cart}
          checks={orderChecks}
          userId={(session?.user as any)?.id || ''}
          onSplitComplete={() => {
            setSuccessDialog({
              isOpen: true,
              title: 'Checks Split Successfully',
              message: 'The items have been moved to separate checks for payment.'
            });
            if (activeTableId && currentOrderId) {
              handleTableSelect({ id: activeTableId, name: activeTableName, currentOrderId });
            }
          }}
        />
      )}

      {/* Charge Modal */}
      <ChargeModal
        isOpen={showChargeModal}
        onClose={() => setShowChargeModal(false)}
        total={total}
        items={cart.map((item) => ({ name: item.name, quantity: item.quantity, price: item.price, staffPricePercent: item.staffPricePercent }))}
        onCharge={handleCharge}
        isProcessing={isProcessing || isPrintingCustomerReceipt}
        posSessionId={posSessionId}
        bankingModel={bankingModel}
        currentOperatorId={activeOperator?.id}
      />



      {/* My Sales */}
      {activeOperator && operatorToken && (
        <MySalesModal
          isOpen={showMySales}
          onClose={() => setShowMySales(false)}
          operatorToken={operatorToken}
          staffName={`${activeOperator.firstName} ${activeOperator.lastName}`}
        />
      )}

      {/* My Orders */}
      {activeOperator && operatorToken && (
        <MyOrdersModal
          isOpen={showMyOrders}
          onClose={() => setShowMyOrders(false)}
          operatorToken={operatorToken}
          sessionId={posSessionId}
          staffName={`${activeOperator.firstName} ${activeOperator.lastName}`}
          refreshKey={tableRefreshTrigger}
          onOrderSelect={handleOrderResume}
        />
      )}
      <ActiveOrdersModal
        isOpen={showActiveOrders}
        onClose={() => setShowActiveOrders(false)}
        operatorToken={operatorToken || ''}
        sessionId={posSessionId}
        staffName={activeOperator ? `${activeOperator.firstName || ''} ${activeOperator.lastName || ''}`.trim() : ''}
        operatorRole={activeOperator?.role || ''}
        onOrderSelect={handleOrderResume}
        onViewHistory={() => setShowMyOrders(true)}
        refreshKey={tableRefreshTrigger}
        allowAllOpen={String(bankingModel).toUpperCase() === 'CENTRAL_CASHIER'}
      />

      <OnlineOrdersPanel
        isOpen={showOnlineOrders}
        onClose={() => setShowOnlineOrders(false)}
        sessionId={posSessionId}
        operatorToken={operatorToken || ''}
        isRestaurantTerminal={isRestaurantTerminal}
      />

      <OnlineOrderAlertModal
        order={onlineOrderAlert}
        count={pendingOnlineOrderCount}
        onDismiss={() => { stopOnlineOrderChime(); setOnlineOrderAlert(null); }}
        onReview={() => { stopOnlineOrderChime(); setOnlineOrderAlert(null); setShowOnlineOrders(true); }}
      />

      
      {successDialog && (
        <ActionSuccessModal
          isOpen={successDialog.isOpen}
          title={successDialog.title}
          message={successDialog.message}
          meta={successDialog.meta}
          statusText={successDialog.statusText}
          onClose={() => setSuccessDialog(null)}
          autoCloseMs={3500}
        />
      )}

      <WaiterTicketsModal
        isOpen={showKitchenModal}
        onClose={() => setShowKitchenModal(false)}
        dataProvider={provider.pos}
        outletId={sessionContext?.outlet?.id || sessionContext?.outletId || ''}
        operatorToken={operatorToken || ''}
        sessionId={posSessionId || ''}
      />

      {showPrinterSettings && (
        <div className="fixed inset-0 z-[120] overflow-auto bg-gray-50">
          <PrinterSettingsView onClose={() => setShowPrinterSettings(false)} />
        </div>
      )}
      {showSyncCenter && (
        <div className="fixed inset-0 z-[120] overflow-auto bg-gray-50">
          <SyncCenterPanel onClose={() => setShowSyncCenter(false)} allowPosStaff />
        </div>
      )}

      <PosTableTransferModal
        isOpen={showTableTransfer}
        onClose={() => setShowTableTransfer(false)}
        currentOrderId={currentOrderId}
        currentTableId={activeTableId}
        currentTableName={activeTableName}
        outletId={sessionContext?.outlet?.id || sessionContext?.outletId || ''}
        operatorToken={operatorToken}
        onComplete={() => {
          setTableRefreshTrigger(Date.now());
          if (currentOrderId) void provider.pos.getOrder(currentOrderId).then(result => { if (result.data) loadOrderContext(result.data, false); });
          toast.success('POS tool operation completed.');
        }}
      />

      <PosOrderMergeModal
        isOpen={showOrderMerge}
        onClose={() => setShowOrderMerge(false)}
        currentOrderId={currentOrderId}
        sessionId={posSessionId}
        operatorToken={operatorToken}
        onComplete={() => {
          setTableRefreshTrigger(Date.now());
          if (currentOrderId) void provider.pos.getOrder(currentOrderId).then(result => { if (result.data) loadOrderContext(result.data, false); });
          toast.success('POS tool operation completed.');
        }}
      />

      <PosCalculatorModal isOpen={showCalculator} onClose={() => setShowCalculator(false)} />

      <FiredItemActionsModal
        isOpen={!!itemToModify}
        onClose={() => setItemToModify(null)}
        item={itemToModify}
        orderId={currentOrderId!}
        onSuccess={(updatedOrder) => {
          if (updatedOrder) {
            // If all items were voided individually the backend auto-voids the whole order
            const orderStatus = String(updatedOrder.status ?? updatedOrder.Status ?? '').toUpperCase();
            if (orderStatus === 'VOIDED' || orderStatus === 'CANCELLED') {
              // Clear the entire cart and order context
              setCart([]);
              setCurrentOrderId(null);
              setActiveTableId(null);
              setActiveTableName(null);
              setActiveDisplayName('');
              setActiveOrderType('TABLE');
              setTableRefreshTrigger(Date.now());
              toast.success('All items voided — order automatically closed.');
            } else if (updatedOrder.items ?? updatedOrder.Items) {
              // The offline repository returns its EF entities with PascalCase
              // fields and keeps voided lines in the order for audit history.
              // Rebuild the POS cart shape and exclude those audit-only lines;
              // otherwise a successful void appears unchanged.
              const rawItems = (updatedOrder.items ?? updatedOrder.Items) as any[];
              const currentByProduct = new Map(cart.map((entry) => [entry.productId, entry]));
              const refreshedItems: OrderItem[] = rawItems
                .filter((raw) => !String(raw.voidReason ?? raw.VoidReason ?? '').trim())
                .map((raw) => {
                  const productId = raw.productId ?? raw.ProductId;
                  const existing = currentByProduct.get(productId);
                  const product = products.find((candidate) => candidate.id === productId);
                  const quantity = Number(raw.quantity ?? raw.Quantity ?? existing?.quantity ?? 0);
                  const price = Number(raw.unitPrice ?? raw.UnitPrice ?? product?.price ?? existing?.price ?? 0);
                  const taxRate = Number(raw.taxRate ?? raw.TaxRate ?? product?.taxRate ?? existing?.taxRate ?? 0);
                  const station = String(
                    raw.station ?? raw.Station ?? product?.resolvedStation ?? product?.productionStation ?? existing?.station ?? 'KITCHEN'
                  ).toUpperCase();
                  return {
                    id: raw.id ?? raw.Id ?? existing?.id ?? generateUUID(),
                    productId,
                    name: raw.productName ?? raw.ProductName ?? product?.name ?? existing?.name ?? 'Item',
                    price,
                    quantity,
                    firedQty: quantity,
                    pendingQty: 0,
                    taxRate,
                    station,
                    fired: true,
                    kitchenStatus: raw.kitchenStatus ?? raw.KitchenStatus ?? existing?.kitchenStatus,
                    modifiers: raw.modifiers ?? raw.Modifiers ?? existing?.modifiers ?? [],
                  };
                })
                .filter((entry) => entry.quantity > 0);
              setCart(refreshedItems);
            }
          }
          setItemToModify(null);
        }}
      />

      {/* ── Void Whole Order — Bar (no PIN needed) ──────────────────── */}
      {showVoidOrderModal && (() => {
        const allBar = cart.every(i => (i.station ?? '').toUpperCase() === 'BAR');

        const executeVoid = async (supervisorPin?: string, reason?: string) => {
          if (!requireOpenPosShift()) return;
          if (!currentOrderId) return;
          const normalizedReason = (reason || voidOrderReason).trim();
          if (normalizedReason.length < 5) {
            toast.error('Enter a descriptive reason before voiding the order.');
            return;
          }
          setIsVoidingOrder(true);
          setShowVoidOrderModal(false);
          try {
            const res = await provider.pos.voidWholeOrder(
              currentOrderId,
              normalizedReason,
              allBar,
              supervisorPin,
            );
            if (res?.error) {
              toast.error(res.error || 'Failed to void order.');
              return;
            }
            // Clear cart and order state
            setCart([]);
            setCurrentOrderId(null);
            setActiveTableId(null);
            setActiveTableName(null);
            setActiveDisplayName('');
            setActiveOrderType('TABLE');
            setVoidOrderReason('');
            setTableRefreshTrigger(Date.now());
            toast.success('Order voided. Fired kitchen/bar items are queued for station notices.');
          } catch (e: any) {
            toast.error(e.message || 'Error voiding order.');
          } finally {
            setIsVoidingOrder(false);
          }
        };

        if (allBar) {
          // Simple confirmation dialog — no PIN
          return (
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
              <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-5">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-red-100 p-2.5">
                    <AlertTriangle className="w-6 h-6 text-red-600" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900">Void Entire Order?</h3>
                    <p className="text-xs text-slate-500 mt-0.5">All bar items will be voided and the order closed.</p>
                  </div>
                </div>
                <div className="bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-700">
                  This action cannot be undone. {cart.length} item{cart.length !== 1 ? 's' : ''} will be voided.
                </div>
                <div className="space-y-2">
                  <label htmlFor="void-order-reason" className="text-sm font-bold text-slate-700">Reason for void</label>
                  <FrontDeskDropdown
                    size="default"
                    value={voidOrderReason}
                    onChange={setVoidOrderReason}
                    placeholder="Select a reason"
                    options={[
                      { value: '', label: 'Select a reason' },
                      ...VOID_ORDER_REASONS.map((reason) => ({ value: reason, label: reason })),
                    ]}
                  />
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowVoidOrderModal(false)}
                    className="flex-1 h-11 rounded-xl border-2 border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => executeVoid(undefined, voidOrderReason)}
                    disabled={isVoidingOrder}
                    className="flex-1 h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Ban className="w-4 h-4" />
                    {isVoidingOrder ? 'Voiding...' : 'Void Order'}
                  </button>
                </div>
              </div>
            </div>
          );
        }

        // Kitchen/mixed — requires manager PIN
        return (
          <ManagerOverrideModal
            isOpen={showVoidOrderModal}
            actionName="Void Entire Order"
            reasonOptions={VOID_ORDER_REASONS}
            onAuthorized={(_managerId: string, managerPin: string, reason: string) => executeVoid(managerPin, reason)}
            onCancel={() => { setShowVoidOrderModal(false); setVoidOrderReason(''); }}
          />
        );
      })()}

      {/* ── Room Service Incoming Order Alert ──────────────────────── */}
      <RoomServiceAlertModal
        isOpen={showRoomServiceAlert && pendingRoomServiceOrders.length > 0}
        orders={pendingRoomServiceOrders}
        onClose={() => {
          // Remind me later only closes the presentation. The order remains
          // SUBMITTED and will be returned by the next authoritative poll.
          setShowRoomServiceAlert(false);
          stopRoomServiceChime();
        }}
        onAcknowledge={async (orderId: string) => {
          const result = await provider.pos.acknowledgeRoomServiceOrder(orderId, operatorToken ?? undefined);
          if (result?.error) {
            toast.error(`Could not acknowledge order: ${result.error}`);
            throw new Error(result.error);
          }
          // Mark before the next poll completes. This is important when the
          // server/local provider returns a snapshot captured before the
          // acknowledgement was committed.
          acknowledgedRoomServiceIds.add(orderId);
          rememberAcknowledgement('pos-room-service', orderId);
          if (pendingRoomServiceOrders.filter(order => order.id !== orderId).length === 0) {
            stopRoomServiceChime();
          }
          // Remove from pending list and refresh all-orders panel
          setPendingRoomServiceOrders(prev => prev.filter(o => o.id !== orderId));
          setPendingRoomServiceCount(prev => Math.max(0, prev - 1));
          await refreshActiveOrders();
        }}
        onReject={async (orderId: string, reason: string) => {
          const result = await provider.pos.rejectRoomServiceOrder(orderId, reason, operatorToken ?? undefined);
          if (result?.error) {
            toast.error(`Could not decline order: ${result.error}`);
            return;
          }
          acknowledgedRoomServiceIds.add(orderId);
          rememberAcknowledgement('pos-room-service', orderId);
          if (pendingRoomServiceOrders.filter(order => order.id !== orderId).length === 0) {
            stopRoomServiceChime();
          }
          toast.warning('Room service order declined. Guest has been notified.');
          setPendingRoomServiceOrders(prev => prev.filter(o => o.id !== orderId));
          setPendingRoomServiceCount(prev => Math.max(0, prev - 1));
        }}
        onSelectOrder={(order: any) => {
          // Future: load the room service order directly into the cart
          toast.info(`Room Service Order ${order.orderNumber} — open in All Orders panel.`);
          setShowActiveOrders(true);
        }}
        currency={(session?.user as any)?.currency || 'NGN'}
      />

      {!activeOperator && pendingRoomServiceCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto fixed bottom-5 left-1/2 z-[240] w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 animate-in slide-in-from-bottom-4 fade-in duration-300"
        >
          <div className="flex items-center gap-3 rounded-2xl border border-amber-400/30 bg-slate-950/95 px-4 py-3 shadow-2xl shadow-black/40 ring-1 ring-white/10 backdrop-blur-xl">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
              <span className="absolute inset-0 rounded-xl bg-amber-400/20 animate-pulse" />
              <Bell className="relative h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">Room-service queue</p>
              <p className="mt-0.5 text-sm font-semibold text-white">
                {pendingRoomServiceCount} new order{pendingRoomServiceCount === 1 ? '' : 's'} waiting
              </p>
              <p className="mt-0.5 text-xs text-slate-400">Sign in to review and place the order.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowSwitchPad(true);
                void unlockAudio();
              }}
              className="shrink-0 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
            >
              Sign in
            </button>
          </div>
        </div>
      )}

      {offlineBookingNotification && (
        <div
          role={isAutomaticPosRecovery(offlineBookingNotification) ? 'status' : 'alert'}
          aria-live={isAutomaticPosRecovery(offlineBookingNotification) ? 'polite' : 'assertive'}
          className="pointer-events-auto fixed right-5 top-5 z-[260] w-[min(390px,calc(100vw-2rem))] animate-in slide-in-from-right-5 fade-in duration-300"
        >
          <div className="overflow-hidden rounded-2xl border border-indigo-400/30 bg-slate-950 shadow-2xl shadow-black/50 ring-1 ring-white/10">
            <div className="flex items-start gap-3 border-b border-white/10 bg-indigo-500/15 px-4 py-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-400/20 text-indigo-200">
                <Bell className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-300">POS notification</p>
                <h3 className="mt-1 text-sm font-bold text-white">{offlineBookingNotification.subject || 'New booking notification'}</h3>
              </div>
            </div>
            <div className="space-y-3 px-4 py-4">
              <p className="whitespace-pre-line rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs leading-5 text-slate-300">
                {offlineBookingNotification.body || 'A new booking or payment update is ready for your review.'}
              </p>
              <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-[11px] font-semibold ${isAutomaticPosRecovery(offlineBookingNotification) ? 'bg-sky-400/10 text-sky-300' : 'bg-amber-400/10 text-amber-300'}`}>
                <span className={`h-2 w-2 rounded-full ${isAutomaticPosRecovery(offlineBookingNotification) ? 'bg-sky-400' : 'bg-amber-400'}`} />
                {isAutomaticPosRecovery(offlineBookingNotification)
                  ? 'Automatic retry in progress · No action needed'
                  : String(offlineBookingNotification.notificationType).toUpperCase() === 'POS_SYNC_RECOVERY_REQUIRED'
                    ? 'Action required · Review sync recovery'
                    : 'Action required · Please review and acknowledge'}
              </div>
              <button
                onClick={() => {
                  void unlockAudio();
                  if (String(offlineBookingNotification.notificationType).toUpperCase() === 'POS_SYNC_RECOVERY_REQUIRED' && !isAutomaticPosRecovery(offlineBookingNotification)) {
                    startPosShiftRecovery();
                  } else {
                    void acknowledgeOfflineBookingNotification();
                  }
                }}
                className="w-full rounded-xl bg-indigo-500 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-400"
              >
                {String(offlineBookingNotification.notificationType).toUpperCase() === 'POS_SYNC_RECOVERY_REQUIRED' && !isAutomaticPosRecovery(offlineBookingNotification)
                  ? 'Review recovery'
                  : 'Acknowledge'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
    </AutoLockScreen>
  );
}
