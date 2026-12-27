export type AuditState = 'IN_PROGRESS' | 'POSTING' | 'COMPLETED' | 'COMPLETED_WITH_EXCEPTIONS' | 'FAILED' | 'OVERDUE' | 'PENDING';

export interface PropertyData {
  id: string;
  name: string;
  businessDate: Date | string | null;
  timezone: string;
  auditStatus: string;
  lastAuditAt: Date | string | null;
  baseCurrency: string;
  requireAuditAcknowledgements: boolean;
}

export interface RoomAnalytics {
  total: number;
  occupied: number;
  available: number;
  outOfOrder: number;
}

export interface TrendData {
  businessDate: Date | string;
  totalRevenue: number | string;
  occupancy: number | string;
  adr: number | string;
  revpar: number | string;
  financialSnapshot?: any;
  closePackage?: { controlSummary?: any };
}

export interface AnalyticsData {
  revenue: number;
  payments: number;
  cashVariance: number;
  latePostings: number;
  inHouseGuests: number;
  rooms: RoomAnalytics;
  trend: TrendData[];
}

export interface OperationalData {
  arrivals: any[];
  departures: any[];
  roomReconciliation: any[];
}

export interface SystemData {
  openPosSessions: any[];
  openFrontdeskSessions: any[];
  shiftReviews?: any[];
  financialSyncConflicts: any[];
  openPosOrders: any[];
}

export interface FinancialData {
  highBalances: any[];
  pendingDiscounts: any[];
  unverifiedComplimentary: any[];
  pendingCheckInBypasses: any[];
  paymentCorrections?: any[];
  pendingCityLedgerApprovals?: any[];
  pendingGuestFolioTransfers?: any[];
  pendingGuestCreditApplications?: any[];
  pendingReinstatementApprovals?: any[];
  pendingStayTimingConcessions?: any[];
  pendingGuestServiceConcessions?: any[];
  emergencyFrontdeskOperations?: any[];
  rateVariances: any[];
  pendingNightAuditPostings?: any[];
  eventHall?: {
    pendingBillingPeriods: any[];
    unbilledEvents?: Array<{
      id: string;
      name?: string;
      customer?: string;
      startDate?: Date | string;
      hallNames?: string;
      occurrenceCountOnDate?: number;
      isRecurring?: boolean;
      estimatedAmount?: number;
    }>;
    awaitingApproval: any[];
    approvedAwaitingIssue: any[];
    missingRevenuePosting: any[];
    reviewInvoices: any[];
    postedCount: number;
    rejectedCount?: number;
    blockers: number;
    warnings: number;
  };
  guestAmenity?: {
    enabled: boolean;
    warehouse: { id: string; name: string } | null;
    guestCount: number;
    perGuestCost: number;
    estimatedCost: number;
    currency?: string;
    items: Array<{
      name: string;
      stockItemName: string | null;
      unit: string | null;
      quantityPerGuest: number;
      required: number;
      available: number;
      unitCost: number;
      estimatedCost: number;
      status: string;
    }>;
    missingItems: string[];
    shortages: Array<{ name: string; required: number; available: number; unit: string }>;
    zeroCostItems: string[];
    blockers: string[];
    warnings?: string[];
  };
}

export interface CashData {
  cashHandovers: any[];
  unverifiedTransactions: any[];
  bankDeposits: any[];
  pendingCashDrops?: any[];
}

export interface FnbData {
  metrics: Record<string, any>;
  exceptions: {
    openOrders: any[];
    openSessions: any[];
    unreviewedVoids: any[];
    cashVarianceSessions: any[];
  };
  outlets: any[];
  sessions: any[];
}

export interface SummaryData {
  blockers: number;
  warnings: number;
}

export interface NightAuditData {
  property: PropertyData;
  businessDate: string;
  currentAudit: any;
  activeAudit: any;
  lastCompletedAudit?: any;
  auditState: AuditState;
  canStartAudit: boolean;
  canResumeAudit: boolean;
  auditRecoveryAvailable?: boolean;
  auditStartBlockedReason?: string | null;
  auditPhase: string;
  auditInProgress: boolean;
  auditDue: boolean;
  isBusinessDayAudited: boolean;
  analytics: AnalyticsData;
  operational: OperationalData;
  system: SystemData;
  financial: FinancialData;
  cash: CashData;
  fnb?: FnbData;
  summary: SummaryData;
  activityFeed?: any[];
  financialSnapshot?: any;
  accounting?: {
    period?: { id: string; name: string; status: string; periodStart: string; periodEnd: string } | null;
    journal?: { postedEntryCount: number; debit: number; credit: number; difference: number; status: string };
    transactionExceptions?: number;
    refunds?: { amount: number; count: number };
    folioActivity?: Array<{ type: string; amount: number; count: number }>;
  };
  closeControl?: { status: string; snapshot?: any; hasOpeningClosingBalance: boolean; balanceProofStatus?: string; linkedJournalEntryCount?: number; package?: any };
  insights?: Array<{ severity: string; title: string; detail: string; metric: number }>;
}
