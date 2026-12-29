import { randomUUID } from 'node:crypto';
import prisma, {
  calculateSpaPointsEarned,
  calculateSpaPointsRedemption,
  extractSpaLoyaltyRules,
  resolveLoyaltyTier,
  type Prisma,
} from '@hotel-pms/db';

type TxClient = Prisma.TransactionClient | typeof prisma;

export async function getOrDefaultSpaLoyaltyProgram(
  tx: TxClient,
  organizationId: string,
  propertyId: string,
) {
  const existing = await tx.spaLoyaltyProgram.findUnique({ where: { propertyId } });
  if (existing) return existing;
  return {
    id: null,
    organizationId,
    propertyId,
    isEnabled: false,
    programName: 'Wellness Rewards',
    earnCurrencyUnit: 1000,
    earnPointsPerUnit: 10,
    earnOnServices: true,
    earnOnRetail: true,
    earnOnPackages: true,
    earnOnMemberships: true,
    welcomeBonusPoints: 0,
    nairaPerPoint: 10,
    minRedeemPoints: 50,
    maxRedeemPercentOfBill: 100,
    allowPartialRedemption: true,
  };
}

export async function getSpaLoyaltyOverview(params: {
  organizationId: string;
  propertyId: string;
  guestId?: string | null;
}) {
  const [program, accounts, transactions] = await Promise.all([
    getOrDefaultSpaLoyaltyProgram(prisma, params.organizationId, params.propertyId),
    prisma.spaLoyaltyAccount.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        ...(params.guestId ? { guestId: params.guestId } : {}),
      },
      include: {
        guest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, isVip: true, vipLevel: true } },
      },
      orderBy: [{ pointsBalance: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
    }),
    prisma.spaLoyaltyTransaction.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        ...(params.guestId ? { guestId: params.guestId } : {}),
      },
      include: {
        guest: { select: { id: true, firstName: true, lastName: true, phone: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 60,
    }),
  ]);

  return {
    program: {
      ...program,
      earnCurrencyUnit: Number(program.earnCurrencyUnit),
      earnPointsPerUnit: Number(program.earnPointsPerUnit),
      nairaPerPoint: Number(program.nairaPerPoint),
    },
    accounts,
    transactions: transactions.map((t) => ({ ...t, nairaValue: Number(t.nairaValue) })),
  };
}

export async function updateSpaLoyaltyProgram(params: {
  organizationId: string;
  propertyId: string;
  isEnabled: boolean;
  programName: string;
  earnCurrencyUnit: number;
  earnPointsPerUnit: number;
  earnOnServices: boolean;
  earnOnRetail: boolean;
  earnOnPackages: boolean;
  earnOnMemberships: boolean;
  welcomeBonusPoints: number;
  nairaPerPoint: number;
  minRedeemPoints: number;
  maxRedeemPercentOfBill: number;
  allowPartialRedemption: boolean;
}) {
  const saved = await prisma.spaLoyaltyProgram.upsert({
    where: { propertyId: params.propertyId },
    create: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      isEnabled: params.isEnabled,
      programName: params.programName.trim() || 'Wellness Rewards',
      earnCurrencyUnit: params.earnCurrencyUnit,
      earnPointsPerUnit: params.earnPointsPerUnit,
      earnOnServices: params.earnOnServices,
      earnOnRetail: params.earnOnRetail,
      earnOnPackages: params.earnOnPackages,
      earnOnMemberships: params.earnOnMemberships,
      welcomeBonusPoints: Math.max(0, Math.floor(params.welcomeBonusPoints)),
      nairaPerPoint: params.nairaPerPoint,
      minRedeemPoints: Math.max(0, Math.floor(params.minRedeemPoints)),
      maxRedeemPercentOfBill: Math.min(100, Math.max(1, Math.floor(params.maxRedeemPercentOfBill))),
      allowPartialRedemption: params.allowPartialRedemption,
    },
    update: {
      isEnabled: params.isEnabled,
      programName: params.programName.trim() || 'Wellness Rewards',
      earnCurrencyUnit: params.earnCurrencyUnit,
      earnPointsPerUnit: params.earnPointsPerUnit,
      earnOnServices: params.earnOnServices,
      earnOnRetail: params.earnOnRetail,
      earnOnPackages: params.earnOnPackages,
      earnOnMemberships: params.earnOnMemberships,
      welcomeBonusPoints: Math.max(0, Math.floor(params.welcomeBonusPoints)),
      nairaPerPoint: params.nairaPerPoint,
      minRedeemPoints: Math.max(0, Math.floor(params.minRedeemPoints)),
      maxRedeemPercentOfBill: Math.min(100, Math.max(1, Math.floor(params.maxRedeemPercentOfBill))),
      allowPartialRedemption: params.allowPartialRedemption,
    },
  });

  return {
    ...saved,
    earnCurrencyUnit: Number(saved.earnCurrencyUnit),
    earnPointsPerUnit: Number(saved.earnPointsPerUnit),
    nairaPerPoint: Number(saved.nairaPerPoint),
  };
}

export async function ensureGuestInTx(
  tx: TxClient,
  params: {
    organizationId: string;
    propertyId: string;
    guestId?: string | null;
    customerName?: string | null;
    customerPhone?: string | null;
    customerEmail?: string | null;
  },
): Promise<string | null> {
  if (params.guestId) {
    const found = await tx.guest.findFirst({
      where: { id: params.guestId, propertyId: params.propertyId },
      select: { id: true },
    });
    if (found) return found.id;
  }

  const phone = params.customerPhone?.trim() || null;
  const email = params.customerEmail?.trim().toLowerCase() || null;
  if (!phone && !email) {
    // Only auto-create named customer profiles when contact info exists (skip anonymous "Walk-In Guest").
    return null;
  }

  const matched = await tx.guest.findFirst({
    where: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      deletedAt: null,
      OR: [
        ...(phone ? [{ phone }] : []),
        ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
      ],
    },
    select: { id: true },
  });
  if (matched) return matched.id;

  const parts = (params.customerName || 'Spa Guest').trim().split(/\s+/);
  const created = await tx.guest.create({
    data: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      firstName: parts[0] || 'Spa',
      lastName: parts.slice(1).join(' ') || 'Guest',
      phone,
      email,
    },
    select: { id: true },
  });
  return created.id;
}

export async function ensureLoyaltyAccountInTx(
  tx: TxClient,
  params: { organizationId: string; propertyId: string; guestId: string; welcomeBonusPoints?: number; actorId?: string | null },
) {
  let account = await tx.spaLoyaltyAccount.findUnique({
    where: { propertyId_guestId: { propertyId: params.propertyId, guestId: params.guestId } },
  });
  if (account) return account;

  const bonus = Math.max(0, Math.floor(params.welcomeBonusPoints ?? 0));
  const tier = resolveLoyaltyTier(bonus);
  account = await tx.spaLoyaltyAccount.create({
    data: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      guestId: params.guestId,
      pointsBalance: bonus,
      lifetimePointsEarned: bonus,
      tierName: tier.name,
      lastActivityAt: bonus > 0 ? new Date() : null,
    },
  });

  if (bonus > 0) {
    await tx.spaLoyaltyTransaction.create({
      data: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        accountId: account.id,
        guestId: params.guestId,
        type: 'BONUS',
        points: bonus,
        nairaValue: 0,
        balanceAfter: bonus,
        referenceType: 'WELCOME_BONUS',
        referenceId: params.guestId,
        description: `Welcome loyalty bonus (+${bonus} pts)`,
        actorId: params.actorId ?? null,
        operationId: `spa_loy_welcome_${params.propertyId}_${params.guestId}`,
      },
    });
  }
  return account;
}

export async function redeemSpaPointsInTx(
  tx: TxClient,
  params: {
    organizationId: string;
    propertyId: string;
    guestId: string;
    billTotal: number;
    requestedPoints: number;
    referenceType: string;
    referenceId: string;
    description: string;
    actorId?: string | null;
    operationId: string;
  },
) {
  const existing = await tx.spaLoyaltyTransaction.findUnique({ where: { operationId: params.operationId } });
  const program = await getOrDefaultSpaLoyaltyProgram(tx, params.organizationId, params.propertyId);
  const account = await ensureLoyaltyAccountInTx(tx, {
    organizationId: params.organizationId,
    propertyId: params.propertyId,
    guestId: params.guestId,
    welcomeBonusPoints: 0,
  });

  if (existing) {
    return {
      pointsUsed: Math.abs(existing.points),
      discountAmount: Number(existing.nairaValue),
      remainingPayable: Math.max(0, Number((params.billTotal - Number(existing.nairaValue)).toFixed(2))),
      balanceAfter: existing.balanceAfter,
    };
  }

  const calc = calculateSpaPointsRedemption({
    billTotal: params.billTotal,
    pointsBalance: account.pointsBalance,
    requestedPoints: params.requestedPoints,
    program: {
      isEnabled: program.isEnabled,
      nairaPerPoint: Number(program.nairaPerPoint),
      minRedeemPoints: program.minRedeemPoints,
      maxRedeemPercentOfBill: program.maxRedeemPercentOfBill,
    },
  });

  if (!calc.eligible || calc.pointsUsed <= 0) {
    throw new Error(calc.reason || 'Requested points cannot be redeemed on this transaction');
  }

  const nextBalance = Math.max(0, account.pointsBalance - calc.pointsUsed);
  await tx.spaLoyaltyAccount.update({
    where: { id: account.id },
    data: {
      pointsBalance: nextBalance,
      lifetimePointsRedeemed: { increment: calc.pointsUsed },
      lastActivityAt: new Date(),
    },
  });

  await tx.spaLoyaltyTransaction.create({
    data: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      accountId: account.id,
      guestId: params.guestId,
      type: 'REDEEM',
      points: -calc.pointsUsed,
      nairaValue: calc.discountAmount,
      balanceAfter: nextBalance,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      description: params.description,
      actorId: params.actorId ?? null,
      operationId: params.operationId,
    },
  });

  return {
    pointsUsed: calc.pointsUsed,
    discountAmount: calc.discountAmount,
    remainingPayable: calc.remainingPayable,
    balanceAfter: nextBalance,
  };
}

export async function awardSpaPointsInTx(
  tx: TxClient,
  params: {
    organizationId: string;
    propertyId: string;
    guestId: string;
    serviceAmountPaid: number;
    retailAmountPaid: number;
    packageAmountPaid?: number;
    membershipAmountPaid?: number;
    referenceType: string;
    referenceId: string;
    description: string;
    actorId?: string | null;
    operationId: string;
  },
) {
  const existing = await tx.spaLoyaltyTransaction.findUnique({ where: { operationId: params.operationId } });
  const program = await getOrDefaultSpaLoyaltyProgram(tx, params.organizationId, params.propertyId);
  if (!program.isEnabled) {
    return { pointsEarned: 0, balanceAfter: 0, tierName: 'BRONZE' as const };
  }

  const account = await ensureLoyaltyAccountInTx(tx, {
    organizationId: params.organizationId,
    propertyId: params.propertyId,
    guestId: params.guestId,
    welcomeBonusPoints: program.welcomeBonusPoints,
    actorId: params.actorId,
  });
  if (existing) {
    return {
      pointsEarned: existing.points,
      balanceAfter: existing.balanceAfter,
      tierName: account.tierName,
    };
  }

  let eligibleNetPaid = 0;
  if (program.earnOnServices) eligibleNetPaid += Math.max(0, params.serviceAmountPaid || 0);
  if (program.earnOnRetail) eligibleNetPaid += Math.max(0, params.retailAmountPaid || 0);
  if (program.earnOnPackages) eligibleNetPaid += Math.max(0, params.packageAmountPaid || 0);
  if (program.earnOnMemberships) eligibleNetPaid += Math.max(0, params.membershipAmountPaid || 0);

  const loc = await tx.spaLocation.findFirst({
    where: { organizationId: params.organizationId, propertyId: params.propertyId, isActive: true },
    select: { deliveryFeeConfig: true },
    orderBy: { createdAt: 'asc' },
  });
  const extRules = extractSpaLoyaltyRules(loc?.deliveryFeeConfig);

  const earned = calculateSpaPointsEarned({
    eligibleNetPaid,
    lifetimePointsEarned: account.lifetimePointsEarned,
    program: {
      isEnabled: program.isEnabled,
      earnCurrencyUnit: Number(program.earnCurrencyUnit),
      earnPointsPerUnit: Number(program.earnPointsPerUnit),
    },
    minEarnSpend: extRules.minEarnSpend,
    maxPointsPerOrder: extRules.maxPointsPerOrder,
    itemRules: extRules.itemRules,
  });

  if (earned.pointsEarned <= 0) {
    return { pointsEarned: 0, balanceAfter: account.pointsBalance, tierName: account.tierName };
  }

  const nextLifetime = account.lifetimePointsEarned + earned.pointsEarned;
  const nextBalance = account.pointsBalance + earned.pointsEarned;
  const nextTier = resolveLoyaltyTier(nextLifetime);

  await tx.spaLoyaltyAccount.update({
    where: { id: account.id },
    data: {
      pointsBalance: nextBalance,
      lifetimePointsEarned: nextLifetime,
      tierName: nextTier.name,
      lastActivityAt: new Date(),
    },
  });

  if (nextTier.name !== 'BRONZE') {
    await tx.guest.updateMany({
      where: { id: params.guestId, propertyId: params.propertyId },
      data: { isVip: true, vipLevel: nextTier.name },
    });
  }

  await tx.spaLoyaltyTransaction.create({
    data: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      accountId: account.id,
      guestId: params.guestId,
      type: 'EARN',
      points: earned.pointsEarned,
      nairaValue: Number((earned.pointsEarned * Number(program.nairaPerPoint)).toFixed(2)),
      balanceAfter: nextBalance,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      description: `${params.description} (${nextTier.name} ${earned.multiplier}x)`,
      actorId: params.actorId ?? null,
      operationId: params.operationId,
    },
  });

  return { pointsEarned: earned.pointsEarned, balanceAfter: nextBalance, tierName: nextTier.name };
}

export async function reverseLoyaltyForRefundInTx(
  tx: TxClient,
  params: {
    organizationId: string;
    propertyId: string;
    referenceId: string;
    actorId?: string | null;
    operationId: string;
  },
) {
  const originalTxs = await tx.spaLoyaltyTransaction.findMany({
    where: {
      propertyId: params.propertyId,
      referenceId: params.referenceId,
      type: { in: ['EARN', 'REDEEM'] },
    },
    orderBy: [{ createdAt: 'asc' }],
  });
  if (originalTxs.length === 0) return;

  for (const orig of originalTxs) {
    const revOpId = `spa_loy_rev_${params.operationId}_${orig.id}`;
    if (await tx.spaLoyaltyTransaction.findUnique({ where: { operationId: revOpId } })) continue;

    const account = await tx.spaLoyaltyAccount.findUnique({ where: { id: orig.accountId } });
    if (!account) continue;

    if (orig.type === 'EARN') {
      const clawback = Math.min(account.pointsBalance, Math.abs(orig.points));
      if (clawback > 0) {
        const nextBalance = account.pointsBalance - clawback;
        await tx.spaLoyaltyAccount.update({
          where: { id: account.id },
          data: { pointsBalance: nextBalance, lastActivityAt: new Date() },
        });
        await tx.spaLoyaltyTransaction.create({
          data: {
            organizationId: params.organizationId,
            propertyId: params.propertyId,
            accountId: account.id,
            guestId: orig.guestId,
            type: 'REFUND_CLAWBACK',
            points: -clawback,
            nairaValue: orig.nairaValue,
            balanceAfter: nextBalance,
            referenceType: 'REFUND',
            referenceId: params.referenceId,
            description: `Points reversed on refund (${orig.description})`,
            actorId: params.actorId ?? null,
            operationId: revOpId,
          },
        });
      }
    } else if (orig.type === 'REDEEM') {
      const restore = Math.abs(orig.points);
      const nextBalance = account.pointsBalance + restore;
      await tx.spaLoyaltyAccount.update({
        where: { id: account.id },
        data: { pointsBalance: nextBalance, lastActivityAt: new Date() },
      });
      await tx.spaLoyaltyTransaction.create({
        data: {
          organizationId: params.organizationId,
          propertyId: params.propertyId,
          accountId: account.id,
          guestId: orig.guestId,
          type: 'REFUND_RESTORE',
          points: restore,
          nairaValue: orig.nairaValue,
          balanceAfter: nextBalance,
          referenceType: 'REFUND',
          referenceId: params.referenceId,
          description: `Redeemed points restored on refund (${orig.description})`,
          actorId: params.actorId ?? null,
          operationId: revOpId,
        },
      });
    }
  }
}

export async function adjustSpaGuestPoints(params: {
  organizationId: string;
  propertyId: string;
  guestId: string;
  pointsDelta: number;
  reason: string;
  actorId: string;
  operationId?: string;
}) {
  return prisma.$transaction(async (tx) => {
    if (params.operationId) {
      const existingTx = await tx.spaLoyaltyTransaction.findUnique({
        where: { operationId: params.operationId },
      });
      if (existingTx) {
        const existingAcc = await tx.spaLoyaltyAccount.findUnique({ where: { id: existingTx.accountId } });
        return { account: existingAcc, transaction: existingTx, idempotent: true };
      }
    }

    const account = await ensureLoyaltyAccountInTx(tx, {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      guestId: params.guestId,
    });
    const delta = Math.trunc(params.pointsDelta);
    if (delta === 0) throw new Error('Points adjustment cannot be zero');
    const nextBalance = account.pointsBalance + delta;
    if (nextBalance < 0) throw new Error('Adjustment would result in negative points balance');

    const nextLifetime = delta > 0 ? account.lifetimePointsEarned + delta : account.lifetimePointsEarned;
    const tier = resolveLoyaltyTier(nextLifetime);

    const updated = await tx.spaLoyaltyAccount.update({
      where: { id: account.id },
      data: {
        pointsBalance: nextBalance,
        lifetimePointsEarned: nextLifetime,
        tierName: tier.name,
        lastActivityAt: new Date(),
      },
    });

    const entry = await tx.spaLoyaltyTransaction.create({
      data: {
        id: randomUUID(),
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        accountId: account.id,
        guestId: params.guestId,
        type: delta > 0 ? 'BONUS' : 'ADJUST',
        points: delta,
        nairaValue: 0,
        balanceAfter: nextBalance,
        referenceType: 'MANAGER_ADJUST',
        referenceId: params.guestId,
        description: params.reason.trim(),
        actorId: params.actorId,
        operationId: params.operationId || `spa_loy_adj_${Date.now()}_${randomUUID().slice(0, 6)}`,
      },
    });

    return { account: updated, transaction: entry };
  });
}
