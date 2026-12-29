import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockAuth = vi.fn();
const mockStaffFindFirst = vi.fn();
const mockCorrectionFindUnique = vi.fn();
const mockTransaction = vi.fn();
const mockAssertPropertyAccess = vi.fn();
const mockNightAuditLocked = vi.fn();
const mockIsManagementPosition = vi.fn();
const mockReverseJournal = vi.fn();
const mockPostJournal = vi.fn();
const mockProcessPaymentAccounting = vi.fn();

vi.mock('@hotel-pms/db', () => ({
  default: {
    staff: { findFirst: mockStaffFindFirst },
    paymentCorrection: { findUnique: mockCorrectionFindUnique },
    $transaction: mockTransaction,
  },
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/property-access', () => ({ assertPropertyAccess: mockAssertPropertyAccess }));
vi.mock('@/lib/night-audit-guard', () => ({ isNightAuditTransactionLocked: mockNightAuditLocked }));
vi.mock('@/lib/concession-accountability', () => ({ isConcessionManagementPosition: mockIsManagementPosition }));
vi.mock('@/lib/services/general-ledger-service', () => ({
  GeneralLedgerService: {
    reverseJournal: mockReverseJournal,
    postJournal: mockPostJournal,
  },
}));
vi.mock('@/lib/services/folio-payment-accounting-service', () => ({
  FolioPaymentAccountingService: { processPaymentAccounting: mockProcessPaymentAccounting },
}));

const businessDate = new Date('2026-12-20T00:00:00.000Z');
const correction = {
  id: 'correction-1',
  status: 'REQUESTED',
  propertyId: 'property-1',
  originalPaymentId: 'payment-1',
  requestedById: 'requester-1',
  correctedMethod: 'CARD',
  correctedAmount: 100,
  supportingReference: null,
  reason: 'Correct the payment method recorded at the desk.',
};

type TestPaymentJournalLine = {
  entryId: string;
  accountId: string;
  debit: number;
  credit: number;
  description: string;
  sourceType: string;
  sourceId: string;
  entry: { id: string; status: string; nightAuditId: string | null; createdAt: Date };
};

function paymentWithOpenDeposit() {
  return {
    id: 'payment-1',
    idempotencyKey: 'dep_pay_credit-key',
    propertyId: 'property-1',
    folioId: 'folio-1',
    reservationId: null,
    eventInvoiceId: null,
    method: 'POS',
    amount: 100,
    currency: 'NGN',
    businessDate,
    status: 'COMPLETED',
    notes: null,
    terminalId: 'terminal-1',
    reference: 'deposit-1',
    authorizationCode: null,
    collectionSource: null,
    provider: null,
    providerTransactionId: null,
    providerRef: null,
    exchangeRate: 1,
    frontdeskSessionId: 'shift-1',
    frontdeskSession: { status: 'OPEN', controlStatus: 'OPEN' },
    folio: {
      status: 'OPEN',
      credits: [{
        id: 'credit-1',
        idempotencyKey: 'credit-key',
        amount: 100,
        remainingAmount: 100,
        status: 'AVAILABLE',
        businessDate,
      }],
    },
    property: { id: 'property-1', organizationId: 'organization-1', businessDate },
    refunds: [],
  };
}

function paymentJournalLine({
  entryId = 'journal-1',
  nightAuditId = null,
  debit = 100,
  credit = 0,
}: {
  entryId?: string;
  nightAuditId?: string | null;
  debit?: number;
  credit?: number;
} = {}) {
  return {
    entryId,
    accountId: debit ? 'cash-account' : 'guest-ledger-account',
    debit,
    credit,
    description: 'Payment collection',
    sourceType: 'PAYMENT',
    sourceId: 'payment-1',
    entry: { id: entryId, status: 'POSTED', nightAuditId, createdAt: businessDate },
  };
}

function transactionMock(journalLines: TestPaymentJournalLine[] = []) {
  const replacement = { id: 'replacement-1' };
  const tx = {
    paymentCorrection: {
      findUnique: vi.fn().mockResolvedValue(correction),
      update: vi.fn().mockResolvedValue({ ...correction, status: 'POSTED' }),
    },
    payment: {
      findUnique: vi.fn().mockResolvedValue(paymentWithOpenDeposit()),
      create: vi.fn().mockResolvedValue(replacement),
      update: vi.fn().mockResolvedValue({}),
    },
    journalEntryLine: {
      findMany: vi.fn().mockResolvedValue(journalLines),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    folio: { update: vi.fn().mockResolvedValue({}) },
    folioCredit: { update: vi.fn().mockResolvedValue({}) },
    frontdeskSession: { findUnique: vi.fn().mockResolvedValue(null) },
    cashAccount: { update: vi.fn().mockResolvedValue({}) },
    posCashMovement: { create: vi.fn().mockResolvedValue({}) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  mockTransaction.mockImplementation((operation) => operation(tx));
  return tx;
}

async function approveCorrection() {
  const { PATCH } = await import('./route');
  const request = new NextRequest('http://localhost/api/v1/payments/correction-1/correction', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'APPROVE' }),
  });
  return PATCH(request, { params: Promise.resolve({ id: 'correction-1' }) });
}

describe('payment correction approval accounting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'manager-1', email: 'manager@example.test' } });
    mockStaffFindFirst.mockResolvedValue({ id: 'manager-staff-1', position: 'MANAGER' });
    mockCorrectionFindUnique.mockResolvedValue(correction);
    mockAssertPropertyAccess.mockResolvedValue(undefined);
    mockNightAuditLocked.mockResolvedValue(false);
    mockIsManagementPosition.mockReturnValue(true);
    mockReverseJournal.mockResolvedValue({ id: 'reversal-journal-1' });
    mockPostJournal.mockResolvedValue({ id: 'reversal-journal-1' });
    mockProcessPaymentAccounting.mockResolvedValue(undefined);
  });

  it('approves an unjournaled offline deposit and leaves the replacement for Night Audit', async () => {
    const tx = transactionMock();
    tx.journalEntryLine.findFirst.mockResolvedValue(null);

    const response = await approveCorrection();

    expect(response.status).toBe(200);
    expect(mockReverseJournal).not.toHaveBeenCalled();
    expect(mockPostJournal).not.toHaveBeenCalled();
    expect(mockProcessPaymentAccounting).not.toHaveBeenCalled();
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'payment-1' },
      data: expect.objectContaining({ status: 'REVERSED' }),
    }));
    expect(tx.paymentCorrection.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'POSTED',
        originalJournalId: null,
        reversalJournalId: null,
        replacementJournalId: null,
        replacementPaymentId: 'replacement-1',
      }),
    }));
  });

  it('reverses and reposts a payment that already has its own journal', async () => {
    const tx = transactionMock([
      paymentJournalLine(),
      paymentJournalLine({ debit: 0, credit: 100 }),
    ]);
    tx.journalEntryLine.findFirst.mockResolvedValue({ entryId: 'replacement-journal-1' });

    const response = await approveCorrection();

    expect(response.status).toBe(200);
    expect(mockReverseJournal).toHaveBeenCalledWith(
      expect.any(Object),
      'journal-1',
      businessDate,
      expect.stringContaining('Payment method correction'),
      tx,
    );
    expect(mockProcessPaymentAccounting).toHaveBeenCalledTimes(1);
    expect(mockPostJournal).not.toHaveBeenCalled();
    expect(tx.paymentCorrection.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        originalJournalId: 'journal-1',
        reversalJournalId: 'reversal-journal-1',
        replacementJournalId: 'replacement-journal-1',
      }),
    }));
  });

  it('reverses only the payment lines when the source journal is a Night Audit aggregate', async () => {
    const tx = transactionMock([
      paymentJournalLine({ nightAuditId: 'night-audit-1' }),
      paymentJournalLine({ nightAuditId: 'night-audit-1', debit: 0, credit: 100 }),
    ]);
    tx.journalEntryLine.findFirst.mockResolvedValue({ entryId: 'replacement-journal-1' });

    const response = await approveCorrection();

    expect(response.status).toBe(200);
    expect(mockReverseJournal).not.toHaveBeenCalled();
    expect(mockPostJournal).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        sourceModule: 'MANUAL_REVERSAL',
        lines: expect.arrayContaining([
          expect.objectContaining({ debit: 0, credit: 100, sourceType: 'PAYMENT_CORRECTION_REVERSAL' }),
          expect.objectContaining({ debit: 100, credit: 0, sourceType: 'PAYMENT_CORRECTION_REVERSAL' }),
        ]),
      }),
      tx,
    );
    expect(mockProcessPaymentAccounting).toHaveBeenCalledTimes(1);
  });

  it('refuses to reverse an unbalanced payment portion of a Night Audit journal', async () => {
    const tx = transactionMock([
      paymentJournalLine({ nightAuditId: 'night-audit-1' }),
      paymentJournalLine({ nightAuditId: 'night-audit-1', debit: 0, credit: 50 }),
    ]);

    const response = await approveCorrection();

    expect(response.status).toBe(409);
    expect(mockReverseJournal).not.toHaveBeenCalled();
    expect(mockPostJournal).not.toHaveBeenCalled();
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });
});
