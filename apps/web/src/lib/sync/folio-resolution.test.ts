import { describe, expect, it, vi } from 'vitest';
import {
  hasExistingNightAuditRoomChargeForDayUse,
  resolveCloudFolioIdForEvent,
} from './folio-resolution';

describe('folio-resolution helpers', () => {
  it('returns DIRECT match when folio exists in cloud', async () => {
    const db = {
      folio: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'cloud-f1', version: 4 }),
      },
      reservation: { findFirst: vi.fn() },
    };

    const res = await resolveCloudFolioIdForEvent(db, {
      aggregateId: 'cloud-f1',
      propertyId: 'prop-1',
      reservationId: 'res-1',
    });

    expect(res).toEqual({
      folioId: 'cloud-f1',
      version: 4,
      resolvedVia: 'DIRECT',
    });
    expect(db.reservation.findFirst).not.toHaveBeenCalled();
  });

  it('resolves stale offline corporate folio ID via reservation corporateAccountId shared CITY_LEDGER folio', async () => {
    const db = {
      folio: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null) // direct lookup misses offline UUID 4225a689...
          .mockResolvedValueOnce({ id: 'fol-575408', version: 3 }), // corporate shared CITY_LEDGER
      },
      reservation: {
        findFirst: vi.fn().mockResolvedValueOnce({
          id: 'res-corp-1',
          corporateAccountId: 'corp-nepwhan',
        }),
      },
    };

    const res = await resolveCloudFolioIdForEvent(db, {
      aggregateId: '4225a689-83d5-413c-9031-50629875e865',
      propertyId: 'prop-1',
      reservationId: 'res-corp-1',
    });

    expect(res).toEqual({
      folioId: 'fol-575408',
      version: 3,
      resolvedVia: 'CORPORATE_CITY_LEDGER',
    });
  });

  it('resolves missing individual folio ID to OPEN reservation folio', async () => {
    const db = {
      folio: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'guest-fol-9', version: 2 }),
      },
      reservation: {
        findFirst: vi.fn().mockResolvedValueOnce({
          id: 'res-guest-1',
          corporateAccountId: null,
        }),
      },
    };

    const res = await resolveCloudFolioIdForEvent(db, {
      aggregateId: 'offline-folio-id',
      propertyId: 'prop-1',
      reservationId: 'res-guest-1',
    });

    expect(res).toEqual({
      folioId: 'guest-fol-9',
      version: 2,
      resolvedVia: 'RESERVATION_FOLIO',
    });
  });

  it('detects Night Audit ROOM_CHARGE coverage ONLY for DAY_USE_ROOM_CHARGE and does not collide across VAT/SC siblings', async () => {
    const findFirst = vi.fn().mockResolvedValueOnce({ id: 'item-na-1' });
    const db = { folioItem: { findFirst } };

    const covered = await hasExistingNightAuditRoomChargeForDayUse(db, {
      folioId: 'fol-575408',
      reservationId: 'res-1',
      chargeSource: 'DAY_USE_ROOM_CHARGE',
      postingBusinessDate: new Date('2026-12-07T00:00:00.000Z'),
    });

    expect(covered).toEqual({ id: 'item-na-1' });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          folioId: 'fol-575408',
          reservationId: 'res-1',
          source: 'ROOM_CHARGE',
          voidedAt: null,
        }),
      }),
    );

    const nonDayUse = await hasExistingNightAuditRoomChargeForDayUse(db, {
      folioId: 'fol-575408',
      reservationId: 'res-1',
      chargeSource: 'POS',
      postingBusinessDate: new Date('2026-12-07T00:00:00.000Z'),
    });
    expect(nonDayUse).toBeNull();
  });

  it('resolves via corporateAccountId and cityLedgerAccount when reservationId is absent', async () => {
    const dbCorp = {
      folio: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'fol-575408', version: 5 }),
      },
    };
    const byCorp = await resolveCloudFolioIdForEvent(dbCorp, {
      aggregateId: 'missing-folio',
      propertyId: 'prop-1',
      corporateAccountId: 'corp-nepwhan',
    });
    expect(byCorp).toEqual({
      folioId: 'fol-575408',
      version: 5,
      resolvedVia: 'CORPORATE_ACCOUNT',
    });

    const dbAccount = {
      folio: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'fol-575408', version: 6 }),
      },
      cityLedgerAccount: {
        findUnique: vi.fn().mockResolvedValueOnce({
          id: 'cla-1',
          CorporateAccount: [{ id: 'corp-nepwhan' }],
        }),
      },
    };
    const byAccount = await resolveCloudFolioIdForEvent(dbAccount, {
      aggregateId: 'missing-folio',
      propertyId: 'prop-1',
      accountId: 'cla-1',
    });
    expect(byAccount).toEqual({
      folioId: 'fol-575408',
      version: 6,
      resolvedVia: 'CITY_LEDGER_ACCOUNT',
    });
  });
});
