import type { SpaCartLineInput, SpaSplitPaymentInput } from '@/lib/spa/pos-utils';

export type PosPropertyInfo = {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  phone?: string | null;
  email?: string | null;
  baseCurrency?: string | null;
};

export type PosServiceRow = {
  id: string;
  name: string;
  description?: string | null;
  code?: string | null;
  department?: string | null;
  serviceType?: string | null;
  isConsultation?: boolean;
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

export type PosRetailRow = {
  id: string;
  posProductId: string;
  stockItemId?: string | null;
  brand?: string | null;
  variantLabel?: string | null;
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
  stockItem?: {
    id: string;
    name: string;
    baseUnit: string;
    quantityOnHand: string | number;
    reorderLevel?: string | number | null;
  };
};

export type PosTherapistRow = {
  id: string;
  displayName: string;
  specialties: string[];
  acceptingWalkIns?: boolean;
  qualifiedServiceIds?: string[];
};

export type PosPackageTemplateRow = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  packageType: string;
  totalCredits: number;
  validityDays: number;
  price: string | number;
  isShareable?: boolean;
};

export type PosMembershipPlanRow = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  billingCycle: string;
  price: string | number;
  includedCreditsPerCycle: number;
  discountPercent: string | number;
};

export type UnpaidAppointmentRow = {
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
      department?: string | null;
      serviceType?: string | null;
    };
    therapist?: { id?: string; displayName: string } | null;
    therapists?: Array<{ therapist?: { id?: string; displayName: string } | null }> | null;
    equipment?: { id: string; name: string; extraFee?: string | number | null } | null;
    session?: { recommendedProductNote?: string | null } | null;
  }>;
};

export type RecentOrderRow = {
  id: string;
  orderNumber: string;
  displayName?: string | null;
  status: string;
  paymentStatus?: string | null;
  subtotal?: string | number;
  taxAmount?: string | number;
  serviceCharge?: string | number;
  total: string | number;
  discount?: string | number;
  notes?: string | null;
  fulfillmentStatus?: string | null;
  tableNumber?: string | null;
  folioId?: string | null;
  createdAt: string;
  serverStaff?: { id: string; firstName: string; lastName: string } | null;
  items?: Array<{
    id: string;
    productName: string;
    quantity: string | number;
    unitPrice: string | number;
    subtotal?: string | number;
    taxAmount?: string | number;
    total: string | number;
    notes?: string | null;
    serviceDepartmentSnapshot?: string | null;
    serviceTypeSnapshot?: string | null;
    variantNameSnapshot?: string | null;
  }>;
  payments?: Array<{
    id: string;
    method: string;
    amount: string | number;
    status: string;
    reference?: string | null;
    paidAt?: string | null;
  }>;
  voids?: Array<{
    id: string;
    reason: string;
    authorizerId?: string | null;
    createdAt: string;
  }>;
  spaAppointments?: Array<{ id: string; appointmentNumber: string }>;
};

export type InHouseGuestRow = {
  reservationId: string;
  guestId: string;
  customerName: string;
  customerPhone?: string | null;
  roomId?: string | null;
  roomNumber: string;
  folioId?: string | null;
};

export type PromoVoucherRow = {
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

export type PosMetrics = {
  todaySales: number;
  transactionCount: number;
  servicesSold: number;
  productsSold: number;
  avgTicket: number;
  outstandingBalances: number;
  unpaidCount: number;
  walkInCount: number;
  appointmentCount: number;
  paymentMethodBreakdown: Record<string, number>;
};

export type CartItem = SpaCartLineInput & { key: string };

export type HeldTransaction = {
  id: string;
  heldAt: string;
  customerName: string;
  customerPhone: string;
  guestId: string | null;
  reservationId: string | null;
  roomId: string | null;
  folioId: string | null;
  roomNumber: string;
  linkedAppointmentId: string | null;
  cart: CartItem[];
  discountMode: 'FIXED' | 'PERCENTAGE';
  discountValue: number;
  tipAmount: number;
  notes: string;
  total: number;
};

export type DiscoverySection =
  | 'ALL'
  | 'SPA'
  | 'SALON'
  | 'BARBER'
  | 'NAILS'
  | 'CONSULTATIONS'
  | 'PRODUCTS'
  | 'PACKAGES'
  | 'MEMBERSHIPS'
  | 'APPOINTMENTS'
  | 'ORDERS'
  | 'DASHBOARD';

export type ActiveShiftInfo = {
  id: string;
  status: string;
  controlStatus?: string;
  openedAt: string;
  businessDate: string;
  cashierName: string;
  openingCash: number;
  cashSales: number;
  cashRefunds: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  totalSales: number;
  totalRefunds: number;
};

export type ShiftOverviewPayload = {
  activeShift: ActiveShiftInfo | null;
  pendingApprovalShift?: {
    id: string;
    status: string;
    controlStatus?: string | null;
    businessDate: string;
    openedAt: string;
    closedAt: string | null;
    submittedAt?: string | null;
    cashierName: string;
    expectedCash: number;
    actualCash: number | null;
    variance: number | null;
  } | null;
  breakdown: Record<string, number>;
  voidCount: number;
  outstandingCount: number;
  auditTrail: Array<{ id: string; action: string; reason?: string | null; createdAt: string }>;
  recentShifts: Array<{
    id: string;
    status: string;
    controlStatus?: string | null;
    businessDate: string;
    openedAt: string;
    closedAt: string | null;
    cashierName: string;
    openingCash: number;
    expectedCash: number;
    actualCash: number | null;
    variance: number | null;
    cashSales: number;
    cashRefunds: number;
    reasonNotes?: string | null;
  }>;
};

export type ReceiptLoyaltyInfo = {
  redeemedPoints: number;
  discountAmount: number;
  pointsEarned: number;
  tierName?: string | null;
  pointsBalance?: number | null;
} | null;

export type SplitPaymentLeg = SpaSplitPaymentInput;
