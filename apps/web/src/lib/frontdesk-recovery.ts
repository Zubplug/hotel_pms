/**
 * Front Desk recovery shifts hold late charges and payments that cannot be
 * posted to the original cashier session. They carry no physical cash, so
 * they must not consume a cashier till and must not be offered in the normal
 * till picker. Each property gets one dedicated recovery till, mapped to the
 * same ledger account as the property's normal Front Desk tills.
 *
 * The database enforces one recovery till per property with a partial unique
 * index ("CashAccount_property_recovery_till_key"). If two sync requests race
 * to create the till, the loser catches Prisma P2002 and reads the winner.
 */
export const FRONTDESK_RECOVERY_TILL_NAME = "Front Desk Recovery";

type RecoveryTillDb = {
  cashAccount: {
    findFirst: (args: any) => Promise<any>;
    create: (args: any) => Promise<any>;
  };
};

function findRecoveryTill(
  db: RecoveryTillDb,
  propertyId: string,
): Promise<{ id: string } | null> {
  return db.cashAccount.findFirst({
    where: {
      propertyId,
      type: "FRONTDESK_TILL",
      name: FRONTDESK_RECOVERY_TILL_NAME,
    },
    select: { id: true },
  });
}

function isUniqueConstraintError(error: unknown): boolean {
  return (error as any)?.code === "P2002";
}

export async function getOrCreateFrontdeskRecoveryTill(
  db: RecoveryTillDb,
  propertyId: string,
): Promise<{ id: string }> {
  const existing = await findRecoveryTill(db, propertyId);
  if (existing) return existing;

  const referenceTill = await db.cashAccount.findFirst({
    where: {
      propertyId,
      type: "FRONTDESK_TILL",
      isActive: true,
      name: { not: FRONTDESK_RECOVERY_TILL_NAME },
    },
    orderBy: { createdAt: "asc" },
    select: { glAccountId: true },
  });

  try {
    return await db.cashAccount.create({
      data: {
        propertyId,
        name: FRONTDESK_RECOVERY_TILL_NAME,
        type: "FRONTDESK_TILL",
        isActive: true,
        balance: 0,
        glAccountId: referenceTill?.glAccountId ?? null,
      },
      select: { id: true },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const winner = await findRecoveryTill(db, propertyId);
      if (winner) return winner;
    }
    throw error;
  }
}

/**
 * Create the recovery till and its zero-float recovery shift in one database
 * transaction. A retry with the same deterministic shift ID is a no-op, so a
 * failed sync cannot leave an orphan till or a second recovery shift behind.
 */
export type FrontdeskRecoveryShiftArgs = {
  id: string;
  propertyId: string;
  staffId: string;
  businessDate: Date;
};

/**
 * Run the till + recovery shift creation on an existing transaction client.
 * Use this when the recovery shift must commit or roll back together with the
 * sync event that needs it.
 */
export async function ensureFrontdeskRecoveryShiftWithClient(
  db: RecoveryTillDb & {
    frontdeskSession: { upsert: (args: any) => Promise<any> };
  },
  args: FrontdeskRecoveryShiftArgs,
): Promise<{ id: string }> {
  const till = await getOrCreateFrontdeskRecoveryTill(db, args.propertyId);
  return db.frontdeskSession.upsert({
    where: { id: args.id },
    update: {},
    create: {
      id: args.id,
      propertyId: args.propertyId,
      staffId: args.staffId,
      cashAccountId: till.id,
      shiftReference: `FD-RECOVERY-${args.id.slice(0, 8).toUpperCase()}`,
      businessDate: args.businessDate,
      openingFloat: 0,
      systemExpectedCash: 0,
    },
    select: { id: true },
  });
}

/**
 * Standalone variant that opens its own transaction around the till and the
 * recovery shift.
 */
export async function ensureFrontdeskRecoveryShift(
  db: any,
  args: FrontdeskRecoveryShiftArgs,
): Promise<{ id: string }> {
  return db.$transaction((tx: any) =>
    ensureFrontdeskRecoveryShiftWithClient(tx, args),
  );
}
