import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockResolveUser,
  mockRequireOrganizationContext,
  mockHasPermission,
  mockApplyAdvance,
  mockPostEventInvoiceRevenue,
  mockTx,
  mockPrisma,
} = vi.hoisted(() => {
  const tx = {
    property: { findUnique: vi.fn() },
    tax: { findFirst: vi.fn() },
    leaseBillingSchedule: { findFirst: vi.fn(), update: vi.fn() },
    eventInvoice: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    eventInvoiceItem: { update: vi.fn() },
    event: { findFirst: vi.fn(), update: vi.fn() },
    eventBooking: { updateMany: vi.fn() },
    folio: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    folioItem: { findFirst: vi.fn(), create: vi.fn() },
    cityLedgerInvoice: { findFirst: vi.fn(), create: vi.fn() },
    cityLedgerEntry: { create: vi.fn() },
    cityLedgerAccount: { update: vi.fn() },
    auditLog: { create: vi.fn(), findMany: vi.fn() },
  };
  const prisma = {
    ...tx,
    property: { findUnique: vi.fn() },
    leaseBillingSchedule: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    eventInvoice: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    event: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    journalEntry: { findMany: vi.fn() },
    folioItem: { findMany: vi.fn() },
    auditLog: { create: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
  };
  return {
    mockResolveUser: vi.fn(),
    mockRequireOrganizationContext: vi.fn(),
    mockHasPermission: vi.fn(),
    mockApplyAdvance: vi.fn(),
    mockPostEventInvoiceRevenue: vi.fn(),
    mockTx: tx,
    mockPrisma: prisma,
  };
});

vi.mock('@hotel-pms/db', () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

vi.mock('@/lib/resolve-user', () => ({
  resolveUser: mockResolveUser,
}));

vi.mock('@/lib/organization-access', () => ({
  requireOrganizationContext: mockRequireOrganizationContext,
}));

vi.mock('@/lib/rbac', () => ({
  hasPermission: mockHasPermission,
}));

vi.mock('@/lib/services/city-ledger-accounting-service', () => ({
  CityLedgerAccountingService: {
    applyAvailableCorporateAdvance: mockApplyAdvance,
  },
}));

vi.mock('@/lib/events/event-revenue-accounting', () => ({
  postEventInvoiceRevenue: mockPostEventInvoiceRevenue,
}));

import {
  bulkGenerateAndIssueEventInvoicesForDay,
  generateNightAuditEventInvoice,
  processNightAuditEventInvoiceAction,
  rejectNightAuditEventForDay,
} from '../lib/events/night-audit-event-actions';
import { getEventHallAuditControl } from '../lib/night-audit-service';
import { POST as eventInvoicesPOST } from '../app/api/v1/night-audit/event-invoices/route';

describe('Night Audit Event & Hall Invoice Flow', () => {
  const actor = {
    propertyId: 'prop-1',
    userId: 'auditor-1',
    userRole: 'NIGHT_AUDITOR',
  };
  const auditedDate = new Date('2026-12-03T00:00:00.000Z');

  beforeEach(() => {
    vi.clearAllMocks();
    mockTx.property.findUnique.mockResolvedValue({
      id: 'prop-1',
      organizationId: 'org-1',
      businessDate: auditedDate,
      timezone: 'UTC',
      baseCurrency: 'NGN',
    });
    mockTx.tax.findFirst.mockResolvedValue(null);
    mockTx.auditLog.create.mockResolvedValue({ id: 'log-1' });
    mockTx.auditLog.findMany.mockResolvedValue([]);
    mockPrisma.auditLog.findMany.mockResolvedValue([]);
    mockPostEventInvoiceRevenue.mockResolvedValue(true);
    mockApplyAdvance.mockResolvedValue(undefined);
  });

  it('generates, approves, and issues a due recurring lease schedule in one step', async () => {
    mockTx.leaseBillingSchedule.findFirst.mockResolvedValueOnce({
      id: 'sched-1',
      status: 'PENDING',
      amount: 150000,
      dueDate: auditedDate,
      invoiceId: null,
      lines: [
        {
          usageCount: 1,
          amount: 150000,
          segment: { rate: 150000, hall: { name: 'Grand Ballroom' } },
        },
      ],
      leaseContract: {
        id: 'lease-1',
        eventId: 'event-1',
        currency: 'NGN',
        contactName: 'Acme Corp',
        corporateAccount: { cityLedgerAccountId: 'cl-acc-1' },
      },
    });
    mockTx.eventInvoice.create.mockResolvedValueOnce({
      id: 'inv-generated-1',
      totalAmount: 150000,
    });
    const generatedDraft = {
      id: 'inv-generated-1',
      propertyId: 'prop-1',
      eventId: 'event-1',
      status: 'DRAFT',
      workflowStatus: 'SUBMITTED',
      subTotal: 150000,
      totalDiscount: 0,
      totalTax: 0,
      totalAmount: 150000,
      paidAmount: 0,
      currency: 'NGN',
      requestedDiscount: 0,
      discountReason: null,
      submittedBy: 'auditor-1',
      submittedAt: new Date(),
      folioId: null,
      cityLedgerAccountId: 'cl-acc-1',
      event: { id: 'event-1', name: 'Acme Weekly Hall', propertyId: 'prop-1', financialStatus: 'QUOTE' },
      leaseBillingSchedule: { id: 'sched-1', dueDate: auditedDate, leaseContract: { contactName: 'Acme Corp' } },
      items: [
        {
          id: 'item-1',
          description: 'Grand Ballroom lease usage (1 use)',
          category: 'HALL',
          quantity: 1,
          unitPrice: 150000,
          grossAmount: 150000,
          requestedDiscount: 0,
          discountAmount: 0,
          taxAmount: 0,
          totalPrice: 150000,
          discountReason: null,
        },
      ],
    };
    mockTx.eventInvoice.findFirst.mockResolvedValueOnce(generatedDraft);
    mockTx.eventInvoiceItem.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      ...generatedDraft.items[0],
      ...data,
    }));
    mockTx.eventInvoice.update
      .mockResolvedValueOnce({
        ...generatedDraft,
        workflowStatus: 'APPROVED',
      })
      .mockResolvedValueOnce({
        ...generatedDraft,
        status: 'ISSUED',
        workflowStatus: 'ISSUED',
      });
    mockTx.cityLedgerInvoice.findFirst.mockResolvedValueOnce(null);
    mockTx.cityLedgerInvoice.create.mockResolvedValueOnce({
      id: 'cl-inv-1',
      outstandingAmount: 150000,
      currency: 'NGN',
    });

    const result = await generateNightAuditEventInvoice(actor, {
      scheduleId: 'sched-1',
      businessDate: auditedDate,
      autoIssue: true,
    });

    expect(mockTx.leaseBillingSchedule.update).toHaveBeenCalledWith({
      where: { id: 'sched-1' },
      data: { status: 'INVOICED', invoiceId: 'inv-generated-1' },
    });
    expect(mockTx.cityLedgerAccount.update).toHaveBeenCalledWith({
      where: { id: 'cl-acc-1' },
      data: { balance: { increment: 150000 } },
    });
    expect(mockPostEventInvoiceRevenue).toHaveBeenCalledWith(
      mockTx,
      expect.objectContaining({
        propertyId: 'prop-1',
        entryDate: auditedDate,
        invoice: expect.objectContaining({ id: 'inv-generated-1', status: 'ISSUED' }),
      }),
    );
    expect(result.status).toBe('ISSUED');
    expect(result.workflowStatus).toBe('ISSUED');
  });

  it('allows Night Auditor to approve & issue an awaiting-approval guest folio invoice directly', async () => {
    const submittedInvoice = {
      id: 'inv-guest-1',
      propertyId: 'prop-1',
      eventId: 'event-guest-1',
      status: 'DRAFT',
      workflowStatus: 'SUBMITTED',
      subTotal: 80000,
      totalDiscount: 0,
      totalTax: 0,
      totalAmount: 80000,
      paidAmount: 0,
      currency: 'NGN',
      requestedDiscount: 0,
      discountReason: null,
      submittedBy: 'auditor-1', // Same user allowed under Night Audit control flow
      submittedAt: new Date(),
      folioId: 'folio-1',
      cityLedgerAccountId: null,
      event: {
        id: 'event-guest-1',
        name: 'Private Dinner',
        propertyId: 'prop-1',
        guestId: 'guest-1',
        startDate: auditedDate,
        financialStatus: 'QUOTE',
      },
      leaseBillingSchedule: null,
      items: [
        {
          id: 'item-g-1',
          description: 'Banquet Package',
          category: 'FOOD',
          quantity: 1,
          unitPrice: 80000,
          grossAmount: 80000,
          requestedDiscount: 0,
          discountAmount: 0,
          taxAmount: 0,
          totalPrice: 80000,
          discountReason: null,
        },
      ],
    };
    mockTx.eventInvoice.findFirst.mockResolvedValueOnce(submittedInvoice);
    mockTx.eventInvoiceItem.update.mockResolvedValueOnce(submittedInvoice.items[0]);
    mockTx.eventInvoice.update
      .mockResolvedValueOnce({ ...submittedInvoice, workflowStatus: 'APPROVED' })
      .mockResolvedValueOnce({ ...submittedInvoice, status: 'ISSUED', workflowStatus: 'ISSUED' });
    mockTx.folioItem.findFirst.mockResolvedValueOnce(null);

    const res = await processNightAuditEventInvoiceAction(actor, {
      action: 'approve_and_issue',
      invoiceId: 'inv-guest-1',
    });

    expect(mockTx.folioItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          folioId: 'folio-1',
          guestId: 'guest-1',
          businessDate: auditedDate,
          type: 'CHARGE',
          revenueCategory: 'FNB',
          revenueClass: 'FOOD',
          amount: 80000,
        }),
      }),
    );
    expect(mockTx.folio.update).toHaveBeenCalledWith({
      where: { id: 'folio-1' },
      data: {
        totalCharges: { increment: 80000 },
        balance: { increment: 80000 },
        version: { increment: 1 },
      },
    });
    expect(res.invoice.status).toBe('ISSUED');
    expect(res.revenuePosted).toBe(true);
  });

  it('rejects a recurring event invoice and cancels ONLY that business day booking while preserving future dates', async () => {
    mockTx.eventInvoice.findFirst.mockResolvedValueOnce({
      id: 'inv-rec-1',
      status: 'DRAFT',
      workflowStatus: 'SUBMITTED',
      paidAmount: 0,
      eventId: 'event-rec-1',
      leaseBillingSchedule: {
        id: 'sched-rec-1',
        leaseContract: { eventId: 'event-rec-1' },
      },
    });
    mockTx.leaseBillingSchedule.findFirst.mockResolvedValueOnce({
      id: 'sched-rec-1',
      status: 'INVOICED',
      invoiceId: 'inv-rec-1',
      invoice: { id: 'inv-rec-1', status: 'VOID' },
      leaseContract: { eventId: 'event-rec-1' },
    });
    mockTx.event.findFirst.mockResolvedValueOnce({
      id: 'event-rec-1',
      status: 'CONFIRMED',
      bookings: [
        { id: 'book-today', startTime: new Date('2026-12-03T10:00:00Z'), status: 'ACTIVE' },
        { id: 'book-next-week', startTime: new Date('2026-12-10T10:00:00Z'), status: 'ACTIVE' },
      ],
    });

    const outcome = await rejectNightAuditEventForDay(actor, {
      invoiceId: 'inv-rec-1',
      businessDate: auditedDate,
      reason: 'Client cancelled today session',
    });

    expect(mockTx.eventInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv-rec-1' },
        data: expect.objectContaining({
          status: 'VOID',
          workflowStatus: 'REJECTED',
          rejectionReason: 'Client cancelled today session',
        }),
      }),
    );
    expect(mockTx.leaseBillingSchedule.update).toHaveBeenCalledWith({
      where: { id: 'sched-rec-1' },
      data: { status: 'VOID' },
    });
    expect(mockTx.eventBooking.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['book-today'] } },
      data: {
        status: 'CANCELLED',
        isException: true,
        cancellationReason: 'Client cancelled today session',
      },
    });
    // Future occurrence Dec 10 remains active so parent recurring Event stays CONFIRMED
    expect(mockTx.event.update).not.toHaveBeenCalled();
    expect(outcome.cancelledBookingsCount).toBe(1);
    expect(outcome.cancelledWholeEvent).toBe(false);
  });

  it('cancels the parent single-day Event when rejecting its invoice leaves zero active bookings', async () => {
    mockTx.eventInvoice.findFirst.mockResolvedValueOnce({
      id: 'inv-single-1',
      status: 'DRAFT',
      workflowStatus: 'SUBMITTED',
      paidAmount: 0,
      eventId: 'event-single-1',
      leaseBillingSchedule: null,
    });
    mockTx.event.findFirst.mockResolvedValueOnce({
      id: 'event-single-1',
      status: 'CONFIRMED',
      bookings: [
        { id: 'book-single', startTime: new Date('2026-12-03T14:00:00Z'), status: 'ACTIVE' },
      ],
    });

    const outcome = await rejectNightAuditEventForDay(actor, {
      invoiceId: 'inv-single-1',
      businessDate: auditedDate,
      reason: 'Event postponed indefinitely',
    });

    expect(mockTx.event.update).toHaveBeenCalledWith({
      where: { id: 'event-single-1' },
      data: { status: 'CANCELLED' },
    });
    expect(outcome.cancelledWholeEvent).toBe(true);
  });

  it('includes recurring EventBooking occurrences on businessDate in getEventHallAuditControl blockers', async () => {
    mockPrisma.property.findUnique.mockResolvedValueOnce({
      timezone: 'UTC',
      businessDate: auditedDate,
    });
    mockPrisma.leaseBillingSchedule.findMany.mockResolvedValueOnce([]);
    mockPrisma.leaseBillingSchedule.count.mockResolvedValueOnce(1);
    mockPrisma.eventInvoice.findMany.mockResolvedValueOnce([
      {
        id: 'inv-recurring-occ',
        status: 'DRAFT',
        workflowStatus: 'SUBMITTED',
        subTotal: 50000,
        totalDiscount: 0,
        totalTax: 0,
        totalAmount: 50000,
        paidAmount: 0,
        currency: 'NGN',
        requestedDiscount: 0,
        discountReason: null,
        rejectionReason: null,
        submittedAt: new Date(),
        approvedAt: null,
        rejectedAt: null,
        issuedAt: null,
        createdAt: new Date(),
        folioId: null,
        cityLedgerAccountId: 'cl-1',
        event: {
          id: 'ev-rec',
          name: 'Recurring Summit',
          status: 'CONFIRMED',
          contactName: 'Corp',
          startDate: new Date('2026-11-26T09:00:00Z'), // started last week!
          endDate: new Date('2026-12-10T17:00:00Z'),
          recurrenceRule: { frequency: 'WEEKLY' },
          guest: null,
          corporateAccount: { name: 'Corp Ltd' },
          bookings: [
            {
              id: 'b-today',
              startTime: new Date('2026-12-03T09:00:00Z'),
              endTime: new Date('2026-12-03T17:00:00Z'),
              status: 'ACTIVE',
              hall: { name: 'Hall A' },
            },
          ],
        },
        items: [],
        leaseBillingSchedule: null,
      },
    ]);
    mockPrisma.event.findMany.mockResolvedValueOnce([]);
    mockPrisma.journalEntry.findMany.mockResolvedValueOnce([]);

    const control = await getEventHallAuditControl(
      { userId: 'auditor-1', propertyIds: ['prop-1'], organizationId: 'org-1' } as never,
      'prop-1',
      auditedDate,
    );

    expect(control.awaitingApproval).toHaveLength(1);
    expect(control.blockers).toBe(1);
    expect(control.rejectedCount).toBe(1);
    expect(control.reviewInvoices[0].isRecurring).toBe(true);
    expect(control.reviewInvoices[0].bookingsOnDateCount).toBe(1);
  });

  it('keeps subsequent recurring event occurrences unbilled when prior day invoice is date-scoped', async () => {
    const week3Date = new Date('2026-12-17T00:00:00.000Z');
    mockPrisma.property.findUnique.mockResolvedValueOnce({
      timezone: 'UTC',
      businessDate: week3Date,
    });
    mockPrisma.leaseBillingSchedule.findMany.mockResolvedValueOnce([]);
    mockPrisma.leaseBillingSchedule.count.mockResolvedValueOnce(0);
    mockPrisma.eventInvoice.findMany.mockResolvedValueOnce([
      {
        id: 'inv-week2-only',
        status: 'ISSUED',
        workflowStatus: 'ISSUED',
        subTotal: 100000,
        totalDiscount: 0,
        totalTax: 0,
        totalAmount: 100000,
        paidAmount: 0,
        currency: 'NGN',
        requestedDiscount: 0,
        discountReason: null,
        rejectionReason: null,
        submittedAt: new Date(),
        approvedAt: new Date(),
        rejectedAt: null,
        issuedAt: new Date(),
        createdAt: new Date(),
        folioId: null,
        cityLedgerAccountId: 'cl-1',
        event: {
          id: 'ev-rec-multi',
          name: 'Weekly Church Service',
          status: 'CONFIRMED',
          contactName: 'Pastor',
          startDate: new Date('2026-12-03T09:00:00Z'),
          endDate: new Date('2026-12-24T12:00:00Z'),
          recurrenceRule: { frequency: 'WEEKLY' },
          guest: null,
          corporateAccount: { name: 'Grace Assembly' },
          bookings: [
            {
              id: 'b-week3',
              startTime: new Date('2026-12-17T09:00:00Z'),
              endTime: new Date('2026-12-17T12:00:00Z'),
              status: 'ACTIVE',
              hall: { name: 'Main Hall' },
            },
          ],
        },
        items: [],
        leaseBillingSchedule: null,
      },
    ]);
    mockPrisma.event.findMany.mockResolvedValueOnce([
      {
        id: 'ev-rec-multi',
        name: 'Weekly Church Service',
        contactName: 'Pastor',
        startDate: new Date('2026-12-03T09:00:00Z'),
        endDate: new Date('2026-12-24T12:00:00Z'),
        recurrenceRule: { frequency: 'WEEKLY' },
        guest: null,
        corporateAccount: { name: 'Grace Assembly' },
        banquetPackage: null,
        bookings: [
          {
            id: 'b-week3',
            startTime: new Date('2026-12-17T09:00:00Z'),
            endTime: new Date('2026-12-17T12:00:00Z'),
            hall: { name: 'Main Hall', rate: 100000 },
            equipmentBookings: [],
          },
        ],
        invoices: [{ id: 'inv-week2-only' }],
        leaseContract: null,
      },
    ]);
    // Week 2 invoice was explicitly scoped to 2026-12-10
    mockPrisma.auditLog.findMany.mockResolvedValueOnce([
      {
        resourceId: 'inv-week2-only',
        newValue: { businessDate: '2026-12-10', scopedToBusinessDate: true },
      },
    ]);
    mockPrisma.journalEntry.findMany.mockResolvedValueOnce([]);

    const control = await getEventHallAuditControl(
      { userId: 'auditor-1', propertyIds: ['prop-1'], organizationId: 'org-1' } as never,
      'prop-1',
      week3Date,
    );

    expect(control.reviewInvoices).toHaveLength(0);
    expect(control.unbilledEvents).toHaveLength(1);
    expect(control.unbilledEvents[0]).toMatchObject({
      id: 'ev-rec-multi',
      estimatedAmount: 100000,
      isRecurring: true,
    });
    expect(control.blockers).toBe(1);
  });

  it('batch generates and issues all pending recurring schedules in one action', async () => {
    mockPrisma.property.findUnique.mockResolvedValueOnce({
      id: 'prop-1',
      businessDate: auditedDate,
      timezone: 'UTC',
    });
    mockPrisma.leaseBillingSchedule.findMany.mockResolvedValueOnce([{ id: 'sched-batch-1' }]);
    mockPrisma.event.findMany.mockResolvedValueOnce([]);
    mockTx.leaseBillingSchedule.findFirst.mockResolvedValueOnce({
      id: 'sched-batch-1',
      status: 'PENDING',
      amount: 75000,
      dueDate: auditedDate,
      invoiceId: null,
      lines: [
        { usageCount: 1, amount: 75000, segment: { rate: 75000, hall: { name: 'Emerald Hall' } } },
      ],
      leaseContract: {
        id: 'lease-batch-1',
        eventId: 'event-batch-1',
        currency: 'NGN',
        contactName: 'Beta Ltd',
        corporateAccount: { cityLedgerAccountId: 'cl-batch-1' },
      },
    });
    mockTx.eventInvoice.create.mockResolvedValueOnce({ id: 'inv-batch-1', totalAmount: 75000 });
    const draft = {
      id: 'inv-batch-1',
      propertyId: 'prop-1',
      eventId: 'event-batch-1',
      status: 'DRAFT',
      workflowStatus: 'SUBMITTED',
      subTotal: 75000,
      totalDiscount: 0,
      totalTax: 0,
      totalAmount: 75000,
      paidAmount: 0,
      currency: 'NGN',
      requestedDiscount: 0,
      discountReason: null,
      submittedBy: 'auditor-1',
      submittedAt: new Date(),
      folioId: null,
      cityLedgerAccountId: 'cl-batch-1',
      event: { id: 'event-batch-1', name: 'Beta Lease', propertyId: 'prop-1', financialStatus: 'QUOTE' },
      leaseBillingSchedule: { id: 'sched-batch-1', dueDate: auditedDate, leaseContract: { contactName: 'Beta Ltd' } },
      items: [
        {
          id: 'item-b-1',
          description: 'Emerald Hall',
          category: 'HALL',
          quantity: 1,
          unitPrice: 75000,
          grossAmount: 75000,
          requestedDiscount: 0,
          discountAmount: 0,
          taxAmount: 0,
          totalPrice: 75000,
          discountReason: null,
        },
      ],
    };
    mockTx.eventInvoice.findFirst.mockResolvedValueOnce(draft);
    mockTx.eventInvoiceItem.update.mockResolvedValueOnce(draft.items[0]);
    mockTx.eventInvoice.update
      .mockResolvedValueOnce({ ...draft, workflowStatus: 'APPROVED' })
      .mockResolvedValueOnce({ ...draft, status: 'ISSUED', workflowStatus: 'ISSUED' });
    mockTx.cityLedgerInvoice.findFirst.mockResolvedValueOnce(null);
    mockTx.cityLedgerInvoice.create.mockResolvedValueOnce({
      id: 'cl-inv-b-1',
      outstandingAmount: 75000,
      currency: 'NGN',
    });

    const summary = await bulkGenerateAndIssueEventInvoicesForDay(actor, {
      businessDate: auditedDate,
    });

    expect(summary).toMatchObject({
      processedCount: 1,
      scheduleCount: 1,
      eventCount: 0,
      totalAmount: 75000,
      failed: [],
    });
  });

  it('rejects unauthenticated callers on POST /api/v1/night-audit/event-invoices', async () => {
    mockResolveUser.mockResolvedValueOnce(null);
    const req = new NextRequest('http://localhost/api/v1/night-audit/event-invoices', {
      method: 'POST',
      body: JSON.stringify({ propertyId: 'prop-1', action: 'generate_and_issue', scheduleId: 'sched-1' }),
    });
    const res = await eventInvoicesPOST(req);
    expect(res.status).toBe(401);
  });
});
