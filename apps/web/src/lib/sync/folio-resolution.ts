export interface FolioResolutionResult {
  folioId: string;
  version: number;
  resolvedVia:
    | 'DIRECT'
    | 'CORPORATE_CITY_LEDGER'
    | 'RESERVATION_FOLIO'
    | 'CORPORATE_ACCOUNT'
    | 'CITY_LEDGER_ACCOUNT';
}

/**
 * Resolves the authoritative cloud Folio ID for an offline sync event.
 * Desktop terminals keep their locally-created SQLite folio UUID for offline
 * corporate stays even after pulling the cloud shared CITY_LEDGER folio, so a
 * missing aggregateId must fall back to the reservation's corporate ledger or
 * reservation folio across all financial event types (not just POST_PAYMENT).
 */
export async function resolveCloudFolioIdForEvent(
  db: any,
  input: {
    aggregateId: string;
    propertyId: string;
    reservationId?: unknown;
    corporateAccountId?: unknown;
    accountId?: unknown;
  },
): Promise<FolioResolutionResult | null> {
  const aggregateId = String(input.aggregateId || '').trim();
  if (aggregateId) {
    const direct = await db.folio.findFirst({
      where: { id: aggregateId, propertyId: input.propertyId },
      select: { id: true, version: true },
    });
    if (direct) {
      return {
        folioId: direct.id,
        version: direct.version,
        resolvedVia: 'DIRECT',
      };
    }
  }

  const reservationId =
    typeof input.reservationId === 'string' && input.reservationId.trim()
      ? input.reservationId.trim()
      : null;

  if (reservationId) {
    const reservation = await db.reservation.findFirst({
      where: { id: reservationId, propertyId: input.propertyId },
      select: { id: true, corporateAccountId: true },
    });

    if (reservation?.corporateAccountId) {
      const corpFolio = await db.folio.findFirst({
        where: {
          corporateAccountId: reservation.corporateAccountId,
          propertyId: input.propertyId,
          type: 'CITY_LEDGER',
          status: 'OPEN',
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, version: true },
      });
      if (corpFolio) {
        return {
          folioId: corpFolio.id,
          version: corpFolio.version,
          resolvedVia: 'CORPORATE_CITY_LEDGER',
        };
      }
    }

    const openResFolio = await db.folio.findFirst({
      where: {
        reservationId,
        propertyId: input.propertyId,
        status: 'OPEN',
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, version: true },
    });
    if (openResFolio) {
      return {
        folioId: openResFolio.id,
        version: openResFolio.version,
        resolvedVia: 'RESERVATION_FOLIO',
      };
    }

    const anyResFolio = await db.folio.findFirst({
      where: {
        reservationId,
        propertyId: input.propertyId,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, version: true },
    });
    if (anyResFolio) {
      return {
        folioId: anyResFolio.id,
        version: anyResFolio.version,
        resolvedVia: 'RESERVATION_FOLIO',
      };
    }
  }

  const corporateAccountId =
    typeof input.corporateAccountId === 'string' && input.corporateAccountId.trim()
      ? input.corporateAccountId.trim()
      : null;

  if (corporateAccountId) {
    const corpFolio = await db.folio.findFirst({
      where: {
        corporateAccountId,
        propertyId: input.propertyId,
        type: 'CITY_LEDGER',
        status: 'OPEN',
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, version: true },
    });
    if (corpFolio) {
      return {
        folioId: corpFolio.id,
        version: corpFolio.version,
        resolvedVia: 'CORPORATE_ACCOUNT',
      };
    }
  }

  const accountId =
    typeof input.accountId === 'string' && input.accountId.trim()
      ? input.accountId.trim()
      : null;

  if (accountId && db.cityLedgerAccount?.findUnique) {
    const clAcc = await db.cityLedgerAccount.findUnique({
      where: { id: accountId },
      include: { CorporateAccount: { select: { id: true } } },
    });
    const corpIds = Array.isArray(clAcc?.CorporateAccount)
      ? clAcc.CorporateAccount.map((c: { id: string }) => c.id)
      : [];
    if (corpIds.length > 0) {
      const corpFolio = await db.folio.findFirst({
        where: {
          corporateAccountId: { in: corpIds },
          propertyId: input.propertyId,
          type: 'CITY_LEDGER',
          status: 'OPEN',
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, version: true },
      });
      if (corpFolio) {
        return {
          folioId: corpFolio.id,
          version: corpFolio.version,
          resolvedVia: 'CITY_LEDGER_ACCOUNT',
        };
      }
    }
  }

  return null;
}

/**
 * Checks whether an incoming DAY_USE_ROOM_CHARGE is redundant because Night
 * Audit already billed ROOM_CHARGE for the same reservation on the same or
 * adjacent operational business date.
 * Strictly checks `source: 'ROOM_CHARGE'` (not `'DAY_USE_ROOM_CHARGE'`) so
 * sibling VAT/Service-Charge/FNB breakdown lines pushed in the same checkout
 * batch never block one another.
 */
export async function hasExistingNightAuditRoomChargeForDayUse(
  db: any,
  input: {
    folioId: string;
    reservationId?: unknown;
    chargeSource?: unknown;
    postingBusinessDate: Date;
  },
): Promise<{ id: string } | null> {
  if (String(input.chargeSource || '').toUpperCase() !== 'DAY_USE_ROOM_CHARGE') {
    return null;
  }
  const reservationId =
    typeof input.reservationId === 'string' && input.reservationId.trim()
      ? input.reservationId.trim()
      : null;
  if (!reservationId) return null;

  const dayEnd = new Date(input.postingBusinessDate);
  dayEnd.setUTCHours(23, 59, 59, 999);
  const windowStart = new Date(input.postingBusinessDate);
  windowStart.setUTCDate(windowStart.getUTCDate() - 1);
  windowStart.setUTCHours(0, 0, 0, 0);

  return db.folioItem.findFirst({
    where: {
      folioId: input.folioId,
      reservationId,
      source: 'ROOM_CHARGE',
      voidedAt: null,
      businessDate: {
        gte: windowStart,
        lte: dayEnd,
      },
    },
    select: { id: true },
  });
}
