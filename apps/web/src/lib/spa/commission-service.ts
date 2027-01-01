import prisma from '@hotel-pms/db';
import { extractSpaPayrollConfig } from '@hotel-pms/types';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
import { computeCommissionAmount, selectBestCommissionRule } from '@/lib/spa/commission-utils';

/**
 * Accrues therapist commission atomically when a treatment session completes.
 * Supports multi-practitioner sessions (splitting eligible revenue by commissionShare)
 * and practitioner compensation models (COMMISSION_ONLY, SALARY_ONLY, SALARY_PLUS_COMMISSION).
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
    practitioners?: Array<{ therapistId: string; commissionShare?: number }>;
    spaServiceId?: string | null;
    variantId?: string | null;
    variantName?: string | null;
    serviceName?: string | null;
    department?: string | null;
    serviceType?: string | null;
    appointmentItemId?: string | null;
    servicePrice: number;
    deliveryFee?: number | null;
    travelFeePassThroughPercent?: number | null;
    taxRate?: number;
    taxTreatment?: string;
    actorId?: string | null;
  },
) {
  const assignments =
    params.practitioners && params.practitioners.length > 0
      ? params.practitioners
      : params.therapistId
        ? [{ therapistId: params.therapistId, commissionShare: 1 }]
        : [];

  if (assignments.length === 0) return { accrued: false, commissionAmount: 0, commissions: [] };

  const totalShare = assignments.reduce((s, a) => s + (Number(a.commissionShare ?? 0) > 0 ? Number(a.commissionShare) : 0), 0);
  const normalizedAssignments = assignments.map((a) => ({
    therapistId: a.therapistId,
    share:
      totalShare > 0 && Number(a.commissionShare ?? 0) > 0
        ? Number(a.commissionShare) / totalShare
        : 1 / assignments.length,
  }));

  const [rules, therapists, property, loc, serviceInfo, variantInfo] = await Promise.all([
    tx.spaCommissionRule.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        isActive: true,
      },
    }),
    tx.spaTherapist.findMany({
      where: { id: { in: normalizedAssignments.map((a) => a.therapistId) } },
      select: { id: true, displayName: true, compensationType: true, defaultCommissionPercent: true },
    }),
    tx.property.findUnique({
      where: { id: params.propertyId },
      select: { businessDate: true, timezone: true },
    }),
    tx.spaLocation.findUnique({ where: { id: params.spaLocationId }, select: { posOutletId: true } }),
    params.spaServiceId
      ? tx.spaService.findUnique({ where: { id: params.spaServiceId }, select: { name: true, department: true, serviceType: true } })
      : Promise.resolve(null),
    params.variantId
      ? tx.spaServiceVariant.findUnique({ where: { id: params.variantId }, select: { name: true } })
      : Promise.resolve(null),
  ]);

  const snapshotServiceName = params.serviceName ?? serviceInfo?.name ?? null;
  const snapshotDepartment = params.department ?? serviceInfo?.department ?? null;
  const snapshotServiceType = params.serviceType ?? serviceInfo?.serviceType ?? null;
  const snapshotVariantName = params.variantName ?? variantInfo?.name ?? null;
  const appointmentItemId = params.appointmentItemId ?? null;

  const therapistMap = new Map<string, any>(therapists.map((t: any) => [t.id, t]));
  const businessDate = property?.businessDate || getPropertyBusinessDate(property?.timezone);
  const createdCommissions: any[] = [];
  let totalCommissionAccrued = 0;

  for (const assignee of normalizedAssignments) {
    const existing = await tx.spaCommission.findUnique({
      where: { sessionId_therapistId: { sessionId: params.sessionId, therapistId: assignee.therapistId } },
    });
    if (existing) {
      createdCommissions.push(existing);
      totalCommissionAccrued += Number(existing.commissionAmount);
      continue;
    }

    const th = therapistMap.get(assignee.therapistId);
    if (th?.compensationType === 'SALARY_ONLY') {
      continue;
    }

    let bestRule = selectBestCommissionRule(
      rules.map((r: any) => ({
        id: r.id,
        name: r.name,
        therapistId: r.therapistId,
        spaServiceId: r.spaServiceId,
        variantId: r.variantId,
        department: r.department,
        serviceType: r.serviceType,
        ruleType: r.ruleType,
        rate: Number(r.rate),
        eligibleBasis: r.eligibleBasis,
        isActive: r.isActive,
      })),
      {
        therapistId: assignee.therapistId,
        spaServiceId: params.spaServiceId,
        variantId: params.variantId,
        department: snapshotDepartment,
        serviceType: snapshotServiceType,
      },
    );

    if (!bestRule && th?.defaultCommissionPercent != null && Number(th.defaultCommissionPercent) > 0) {
      bestRule = {
        id: '',
        name: `Practitioner Rate (${Number(th.defaultCommissionPercent)}%)`,
        therapistId: assignee.therapistId,
        spaServiceId: null,
        ruleType: 'PERCENTAGE',
        rate: Number(th.defaultCommissionPercent),
        eligibleBasis: 'NET_SERVICE_ONLY',
        isActive: true,
      };
    }

    if (!bestRule) continue;

    const allocatedGrossPrice = Math.round(params.servicePrice * assignee.share * 100) / 100;
    const { eligibleRevenue, commissionAmount: baseCommissionAmount } = computeCommissionAmount({
      grossServicePrice: allocatedGrossPrice,
      taxRate: params.taxRate,
      taxTreatment: params.taxTreatment,
      rule: bestRule,
    });

    const rawDeliveryFee = Math.max(0, Number(params.deliveryFee ?? 0));
    const passThroughPct = Math.min(100, Math.max(0, Number(params.travelFeePassThroughPercent ?? 100)));
    const travelReimbursement =
      rawDeliveryFee > 0 && passThroughPct > 0
        ? Math.round(rawDeliveryFee * (passThroughPct / 100) * assignee.share * 100) / 100
        : 0;
    const commissionAmount = Math.round((baseCommissionAmount + travelReimbursement) * 100) / 100;

    if (commissionAmount <= 0) continue;

    const { expenseId, payableId } = await GLMappingService.getSpaCommissionAccounts(params.propertyId, tx);
    const isUuid = (v?: string | null) =>
      Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
    const journalActorId = isUuid(params.actorId)
      ? params.actorId!
      : (await tx.staff.findFirst({
          where: { organizationId: params.organizationId, userId: { not: null } },
          select: { userId: true },
        }))?.userId || params.organizationId;
    const journal = await GeneralLedgerService.postJournal(
      {
        userId: journalActorId,
        propertyIds: [params.propertyId],
        organizationId: params.organizationId,
        role: 'SYSTEM',
        permissions: [],
        outletIds: [],
      } as any,
      {
        propertyId: params.propertyId,
        entryDate: businessDate,
        reference: `SPA-COMM-${params.sessionId.slice(0, 6)}-${assignee.therapistId.slice(0, 4)}`,
        description:
          travelReimbursement > 0
            ? `Spa Therapist Commission + Travel Fee (${th?.displayName || 'Therapist'} • ${bestRule.name} + ${passThroughPct}% travel)`
            : `Spa Therapist Commission Accrual (${th?.displayName || 'Therapist'} • ${bestRule.name})`,
        sourceModule: 'HR',
        lines: [
          {
            accountId: expenseId,
            debit: commissionAmount,
            credit: 0,
            description:
              travelReimbursement > 0
                ? `Therapist commission expense (6150) incl. travel reimbursement`
                : `Therapist commission expense (6150)`,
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
        therapistId: assignee.therapistId,
        sessionId: params.sessionId,
        spaServiceId: params.spaServiceId ?? null,
        appointmentItemId,
        ruleId: bestRule.id || null,
        serviceNameSnapshot: snapshotServiceName,
        departmentSnapshot: snapshotDepartment,
        variantNameSnapshot: snapshotVariantName,
        ruleNameSnapshot: bestRule.name ?? null,
        ruleRateSnapshot: bestRule.rate ?? null,
        ruleTypeSnapshot: bestRule.ruleType ?? null,
        eligibleRevenue,
        commissionAmount,
        status: 'ACCRUED',
        journalEntryId: journal?.id ?? null,
        notes:
          travelReimbursement > 0
            ? `${
                normalizedAssignments.length > 1
                  ? `Split (${Math.round(assignee.share * 100)}%) via "${bestRule.name}"`
                  : `Auto-accrued via rule "${bestRule.name}"`
              } · Service ₦${baseCommissionAmount.toLocaleString('en-NG')} + Travel ₦${travelReimbursement.toLocaleString('en-NG')} (${passThroughPct}%)`
            : normalizedAssignments.length > 1
              ? `Split (${Math.round(assignee.share * 100)}%) via "${bestRule.name}"`
              : `Auto-accrued via rule "${bestRule.name}"`,
        operationId: `spa-comm-${params.sessionId}-${assignee.therapistId}`,
      },
    });

    createdCommissions.push(commission);
    totalCommissionAccrued += Number(commission.commissionAmount);
  }

  return {
    accrued: createdCommissions.length > 0,
    commissionAmount: Math.round(totalCommissionAccrued * 100) / 100,
    commission: createdCommissions[0] ?? null,
    commissions: createdCommissions,
  };
}

/**
 * Automatically promotes eligible ACCRUED SpaCommission records to APPROVED
 * according to the location's configured commissionApprovalMode (AUTO_IMMEDIATE
 * or AUTO_AFTER_HOLD). When holdFormerStaffForReview is enabled, commissions
 * belonging to archived/sacked therapists stay ACCRUED for final admin review.
 */
export async function applyCommissionAutoApprovalPolicy(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId: string;
  deliveryFeeConfig: unknown;
}): Promise<number> {
  const cfg = extractSpaPayrollConfig(params.deliveryFeeConfig);
  if (cfg.commissionApprovalMode === 'MANUAL') return 0;

  const whereClause: any = {
    organizationId: params.organizationId,
    propertyId: params.propertyId,
    spaLocationId: params.spaLocationId,
    status: 'ACCRUED',
  };

  if (cfg.commissionApprovalMode === 'AUTO_AFTER_HOLD' && cfg.approvalHoldHours > 0) {
    const cutoff = new Date(Date.now() - cfg.approvalHoldHours * 3600 * 1000);
    whereClause.earnedAt = { lte: cutoff };
  }

  if (cfg.holdFormerStaffForReview) {
    whereClause.therapist = { isActive: true };
  }

  const res = await prisma.spaCommission.updateMany({
    where: whereClause,
    data: {
      status: 'APPROVED',
      approvedAt: new Date(),
    },
  });
  return res.count;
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

  await applyCommissionAutoApprovalPolicy({
    organizationId: params.organizationId,
    propertyId: params.propertyId,
    spaLocationId: loc.id,
    deliveryFeeConfig: loc.deliveryFeeConfig,
  });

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
        therapist: { select: { id: true, displayName: true, isActive: true } },
        service: { select: { id: true, name: true, serviceType: true, department: true } },
        variant: { select: { id: true, name: true } },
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
        therapist: { select: { id: true, displayName: true, staffId: true, isActive: true } },
        service: { select: { id: true, name: true } },
        rule: { select: { id: true, name: true, ruleType: true, rate: true } },
      },
      orderBy: [{ earnedAt: 'desc' }],
      take: 150,
    }),
    prisma.spaTherapist.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        isActive: true,
        ...(therapistFilterId ? { id: therapistFilterId } : {}),
      },
      select: {
        id: true,
        displayName: true,
        staffId: true,
        compensationType: true,
        monthlySalary: true,
        defaultCommissionPercent: true,
      },
      orderBy: [{ displayName: 'asc' }],
    }),
    prisma.spaService.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, isActive: true },
      select: { id: true, name: true, price: true, variants: { select: { id: true, name: true }, where: { isActive: true } } },
      orderBy: [{ name: 'asc' }],
    }),
  ]);

  const payrollSummary = therapists.map((th) => {
    const thCommissions = commissions.filter((c) => c.therapistId === th.id);
    const accruedCommission = thCommissions
      .filter((c) => c.status === 'ACCRUED')
      .reduce((s, c) => s + Number(c.commissionAmount), 0);
    const approvedCommission = thCommissions
      .filter((c) => c.status === 'APPROVED' || c.status === 'PAID')
      .reduce((s, c) => s + Number(c.commissionAmount), 0);
    const baseSalary = th.compensationType === 'COMMISSION_ONLY' ? 0 : Number(th.monthlySalary ?? 0);
    return {
      therapistId: th.id,
      displayName: th.displayName,
      compensationType: th.compensationType,
      monthlySalary: baseSalary,
      defaultCommissionPercent: th.defaultCommissionPercent != null ? Number(th.defaultCommissionPercent) : null,
      accruedCommission,
      approvedCommission,
      totalEstimatedPayout: Math.round((baseSalary + accruedCommission + approvedCommission) * 100) / 100,
    };
  });

  return { location: { id: loc.id, name: loc.name }, rules, commissions, therapists, services, payrollSummary };
}

export async function createSpaCommissionRule(input: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  therapistId?: string | null;
  spaServiceId?: string | null;
  variantId?: string | null;
  department?: string | null;
  serviceType?: string | null;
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
      variantId: input.variantId || null,
      department: input.department ? input.department.trim().toUpperCase() : null,
      serviceType: input.serviceType || null,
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

export async function voidSpaCommissions(input: {
  organizationId: string;
  propertyId: string;
  ids: string[];
  reason?: string | null;
}) {
  const note = input.reason?.trim() ? `Voided: ${input.reason.trim()}` : 'Voided by admin';
  const updated = await prisma.spaCommission.updateMany({
    where: {
      id: { in: input.ids },
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      status: 'ACCRUED',
    },
    data: {
      status: 'VOIDED',
      notes: note,
    },
  });
  return { voidedCount: updated.count };
}
