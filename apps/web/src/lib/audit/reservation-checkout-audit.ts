type CheckoutAuditTx = {
  auditLog: {
    findFirst(args: any): Promise<any>;
    create(args: any): Promise<any>;
  };
};

export async function recordReservationCheckoutAudit(
  tx: CheckoutAuditTx,
  args: {
    organizationId: string;
    propertyId: string;
    reservationId: string;
    operationId: string;
    operatorId?: string | null;
    operatorEmail?: string | null;
    operatorRole?: string | null;
    deviceId?: string | null;
    terminalId?: string | null;
    businessDate: Date;
    occurredAt?: Date;
    source: string;
    previousStatus?: string | null;
    previousCheckOut?: Date | null;
    checkOut?: Date | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
    userAgent?: string | null;
  },
) {
  // The operation/idempotency key is the audit record's stable replay key.
  // Offline terminals can safely retry a checkout without creating duplicate
  // evidence, while a new checkout operation still receives its own record.
  const requestId = `checkout:${args.operationId}`;
  const existing = await tx.auditLog.findFirst({
    where: {
      action: 'RESERVATION_CHECKED_OUT',
      resource: 'Reservation',
      resourceId: args.reservationId,
      requestId,
    },
    select: { id: true },
  });
  if (existing) return existing;

  return tx.auditLog.create({
    data: {
      organizationId: args.organizationId,
      propertyId: args.propertyId,
      userId: args.operatorId || null,
      userEmail: args.operatorEmail || null,
      userRole: args.operatorRole || null,
      action: 'RESERVATION_CHECKED_OUT',
      resource: 'Reservation',
      resourceId: args.reservationId,
      previousValue: {
        status: args.previousStatus || null,
        checkOut: args.previousCheckOut?.toISOString() || null,
      },
      newValue: {
        status: 'CHECKED_OUT',
        checkOut: (args.checkOut || args.occurredAt || new Date()).toISOString(),
        operationId: args.operationId,
        source: args.source,
        deviceId: args.deviceId || null,
        terminalId: args.terminalId || null,
        businessDate: args.businessDate.toISOString().slice(0, 10),
        occurredAt: (args.occurredAt || new Date()).toISOString(),
        ...args.metadata,
      },
      ipAddress: args.ipAddress || null,
      userAgent: args.userAgent || null,
      requestId,
    },
  });
}
