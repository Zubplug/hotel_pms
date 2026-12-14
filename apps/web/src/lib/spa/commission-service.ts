import prisma from '@hotel-pms/db';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
import { computeCommissionAmount, selectBestCommissionRule } from '@/lib/spa/commission-utils';

/**
 * Accrues therapist commission atomically when a treatment session completes.
 * Posts Debit 6150 (Spa Commission Expense) -> Credit 2155 (Accrued Spa Commissions Payable).
 */
export async function accrueSpaSessionCommissionInTx(
  tx: any,
  params: {
    sessionId: string;
    organizationId: string;
    propertyId: string;
    spaLocationId: string;
    therapistId?: string | null;
    spaServiceId?: string | null;
    servicePrice: number;
    taxRate?: number;
    taxTreatment?: string;
    actorId?: string | null;
  },
) {
  if (!params.therapistId) return { accrued: false, commissionAmount: 0 };

  const existing = await tx.spaCommission.findUnique({ where: { sessionId: params.sessionId } });
  if (existing) return { accrued: true, commissionAmount: Number(existing.commissionAmount), idempotent: true };

  const rules = await tx.spaCommissionRule.findMany({
    where: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      spaLocationId: params.spaLocationId,
      isActive: true,
    },
  });

  const bestRule = selectBestCommissionRule(
    rules.map((r: any) => ({
      id: r.id,
      name: r.name,
      therapistId: r.therapistId,
      spaServiceId: r.spaServiceId,
      ruleType: r.ruleType,
      rate: Number(r.rate),
      eligibleBasis: r.eligibleBasis,
      isActive: r.isActive,
    })),
    { therapistId: params.therapistId, spaServiceId: params.spaServiceId },
  );

  if (!bestRule) {
    return { accrued: false, commissionAmount: 0 };
  }

  const { eligibleRevenue, commissionAmount } = computeCommissionAmount({
    grossServicePrice: params.servicePrice,
    taxRate: params.taxRate,
    taxTreatment: params.taxTreatment,
    rule: bestRule,
  });

  if (commissionAmount <= 0) {
    return { accrued: false, commissionAmount: 0 };
  }

  const property = await tx.property.findUnique({
    where: { id: params.propertyId },
    select: { businessDate: true, timezone: true },
  });
  const businessDate = property?.businessDate || getPropertyBusinessDate(property?.timezone);
  const loc = await tx.spaLocation.findUnique({ where: { id: params.spaLocationId }, select: { posOutletId: true } });

  const { expenseId, payableId } = await GLMappingService.getSpaCommissionAccounts(params.propertyId, tx);
  const journal = await GeneralLedgerService.postJournal(
    {
      userId: params.actorId || 'system',
      propertyIds: [params.propertyId],
      organizationId: params.organizationId,
      role: 'SYSTEM',
      permissions: [],
      outletIds: [],
    } as any,
    {
      propertyId: params.propertyId,
      entryDate: businessDate,
      reference: `SPA-COMM-${params.sessionId.slice(0, 8)}`,
      description: `Spa Therapist Commission Accrual (${bestRule.name})`,
      sourceModule: 'HR',
      lines: [
        {
          accountId: expenseId,
          debit: commissionAmount,
          credit: 0,
          description: `Therapist commission expense (6150)`,
          sourceType: 'SPA_COMMISSION',
          sourceId: params.sessionId,
          outletId: loc?.posOutletId ?? undefined,
        },
        {
          accountId: payableId,
          debit: 0,
          credit: commissionAmount,
          description: `Accrued Spa commissions payable (2155)`,
          sourceType: 'SPA_COMMISSION',
          sourceId: params.sessionId,
          outletId: loc?.posOutletId ?? undefined,
        },
      ],
    },
    tx,
  );

  const commission = await tx.spaCommission.create({
    data: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      spaLocationId: params.spaLocationId,
      therapistId: params.therapistId,
      sessionId: params.sessionId,
      spaServiceId: params.spaServiceId ?? null,
      ruleId: bestRule.id,
      eligibleRevenue,
      commissionAmount,
      status: 'ACCRUED',
      journalEntryId: journal?.id ?? null,
      notes: `Auto-accrued via rule "${bestRule.name}"`,
      operationId: `spa-comm-${params.sessionId}`,
    },
  });

  return { accrued: true, commissionAmount, commission };
}

export async function getSpaCommissionsOverview(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  onlyTherapistUserId?: string | null;
}) {
  const defaultLoc = await ensureDefaultSpaLocation(params.organizationId, params.propertyId);
  const loc = params.spaLocationId
    ? (await prisma.spaLocation.findFirst({ where: { id: params.spaLocationId, propertyId: params.propertyId } })) || defaultLoc
    : defaultLoc;

  let therapistFilterId: string | undefined;
  if (params.onlyTherapistUserId) {
    const matched = await prisma.spaTherapist.findFirst({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        staff: { userId: params.onlyTherapistUserId },
      },
      select: { id: true },
    });
    therapistFilterId = matched?.id ?? '00000000-0000-0000-0000-000000000000';
  }

  const [rules, commissions, therapists, services] = await Promise.all([
    prisma.spaCommissionRule.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id },
      include: {
        therapist: { select: { id: true, displayName: true } },
        service: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    }),
    prisma.spaCommission.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        ...(therapistFilterId ? { therapistId: therapistFilterId } : {}),
      },
      include: {
        therapist: { select: { id: true, displayName: true, staffId: true } },
        service: { select: { id: true, name: true } },
        rule: { select: { id: true, name: true, ruleType: true, rate: true } },
      },
      orderBy: [{ earnedAt: 'desc' }],
      take: 150,
    }),
    prisma.spaTherapist.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, isActive: true },
      select: { id: true, displayName: true, staffId: true },
      orderBy: [{ displayName: 'asc' }],
    }),
    prisma.spaService.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, isActive: true },
      select: { id: true, name: true, price: true },
      orderBy: [{ name: 'asc' }],
    }),
  ]);

  return { location: { id: loc.id, name: loc.name }, rules, commissions, therapists, services };
}

export async function createSpaCommissionRule(input: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  therapistId?: string | null;
  spaServiceId?: string | null;
  name: string;
  ruleType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  rate: number;
  eligibleBasis: 'NET_SERVICE_ONLY' | 'GROSS_SERVICE';
}) {
  const loc = await ensureDefaultSpaLocation(input.organizationId, input.propertyId);
  return prisma.spaCommissionRule.create({
    data: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      spaLocationId: input.spaLocationId || loc.id,
      therapistId: input.therapistId || null,
      spaServiceId: input.spaServiceId || null,
      name: input.name.trim(),
      ruleType: input.ruleType,
      rate: input.rate,
      eligibleBasis: input.eligibleBasis,
      isActive: true,
    },
  });
}

export async function approveSpaCommissions(input: {
  organizationId: string;
  propertyId: string;
  ids: string[];
  actorId: string;
}) {
  const updated = await prisma.spaCommission.updateMany({
    where: {
      id: { in: input.ids },
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      status: 'ACCRUED',
    },
    data: {
      status: 'APPROVED',
      approvedBy: input.actorId,
      approvedAt: new Date(),
    },
  });
  return { approvedCount: updated.count };
}
