import { decimalDifference, decimalFromNumber, decimalIsZero } from './finance/billing-contracts';

type Account = { id: string; code: string; name: string };

const ACCOUNT_CODES = {
  guestLedger: '1100',
  cardReceivable: '1110',
  cash: '1000',
  bankTransfer: '1130',
  chequesInHand: '1150',
  posClearing: '1120',
  cityLedger: '1140',
  advancedDeposits: '2300',
  roomsRevenue: '4050',
  fnbRevenue: '4250',
  poolRevenue: '4100',
  otherRevenue: '4400',
  taxPayable: '2200',
  discounts: '4900',
  complimentary: '4950',
  refunds: '4910',
  serviceCharge: '2210',
  guestAmenityCogs: '5000',
  guestAmenityInventory: '1300',
} as const;

type PostingLine = {
  accountId: string;
  debit: number;
  credit: number;
  description: string;
  sourceType: string;
  sourceId: string;
  departmentId?: string;
  outletId?: string;
};

function addLine(lines: PostingLine[], line: PostingLine) {
  if (line.debit <= 0 && line.credit <= 0) return;
  lines.push(line);
}

function getCalendarMonthBounds(date: Date) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return {
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 0)),
    name: new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date),
  };
}

/**
 * Night Audit must always have a period for its business date. If the month
 * has not been opened yet, create the calendar-month period inside the same
 * transaction as the journal so concurrent audits cannot create duplicates.
 * A deliberately closed period is never reopened or replaced.
 */
async function ensureAccountingPeriod(tx: any, input: { propertyId: string; businessDate: Date; createdBy: string }) {
  const coveringPeriod = await tx.accountingPeriod.findFirst({
    where: {
      propertyId: input.propertyId,
      periodStart: { lte: input.businessDate },
      periodEnd: { gte: input.businessDate },
    },
    orderBy: { periodStart: 'desc' },
    select: { id: true, status: true },
  });

  if (coveringPeriod) {
    return ['OPEN', 'CLOSING'].includes(coveringPeriod.status) ? coveringPeriod : null;
  }

  const bounds = getCalendarMonthBounds(input.businessDate);
  try {
    return await tx.accountingPeriod.create({
      data: {
        propertyId: input.propertyId,
        name: bounds.name,
        periodStart: bounds.start,
        periodEnd: bounds.end,
        status: 'OPEN',
        openedBy: input.createdBy,
        notes: 'Automatically created by Night Audit for the calendar month.',
      },
      select: { id: true, status: true },
    });
  } catch (error: any) {
    // Another audit may have created this month's period between our read and
    // create. Re-read it rather than turning a harmless race into a blocker.
    if (error?.code !== 'P2002') throw error;
    return tx.accountingPeriod.findFirst({
      where: {
        propertyId: input.propertyId,
        periodStart: { lte: input.businessDate },
        periodEnd: { gte: input.businessDate },
        status: { in: ['OPEN', 'CLOSING'] },
      },
      select: { id: true, status: true },
    });
  }
}

/**
 * Posts one idempotent, source-linked Night Audit journal. A missing mapping
 * is returned as a control exception so the audit never creates a partially
 * mapped or silently misclassified journal.
 */
export async function postNightAuditJournal(tx: any, input: {
  propertyId: string;
  businessDate: Date;
  auditId: string;
  createdBy: string | null;
}) {
  if (!(input.businessDate instanceof Date) || Number.isNaN(input.businessDate.getTime())) {
    return { status: 'INVALID_BUSINESS_DATE', journalEntryId: null, missingAccounts: ['BUSINESS_DATE'], lineCount: 0 };
  }

  const existing = await tx.journalEntry.findUnique({
    where: { propertyId_nightAuditId: { propertyId: input.propertyId, nightAuditId: input.auditId } },
    select: { id: true, totalDebit: true, totalCredit: true },
  });
  if (existing) return { status: 'POSTED', journalEntryId: existing.id, missingAccounts: [] as string[], lineCount: 0 };

  if (!input.createdBy) return { status: 'MISSING_OPERATOR', journalEntryId: null, missingAccounts: ['createdBy'], lineCount: 0 };
  // Night Audit uses one canonical chart across all properties. Legacy codes
  // are normalized by migration before posting; do not silently fall back to
  // account names or property-specific codes.
  const property = await tx.property.findUnique({ where: { id: input.propertyId }, select: { settings: true } });
  const accountingConfig = ((property?.settings as any)?.accountingConfig || {}) as Record<string, any>;
  const revenueMap = accountingConfig.revenueAccounts || {};
  const eventAccountCodes = [revenueMap.EVENT_HALL, revenueMap.EVENT_EQUIPMENT, revenueMap.FOOD, '4300', '4250'].filter((code): code is string => typeof code === 'string');
  const accounts = await tx.chartOfAccount.findMany({
    where: { propertyId: input.propertyId, code: { in: [...Object.values(ACCOUNT_CODES), ...eventAccountCodes] }, isActive: true },
    select: { id: true, code: true, name: true },
  }) as Account[];
  const byCode = new Map(accounts.map((account) => [account.code, account]));
  const resolved = {
    guestLedger: byCode.get(ACCOUNT_CODES.guestLedger),
    cardReceivable: byCode.get(ACCOUNT_CODES.cardReceivable),
    cash: byCode.get(ACCOUNT_CODES.cash),
    bankTransfer: byCode.get(ACCOUNT_CODES.bankTransfer),
    chequesInHand: byCode.get(ACCOUNT_CODES.chequesInHand),
    posClearing: byCode.get(ACCOUNT_CODES.posClearing),
    cityLedger: byCode.get(ACCOUNT_CODES.cityLedger),
    advancedDeposits: byCode.get(ACCOUNT_CODES.advancedDeposits),
    roomsRevenue: byCode.get(ACCOUNT_CODES.roomsRevenue),
    fnbRevenue: byCode.get(ACCOUNT_CODES.fnbRevenue),
    poolRevenue: byCode.get(ACCOUNT_CODES.poolRevenue),
    otherRevenue: byCode.get(ACCOUNT_CODES.otherRevenue),
    taxPayable: byCode.get(ACCOUNT_CODES.taxPayable),
    discounts: byCode.get(ACCOUNT_CODES.discounts),
    complimentary: byCode.get(ACCOUNT_CODES.complimentary),
    refunds: byCode.get(ACCOUNT_CODES.refunds),
    serviceCharge: byCode.get(ACCOUNT_CODES.serviceCharge),
  };
  const missingAccounts = Object.entries(resolved).filter(([, account]) => !account).map(([key]) => key);
  const account = (key: keyof typeof resolved) => resolved[key]!;

  const period = await ensureAccountingPeriod(tx, {
    propertyId: input.propertyId,
    businessDate: input.businessDate,
    createdBy: input.createdBy,
  });
  if (!period) return { status: 'ACCOUNTING_PERIOD_LOCKED', journalEntryId: null, missingAccounts: ['OPEN_ACCOUNTING_PERIOD'], lineCount: 0 };

  const [folioItems, payments, refunds, roomDepartment, fnbDepartment, recreationDepartment, posOutlets, guestAmenityTransactions] = await Promise.all([
    tx.folioItem.findMany({
      where: { 
        folio: { propertyId: input.propertyId }, 
        businessDate: input.businessDate, 
        voidedAt: null, 
        type: { in: ['CHARGE', 'TAX', 'DISCOUNT', 'ADJUSTMENT', 'COMPLIMENTARY'] },
        source: { notIn: ['POS', 'CITY_LEDGER'] }
      },
      select: { id: true, type: true, amount: true, source: true, revenueCategory: true, revenueClass: true, description: true, posTransactionId: true, folio: { select: { type: true } } },
    }),
    tx.payment.findMany({
      where: {
        propertyId: input.propertyId,
        businessDate: input.businessDate,
        status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] },
      },
      select: { id: true, method: true, amount: true, folioId: true, reference: true, receiptNumber: true, folio: { select: { type: true } } },
    }),
    tx.refund.findMany({
      where: { propertyId: input.propertyId, businessDate: input.businessDate, status: 'COMPLETED' },
      select: { id: true, method: true, amount: true, reason: true, payment: { select: { method: true } } },
    }),
    tx.department.findFirst({ where: { propertyId: input.propertyId, name: { in: ['Rooms', 'Room Revenue'] } }, select: { id: true } }),
    tx.department.findFirst({ where: { propertyId: input.propertyId, name: { in: ['F&B', 'Food & Beverage', 'Food and Beverage'] } }, select: { id: true } }),
    tx.department.findFirst({ where: { propertyId: input.propertyId, name: { in: ['Recreation', 'Pool'] } }, select: { id: true } }),
    tx.posOutlet.findMany({ where: { propertyId: input.propertyId }, select: { id: true, type: true } }),
    tx.stockTransaction.findMany({
      where: { propertyId: input.propertyId, businessDate: input.businessDate, source: 'GUEST_AMENITY' },
      select: { id: true, totalValue: true, stockItem: { select: { name: true } } },
    }),
  ]);

  // A property can legitimately have a quiet business day. Do not require a
  // complete revenue chart for a day on which there is nothing to post; the
  // audit still records a zero-activity journal below. Real activity must
  // still pass through the normal account-mapping controls.
  const hasSourceActivity = [
    ...folioItems.map((item: any) => Number(item.amount)),
    ...payments.map((payment: any) => Number(payment.amount)),
    ...refunds.map((refund: any) => Number(refund.amount)),
    ...guestAmenityTransactions.map((transaction: any) => Number(transaction.totalValue)),
  ].some((amount) => Number.isFinite(amount) && Math.abs(amount) > 0.0001);
  if (missingAccounts.length && hasSourceActivity) {
    return { status: 'MISSING_MAPPING', journalEntryId: null, missingAccounts, lineCount: 0 };
  }
  const outletTypes = new Map(posOutlets.map((o: any) => [o.id, o.type]));

  const lines: PostingLine[] = [];
  for (const item of folioItems) {
    // Spa POS room charges already recognize separated 4150/4160 revenue at POS settlement time.
    if (item.source === 'SPA' && item.posTransactionId) continue;
    const amount = Math.abs(Number(item.amount));
    if (!amount) continue;
    const receivableAccount = item.folio?.type === 'CITY_LEDGER'
      ? account('cityLedger')
      : account('guestLedger');
    if (item.type === 'TAX') {
      addLine(lines, { accountId: receivableAccount.id, debit: amount, credit: 0, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id });
      addLine(lines, { accountId: account('taxPayable').id, debit: 0, credit: amount, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id });
    } else if (item.type === 'DISCOUNT' || item.type === 'COMPLIMENTARY' || (item.type === 'ADJUSTMENT' && Number(item.amount) < 0)) {
      const contraAccount = item.type === 'COMPLIMENTARY' ? account('complimentary') : account('discounts');
      const adjustmentDepartmentId = item.type === 'COMPLIMENTARY' || item.revenueCategory === 'FNB' ? fnbDepartment?.id : roomDepartment?.id;
      addLine(lines, { accountId: contraAccount.id, debit: amount, credit: 0, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id, departmentId: adjustmentDepartmentId });
      addLine(lines, { accountId: receivableAccount.id, debit: 0, credit: amount, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id });
    } else {
      // ── Revenue classification (precedence-ordered) ──────────────────────
      // 1. Service Charge breakdown lines (GL 2210) — room rate component
      if (item.revenueClass === 'SERVICE_CHARGE') {
        addLine(lines, { accountId: receivableAccount.id, debit: amount, credit: 0, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id });
        addLine(lines, { accountId: account('serviceCharge').id, debit: 0, credit: amount, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id, departmentId: roomDepartment?.id });
        continue;
      }
      // 2. Event-hall, Spa, and F&B breakdown lines resolved via dynamic codes
      const spaAccountCode = typeof revenueMap.SPA_SERVICE === 'string' ? revenueMap.SPA_SERVICE : '4150';
      const eventCode = item.source === 'SPA' || item.revenueClass === 'SPA'
        ? (byCode.has(spaAccountCode) ? spaAccountCode : null)
        : item.revenueClass === 'FOOD' || item.revenueCategory === 'FNB'
          ? (typeof revenueMap.FOOD === 'string' ? revenueMap.FOOD : '4250')
          : item.revenueClass === 'HALL'
            ? (typeof revenueMap.EVENT_HALL === 'string' ? revenueMap.EVENT_HALL : '4300')
            : item.revenueClass === 'EQUIPMENT'
              ? (typeof revenueMap.EVENT_EQUIPMENT === 'string' ? revenueMap.EVENT_EQUIPMENT : '4300')
              : null;
      const eventAccount = eventCode ? byCode.get(eventCode) : undefined;
      // Missing dynamic account is an explicit misconfiguration — stop the journal.
      if ((item.revenueClass === 'HALL' || item.revenueClass === 'EQUIPMENT') && !eventAccount) {
        return { status: 'MISSING_MAPPING', journalEntryId: null, missingAccounts: [`EVENT_${item.revenueClass}_REVENUE`], lineCount: lines.length };
      }
      // 3. Fall through: ROOM source → 4050, POS/FNB → 4250, everything else → otherRevenue
      const key = eventAccount ? null
        : (['ROOM_CHARGE', 'DAY_USE_ROOM_CHARGE'].includes(item.source) && item.revenueCategory === 'ROOM')
          ? 'roomsRevenue'
          : (item.source === 'POS' || item.revenueCategory === 'FNB')
            ? 'fnbRevenue'
            : 'otherRevenue';
      addLine(lines, { accountId: receivableAccount.id, debit: amount, credit: 0, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id });
      const revenueDepartmentId = eventAccount
        ? (item.revenueClass === 'FOOD' || item.revenueCategory === 'FNB' ? fnbDepartment?.id : recreationDepartment?.id)
        : key === 'roomsRevenue'
          ? roomDepartment?.id
          : key === 'fnbRevenue'
            ? fnbDepartment?.id
            : undefined;
      addLine(lines, { accountId: eventAccount?.id || account(key!).id, debit: 0, credit: amount, description: item.description, sourceType: 'FOLIO_ITEM', sourceId: item.id, departmentId: revenueDepartmentId });
    }
  }

  // Complimentary guest amenities are not guest revenue. Their stock is
  // consumed at current cost: debit guest-amenity COGS (5000) and credit
  // inventory (1300), linked one-to-one to the stock transaction.
  if (guestAmenityTransactions.length > 0) {
    const amenityCogs = byCode.get(ACCOUNT_CODES.guestAmenityCogs);
    const amenityInventory = byCode.get(ACCOUNT_CODES.guestAmenityInventory);
    if (!amenityCogs || !amenityInventory) {
      return {
        status: 'MISSING_MAPPING',
        journalEntryId: null,
        missingAccounts: [
          ...(!amenityCogs ? [`GUEST_AMENITY_COGS_${ACCOUNT_CODES.guestAmenityCogs}`] : []),
          ...(!amenityInventory ? [`GUEST_AMENITY_INVENTORY_${ACCOUNT_CODES.guestAmenityInventory}`] : []),
        ],
        lineCount: lines.length,
      };
    }
    for (const transaction of guestAmenityTransactions) {
      const amount = Math.abs(Number(transaction.totalValue || 0));
      if (!amount) continue;
      const description = `Complimentary guest amenity stock: ${transaction.stockItem?.name || 'Amenity'}`;
      addLine(lines, { accountId: amenityCogs.id, debit: amount, credit: 0, description, sourceType: 'GUEST_AMENITY_STOCK', sourceId: transaction.id });
      addLine(lines, { accountId: amenityInventory.id, debit: 0, credit: amount, description, sourceType: 'GUEST_AMENITY_STOCK', sourceId: transaction.id });
    }
  }

  // Online and front-desk payments are recorded operationally as soon as
  // they are received, but their GL recognition belongs to the Night Audit.
  // Skip any payment that already has a source-linked journal line so retries
  // and legacy real-time postings cannot be duplicated.
  const paymentIds = payments.map((payment: any) => payment.id);
  const postedPaymentLines = paymentIds.length
    ? await tx.journalEntryLine.findMany({
        where: { sourceType: 'PAYMENT', sourceId: { in: paymentIds } },
        select: { sourceId: true },
      })
    : [];
  const postedPaymentIds = new Set(postedPaymentLines.map((line: any) => line.sourceId));
  for (const payment of payments) {
    if (postedPaymentIds.has(payment.id)) continue;
    const amount = Number(payment.amount);
    if (!amount) continue;
    const method = String(payment.method || '').toUpperCase();
    const tender = ['CASH'].includes(method)
      ? account('cash')
      : ['BANK_TRANSFER'].includes(method)
        ? account('bankTransfer')
        : ['CHEQUE'].includes(method)
          ? account('chequesInHand')
          : ['POS'].includes(method)
            ? account('posClearing')
            : account('cardReceivable');
    const reference = payment.reference || payment.receiptNumber || payment.id;
    addLine(lines, {
      accountId: tender.id,
      debit: amount,
      credit: 0,
      description: `Payment Collection - ${reference}`,
      sourceType: 'PAYMENT',
      sourceId: payment.id,
    });
    addLine(lines, {
      accountId: payment.folio?.type === 'CITY_LEDGER' ? account('cityLedger').id : account('guestLedger').id,
      debit: 0,
      credit: amount,
      description: `Relieve Guest Ledger for Folio ${payment.folioId}`,
      sourceType: 'PAYMENT',
      sourceId: payment.id,
    });
  }

  for (const refund of refunds) {
    const amount = Number(refund.amount);
    if (!amount) continue;
    const refundMethod = String(refund.method || '').toUpperCase();
    const originalMethod = String(refund.payment?.method || '').toUpperCase();
    const tender = refundMethod === 'CASH' || (refundMethod === 'ORIGINAL_PAYMENT' && originalMethod === 'CASH')
      ? account('cash')
      : refundMethod === 'BANK_TRANSFER' || (refundMethod === 'ORIGINAL_PAYMENT' && originalMethod === 'BANK_TRANSFER')
        ? account('bankTransfer')
        : refundMethod === 'CHEQUE' || (refundMethod === 'ORIGINAL_PAYMENT' && originalMethod === 'CHEQUE')
          ? account('chequesInHand')
        : refundMethod === 'POS' || (refundMethod === 'ORIGINAL_PAYMENT' && originalMethod === 'POS')
          ? account('posClearing')
          : account('cardReceivable');
    addLine(lines, { accountId: account('refunds').id, debit: amount, credit: 0, description: refund.reason, sourceType: 'REFUND', sourceId: refund.id });
    addLine(lines, { accountId: tender.id, debit: 0, credit: amount, description: refund.reason, sourceType: 'REFUND', sourceId: refund.id });
  }


  const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
  const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
  if (Math.abs(totalDebit - totalCredit) > 0.01) return { status: 'UNBALANCED_SOURCE', journalEntryId: null, missingAccounts: ['SOURCE_TOTALS_DO_NOT_BALANCE'], lineCount: lines.length };
  const entry = await tx.journalEntry.create({
    data: {
      propertyId: input.propertyId,
      periodId: period.id,
      nightAuditId: input.auditId,
      entryNumber: `NA-${input.propertyId.slice(0, 8)}-${input.businessDate.toISOString().slice(0, 10)}-${input.auditId.slice(0, 8)}`,
      entryDate: input.businessDate,
      description: lines.length
        ? `Night Audit close ${input.businessDate.toISOString().slice(0, 10)}`
        : `Night Audit close ${input.businessDate.toISOString().slice(0, 10)} — no financial activity`,
      reference: input.auditId,
      source: 'AUTO_NIGHT_AUDIT',
      status: 'POSTED',
      totalDebit,
      totalCredit,
      postedBy: input.createdBy,
      createdBy: input.createdBy,
      lines: { create: lines },
    },
    select: { id: true },
  });
  return { status: 'POSTED', journalEntryId: entry.id, missingAccounts: [] as string[], lineCount: lines.length };
}

export async function buildNightAuditBalanceProof(tx: any, input: {
  propertyId: string;
  businessDate: Date;
  packageId?: string;
}) {
  const previous = await tx.nightAuditClosePackage.findFirst({
    where: { propertyId: input.propertyId, businessDate: { lt: input.businessDate } },
    orderBy: { businessDate: 'desc' },
    include: { accountBalances: true },
  });
  const previousByKey = new Map((previous?.accountBalances || []).map((row: any) => [`${row.ledgerType}:${row.accountKey}`, row]));
  const [folioActivity, guestClosing, cityClosing, cashClosing, frontdeskCashClosing, postedEntries] = await Promise.all([
    tx.folioItem.aggregate({
      where: { folio: { propertyId: input.propertyId }, businessDate: input.businessDate, voidedAt: null },
      _sum: { amount: true },
    }),
    tx.folio.aggregate({ where: { propertyId: input.propertyId, type: { not: 'CITY_LEDGER' }, status: { not: 'VOID' } }, _sum: { balance: true } }),
    tx.cityLedgerAccount.aggregate({ where: { propertyId: input.propertyId, status: { not: 'VOID' } }, _sum: { balance: true } }),
    tx.posSession.aggregate({ where: { propertyId: input.propertyId, businessDate: input.businessDate }, _sum: { expectedCash: true, actualCash: true, variance: true } }),
    tx.frontdeskSession.aggregate({ where: { propertyId: input.propertyId, businessDate: input.businessDate }, _sum: { systemExpectedCash: true, declaredCash: true, variance: true } }),
    tx.journalEntry.findMany({
      where: { propertyId: input.propertyId, status: 'POSTED', isReversed: false, entryDate: { lte: input.businessDate } },
      select: { entryDate: true, createdAt: true, lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } },
    }),
  ]);
  const activity = Number(folioActivity._sum.amount || 0);
  const journalAccounts = ['1000', '1100', '1110', '1120', '1130', '1140', '1150', '2200', '2210', '2300'].map((code) => {
    const before = postedEntries.reduce((sum: number, entry: any) => entry.entryDate < input.businessDate
      ? sum + journalNet(code, entry.lines)
      : sum, 0);
    // A controlled correction may be posted after the prior close package was
    // finalized while retaining the prior business date. Carry that activity
    // into the next day's opening balance instead of reporting a false
    // variance against the immutable package snapshot.
    const postCloseCorrection = previous
      ? postedEntries.reduce((sum: number, entry: any) => {
        const isPriorDate = entry.entryDate <= previous.businessDate;
        const isAfterPackage = entry.createdAt > (previous.finalizedAt || previous.createdAt);
        return isPriorDate && isAfterPackage ? sum + journalNet(code, entry.lines) : sum;
      }, 0)
      : 0;
    const daily = postedEntries.reduce((sum: number, entry: any) => entry.entryDate.getTime() === input.businessDate.getTime()
      ? sum + journalNet(code, entry.lines)
      : sum, 0);
    const through = before + daily;
    return { code, before, daily, through, postCloseCorrection };
  });
  const accountBalance = (code: string) => journalAccounts.find((row) => row.code === code)!;
  const rows = [
    makeBalanceRow('SUBLEDGER', 'GUEST_LEDGER', previousByKey.get('SUBLEDGER:GUEST_LEDGER'), accountBalance('1100').daily, Number(guestClosing._sum.balance || 0), 'Guest ledger balance is sourced from active folios and checked against the posted GL activity.'),
    makeBalanceRow('SUBLEDGER', 'CITY_LEDGER', previousByKey.get('SUBLEDGER:CITY_LEDGER'), accountBalance('1140').daily, Number(cityClosing._sum.balance || 0), 'City ledger balance is sourced from active city-ledger accounts and checked against the posted GL activity.'),
    makeCashBalanceRow(previousByKey.get('CASH:CASH_ACCOUNTS'), cashClosing, frontdeskCashClosing, accountBalance('1000').daily),
    makeJournalBalanceRow('SETTLEMENT', 'CARD_RECEIVABLE', previousByKey.get('SETTLEMENT:CARD_RECEIVABLE'), accountBalance('1110'), 'Card receivable is sourced from dated posted payment and refund journals.'),
    makeJournalBalanceRow('SETTLEMENT', 'POS_CLEARING', previousByKey.get('SETTLEMENT:POS_CLEARING'), accountBalance('1120'), 'POS clearing is sourced from dated posted POS payment and refund journals.'),
    makeJournalBalanceRow('SETTLEMENT', 'BANK_TRANSFER', previousByKey.get('SETTLEMENT:BANK_TRANSFER'), accountBalance('1130'), 'Bank transfer receivable is sourced from dated posted payment and refund journals.'),
    makeJournalBalanceRow('SETTLEMENT', 'CHEQUES_IN_HAND', previousByKey.get('SETTLEMENT:CHEQUES_IN_HAND'), accountBalance('1150'), 'Cheques in hand are sourced from dated posted payment and refund journals.'),
    makeJournalBalanceRow('LIABILITY', 'TAX_PAYABLE', previousByKey.get('LIABILITY:TAX_PAYABLE'), accountBalance('2200'), 'Tax payable is sourced from dated posted tax journals.'),
    makeJournalBalanceRow('LIABILITY', 'SERVICE_CHARGE_PAYABLE', previousByKey.get('LIABILITY:SERVICE_CHARGE_PAYABLE'), accountBalance('2210'), 'Service charge payable is sourced from dated posted room charges and F&B service charge journals.'),
    makeJournalBalanceRow('LIABILITY', 'ADVANCED_DEPOSITS', previousByKey.get('LIABILITY:ADVANCED_DEPOSITS'), accountBalance('2300'), 'Corporate and guest advance payments are sourced from dated posted advance journals.'),
  ];
  return rows;
}

function journalNet(code: string, lines: any[]) {
  return lines.reduce((sum: number, line: any) => {
    if (line.account.code !== code) return sum;
    const debit = Number(line.debit || 0);
    const credit = Number(line.credit || 0);
    return sum + (['2200', '2210', '2300'].includes(code) ? credit - debit : debit - credit);
  }, 0);
}

function makeCashBalanceRow(previous: any, cashClosing: any, frontdeskCashClosing: any, journalActivity: number) {
  const expectedCash = Number(cashClosing._sum.expectedCash || 0) + Number(frontdeskCashClosing._sum.systemExpectedCash || 0);
  const posActual = cashClosing._sum.actualCash;
  const frontdeskActual = frontdeskCashClosing._sum.declaredCash;
  const actualCash = posActual === null && frontdeskActual === null
    ? null
    : Number(posActual || 0) + Number(frontdeskActual || 0);
  if (actualCash === null) return makeUnavailableBalanceRow('CASH', 'CASH_ACCOUNTS', previous, 'Cash sessions have not supplied a declared closing balance.');
  const opening = previous ? Number(previous.expectedClosing) : expectedCash - journalActivity;
  const activity = journalActivity;
  const expected = opening + activity;
  const variance = decimalDifference(decimalFromNumber(actualCash), decimalFromNumber(expected));
  return { ledgerType: 'CASH', accountKey: 'CASH_ACCOUNTS', openingBalance: opening, activityDebit: Math.max(activity, 0), activityCredit: Math.max(-activity, 0), expectedClosing: expected, actualClosing: actualCash, variance: Number(variance), status: decimalIsZero(variance) ? 'PROVEN' : 'HAS_VARIANCE', resolution: 'Cash expected and declared balances are sourced from dated POS and front-desk sessions and checked against the posted GL activity. Exact four-decimal comparison; no tolerance is applied.' };
}

function makeJournalBalanceRow(ledgerType: string, accountKey: string, previous: any, current: { before: number; daily: number; through: number; postCloseCorrection?: number }, resolution: string) {
  const opening = previous
    ? Number(previous.expectedClosing) + Number(current.postCloseCorrection || 0)
    : current.before;
  const expected = opening + current.daily;
  const actual = current.through;
  const variance = decimalDifference(decimalFromNumber(actual), decimalFromNumber(expected));
  return { ledgerType, accountKey, openingBalance: opening, activityDebit: Math.max(current.daily, 0), activityCredit: Math.max(-current.daily, 0), expectedClosing: expected, actualClosing: actual, variance: Number(variance), status: decimalIsZero(variance) ? 'PROVEN' : 'HAS_VARIANCE', resolution: `${resolution} Exact four-decimal comparison; no tolerance is applied.` };
}

function makeBalanceRow(ledgerType: string, accountKey: string, previous: any, activity: number, actual: number, resolution: string) {
  // A subledger's next opening balance is the prior *actual* closing balance.
  // Using the prior expected closing balance replays an old unresolved
  // variance as a new variance every day (for example, 345,500 expected vs
  // 450,000 actual). Preserve that historical exception in the explanation,
  // but measure today's movement from the amount that actually carried into
  // the business date.
  const opening = previous ? Number(previous.actualClosing ?? previous.expectedClosing) : actual - activity;
  const expected = opening + activity;
  const priorVariance = previous ? Number(previous.variance || 0) : 0;
  const historicalNote = !decimalIsZero(decimalFromNumber(priorVariance))
    ? ` Prior close carried an unresolved variance of ${priorVariance.toFixed(2)}; it is retained historically and is not counted as today's movement.`
    : '';
  const exactVariance = decimalDifference(decimalFromNumber(actual), decimalFromNumber(expected));
  return { ledgerType, accountKey, openingBalance: opening, activityDebit: Math.max(activity, 0), activityCredit: Math.max(-activity, 0), expectedClosing: expected, actualClosing: actual, variance: Number(exactVariance), status: decimalIsZero(exactVariance) ? 'PROVEN' : 'HAS_VARIANCE', resolution: `${previous ? `${resolution}${historicalNote}` : `${resolution} Opening balance was established from the first dated close subledger.`} Exact four-decimal comparison; no tolerance is applied.` };
}

function makeUnavailableBalanceRow(ledgerType: string, accountKey: string, previous: any, resolution: string) {
  const opening = previous ? Number(previous.expectedClosing) : 0;
  return { ledgerType, accountKey, openingBalance: opening, activityDebit: 0, activityCredit: 0, expectedClosing: opening, actualClosing: null, variance: null, status: 'UNAVAILABLE', resolution };
}
