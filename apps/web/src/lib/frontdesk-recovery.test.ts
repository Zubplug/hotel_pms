import { describe, expect, it, vi } from "vitest";
import {
  FRONTDESK_RECOVERY_TILL_NAME,
  ensureFrontdeskRecoveryShift,
  ensureFrontdeskRecoveryShiftWithClient,
  getOrCreateFrontdeskRecoveryTill,
} from "./frontdesk-recovery";

function makeDb(overrides: {
  findFirst?: (args: any) => Promise<any>;
  create?: (args: any) => Promise<any>;
} = {}) {
  return {
    cashAccount: {
      findFirst: vi.fn(overrides.findFirst ?? (async () => null)),
      create: vi.fn(overrides.create ?? (async () => ({ id: "recovery-till" }))),
    },
  };
}

describe("getOrCreateFrontdeskRecoveryTill", () => {
  it("returns the existing recovery till without creating another", async () => {
    const db = makeDb({
      findFirst: async () => ({ id: "existing-till" }),
    });

    const till = await getOrCreateFrontdeskRecoveryTill(db as any, "property-1");

    expect(till).toEqual({ id: "existing-till" });
    expect(db.cashAccount.create).not.toHaveBeenCalled();
  });

  it("creates the recovery till and copies the ledger account from a normal till", async () => {
    const db = makeDb({
      findFirst: async (args) => {
        if (args.where?.name?.not) return { glAccountId: "gl-frontdesk" };
        return null;
      },
    });

    const till = await getOrCreateFrontdeskRecoveryTill(db as any, "property-1");

    expect(till).toEqual({ id: "recovery-till" });
    expect(db.cashAccount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          propertyId: "property-1",
          name: FRONTDESK_RECOVERY_TILL_NAME,
          type: "FRONTDESK_TILL",
          isActive: true,
          glAccountId: "gl-frontdesk",
        }),
      }),
    );
  });

  it("returns the winning till when a parallel create hits the unique rule", async () => {
    let created = false;
    const db = makeDb({
      findFirst: async (args) => {
        if (args.where?.name?.not) return { glAccountId: null };
        return created ? { id: "winner-till" } : null;
      },
      create: async () => {
        created = true;
        throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
      },
    });

    const till = await getOrCreateFrontdeskRecoveryTill(db as any, "property-1");

    expect(till).toEqual({ id: "winner-till" });
    expect(db.cashAccount.create).toHaveBeenCalledTimes(1);
  });

  it("creates the till and the recovery shift in one transaction", async () => {
    const upsert = vi.fn(async () => ({ id: "recovery-shift" }));
    const tx = makeDb({
      create: async () => ({ id: "new-recovery-till" }),
      findFirst: async (args) => (args.where?.name?.not ? { glAccountId: null } : null),
    }) as any;
    tx.frontdeskSession = { upsert };
    const db = { $transaction: vi.fn(async (fn: (client: any) => Promise<any>) => fn(tx)) };

    const result = await ensureFrontdeskRecoveryShift(db, {
      id: "abcdef12-0000-4000-8000-000000000000",
      propertyId: "property-1",
      staffId: "staff-1",
      businessDate: new Date("2026-12-20T00:00:00.000Z"),
    });

    expect(result).toEqual({ id: "recovery-shift" });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "abcdef12-0000-4000-8000-000000000000" },
        create: expect.objectContaining({
          propertyId: "property-1",
          staffId: "staff-1",
          cashAccountId: "new-recovery-till",
          shiftReference: "FD-RECOVERY-ABCDEF12",
          openingFloat: 0,
        }),
      }),
    );
  });

  it("uses the caller's transaction client without opening a new transaction", async () => {
    const upsert = vi.fn(async () => ({ id: "recovery-shift" }));
    const tx = makeDb({
      create: async () => ({ id: "new-recovery-till" }),
      findFirst: async (args) => (args.where?.name?.not ? { glAccountId: null } : null),
    }) as any;
    tx.frontdeskSession = { upsert };
    tx.$transaction = vi.fn();

    const result = await ensureFrontdeskRecoveryShiftWithClient(tx, {
      id: "abcdef12-0000-4000-8000-000000000000",
      propertyId: "property-1",
      staffId: "staff-1",
      businessDate: new Date("2026-12-20T00:00:00.000Z"),
    });

    expect(result).toEqual({ id: "recovery-shift" });
    expect(tx.$transaction).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("rethrows unexpected create errors", async () => {
    const db = makeDb({
      create: async () => {
        throw Object.assign(new Error("connection lost"), { code: "P1001" });
      },
    });

    await expect(
      getOrCreateFrontdeskRecoveryTill(db as any, "property-1"),
    ).rejects.toThrow("connection lost");
  });
});
