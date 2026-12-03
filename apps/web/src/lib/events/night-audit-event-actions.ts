import { prisma } from '@hotel-pms/db';
import type { Prisma } from '@hotel-pms/db';
import { getNextBusinessDate, getPropertyBusinessDate } from '@/lib/date-utils';
import { CityLedgerAccountingService } from '@/lib/services/city-ledger-accounting-service';
import { postEventInvoiceRevenue } from './event-revenue-accounting';

type Tx = Prisma.TransactionClient;

export interface NightAuditActorContext {
  propertyId: string;
  userId: string;
  userRole: string;
}

interface DiscountReviewInput {
  discountAmount?: number;
  discountReason?: string;
  lineDiscounts?: Record<string, number>;
  lineReasons?: Record<string, string>;
}

type ScopedDateLogRow = {
  resourceId: string;
  newValue: unknown;
};

function extractScopedBusinessDateMap(logs: ScopedDateLogRow[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const log of logs) {
    if (!log.newValue || typeof log.newValue !== 'object' || Array.isArray(log.newValue)) continue;
    const record = log.newValue as Record<string, unknown>;
    if (record.scopedToBusinessDate === true && typeof record.businessDate === 'string') {
      map.set(log.resourceId, record.businessDate.slice(0, 10));
    }
  }
  return map;
}

async function writeEventInvoiceAuditLog(
  tx: Tx,
  actor: NightAuditActorContext,
  organizationId: string,
  resource: string,
  resourceId: string,
  action: string,
  previousValue: unknown,
  newValue: unknown,
) {
  await tx.auditLog.create({
    data: {
      organizationId,
      propertyId: actor.propertyId,
      userId: actor.userId,
      userRole: actor.userRole,
      action,
      resource,
      resourceId,
      previousValue: JSON.parse(JSON.stringify(previousValue)),
      newValue: JSON.parse(JSON.stringify(newValue)),
      requestId: crypto.randomUUID(),
    },
  });
}

async function fetchScopedInvoice(tx: Tx, invoiceId: string, propertyId: string) {
  const invoice = await tx.eventInvoice.findFirst({
    where: {
      id: invoiceId,
      OR: [{ propertyId }, { event: { propertyId } }],
    },
    include: {
      items: { orderBy: { id: 'asc' } },
      event: true,
      leaseBillingSchedule: {
        include: {
          leaseContract: true,
        },
      },
    },
  });
  if (!invoice) {
    throw new Error('Event invoice not found for this property.');
  }
  return invoice;
}

type ScopedInvoiceRecord = Awaited<ReturnType<typeof fetchScopedInvoice>>;

function resolveEffectiveRecognitionDate(
  invoice: Pick<ScopedInvoiceRecord, 'event' | 'leaseBillingSchedule'>,
  timezone: string,
  currentBusinessDate: Date,
): Date {
  const rawServiceDate = invoice.leaseBillingSchedule
    ? invoice.leaseBillingSchedule.dueDate
    : invoice.event?.startDate
      ? getPropertyBusinessDate(timezone, invoice.event.startDate)
      : currentBusinessDate;

  // Never post newly issued invoice revenue into an already-closed prior date;
  // capture due or overdue business-day event revenue on the audited day.
  if (rawServiceDate.getTime() <= currentBusinessDate.getTime()) {
    return currentBusinessDate;
  }
  return rawServiceDate;
}

async function approveInvoiceInTx(
  tx: Tx,
  actor: NightAuditActorContext,
  organizationId: string,
  invoice: ScopedInvoiceRecord,
  input: DiscountReviewInput = {},
): Promise<ScopedInvoiceRecord> {
  if (invoice.status === 'VOID') {
    throw new Error('Voided event invoices cannot be approved.');
  }
  if (invoice.workflowStatus === 'APPROVED' || invoice.workflowStatus === 'ISSUED') {
    return invoice;
  }
  if (!['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'REJECTED'].includes(invoice.workflowStatus)) {
    throw new Error(`Event invoice cannot be approved from workflow state ${invoice.workflowStatus}.`);
  }

  const grossTotal = invoice.items.reduce(
    (sum, item) => sum + Number(item.grossAmount || item.totalPrice),
    0,
  );
  const requestedByLine = new Map(
    invoice.items.map((item) => [item.id, Number(item.requestedDiscount || 0)]),
  );
  const requestedTotal = invoice.items.reduce(
    (sum, item) => sum + (requestedByLine.get(item.id) || 0),
    0,
  );

  const hasExplicitLineDiscounts = Boolean(
    input.lineDiscounts && Object.keys(input.lineDiscounts).length > 0,
  );
  const legacyTotal = Number(
    input.discountAmount ?? invoice.requestedDiscount ?? invoice.totalDiscount ?? 0,
  );
  if (!Number.isFinite(legacyTotal) || legacyTotal < 0 || legacyTotal > grossTotal) {
    throw new Error('Discount must be between zero and the invoice gross amount.');
  }

  const explicitLineTotal = hasExplicitLineDiscounts
    ? Object.values(input.lineDiscounts!).reduce((sum, val) => sum + Number(val || 0), 0)
    : null;
  const discount = explicitLineTotal == null ? legacyTotal : explicitLineTotal;
  if (!Number.isFinite(discount) || discount < 0 || discount > grossTotal) {
    throw new Error('Approved discounts must be between zero and the invoice gross amount.');
  }

  const tax = await tx.tax.findFirst({
    where: {
      propertyId: actor.propertyId,
      isActive: true,
      OR: [{ code: 'VAT' }, { name: { contains: 'VAT', mode: 'insensitive' } }],
    },
    orderBy: { createdAt: 'asc' },
  });

  const taxableSubtotal = Math.max(0, grossTotal - discount);
  const taxRate = tax?.type === 'PERCENTAGE' ? Number(tax.rate) / 100 : 0;
  const taxAmount =
    tax?.type === 'FLAT' ? Math.max(0, Number(tax.rate)) : taxableSubtotal * taxRate;

  const updatedItems = [];
  for (const item of invoice.items) {
    const gross = Number(item.grossAmount || item.totalPrice);
    const requestedLineDiscount = requestedByLine.get(item.id) || 0;
    const lineDiscount = hasExplicitLineDiscounts
      ? Number(input.lineDiscounts?.[item.id] || 0)
      : requestedTotal > 0
        ? legacyTotal * (requestedLineDiscount / requestedTotal)
        : grossTotal
          ? legacyTotal * (gross / grossTotal)
          : 0;
    if (!Number.isFinite(lineDiscount) || lineDiscount < 0 || lineDiscount > gross) {
      throw new Error(`Discount for ${item.description} is invalid.`);
    }
    const lineTax = taxableSubtotal
      ? taxAmount * ((gross - lineDiscount) / taxableSubtotal)
      : 0;
    const updatedItem = await tx.eventInvoiceItem.update({
      where: { id: item.id },
      data: {
        discountAmount: lineDiscount,
        requestedDiscount: requestedLineDiscount,
        taxAmount: lineTax,
        totalPrice: gross - lineDiscount + lineTax,
        taxId: tax?.id ?? null,
        discountReason:
          input.lineReasons?.[item.id]?.trim() ||
          input.discountReason?.trim() ||
          item.discountReason ||
          null,
        discountApprovedBy: actor.userId,
        discountApprovedAt: new Date(),
        discountStatus: 'APPROVED',
      },
    });
    updatedItems.push(updatedItem);
  }

  const now = new Date();
  const approved = await tx.eventInvoice.update({
    where: { id: invoice.id },
    data: {
      subTotal: taxableSubtotal,
      totalDiscount: discount,
      totalTax: taxAmount,
      totalAmount: taxableSubtotal + taxAmount,
      requestedDiscount: discount,
      discountReason: input.discountReason?.trim() || invoice.discountReason || null,
      workflowStatus: 'APPROVED',
      submittedBy: invoice.submittedBy || actor.userId,
      submittedAt: invoice.submittedAt || now,
      reviewedBy: actor.userId,
      reviewedAt: now,
      approvedBy: actor.userId,
      approvedAt: now,
      rejectedBy: null,
      rejectedAt: null,
      rejectionReason: null,
      version: { increment: 1 },
    },
    include: {
      items: { orderBy: { id: 'asc' } },
      event: true,
      leaseBillingSchedule: { include: { leaseContract: true } },
    },
  });

  await writeEventInvoiceAuditLog(
    tx,
    actor,
    organizationId,
    'EventInvoice',
    invoice.id,
    'NIGHT_AUDIT_EVENT_INVOICE_APPROVED',
    {
      workflowStatus: invoice.workflowStatus,
      totalAmount: Number(invoice.totalAmount),
      totalDiscount: Number(invoice.totalDiscount),
    },
    {
      workflowStatus: 'APPROVED',
      totalAmount: Number(approved.totalAmount),
      totalDiscount: Number(approved.totalDiscount),
    },
  );

  return {
    ...approved,
    items: updatedItems.length ? updatedItems : approved.items,
  };
}

async function issueInvoiceInTx(
  tx: Tx,
  actor: NightAuditActorContext,
  property: { id: string; organizationId: string; businessDate: Date | null; timezone: string },
  invoice: ScopedInvoiceRecord,
) {
  if (invoice.status === 'VOID') {
    throw new Error('Voided event invoices cannot be issued.');
  }
  if (
    ['ISSUED', 'PARTIAL', 'PAID'].includes(invoice.status) &&
    invoice.workflowStatus === 'ISSUED'
  ) {
    return invoice;
  }
  if (invoice.workflowStatus !== 'APPROVED') {
    throw new Error('Event invoice must be approved before it can be issued.');
  }
  if (!['DRAFT', 'UNPAID'].includes(invoice.status)) {
    throw new Error(`Event invoice cannot be issued from status ${invoice.status}.`);
  }

  const businessDate =
    property.businessDate || getPropertyBusinessDate(property.timezone, new Date());
  const revenueDate = resolveEffectiveRecognitionDate(invoice, property.timezone, businessDate);
  const outstandingAmount = Math.max(0, Number(invoice.totalAmount) - Number(invoice.paidAmount));
  const operationId = `EVENT-INV-${invoice.id}`;

  const lines = invoice.items.map((item) => ({
    item,
    gross: Number(item.grossAmount || item.totalPrice),
    discount: Number(item.discountAmount || 0),
    tax: Number(item.taxAmount || 0),
    category: String(item.category || 'OTHER').toUpperCase(),
  }));

  if (
    outstandingAmount > 0 &&
    invoice.cityLedgerAccountId &&
    (invoice.event?.propertyId === actor.propertyId || invoice.propertyId === actor.propertyId)
  ) {
    const accountId = invoice.cityLedgerAccountId;
    const invoiceNumber = `INV-${invoice.id.substring(0, 8).toUpperCase()}`;
    const existingCityInvoice = await tx.cityLedgerInvoice.findFirst({
      where: { eventInvoiceId: invoice.id },
    });

    let cityInvoice = existingCityInvoice;
    if (!cityInvoice) {
      cityInvoice = await tx.cityLedgerInvoice.create({
        data: {
          propertyId: actor.propertyId,
          accountId,
          eventInvoiceId: invoice.id,
          invoiceNumber,
          issueDate: businessDate,
          dueDate: businessDate,
          description: `Event Billing for ${invoice.event?.name || invoice.leaseBillingSchedule?.leaseContract?.contactName || 'Hall Lease'}`,
          amount: invoice.totalAmount,
          outstandingAmount,
          paidAmount: invoice.paidAmount,
          currency: invoice.currency,
          createdBy: actor.userId,
        },
      });
      await tx.cityLedgerEntry.create({
        data: {
          accountId,
          propertyId: actor.propertyId,
          amount: outstandingAmount,
          currency: invoice.currency,
          type: 'TRANSFER_IN',
          status: 'OPEN',
          reference: invoiceNumber,
          reason: `Event invoice ${invoice.id} (Night Audit)`,
          invoiceId: cityInvoice.id,
          createdBy: actor.userId,
        },
      });
      await tx.cityLedgerAccount.update({
        where: { id: accountId },
        data: { balance: { increment: outstandingAmount } },
      });
    }

    if (cityInvoice && Number(cityInvoice.outstandingAmount) > 0.01) {
      await CityLedgerAccountingService.applyAvailableCorporateAdvance(tx, {
        propertyId: actor.propertyId,
        organizationId: property.organizationId,
        staffId: actor.userId,
        accountId,
        invoiceId: cityInvoice.id,
        amount: Number(cityInvoice.outstandingAmount),
        currency: cityInvoice.currency,
        businessDate,
        eventInvoiceId: invoice.id,
      });
    }

    if (revenueDate.getTime() <= businessDate.getTime()) {
      await postEventInvoiceRevenue(tx, {
        propertyId: actor.propertyId,
        organizationId: property.organizationId,
        userId: actor.userId,
        entryDate: revenueDate,
        invoice: { ...invoice, status: 'ISSUED' },
      });
    }
  } else if (outstandingAmount > 0 && invoice.folioId) {
    let guestId = invoice.event?.guestId ?? null;
    if (!guestId) {
      const folio = await tx.folio.findUnique({
        where: { id: invoice.folioId },
        select: { guestId: true },
      });
      guestId = folio?.guestId ?? null;
    }
    if (!guestId) {
      throw new Error('Individual event invoice is missing its guest profile.');
    }

    const existingFolioCharge = await tx.folioItem.findFirst({
      where: {
        folioId: invoice.folioId,
        operationId: { startsWith: `${operationId}-` },
        voidedAt: null,
      },
      select: { id: true },
    });

    if (!existingFolioCharge) {
      for (const line of lines) {
        const base = {
          folioId: invoice.folioId,
          guestId,
          businessDate: revenueDate,
          source: 'OTHER' as const,
          revenueCategory: line.category === 'FOOD' ? ('FNB' as const) : ('OTHER' as const),
          revenueClass: line.category,
          currency: invoice.currency,
          postedBy: actor.userId,
        };
        if (line.gross > 0) {
          await tx.folioItem.create({
            data: {
              ...base,
              type: 'CHARGE',
              description: line.item.description,
              quantity: line.item.quantity,
              unitAmount: line.gross,
              amount: line.gross,
              baseAmount: line.gross,
              operationId: `${operationId}-CHARGE-${line.item.id}`,
            },
          });
        }
        if (line.tax > 0) {
          await tx.folioItem.create({
            data: {
              ...base,
              type: 'TAX',
              description: `${line.item.description} tax`,
              quantity: 1,
              unitAmount: line.tax,
              amount: line.tax,
              baseAmount: line.tax,
              operationId: `${operationId}-TAX-${line.item.id}`,
            },
          });
        }
        if (line.discount > 0) {
          await tx.folioItem.create({
            data: {
              ...base,
              type: 'DISCOUNT',
              description: `${line.item.description} discount`,
              quantity: 1,
              unitAmount: -line.discount,
              amount: -line.discount,
              baseAmount: -line.discount,
              operationId: `${operationId}-DISCOUNT-${line.item.id}`,
            },
          });
        }
      }

      const gross = lines.reduce((sum, line) => sum + line.gross, 0);
      const tax = lines.reduce((sum, line) => sum + line.tax, 0);
      const discount = lines.reduce((sum, line) => sum + line.discount, 0);
      await tx.folio.update({
        where: { id: invoice.folioId },
        data: {
          totalCharges: { increment: gross + tax - discount },
          balance: { increment: outstandingAmount },
          version: { increment: 1 },
        },
      });
    }
  } else if (outstandingAmount > 0) {
    throw new Error('Event invoice must link to a guest folio or corporate city ledger before issuance.');
  }

  const now = new Date();
  const issued = await tx.eventInvoice.update({
    where: { id: invoice.id },
    data: {
      status: 'ISSUED',
      workflowStatus: 'ISSUED',
      issuedBy: actor.userId,
      issuedAt: now,
      version: { increment: 1 },
    },
    include: {
      items: { orderBy: { id: 'asc' } },
      event: true,
      leaseBillingSchedule: { include: { leaseContract: true } },
    },
  });

  if (invoice.eventId && invoice.event?.financialStatus === 'QUOTE') {
    await tx.event.update({
      where: { id: invoice.eventId },
      data: {
        financialStatus: invoice.cityLedgerAccountId ? 'AR_OUTSTANDING' : 'DEPOSIT_DUE',
      },
    });
  }

  await writeEventInvoiceAuditLog(
    tx,
    actor,
    property.organizationId,
    'EventInvoice',
    invoice.id,
    'NIGHT_AUDIT_EVENT_INVOICE_ISSUED',
    { status: invoice.status, workflowStatus: invoice.workflowStatus },
    {
      status: 'ISSUED',
      workflowStatus: 'ISSUED',
      businessDate: revenueDate.toISOString().slice(0, 10),
      revenueDate: revenueDate.toISOString().slice(0, 10),
      totalAmount: Number(issued.totalAmount),
      totalDiscount: Number(issued.totalDiscount),
    },
  );

  return issued;
}

/**
 * Generates an Event Invoice during Night Audit for either a due recurring
 * LeaseBillingSchedule or an active Event occurring on the audited business date.
 * Optionally approves and issues it immediately so revenue is captured on the
 * business day without waiting for Accountant/Cashier sign-off.
 */
export async function generateNightAuditEventInvoice(
  actor: NightAuditActorContext,
  input: {
    scheduleId?: string;
    eventId?: string;
    businessDate?: Date;
    autoIssue?: boolean;
  },
) {
  if (!input.scheduleId && !input.eventId) {
    throw new Error('Either scheduleId or eventId is required to generate an event invoice.');
  }

  return prisma.$transaction(
    async (tx) => {
      const property = await tx.property.findUnique({
        where: { id: actor.propertyId },
        select: { id: true, organizationId: true, businessDate: true, timezone: true, baseCurrency: true },
      });
      if (!property) throw new Error('Property not found.');

      const targetDate =
        input.businessDate ||
        property.businessDate ||
        getPropertyBusinessDate(property.timezone, new Date());
      const nextDate = getNextBusinessDate(targetDate);

      let createdInvoiceId: string;

      if (input.scheduleId) {
        const schedule = await tx.leaseBillingSchedule.findFirst({
          where: {
            id: input.scheduleId,
            leaseContract: { propertyId: actor.propertyId },
          },
          include: {
            lines: { include: { segment: { include: { hall: true } } } },
            leaseContract: {
              include: {
                corporateAccount: { include: { cityLedgerAccount: true } },
              },
            },
          },
        });
        if (!schedule) throw new Error('Recurring billing schedule not found for this property.');
        if (schedule.invoiceId) {
          createdInvoiceId = schedule.invoiceId;
        } else {
          if (schedule.status !== 'PENDING') {
            throw new Error(`Cannot generate invoice for schedule in status ${schedule.status}.`);
          }
          const cityLedgerAccountId = schedule.leaseContract.corporateAccount?.cityLedgerAccountId;
          if (!cityLedgerAccountId) {
            throw new Error(`Lease ${schedule.leaseContract.id} has no City Ledger account.`);
          }

          const tax = await tx.tax.findFirst({
            where: {
              propertyId: actor.propertyId,
              isActive: true,
              OR: [{ code: 'VAT' }, { name: { contains: 'VAT', mode: 'insensitive' } }],
            },
            orderBy: { createdAt: 'asc' },
          });
          const subTotal = Number(schedule.amount);
          const totalTax =
            tax?.type === 'PERCENTAGE'
              ? (subTotal * Number(tax.rate)) / 100
              : tax?.type === 'FLAT'
                ? Number(tax.rate)
                : 0;
          const items = schedule.lines.map((line) => {
            const gross = Number(line.amount);
            const lineTax = subTotal ? (totalTax * gross) / subTotal : 0;
            return {
              description: `${line.segment.hall.name} lease usage (${line.usageCount} use${line.usageCount === 1 ? '' : 's'})`,
              category: 'HALL',
              quantity: line.usageCount,
              unitPrice: line.segment.rate,
              grossAmount: gross,
              discountAmount: 0,
              requestedDiscount: 0,
              discountStatus: 'APPROVED',
              taxAmount: lineTax,
              totalPrice: gross + lineTax,
              taxId: tax?.id,
            };
          });

          const created = await tx.eventInvoice.create({
            data: {
              propertyId: actor.propertyId,
              eventId: schedule.leaseContract.eventId,
              subTotal,
              totalDiscount: 0,
              totalTax,
              totalAmount: subTotal + totalTax,
              paidAmount: 0,
              currency: schedule.leaseContract.currency,
              status: 'DRAFT',
              workflowStatus: 'SUBMITTED',
              submittedBy: actor.userId,
              submittedAt: new Date(),
              requestedDiscount: 0,
              cityLedgerAccountId,
              leaseBillingSchedule: { connect: { id: schedule.id } },
              items: { create: items },
            },
          });

          await tx.leaseBillingSchedule.update({
            where: { id: schedule.id },
            data: { status: 'INVOICED', invoiceId: created.id },
          });

          await writeEventInvoiceAuditLog(
            tx,
            actor,
            property.organizationId,
            'EventInvoice',
            created.id,
            'NIGHT_AUDIT_EVENT_INVOICE_GENERATED',
            { scheduleId: schedule.id, status: 'PENDING' },
            {
              scheduleId: schedule.id,
              businessDate: targetDate.toISOString().slice(0, 10),
              status: 'DRAFT',
              workflowStatus: 'SUBMITTED',
              totalAmount: Number(created.totalAmount),
            },
          );
          createdInvoiceId = created.id;
        }
      } else {
        const targetDateStr = targetDate.toISOString().slice(0, 10);
        const event = await tx.event.findFirst({
          where: { id: input.eventId!, propertyId: actor.propertyId },
          include: {
            bookings: {
              where: {
                status: { not: 'CANCELLED' },
                startTime: { gte: new Date(targetDate.getTime() - 86400000), lt: new Date(nextDate.getTime() + 86400000) },
              },
              include: {
                hall: true,
                equipmentBookings: { include: { equipment: true } },
              },
            },
            banquetPackage: true,
            corporateAccount: { include: { cityLedgerAccount: true } },
            invoices: {
              where: { status: { not: 'VOID' } },
              orderBy: { createdAt: 'desc' },
              select: { id: true },
            },
          },
        });
        if (!event) throw new Error('Event not found for this property.');
        if (event.status === 'CANCELLED') {
          throw new Error('Cancelled events cannot be invoiced.');
        }

        const existingInvoiceIds = event.invoices.map((inv) => inv.id);
        const existingScopedLogs = existingInvoiceIds.length
          ? await tx.auditLog.findMany({
              where: {
                propertyId: actor.propertyId,
                resource: 'EventInvoice',
                action: 'NIGHT_AUDIT_EVENT_INVOICE_GENERATED',
                resourceId: { in: existingInvoiceIds },
              },
              select: { resourceId: true, newValue: true },
            })
          : [];
        const scopedDateByInvoiceId = extractScopedBusinessDateMap(existingScopedLogs);
        const coveringInvoice = event.invoices.find(
          (inv) =>
            !scopedDateByInvoiceId.has(inv.id) ||
            scopedDateByInvoiceId.get(inv.id) === targetDateStr,
        );

        if (coveringInvoice) {
          createdInvoiceId = coveringInvoice.id;
        } else {
          const dayBookings = event.bookings.filter(
            (booking) =>
              getPropertyBusinessDate(property.timezone, booking.startTime).getTime() ===
              targetDate.getTime(),
          );
          if (!dayBookings.length) {
            throw new Error('This event has no active hall booking on the audited business date.');
          }

          let folioId: string | null = null;
          let cityLedgerAccountId: string | null = null;
          if (event.corporateAccountId) {
            cityLedgerAccountId = event.corporateAccount?.cityLedgerAccountId ?? null;
            if (!cityLedgerAccountId) {
              throw new Error('Corporate event account has no active City Ledger account.');
            }
          } else if (event.guestId) {
            const existingFolio = await tx.folio.findFirst({
              where: { propertyId: actor.propertyId, guestId: event.guestId, status: 'OPEN' },
              orderBy: { createdAt: 'asc' },
            });
            const folio =
              existingFolio ||
              (await tx.folio.create({
                data: {
                  propertyId: actor.propertyId,
                  guestId: event.guestId,
                  type: 'MASTER',
                  status: 'OPEN',
                  currency: property.baseCurrency || 'NGN',
                  folioNumber: `FOL-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`,
                },
              }));
            folioId = folio.id;
          } else {
            throw new Error('Event is missing both guest profile and corporate city ledger account.');
          }

          const rawLines: Array<{
            description: string;
            category: string;
            quantity: number;
            unitPrice: number;
            gross: number;
          }> = [];

          for (const booking of dayBookings) {
            const hallRate = Number(booking.hall.rate || 0);
            rawLines.push({
              description: `Hall Rental: ${booking.hall.name} (${targetDateStr})`,
              category: 'HALL',
              quantity: 1,
              unitPrice: hallRate,
              gross: hallRate,
            });
            for (const eqBooking of booking.equipmentBookings) {
              const unitPrice = Number(eqBooking.equipment.rentalPrice || 0);
              const gross = unitPrice * eqBooking.quantity;
              rawLines.push({
                description: `Equipment: ${eqBooking.equipment.name} (${targetDateStr})`,
                category: 'EQUIPMENT',
                quantity: eqBooking.quantity,
                unitPrice,
                gross,
              });
            }
          }

          if (event.banquetPackage) {
            const packageRate = Number(event.banquetPackage.basePrice || 0);
            rawLines.push({
              description: `Banquet Package / Food: ${event.banquetPackage.name} (${targetDateStr})`,
              category: 'FOOD',
              quantity: dayBookings.length,
              unitPrice: packageRate,
              gross: packageRate * dayBookings.length,
            });
          }

          const tax = await tx.tax.findFirst({
            where: {
              propertyId: actor.propertyId,
              isActive: true,
              OR: [{ code: 'VAT' }, { name: { contains: 'VAT', mode: 'insensitive' } }],
            },
            orderBy: { createdAt: 'asc' },
          });

          const subTotal = rawLines.reduce((sum, line) => sum + line.gross, 0);
          const totalTax =
            tax?.type === 'PERCENTAGE'
              ? (subTotal * Number(tax.rate)) / 100
              : tax?.type === 'FLAT'
                ? Number(tax.rate)
                : 0;

          const created = await tx.eventInvoice.create({
            data: {
              propertyId: actor.propertyId,
              eventId: event.id,
              subTotal,
              totalDiscount: 0,
              totalTax,
              totalAmount: subTotal + totalTax,
              paidAmount: 0,
              currency: property.baseCurrency || 'NGN',
              status: 'DRAFT',
              workflowStatus: 'SUBMITTED',
              submittedBy: actor.userId,
              submittedAt: new Date(),
              requestedDiscount: 0,
              folioId,
              cityLedgerAccountId,
              items: {
                create: rawLines.map((line) => {
                  const lineTax = subTotal ? (totalTax * line.gross) / subTotal : 0;
                  return {
                    description: line.description,
                    category: line.category,
                    quantity: line.quantity,
                    unitPrice: line.unitPrice,
                    grossAmount: line.gross,
                    requestedDiscount: 0,
                    discountAmount: 0,
                    discountStatus: 'APPROVED',
                    taxAmount: lineTax,
                    totalPrice: line.gross + lineTax,
                    taxId: tax?.id ?? null,
                  };
                }),
              },
            },
          });

          await writeEventInvoiceAuditLog(
            tx,
            actor,
            property.organizationId,
            'EventInvoice',
            created.id,
            'NIGHT_AUDIT_EVENT_INVOICE_GENERATED',
            { eventId: event.id },
            {
              eventId: event.id,
              businessDate: targetDateStr,
              scopedToBusinessDate: true,
              status: 'DRAFT',
              workflowStatus: 'SUBMITTED',
              totalAmount: Number(created.totalAmount),
            },
          );
          createdInvoiceId = created.id;
        }
      }

      let finalInvoice = await fetchScopedInvoice(tx, createdInvoiceId, actor.propertyId);
      if (input.autoIssue) {
        if (finalInvoice.workflowStatus !== 'ISSUED') {
          finalInvoice = await approveInvoiceInTx(
            tx,
            actor,
            property.organizationId,
            finalInvoice,
          );
        }
        finalInvoice = await issueInvoiceInTx(tx, actor, property, finalInvoice);
      }
      return finalInvoice;
    },
    { maxWait: 10_000, timeout: 45_000 },
  );
}

/**
 * Allows Night Audit to approve, issue, or one-click approve-and-issue
 * an event invoice on the audited business day so revenue is captured directly.
 */
export async function processNightAuditEventInvoiceAction(
  actor: NightAuditActorContext,
  input: {
    action: 'approve' | 'issue' | 'approve_and_issue' | 'post_revenue';
    invoiceId: string;
  } & DiscountReviewInput,
) {
  return prisma.$transaction(
    async (tx) => {
      const property = await tx.property.findUnique({
        where: { id: actor.propertyId },
        select: { id: true, organizationId: true, businessDate: true, timezone: true },
      });
      if (!property) throw new Error('Property not found.');

      let invoice = await fetchScopedInvoice(tx, input.invoiceId, actor.propertyId);

      if (input.action === 'post_revenue') {
        if (!['ISSUED', 'PARTIAL', 'PAID'].includes(invoice.status)) {
          throw new Error('Only issued event invoices can post revenue.');
        }
        const businessDate =
          property.businessDate || getPropertyBusinessDate(property.timezone, new Date());
        const entryDate = resolveEffectiveRecognitionDate(invoice, property.timezone, businessDate);
        const posted = await postEventInvoiceRevenue(tx, {
          propertyId: actor.propertyId,
          organizationId: property.organizationId,
          userId: actor.userId,
          entryDate,
          invoice,
        });
        return { invoice, revenuePosted: posted };
      }

      if (input.action === 'approve' || input.action === 'approve_and_issue') {
        invoice = await approveInvoiceInTx(tx, actor, property.organizationId, invoice, input);
      }

      if (input.action === 'issue' || input.action === 'approve_and_issue') {
        invoice = await issueInvoiceInTx(tx, actor, property, invoice);
      }

      return { invoice, revenuePosted: invoice.status === 'ISSUED' };
    },
    { maxWait: 10_000, timeout: 45_000 },
  );
}

/**
 * Rejects issuance of an unissued event invoice or pending schedule/event during
 * Night Audit, cancelling the invoice/schedule and cancelling that business
 * day's EventBooking occurrences (while preserving future recurring dates).
 */
export async function rejectNightAuditEventForDay(
  actor: NightAuditActorContext,
  input: {
    invoiceId?: string;
    scheduleId?: string;
    eventId?: string;
    businessDate?: Date;
    reason: string;
  },
) {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    throw new Error('Please provide a rejection reason of at least 5 characters.');
  }
  if (!input.invoiceId && !input.scheduleId && !input.eventId) {
    throw new Error('An invoice, lease schedule, or event reference is required to reject.');
  }

  return prisma.$transaction(
    async (tx) => {
      const property = await tx.property.findUnique({
        where: { id: actor.propertyId },
        select: { id: true, organizationId: true, businessDate: true, timezone: true },
      });
      if (!property) throw new Error('Property not found.');

      const targetDate =
        input.businessDate ||
        property.businessDate ||
        getPropertyBusinessDate(property.timezone, new Date());

      let resolvedScheduleId = input.scheduleId ?? null;
      let resolvedEventId = input.eventId ?? null;
      let cancelledInvoiceId: string | null = null;

      if (input.invoiceId) {
        const invoice = await fetchScopedInvoice(tx, input.invoiceId, actor.propertyId);
        if (invoice.status === 'VOID') {
          cancelledInvoiceId = invoice.id;
        } else {
          if (Number(invoice.paidAmount || 0) > 0.001 || invoice.status === 'PAID' || invoice.status === 'PARTIAL') {
            throw new Error('Paid or partially settled event invoices cannot be rejected here.');
          }
          if (invoice.workflowStatus === 'ISSUED' || invoice.status === 'ISSUED') {
            throw new Error('Already issued event invoices must be reversed with a credit note.');
          }

          await tx.eventInvoice.update({
            where: { id: invoice.id },
            data: {
              status: 'VOID',
              workflowStatus: 'REJECTED',
              reviewedBy: actor.userId,
              reviewedAt: new Date(),
              rejectedBy: actor.userId,
              rejectedAt: new Date(),
              rejectionReason: cleanReason,
              version: { increment: 1 },
            },
          });
          cancelledInvoiceId = invoice.id;
          await writeEventInvoiceAuditLog(
            tx,
            actor,
            property.organizationId,
            'EventInvoice',
            invoice.id,
            'NIGHT_AUDIT_EVENT_INVOICE_REJECTED',
            { status: invoice.status, workflowStatus: invoice.workflowStatus },
            { status: 'VOID', workflowStatus: 'REJECTED', reason: cleanReason },
          );
        }
        resolvedScheduleId = resolvedScheduleId || invoice.leaseBillingSchedule?.id || null;
        resolvedEventId =
          resolvedEventId ||
          invoice.eventId ||
          invoice.leaseBillingSchedule?.leaseContract?.eventId ||
          null;
      }

      if (resolvedScheduleId) {
        const schedule = await tx.leaseBillingSchedule.findFirst({
          where: {
            id: resolvedScheduleId,
            leaseContract: { propertyId: actor.propertyId },
          },
          include: {
            leaseContract: true,
            invoice: true,
          },
        });
        if (!schedule) throw new Error('Billing schedule not found for this property.');
        if (schedule.status === 'PAID') {
          throw new Error('Paid lease billing schedules cannot be cancelled.');
        }

        if (schedule.invoice && schedule.invoice.status !== 'VOID' && schedule.invoiceId !== cancelledInvoiceId) {
          if (
            Number(schedule.invoice.paidAmount || 0) > 0.001 ||
            schedule.invoice.workflowStatus === 'ISSUED' ||
            schedule.invoice.status === 'ISSUED'
          ) {
            throw new Error('Issued lease invoices must be reversed with a credit note.');
          }
          await tx.eventInvoice.update({
            where: { id: schedule.invoice.id },
            data: {
              status: 'VOID',
              workflowStatus: 'REJECTED',
              reviewedBy: actor.userId,
              reviewedAt: new Date(),
              rejectedBy: actor.userId,
              rejectedAt: new Date(),
              rejectionReason: cleanReason,
              version: { increment: 1 },
            },
          });
          cancelledInvoiceId = schedule.invoice.id;
        }

        await tx.leaseBillingSchedule.update({
          where: { id: schedule.id },
          data: { status: 'VOID' },
        });
        resolvedEventId = resolvedEventId || schedule.leaseContract.eventId || null;
      }

      let cancelledBookingsCount = 0;
      let cancelledWholeEvent = false;

      if (resolvedEventId) {
        const event = await tx.event.findFirst({
          where: { id: resolvedEventId, propertyId: actor.propertyId },
          include: { bookings: true },
        });
        if (event) {
          const dayBookingIds = event.bookings
            .filter(
              (booking) =>
                booking.status !== 'CANCELLED' &&
                getPropertyBusinessDate(property.timezone, booking.startTime).getTime() ===
                  targetDate.getTime(),
            )
            .map((booking) => booking.id);

          if (dayBookingIds.length > 0) {
            await tx.eventBooking.updateMany({
              where: { id: { in: dayBookingIds } },
              data: {
                status: 'CANCELLED',
                isException: true,
                cancellationReason: cleanReason,
              },
            });
            cancelledBookingsCount = dayBookingIds.length;
          }

          const remainingActiveCount = event.bookings.filter(
            (booking) =>
              booking.status !== 'CANCELLED' && !dayBookingIds.includes(booking.id),
          ).length;

          if (remainingActiveCount === 0 && event.status !== 'CANCELLED') {
            await tx.event.update({
              where: { id: event.id },
              data: { status: 'CANCELLED' },
            });
            cancelledWholeEvent = true;
          }

          await writeEventInvoiceAuditLog(
            tx,
            actor,
            property.organizationId,
            'Event',
            event.id,
            'NIGHT_AUDIT_EVENT_DAY_CANCELLED',
            {
              eventStatus: event.status,
              activeBookingsCount: event.bookings.filter((b) => b.status !== 'CANCELLED').length,
            },
            {
              businessDate: targetDate.toISOString().slice(0, 10),
              cancelledBookingsCount,
              cancelledWholeEvent,
              remainingActiveCount,
              reason: cleanReason,
            },
          );
        }
      }

      return {
        rejectedInvoiceId: cancelledInvoiceId,
        voidedScheduleId: resolvedScheduleId,
        eventId: resolvedEventId,
        cancelledBookingsCount,
        cancelledWholeEvent,
        businessDate: targetDate.toISOString().slice(0, 10),
      };
    },
    { maxWait: 10_000, timeout: 45_000 },
  );
}

/**
 * Batch generates, approves, and issues every pending recurring lease
 * schedule and unbilled active event on the audited business date.
 */
export async function bulkGenerateAndIssueEventInvoicesForDay(
  actor: NightAuditActorContext,
  input: { businessDate?: Date } = {},
) {
  const property = await prisma.property.findUnique({
    where: { id: actor.propertyId },
    select: { id: true, businessDate: true, timezone: true },
  });
  if (!property) throw new Error('Property not found.');

  const targetDate =
    input.businessDate ||
    property.businessDate ||
    getPropertyBusinessDate(property.timezone, new Date());
  const targetDateStr = targetDate.toISOString().slice(0, 10);
  const nextDate = getNextBusinessDate(targetDate);
  const prevBufferDate = new Date(targetDate.getTime() - 86400000);
  const nextBufferDate = new Date(nextDate.getTime() + 86400000);

  const [dueSchedules, activeDayEvents] = await Promise.all([
    prisma.leaseBillingSchedule.findMany({
      where: {
        dueDate: targetDate,
        status: 'PENDING',
        leaseContract: { propertyId: actor.propertyId, isActive: true },
      },
      select: { id: true },
      orderBy: { dueDate: 'asc' },
    }),
    prisma.event.findMany({
      where: {
        propertyId: actor.propertyId,
        status: { not: 'CANCELLED' },
        bookings: {
          some: {
            status: { not: 'CANCELLED' },
            startTime: { gte: prevBufferDate, lt: nextBufferDate },
          },
        },
      },
      select: {
        id: true,
        name: true,
        bookings: {
          where: { status: { not: 'CANCELLED' }, startTime: { gte: prevBufferDate, lt: nextBufferDate } },
          select: { startTime: true },
        },
        invoices: {
          where: { status: { not: 'VOID' } },
          select: { id: true },
        },
        leaseContract: {
          select: {
            schedules: {
              where: {
                periodStart: { lte: targetDate },
                periodEnd: { gte: targetDate },
                status: { not: 'VOID' },
              },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    }),
  ]);

  const allEventInvoiceIds = activeDayEvents.flatMap((ev) => ev.invoices.map((inv) => inv.id));
  const scopedLogs = allEventInvoiceIds.length
    ? await prisma.auditLog.findMany({
        where: {
          propertyId: actor.propertyId,
          resource: 'EventInvoice',
          action: 'NIGHT_AUDIT_EVENT_INVOICE_GENERATED',
          resourceId: { in: allEventInvoiceIds },
        },
        select: { resourceId: true, newValue: true },
      })
    : [];
  const scopedDateMap = extractScopedBusinessDateMap(scopedLogs);

  const unbilledEvents = activeDayEvents.filter((event) => {
    if (event.leaseContract?.schedules?.length) return false;
    const hasCoveringInvoice = event.invoices.some(
      (inv) => !scopedDateMap.has(inv.id) || scopedDateMap.get(inv.id) === targetDateStr,
    );
    if (hasCoveringInvoice) return false;
    return event.bookings.some(
      (booking) =>
        getPropertyBusinessDate(property.timezone, booking.startTime).getTime() ===
        targetDate.getTime(),
    );
  });

  let scheduleCount = 0;
  let eventCount = 0;
  let totalAmount = 0;
  const failed: Array<{ id: string; kind: 'SCHEDULE' | 'EVENT'; reason: string }> = [];

  for (const schedule of dueSchedules) {
    try {
      const issued = await generateNightAuditEventInvoice(actor, {
        scheduleId: schedule.id,
        businessDate: targetDate,
        autoIssue: true,
      });
      scheduleCount += 1;
      totalAmount += Number(issued.totalAmount || 0);
    } catch (error) {
      failed.push({
        id: schedule.id,
        kind: 'SCHEDULE',
        reason: error instanceof Error ? error.message : 'Unable to generate & issue lease invoice.',
      });
    }
  }

  for (const ev of unbilledEvents) {
    try {
      const issued = await generateNightAuditEventInvoice(actor, {
        eventId: ev.id,
        businessDate: targetDate,
        autoIssue: true,
      });
      eventCount += 1;
      totalAmount += Number(issued.totalAmount || 0);
    } catch (error) {
      failed.push({
        id: ev.id,
        kind: 'EVENT',
        reason: error instanceof Error ? error.message : 'Unable to generate & issue event invoice.',
      });
    }
  }

  return {
    processedCount: scheduleCount + eventCount,
    scheduleCount,
    eventCount,
    totalAmount,
    failed,
    businessDate: targetDateStr,
  };
}
