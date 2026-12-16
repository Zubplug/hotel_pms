/**
 * Booking-engine payments use the same folio primitives as Front Desk
 * advance deposits: a native Payment plus an available FolioCredit. Keeping
 * this operation transactional prevents a gateway payment from being posted
 * without the guest-credit record used by offline settlement.
 */
export class BookingPaymentDeferredError extends Error {
  readonly code = 'NIGHT_AUDIT_IN_PROGRESS';
  readonly retryable = true;

  constructor() {
    super('Online payment posting is temporarily paused while Night Audit is posting.');
    this.name = 'BookingPaymentDeferredError';
  }
}

/**
 * Reservation capture is intentionally allowed during Night Audit. Financial
 * settlement is not: payment, folio credit, and confirmation must be kept out
 * of the audit transaction until the property is unlocked.
 *
 * This check lives at the shared posting boundary so every public booking
 * webhook gets the same protection, regardless of which route received it.
 */
async function assertBookingPaymentPostingAllowed(input: {
  tx: any;
  propertyId: string;
  businessDate: Date;
}) {
  const activeRun = await input.tx.nightAudit.findFirst({
    where: {
      propertyId: input.propertyId,
      businessDate: input.businessDate,
      status: { in: ['IN_PROGRESS', 'POSTING'] },
    },
    select: { id: true },
  });

  if (activeRun) throw new BookingPaymentDeferredError();
}

export async function postBookingAdvanceDeposit(input: {
  tx: any;
  folio: any;
  reservation: any;
  property: any;
  amount: number;
  currency: string;
  provider: 'PAYSTACK' | 'FLUTTERWAVE';
  providerRef: string;
  providerTransactionId: string;
  businessDate: Date;
  systemActorId: string;
}) {
  await assertBookingPaymentPostingAllowed({
    tx: input.tx,
    propertyId: input.folio.propertyId,
    businessDate: input.businessDate,
  });

  const paymentIdempotencyKey = `BK_WEBHOOK_${input.providerRef}`;
  const existingPayment = await input.tx.payment.findUnique({ where: { idempotencyKey: paymentIdempotencyKey } });
  if (existingPayment) return existingPayment;

  const payment = await input.tx.payment.create({
    data: {
      folioId: input.folio.id,
      reservationId: input.reservation.id,
      propertyId: input.folio.propertyId,
      method: 'PAYMENT_GATEWAY',
      provider: input.provider,
      providerRef: input.providerRef,
      providerTransactionId: input.providerTransactionId,
      amount: input.amount,
      currency: input.currency,
      baseAmount: input.amount,
      status: 'COMPLETED',
      businessDate: input.businessDate,
      idempotencyKey: paymentIdempotencyKey,
      collectionSource: 'BOOKING_ENGINE',
      receivedBy: input.systemActorId,
      notes: `Booking Engine advance deposit via ${input.provider}. Ref: ${input.providerRef}`,
    },
  });

  await input.tx.folioCredit.create({
    data: {
      folioId: input.folio.id,
      reservationId: input.reservation.id,
      propertyId: input.folio.propertyId,
      amount: input.amount,
      remainingAmount: input.amount,
      currency: input.currency,
      method: 'PAYMENT_GATEWAY',
      status: 'AVAILABLE',
      reference: input.providerRef,
      notes: 'Online booking advance deposit',
      receivedBy: input.systemActorId,
      operationId: paymentIdempotencyKey,
      idempotencyKey: `BK_CREDIT_${input.providerRef}`,
      businessDate: input.businessDate,
    },
  });

  await input.tx.folio.update({
    where: { id: input.folio.id },
    data: {
      totalPayments: { increment: input.amount },
      balance: Number(input.folio.totalCharges) - (Number(input.folio.totalPayments) + input.amount),
    },
  });

  return payment;
}
