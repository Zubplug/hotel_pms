import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import {
  extractSpaPayrollAdjustments,
  extractSpaPayrollConfig,
  spaPayrollConfigSchema,
  type SpaPayrollAdjustment,
} from '@hotel-pms/types';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { applyCommissionAutoApprovalPolicy } from '@/lib/spa/commission-service';
import { getFlutterwaveSecretKeyForProperty } from '@/lib/spa/mobile-payout-service';
import { trySendSpaPayslipEmail } from '@/lib/email/spa-payslip-email';
import { calculateSpaMemberPayroll } from '@/lib/spa/spa-payroll-calc';

const FLW_API_URL = 'https://api.flutterwave.com/v3';

function currentPeriodKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function periodBounds(periodKey: string): { startDate: Date; endDate: Date; label: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(periodKey);
  const now = new Date();
  const year = match ? Number(match[1]) : now.getUTCFullYear();
  const monthIdx = match ? Math.min(11, Math.max(0, Number(match[2]) - 1)) : now.getUTCMonth();
  const startDate = new Date(Date.UTC(year, monthIdx, 1));
  const endDate = new Date(Date.UTC(year, monthIdx + 1, 0));
  const label = startDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { startDate, endDate, label };
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

const PayrollActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('ADD_ADJUSTMENT'),
    propertyId: z.string().uuid().optional().nullable(),
    spaLocationId: z.string().uuid().optional().nullable(),
    periodKey: z.string().regex(/^\d{4}-\d{2}$/),
    staffId: z.string().uuid().optional().nullable(),
    therapistId: z.string().uuid().optional().nullable(),
    type: z.enum(['BONUS', 'PENALTY']),
    category: z.string().trim().min(2).max(60),
    amount: z.coerce.number().positive(),
    reason: z.string().trim().max(240).default(''),
  }),
  z.object({
    action: z.literal('REMOVE_ADJUSTMENT'),
    propertyId: z.string().uuid().optional().nullable(),
    spaLocationId: z.string().uuid().optional().nullable(),
    adjustmentId: z.string().min(1),
  }),
  z.object({
    action: z.literal('PAY_MANUAL'),
    propertyId: z.string().uuid().optional().nullable(),
    spaLocationId: z.string().uuid().optional().nullable(),
    periodKey: z.string().regex(/^\d{4}-\d{2}$/),
    staffIds: z.array(z.string().uuid()).min(1),
    paymentMethod: z.enum(['BANK_TRANSFER', 'CASH', 'MOBILE_MONEY', 'CHEQUE', 'OTHER']).default('BANK_TRANSFER'),
    reference: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(400).optional().nullable(),
  }),
  z.object({
    action: z.literal('PAY_FLUTTERWAVE'),
    propertyId: z.string().uuid().optional().nullable(),
    spaLocationId: z.string().uuid().optional().nullable(),
    periodKey: z.string().regex(/^\d{4}-\d{2}$/),
    staffIds: z.array(z.string().uuid()).min(1),
    narration: z.string().trim().max(120).optional().nullable(),
  }),
  z.object({
    action: z.literal('RECONCILE'),
    propertyId: z.string().uuid().optional().nullable(),
    spaLocationId: z.string().uuid().optional().nullable(),
  }),
]);

async function buildPayrollOverview(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  periodKey: string;
}) {
  const defaultLoc = await ensureDefaultSpaLocation(params.organizationId, params.propertyId);
  const loc = params.spaLocationId
    ? (await prisma.spaLocation.findFirst({
        where: { id: params.spaLocationId, propertyId: params.propertyId },
      })) || defaultLoc
    : defaultLoc;

  const config = extractSpaPayrollConfig(loc.deliveryFeeConfig);
  await applyCommissionAutoApprovalPolicy({
    organizationId: params.organizationId,
    propertyId: params.propertyId,
    spaLocationId: loc.id,
    deliveryFeeConfig: loc.deliveryFeeConfig,
  });
  const allAdjustments = extractSpaPayrollAdjustments(loc.deliveryFeeConfig);
  const periodAdjustments = allAdjustments.filter((a) => a.periodKey === params.periodKey);
  const { startDate, label: periodLabel } = periodBounds(params.periodKey);

  const [flwKey, therapists, staffRows, commissions, periodRow, recentPeriods] = await Promise.all([
    getFlutterwaveSecretKeyForProperty(params.propertyId),
    prisma.spaTherapist.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
      },
      include: {
        staff: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            position: true,
            isActive: true,
            salaryStructure: true,
          },
        },
      },
      orderBy: [{ displayName: 'asc' }],
    }),
    prisma.staff.findMany({
      where: {
        organizationId: params.organizationId,
        propertyAccess: { has: params.propertyId },
        deletedAt: null,
      },
      include: {
        salaryStructure: true,
        spaTherapist: { select: { id: true, displayName: true, isActive: true } },
      },
      orderBy: [{ firstName: 'asc' }],
    }),
    prisma.spaCommission.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        status: { in: ['ACCRUED', 'APPROVED'] },
      },
      select: {
        id: true,
        therapistId: true,
        commissionAmount: true,
        status: true,
        payslipId: true,
      },
    }),
    prisma.payrollPeriod.findUnique({
      where: {
        organizationId_propertyId_startDate: {
          organizationId: params.organizationId,
          propertyId: params.propertyId,
          startDate,
        },
      },
      include: {
        payslips: {
          include: {
            payout: true,
            components: true,
          },
        },
      },
    }),
    prisma.payrollPeriod.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId },
      select: {
        id: true,
        name: true,
        startDate: true,
        endDate: true,
        status: true,
        paymentStatus: true,
        totalGross: true,
        totalDeductions: true,
        totalNet: true,
      },
      orderBy: [{ startDate: 'desc' }],
      take: 12,
    }),
  ]);

  const payslipByStaffId = new Map((periodRow?.payslips ?? []).map((p) => [p.staffId, p]));
  const seenStaffIds = new Set<string>();

  type MemberRow = {
    staffId: string | null;
    therapistId: string | null;
    displayName: string;
    email: string | null;
    roleLabel: string;
    compensationType: string;
    isTherapist: boolean;
    isFormerStaff: boolean;
    baseSalary: number;
    housingAllowance: number;
    transportAllowance: number;
    otherAllowances: number;
    approvedCommissions: number;
    accruedCommissions: number;
    bonusesTotal: number;
    penaltiesTotal: number;
    grossPay: number;
    taxableIncome: number;
    cra: number;
    payeTax: number;
    pensionEmployee: number;
    pensionEmployer: number;
    nhfDeduction: number;
    nsitfEmployer: number;
    itfEmployer: number;
    totalDeductions: number;
    totalEmployerCost: number;
    statutoryApplied: boolean;
    taxRegime: string | null;
    pfaName: string | null;
    rsaPin: string | null;
    exceptions: string[];
    netPay: number;
    currency: string;
    bank: {
      bankCode: string | null;
      bankName: string | null;
      accountNumber: string | null;
      accountLast4: string | null;
      accountName: string | null;
      verified: boolean;
      verifiedAt: string | null;
    };
    payoutStatus: string;
    payoutProvider: string | null;
    payoutReference: string | null;
    failureReason: string | null;
    paidAt: string | null;
    payslipId: string | null;
    approvedCommissionIds: string[];
  };

  const members: MemberRow[] = [];

  for (const th of therapists) {
    const thComms = commissions.filter((c) => c.therapistId === th.id);
    const approvedList = thComms.filter((c) => c.status === 'APPROVED' && !c.payslipId);
    const approvedCommissions = approvedList.reduce((s, c) => s + Number(c.commissionAmount), 0);
    const accruedCommissions = thComms
      .filter((c) => c.status === 'ACCRUED')
      .reduce((s, c) => s + Number(c.commissionAmount), 0);

    const adj = periodAdjustments.filter(
      (a) => a.therapistId === th.id || (th.staffId && a.staffId === th.staffId),
    );
    const bonusesTotal = adj
      .filter((a) => a.type === 'BONUS')
      .reduce((s, a) => s + Number(a.amount), 0);
    const penaltiesTotal = adj
      .filter((a) => a.type === 'PENALTY')
      .reduce((s, a) => s + Number(a.amount), 0);

    const isFormer = !th.isActive || (th.staff ? !th.staff.isActive : false);
    const payslip = th.staffId ? payslipByStaffId.get(th.staffId) : null;

    // Skip former therapists with nothing pending or paid in this period
    if (isFormer && approvedCommissions === 0 && accruedCommissions === 0 && bonusesTotal === 0 && penaltiesTotal === 0 && !payslip) {
      continue;
    }

    if (th.staffId) seenStaffIds.add(th.staffId);

    const sal = th.staff?.salaryStructure ?? null;
    const isCommissionOnly = th.compensationType === 'COMMISSION_ONLY';
    const baseSalary = isCommissionOnly
      ? 0
      : Number(th.monthlySalary || sal?.basicSalary || 0);
    const housingAllowance = isCommissionOnly ? 0 : Number(sal?.housingAllowance ?? 0);
    const transportAllowance = isCommissionOnly ? 0 : Number(sal?.transportAllowance ?? 0);
    const otherAllowances = isCommissionOnly ? 0 : Number(sal?.otherAllowances ?? 0);

    const bankCode = th.bankCode || sal?.bankSortCode || null;
    const bankName = th.bankName || sal?.bankName || null;
    const accountNumber = th.bankAccountNumber || sal?.bankAccountNumber || null;
    const accountName = th.bankAccountName || sal?.bankAccountName || null;
    const verifiedAt = th.bankVerifiedAt || sal?.bankVerifiedAt || null;

    // Immutable history: if a Payslip already exists, read frozen DB values directly.
    const itfComp = payslip?.components?.find((c) => c.type === 'EMPLOYER' && c.name.toUpperCase().includes('ITF'));
    const calc = !payslip
      ? calculateSpaMemberPayroll(
          {
            staffId: th.staffId || th.id,
            name: th.displayName,
            roleLabel: th.staff?.position || 'Therapist',
            compensationType: th.compensationType,
            basicSalary: baseSalary,
            housingAllowance,
            transportAllowance,
            otherAllowances,
            approvedCommissions,
            bonusesTotal,
            penaltiesTotal,
            bankName,
            bankAccountNumber: accountNumber,
            bankSortCode: bankCode,
            bankAccountName: accountName,
            pfaName: sal?.pensionFundAdmin || null,
            rsaPin: sal?.pensionNumber || null,
          },
          config,
        )
      : null;

    const psBasic = payslip ? Number(payslip.basicSalary) : calc!.basicSalary;
    const psHousing = payslip ? Number(payslip.housingAllowance) : calc!.housingAllowance;
    const psTransport = payslip ? Number(payslip.transportAllowance) : calc!.transportAllowance;
    const psOther = payslip ? Number(payslip.otherAllowances) : calc!.otherAllowances;
    const psComm = payslip ? Number(payslip.spaCommission) : calc!.approvedCommissions;
    const psGross = payslip ? Number(payslip.grossEarnings) : calc!.grossPay;
    const psPaye = payslip ? Number(payslip.payeTax) : calc!.payeTax;
    const psPenEmp = payslip ? Number(payslip.pensionEmployee) : calc!.pensionEmployee;
    const psPenEr = payslip ? Number(payslip.pensionEmployer) : calc!.pensionEmployer;
    const psNhf = payslip ? Number(payslip.nhf) : calc!.nhfDeduction;
    const psNsitf = payslip ? Number(payslip.nsitf) : calc!.nsitfEmployer;
    const psItf = payslip ? Number(itfComp?.amount ?? 0) : calc!.itfEmployer;
    const psTotalDed = payslip ? Number(payslip.totalDeductions) : calc!.totalDeductions;
    const psNet = payslip
      ? Math.max(0, Math.round(Number(payslip.netPay) * 100) / 100)
      : calc!.netPay;
    const psErCost = Math.round((psGross + psPenEr + psNsitf + psItf) * 100) / 100;
    const psStatutoryApplied = payslip
      ? psPaye > 0 || psPenEmp > 0 || psPenEr > 0 || psNhf > 0 || psNsitf > 0 || psItf > 0
      : calc!.statutoryApplied;

    members.push({
      staffId: th.staffId,
      therapistId: th.id,
      displayName: th.displayName,
      email: th.email || th.staff?.email || null,
      roleLabel: th.staff?.position || 'Therapist',
      compensationType: th.compensationType || 'COMMISSION_ONLY',
      isTherapist: true,
      isFormerStaff: isFormer,
      baseSalary: psBasic,
      housingAllowance: psHousing,
      transportAllowance: psTransport,
      otherAllowances: payslip ? Math.max(0, Math.round((psOther - bonusesTotal) * 100) / 100) : psOther,
      approvedCommissions: psComm,
      accruedCommissions,
      bonusesTotal,
      penaltiesTotal,
      grossPay: psGross,
      taxableIncome: calc?.taxableIncome ?? 0,
      cra: calc?.cra ?? 0,
      payeTax: psPaye,
      pensionEmployee: psPenEmp,
      pensionEmployer: psPenEr,
      nhfDeduction: psNhf,
      nsitfEmployer: psNsitf,
      itfEmployer: psItf,
      totalDeductions: psTotalDed,
      totalEmployerCost: psErCost,
      statutoryApplied: psStatutoryApplied,
      taxRegime: calc?.taxRegime ?? (config.statutoryEnabled ? config.taxRegime : null),
      pfaName: payslip?.pfaName || sal?.pensionFundAdmin || null,
      rsaPin: payslip?.rsaPin || sal?.pensionNumber || null,
      exceptions: calc?.exceptions ?? [],
      netPay: psNet,
      currency: payslip?.currency || sal?.currency || 'NGN',
      bank: {
        bankCode,
        bankName,
        accountNumber,
        accountLast4: accountNumber ? accountNumber.slice(-4) : null,
        accountName,
        verified: Boolean(verifiedAt),
        verifiedAt: verifiedAt ? new Date(verifiedAt).toISOString() : null,
      },
      payoutStatus: payslip?.payout?.status || (payslip?.status === 'PAID' ? 'PAID' : 'UNPAID'),
      payoutProvider: payslip?.payout?.provider || null,
      payoutReference: payslip?.payout?.providerReference || null,
      failureReason: payslip?.payout?.failureReason || null,
      paidAt: payslip?.payout?.completedAt ? new Date(payslip.payout.completedAt).toISOString() : null,
      payslipId: payslip?.id || null,
      approvedCommissionIds: approvedList.map((c) => c.id),
    });
  }

  for (const s of staffRows) {
    if (seenStaffIds.has(s.id) || s.spaTherapist) continue;
    const adj = periodAdjustments.filter((a) => a.staffId === s.id);
    const bonusesTotal = adj
      .filter((a) => a.type === 'BONUS')
      .reduce((sum, a) => sum + Number(a.amount), 0);
    const penaltiesTotal = adj
      .filter((a) => a.type === 'PENALTY')
      .reduce((sum, a) => sum + Number(a.amount), 0);
    const payslip = payslipByStaffId.get(s.id) ?? null;

    if (!s.isActive && bonusesTotal === 0 && penaltiesTotal === 0 && !payslip) {
      continue;
    }

    const sal = s.salaryStructure ?? null;
    const baseSalary = Number(sal?.basicSalary ?? 0);
    const housingAllowance = Number(sal?.housingAllowance ?? 0);
    const transportAllowance = Number(sal?.transportAllowance ?? 0);
    const otherAllowances = Number(sal?.otherAllowances ?? 0);
    const bankCode = sal?.bankSortCode || null;
    const bankName = sal?.bankName || null;
    const accountNumber = sal?.bankAccountNumber || null;
    const accountName = sal?.bankAccountName || null;
    const verifiedAt = sal?.bankVerifiedAt || null;

    const itfComp = payslip?.components?.find((c) => c.type === 'EMPLOYER' && c.name.toUpperCase().includes('ITF'));
    const calc = !payslip
      ? calculateSpaMemberPayroll(
          {
            staffId: s.id,
            name: `${s.firstName} ${s.lastName}`.trim(),
            roleLabel: s.position || 'Spa Staff',
            compensationType: baseSalary > 0 ? 'SALARY_ONLY' : 'COMMISSION_ONLY',
            basicSalary: baseSalary,
            housingAllowance,
            transportAllowance,
            otherAllowances,
            approvedCommissions: 0,
            bonusesTotal,
            penaltiesTotal,
            bankName,
            bankAccountNumber: accountNumber,
            bankSortCode: bankCode,
            bankAccountName: accountName,
            pfaName: sal?.pensionFundAdmin || null,
            rsaPin: sal?.pensionNumber || null,
          },
          config,
        )
      : null;

    const psBasic = payslip ? Number(payslip.basicSalary) : calc!.basicSalary;
    const psHousing = payslip ? Number(payslip.housingAllowance) : calc!.housingAllowance;
    const psTransport = payslip ? Number(payslip.transportAllowance) : calc!.transportAllowance;
    const psOther = payslip ? Number(payslip.otherAllowances) : calc!.otherAllowances;
    const psGross = payslip ? Number(payslip.grossEarnings) : calc!.grossPay;
    const psPaye = payslip ? Number(payslip.payeTax) : calc!.payeTax;
    const psPenEmp = payslip ? Number(payslip.pensionEmployee) : calc!.pensionEmployee;
    const psPenEr = payslip ? Number(payslip.pensionEmployer) : calc!.pensionEmployer;
    const psNhf = payslip ? Number(payslip.nhf) : calc!.nhfDeduction;
    const psNsitf = payslip ? Number(payslip.nsitf) : calc!.nsitfEmployer;
    const psItf = payslip ? Number(itfComp?.amount ?? 0) : calc!.itfEmployer;
    const psTotalDed = payslip ? Number(payslip.totalDeductions) : calc!.totalDeductions;
    const psNet = payslip
      ? Math.max(0, Math.round(Number(payslip.netPay) * 100) / 100)
      : calc!.netPay;
    const psErCost = Math.round((psGross + psPenEr + psNsitf + psItf) * 100) / 100;
    const psStatutoryApplied = payslip
      ? psPaye > 0 || psPenEmp > 0 || psPenEr > 0 || psNhf > 0 || psNsitf > 0 || psItf > 0
      : calc!.statutoryApplied;

    members.push({
      staffId: s.id,
      therapistId: null,
      displayName: `${s.firstName} ${s.lastName}`.trim(),
      email: s.email || null,
      roleLabel: s.position || 'Spa Staff',
      compensationType: baseSalary > 0 ? 'SALARY_ONLY' : 'COMMISSION_ONLY',
      isTherapist: false,
      isFormerStaff: !s.isActive,
      baseSalary: psBasic,
      housingAllowance: psHousing,
      transportAllowance: psTransport,
      otherAllowances: payslip ? Math.max(0, Math.round((psOther - bonusesTotal) * 100) / 100) : psOther,
      approvedCommissions: 0,
      accruedCommissions: 0,
      bonusesTotal,
      penaltiesTotal,
      grossPay: psGross,
      taxableIncome: calc?.taxableIncome ?? 0,
      cra: calc?.cra ?? 0,
      payeTax: psPaye,
      pensionEmployee: psPenEmp,
      pensionEmployer: psPenEr,
      nhfDeduction: psNhf,
      nsitfEmployer: psNsitf,
      itfEmployer: psItf,
      totalDeductions: psTotalDed,
      totalEmployerCost: psErCost,
      statutoryApplied: psStatutoryApplied,
      taxRegime: calc?.taxRegime ?? (config.statutoryEnabled ? config.taxRegime : null),
      pfaName: payslip?.pfaName || sal?.pensionFundAdmin || null,
      rsaPin: payslip?.rsaPin || sal?.pensionNumber || null,
      exceptions: calc?.exceptions ?? [],
      netPay: psNet,
      currency: payslip?.currency || sal?.currency || 'NGN',
      bank: {
        bankCode,
        bankName,
        accountNumber,
        accountLast4: accountNumber ? accountNumber.slice(-4) : null,
        accountName,
        verified: Boolean(verifiedAt),
        verifiedAt: verifiedAt ? new Date(verifiedAt).toISOString() : null,
      },
      payoutStatus: payslip?.payout?.status || (payslip?.status === 'PAID' ? 'PAID' : 'UNPAID'),
      payoutProvider: payslip?.payout?.provider || null,
      payoutReference: payslip?.payout?.providerReference || null,
      failureReason: payslip?.payout?.failureReason || null,
      paidAt: payslip?.payout?.completedAt ? new Date(payslip.payout.completedAt).toISOString() : null,
      payslipId: payslip?.id || null,
      approvedCommissionIds: [],
    });
  }

  const statutorySummary = {
    totalGross: Math.round(members.reduce((s, m) => s + m.grossPay, 0) * 100) / 100,
    totalPaye: Math.round(members.reduce((s, m) => s + m.payeTax, 0) * 100) / 100,
    totalPensionEmployee: Math.round(members.reduce((s, m) => s + m.pensionEmployee, 0) * 100) / 100,
    totalPensionEmployer: Math.round(members.reduce((s, m) => s + m.pensionEmployer, 0) * 100) / 100,
    totalNhf: Math.round(members.reduce((s, m) => s + m.nhfDeduction, 0) * 100) / 100,
    totalNsitf: Math.round(members.reduce((s, m) => s + m.nsitfEmployer, 0) * 100) / 100,
    totalItf: Math.round(members.reduce((s, m) => s + m.itfEmployer, 0) * 100) / 100,
    totalDeductions: Math.round(members.reduce((s, m) => s + m.totalDeductions, 0) * 100) / 100,
    totalNet: Math.round(members.reduce((s, m) => s + m.netPay, 0) * 100) / 100,
    totalEmployerCost: Math.round(members.reduce((s, m) => s + m.totalEmployerCost, 0) * 100) / 100,
  };

  return {
    location: { id: loc.id, name: loc.name },
    periodKey: params.periodKey,
    periodLabel,
    config,
    flutterwaveConfigured: Boolean(flwKey),
    statutorySummary,
    members,
    adjustments: periodAdjustments,
    periods: recentPeriods.map((p) => ({
      ...p,
      totalGross: Number(p.totalGross),
      totalDeductions: Number(p.totalDeductions),
      totalNet: Number(p.totalNet),
    })),
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const propertyId = searchParams.get('propertyId');
  const spaLocationId = searchParams.get('spaLocationId');
  const requestedPeriodKey = searchParams.get('periodKey');

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.commissions', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    let periodKey = requestedPeriodKey || '';
    if (!periodKey) {
      // Prefer the earliest unpaid/pending PayrollPeriod if one exists
      const unpaidPeriod = await prisma.payrollPeriod.findFirst({
        where: {
          organizationId: authRes.ctx.organizationId,
          propertyId: authRes.ctx.propertyId,
          status: { not: 'PAID' },
        },
        orderBy: { startDate: 'asc' },
        select: { startDate: true },
      });
      if (unpaidPeriod) {
        const d = new Date(unpaidPeriod.startDate);
        periodKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      } else {
        // Early in a new month (days 1-14), default to the previous month if not yet paid
        const now = new Date();
        if (now.getUTCDate() <= 14) {
          const prevStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
          const prevPeriod = await prisma.payrollPeriod.findUnique({
            where: {
              organizationId_propertyId_startDate: {
                organizationId: authRes.ctx.organizationId,
                propertyId: authRes.ctx.propertyId,
                startDate: prevStart,
              },
            },
            select: { status: true },
          });
          if (!prevPeriod || prevPeriod.status !== 'PAID') {
            periodKey = `${prevStart.getUTCFullYear()}-${String(prevStart.getUTCMonth() + 1).padStart(2, '0')}`;
          }
        }
        if (!periodKey) {
          periodKey = currentPeriodKey();
        }
      }
    }

    const data = await buildPayrollOverview({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      spaLocationId,
      periodKey,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load Spa payroll overview');
  }
}

export async function PATCH(req: NextRequest) {
  let parsed: Partial<z.infer<typeof spaPayrollConfigSchema>>;
  let propertyId: string | null = null;
  let spaLocationId: string | null = null;
  try {
    const raw = await req.json();
    parsed = spaPayrollConfigSchema.partial().parse(raw);
    propertyId = typeof raw.propertyId === 'string' ? raw.propertyId : null;
    spaLocationId = typeof raw.spaLocationId === 'string' ? raw.spaLocationId : null;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid payroll settings' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    const defaultLoc = await ensureDefaultSpaLocation(authRes.ctx.organizationId, authRes.ctx.propertyId);
    const loc = spaLocationId
      ? (await prisma.spaLocation.findFirst({
          where: { id: spaLocationId, propertyId: authRes.ctx.propertyId },
        })) || defaultLoc
      : defaultLoc;

    const existingConfig = isObjectRecord(loc.deliveryFeeConfig) ? { ...loc.deliveryFeeConfig } : {};
    const prevPayroll = extractSpaPayrollConfig(existingConfig);
    const nextPayroll = {
      ...prevPayroll,
      ...Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined)),
    };
    existingConfig.payrollConfig = nextPayroll;

    await prisma.spaLocation.update({
      where: { id: loc.id },
      data: { deliveryFeeConfig: existingConfig as any },
    });

    await prisma.auditLog.create({
      data: {
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        userId: authRes.userId,
        requestId: `spa_payroll_policy_${Date.now()}`,
        action: 'SPA_PAYROLL_POLICY_UPDATED',
        resource: 'SpaLocation',
        resourceId: loc.id,
        newValue: { previous: prevPayroll, next: nextPayroll } as any,
      },
    });

    return NextResponse.json({ config: nextPayroll });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to update payroll payout settings');
  }
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof PayrollActionSchema>;
  try {
    body = PayrollActionSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid payroll action payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.commissions', action: 'approve' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  const { organizationId, propertyId } = authRes.ctx;

  try {
    const defaultLoc = await ensureDefaultSpaLocation(organizationId, propertyId);
    const loc = body.spaLocationId
      ? (await prisma.spaLocation.findFirst({ where: { id: body.spaLocationId, propertyId } })) || defaultLoc
      : defaultLoc;

    if (body.action === 'ADD_ADJUSTMENT') {
      if (!body.staffId && !body.therapistId) {
        return NextResponse.json({ error: 'Select a staff member or therapist.' }, { status: 400 });
      }
      let recipientName = 'Team Member';
      let staffId = body.staffId || null;
      let therapistId = body.therapistId || null;

      if (therapistId) {
        const th = await prisma.spaTherapist.findFirst({
          where: { id: therapistId, organizationId, propertyId },
          select: { id: true, displayName: true, staffId: true },
        });
        if (!th) return NextResponse.json({ error: 'Therapist not found' }, { status: 404 });
        recipientName = th.displayName;
        if (!staffId && th.staffId) staffId = th.staffId;
      } else if (staffId) {
        const st = await prisma.staff.findFirst({
          where: { id: staffId, organizationId, propertyAccess: { has: propertyId } },
          select: { id: true, firstName: true, lastName: true, spaTherapist: { select: { id: true } } },
        });
        if (!st) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 });
        recipientName = `${st.firstName} ${st.lastName}`.trim();
        if (st.spaTherapist?.id) therapistId = st.spaTherapist.id;
      }

      const existingConfig = isObjectRecord(loc.deliveryFeeConfig) ? { ...loc.deliveryFeeConfig } : {};
      const currentList = extractSpaPayrollAdjustments(existingConfig);
      const nextAdj: SpaPayrollAdjustment = {
        id: crypto.randomUUID(),
        staffId,
        therapistId,
        recipientName,
        periodKey: body.periodKey,
        type: body.type,
        category: body.category,
        amount: Math.round(body.amount * 100) / 100,
        reason: body.reason,
        createdAt: new Date().toISOString(),
        appliedPayslipId: null,
      };
      existingConfig.payrollAdjustments = [nextAdj, ...currentList];

      await prisma.spaLocation.update({
        where: { id: loc.id },
        data: { deliveryFeeConfig: existingConfig as any },
      });

      return NextResponse.json({ adjustment: nextAdj }, { status: 201 });
    }

    if (body.action === 'REMOVE_ADJUSTMENT') {
      const existingConfig = isObjectRecord(loc.deliveryFeeConfig) ? { ...loc.deliveryFeeConfig } : {};
      const currentList = extractSpaPayrollAdjustments(existingConfig);
      const target = currentList.find((a) => a.id === body.adjustmentId);
      if (!target) {
        return NextResponse.json({ error: 'Adjustment not found' }, { status: 404 });
      }
      if (target.appliedPayslipId) {
        return NextResponse.json(
          { error: 'Cannot remove an adjustment that has already been paid on a payslip.' },
          { status: 400 },
        );
      }
      existingConfig.payrollAdjustments = currentList.filter((a) => a.id !== body.adjustmentId);
      await prisma.spaLocation.update({
        where: { id: loc.id },
        data: { deliveryFeeConfig: existingConfig as any },
      });
      return NextResponse.json({ removedId: body.adjustmentId });
    }

    if (body.action === 'RECONCILE') {
      const secret = await getFlutterwaveSecretKeyForProperty(propertyId);
      if (!secret) {
        return NextResponse.json(
          { error: 'Flutterwave payment account is not configured for this property.' },
          { status: 400 },
        );
      }
      const processing = await prisma.payrollPayout.findMany({
        where: {
          organizationId,
          propertyId,
          provider: 'FLUTTERWAVE',
          status: 'PROCESSING',
        },
        take: 50,
      });

      let paidCount = 0;
      let failedCount = 0;
      for (const p of processing) {
        const lookupUrl = p.providerTransferId
          ? `${FLW_API_URL}/transfers/${encodeURIComponent(p.providerTransferId)}`
          : `${FLW_API_URL}/transfers?reference=${encodeURIComponent(p.providerReference)}`;
        const res = await fetch(lookupUrl, {
          headers: { Authorization: `Bearer ${secret}` },
          cache: 'no-store',
        });
        if (!res.ok) continue;
        const json = (await res.json()) as { data?: any };
        const transfer = Array.isArray(json.data) ? json.data[0] : json.data;
        if (!transfer) continue;
        const flwStatus = String(transfer.status || '').toUpperCase();
        if (flwStatus === 'SUCCESSFUL' || flwStatus === 'COMPLETED') {
          await prisma.$transaction(async (tx) => {
            await tx.payrollPayout.update({
              where: { id: p.id },
              data: { status: 'PAID', providerStatus: flwStatus, completedAt: new Date() },
            });
            await tx.payslip.update({
              where: { id: p.payslipId },
              data: { status: 'PAID' },
            });
            await tx.spaCommission.updateMany({
              where: { payslipId: p.payslipId, status: 'APPROVED' },
              data: { status: 'PAID', paidAt: new Date() },
            });
          });
          paidCount++;
        } else if (flwStatus === 'FAILED') {
          await prisma.$transaction(async (tx) => {
            await tx.payrollPayout.update({
              where: { id: p.id },
              data: {
                status: 'FAILED',
                providerStatus: flwStatus,
                failureReason: String(transfer.complete_message || 'Flutterwave transfer failed'),
              },
            });
            await tx.spaCommission.updateMany({
              where: { payslipId: p.payslipId, status: 'APPROVED' },
              data: { payslipId: null },
            });
          });
          failedCount++;
        }
      }
      return NextResponse.json({ checked: processing.length, paidCount, failedCount });
    }

    // PAY_MANUAL or PAY_FLUTTERWAVE
    const overview = await buildPayrollOverview({
      organizationId,
      propertyId,
      spaLocationId: loc.id,
      periodKey: body.periodKey,
    });
    const { startDate, endDate, label } = periodBounds(body.periodKey);
    const targets = overview.members.filter(
      (m) => m.staffId && body.staffIds.includes(m.staffId) && m.netPay > 0 && m.payoutStatus !== 'PAID',
    );
    if (targets.length === 0) {
      return NextResponse.json(
        { error: 'No eligible unpaid staff with a positive net pay and linked HR Staff record were selected.' },
        { status: 400 },
      );
    }

    let flwSecret: string | null = null;
    if (body.action === 'PAY_FLUTTERWAVE') {
      flwSecret = await getFlutterwaveSecretKeyForProperty(propertyId);
      if (!flwSecret) {
        return NextResponse.json(
          { error: 'Flutterwave payment account is not configured for this Spa property. Configure it in Settings → Online Payments or use Manual Record.' },
          { status: 400 },
        );
      }
    }

    // Ensure PayrollPeriod exists for this month
    const period = await prisma.payrollPeriod.upsert({
      where: {
        organizationId_propertyId_startDate: {
          organizationId,
          propertyId,
          startDate,
        },
      },
      create: {
        organizationId,
        propertyId,
        name: `${label} Spa Payroll`,
        startDate,
        endDate,
        status: 'APPROVED',
        paymentStatus: 'PROCESSING',
        createdBy: authRes.userId,
        approvedBy: authRes.userId,
        approvedAt: new Date(),
      },
      update: {},
    });

    const propertyRow = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { name: true },
    });
    const propertyName = propertyRow?.name || loc.name;

    const results: Array<{
      staffId: string;
      name: string;
      status: string;
      reference?: string;
      emailSent?: boolean;
      error?: string;
    }> = [];
    const existingConfig = isObjectRecord(loc.deliveryFeeConfig) ? { ...loc.deliveryFeeConfig } : {};
    const adjList = extractSpaPayrollAdjustments(existingConfig);
    let adjDirty = false;
    const now = new Date();
    const { maxTransferAmount, bankChangeCooldownHours, dailyPayoutCap } = overview.config;

    // Daily cap check for Flutterwave
    let spentToday = 0;
    if (body.action === 'PAY_FLUTTERWAVE' && dailyPayoutCap > 0) {
      const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const agg = await prisma.payrollPayout.aggregate({
        where: {
          organizationId,
          propertyId,
          provider: 'FLUTTERWAVE',
          status: { in: ['PROCESSING', 'PAID'] },
          initiatedAt: { gte: startOfDay },
        },
        _sum: { amount: true },
      });
      spentToday = Number(agg._sum.amount ?? 0);
    }

    for (const member of targets) {
      if (!member.staffId) continue;

      if (body.action === 'PAY_FLUTTERWAVE') {
        if (!member.bank.bankCode || !member.bank.accountNumber || !member.bank.verified) {
          results.push({
            staffId: member.staffId,
            name: member.displayName,
            status: 'SKIPPED',
            error: 'Verified bank account required for Flutterwave transfer.',
          });
          continue;
        }
        if (maxTransferAmount > 0 && member.netPay > maxTransferAmount) {
          results.push({
            staffId: member.staffId,
            name: member.displayName,
            status: 'SKIPPED',
            error: `Exceeds per-transfer cap (₦${maxTransferAmount.toLocaleString()}).`,
          });
          continue;
        }
        if (dailyPayoutCap > 0 && spentToday + member.netPay > dailyPayoutCap) {
          results.push({
            staffId: member.staffId,
            name: member.displayName,
            status: 'SKIPPED',
            error: `Exceeds daily payout cap (₦${dailyPayoutCap.toLocaleString()}).`,
          });
          continue;
        }
        if (bankChangeCooldownHours > 0 && member.bank.verifiedAt) {
          const verifiedMs = new Date(member.bank.verifiedAt).getTime();
          if (now.getTime() - verifiedMs < bankChangeCooldownHours * 3600 * 1000) {
            results.push({
              staffId: member.staffId,
              name: member.displayName,
              status: 'SKIPPED',
              error: `Bank account is within ${bankChangeCooldownHours}h security cooldown.`,
            });
            continue;
          }
        }
      }

      const memberAdj = adjList.filter(
        (a) =>
          a.periodKey === body.periodKey &&
          !a.appliedPayslipId &&
          (a.staffId === member.staffId || (member.therapistId && a.therapistId === member.therapistId)),
      );
      const gross = member.grossPay;
      const totalDed = member.totalDeductions;
      const ref =
        body.action === 'PAY_MANUAL'
          ? (body.reference?.trim() || `MAN-SPA-${body.periodKey}-${member.staffId.slice(0, 8)}-${Date.now()}`)
          : `FLW-SPA-${body.periodKey}-${member.staffId.slice(0, 8)}-${Date.now()}`;

      const payslip = await prisma.$transaction(async (tx) => {
        const ps = await tx.payslip.upsert({
          where: { payrollPeriodId_staffId: { payrollPeriodId: period.id, staffId: member.staffId! } },
          create: {
            payrollPeriodId: period.id,
            staffId: member.staffId!,
            propertyId,
            basicSalary: member.baseSalary,
            housingAllowance: member.housingAllowance,
            transportAllowance: member.transportAllowance,
            otherAllowances: Math.round((member.otherAllowances + member.bonusesTotal) * 100) / 100,
            spaCommission: member.approvedCommissions,
            payeTax: member.payeTax,
            pensionEmployee: member.pensionEmployee,
            pensionEmployer: member.pensionEmployer,
            nhf: member.nhfDeduction,
            nsitf: member.nsitfEmployer,
            otherDeductions: member.penaltiesTotal,
            grossEarnings: gross,
            totalDeductions: totalDed,
            netPay: member.netPay,
            currency: member.currency,
            status: body.action === 'PAY_MANUAL' ? 'PAID' : 'CONFIRMED',
            bankName: member.bank.bankName,
            accountNumber: member.bank.accountNumber,
            bankSortCode: member.bank.bankCode,
            pfaName: member.pfaName,
            rsaPin: member.rsaPin,
          },
          update: {
            basicSalary: member.baseSalary,
            housingAllowance: member.housingAllowance,
            transportAllowance: member.transportAllowance,
            otherAllowances: Math.round((member.otherAllowances + member.bonusesTotal) * 100) / 100,
            spaCommission: member.approvedCommissions,
            payeTax: member.payeTax,
            pensionEmployee: member.pensionEmployee,
            pensionEmployer: member.pensionEmployer,
            nhf: member.nhfDeduction,
            nsitf: member.nsitfEmployer,
            otherDeductions: member.penaltiesTotal,
            grossEarnings: gross,
            totalDeductions: totalDed,
            netPay: member.netPay,
            status: body.action === 'PAY_MANUAL' ? 'PAID' : 'CONFIRMED',
            bankName: member.bank.bankName,
            accountNumber: member.bank.accountNumber,
            bankSortCode: member.bank.bankCode,
            pfaName: member.pfaName,
            rsaPin: member.rsaPin,
          },
        });

        // Clear any previous components on retry so immutable line items never duplicate.
        await tx.payslipComponent.deleteMany({ where: { payslipId: ps.id } });

        const componentsToCreate: Array<{ payslipId: string; name: string; type: string; amount: number }> = [];
        if (member.baseSalary > 0) componentsToCreate.push({ payslipId: ps.id, name: 'Basic Salary', type: 'EARNING', amount: member.baseSalary });
        if (member.housingAllowance > 0) componentsToCreate.push({ payslipId: ps.id, name: 'Housing Allowance', type: 'EARNING', amount: member.housingAllowance });
        if (member.transportAllowance > 0) componentsToCreate.push({ payslipId: ps.id, name: 'Transport Allowance', type: 'EARNING', amount: member.transportAllowance });
        if (member.otherAllowances > 0) componentsToCreate.push({ payslipId: ps.id, name: 'Other Allowances', type: 'EARNING', amount: member.otherAllowances });
        if (member.approvedCommissions > 0) componentsToCreate.push({ payslipId: ps.id, name: 'Approved Spa Commissions', type: 'EARNING', amount: member.approvedCommissions });
        for (const a of memberAdj) {
          componentsToCreate.push({
            payslipId: ps.id,
            name: `${a.category}${a.reason ? ` — ${a.reason}` : ''}`,
            type: a.type === 'PENALTY' ? 'DEDUCTION' : 'EARNING',
            amount: a.amount,
          });
        }
        if (member.payeTax > 0) componentsToCreate.push({ payslipId: ps.id, name: `PAYE Tax (${member.taxRegime || 'NTA_2026'})`, type: 'STATUTORY', amount: member.payeTax });
        if (member.pensionEmployee > 0) componentsToCreate.push({ payslipId: ps.id, name: 'Pension (Employee 8%)', type: 'STATUTORY', amount: member.pensionEmployee });
        if (member.nhfDeduction > 0) componentsToCreate.push({ payslipId: ps.id, name: 'NHF (2.5% Basic)', type: 'STATUTORY', amount: member.nhfDeduction });
        // Employer-only statutory obligations (never reduce employee net pay)
        if (member.pensionEmployer > 0) componentsToCreate.push({ payslipId: ps.id, name: 'Pension (Employer 10%)', type: 'EMPLOYER', amount: member.pensionEmployer });
        if (member.nsitfEmployer > 0) componentsToCreate.push({ payslipId: ps.id, name: 'NSITF (Employer 1%)', type: 'EMPLOYER', amount: member.nsitfEmployer });
        if (member.itfEmployer > 0) componentsToCreate.push({ payslipId: ps.id, name: 'ITF (Employer 1%)', type: 'EMPLOYER', amount: member.itfEmployer });

        if (componentsToCreate.length > 0) {
          await tx.payslipComponent.createMany({ data: componentsToCreate });
        }

        if (member.approvedCommissionIds.length > 0) {
          await tx.spaCommission.updateMany({
            where: {
              id: { in: member.approvedCommissionIds },
              status: 'APPROVED',
            },
            data: {
              payslipId: ps.id,
              ...(body.action === 'PAY_MANUAL' ? { status: 'PAID', paidAt: now } : {}),
            },
          });
        }

        await tx.payrollPayout.upsert({
          where: { payslipId: ps.id },
          create: {
            organizationId,
            propertyId,
            payrollPeriodId: period.id,
            payslipId: ps.id,
            staffId: member.staffId!,
            provider: body.action === 'PAY_MANUAL' ? 'MANUAL' : 'FLUTTERWAVE',
            providerReference: ref,
            amount: member.netPay,
            currency: member.currency,
            status: body.action === 'PAY_MANUAL' ? 'PAID' : 'PROCESSING',
            initiatedAt: now,
            completedAt: body.action === 'PAY_MANUAL' ? now : null,
            rawResponse:
              body.action === 'PAY_MANUAL'
                ? { method: body.paymentMethod, notes: body.notes || null, recordedBy: authRes.userId }
                : undefined,
          },
          update: {
            provider: body.action === 'PAY_MANUAL' ? 'MANUAL' : 'FLUTTERWAVE',
            providerReference: ref,
            amount: member.netPay,
            status: body.action === 'PAY_MANUAL' ? 'PAID' : 'PROCESSING',
            failureReason: null,
            initiatedAt: now,
            completedAt: body.action === 'PAY_MANUAL' ? now : null,
          },
        });

        return ps;
      });

      if (body.action === 'PAY_MANUAL') {
        for (const a of memberAdj) {
          a.appliedPayslipId = payslip.id;
          adjDirty = true;
        }
        const emailRes = await trySendSpaPayslipEmail({
          to: member.email || '',
          recipientName: member.displayName,
          roleLabel: member.roleLabel,
          propertyName,
          periodLabel: label,
          currency: member.currency,
          baseSalary: member.baseSalary,
          housingAllowance: member.housingAllowance,
          transportAllowance: member.transportAllowance,
          otherAllowances: member.otherAllowances,
          approvedCommissions: member.approvedCommissions,
          adjustments: memberAdj.map((a) => ({
            label: `${a.category}${a.reason ? ` — ${a.reason}` : ''}`,
            amount: a.amount,
            type: a.type === 'PENALTY' ? 'DEDUCTION' : 'EARNING',
          })),
          payeTax: member.payeTax,
          pensionEmployee: member.pensionEmployee,
          pensionEmployer: member.pensionEmployer,
          nhfDeduction: member.nhfDeduction,
          nsitfEmployer: member.nsitfEmployer,
          itfEmployer: member.itfEmployer,
          taxRegime: member.taxRegime,
          pfaName: member.pfaName,
          rsaPin: member.rsaPin,
          totalEmployerCost: member.totalEmployerCost,
          totalGross: gross,
          totalDeductions: totalDed,
          netPay: member.netPay,
          paymentMethodLabel: body.paymentMethod.replace(/_/g, ' '),
          paymentReference: ref,
          paidAt: now,
          bankName: member.bank.bankName,
          accountLast4: member.bank.accountLast4,
          accountName: member.bank.accountName,
        });
        results.push({
          staffId: member.staffId,
          name: member.displayName,
          status: 'PAID',
          reference: ref,
          emailSent: emailRes.sent,
        });
        continue;
      }

      // Execute Flutterwave Transfer
      try {
        const flwRes = await fetch(`${FLW_API_URL}/transfers`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${flwSecret}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            account_bank: member.bank.bankCode,
            account_number: member.bank.accountNumber,
            amount: member.netPay,
            currency: member.currency || 'NGN',
            reference: ref,
            narration: body.narration?.trim() || `${label} Spa Payroll — ${member.displayName}`,
            debit_currency: member.currency || 'NGN',
          }),
        });
        const flwJson = (await flwRes.json()) as { status?: string; message?: string; data?: any };
        if (!flwRes.ok || flwJson.status === 'error') {
          throw new Error(flwJson.message || `Flutterwave HTTP ${flwRes.status}`);
        }
        const txStatus = String(flwJson.data?.status || 'PROCESSING').toUpperCase();
        const isPaid = txStatus === 'SUCCESSFUL' || txStatus === 'COMPLETED';
        await prisma.$transaction(async (tx) => {
          await tx.payrollPayout.update({
            where: { payslipId: payslip.id },
            data: {
              providerTransferId: flwJson.data?.id ? String(flwJson.data.id) : null,
              providerStatus: txStatus,
              status: isPaid ? 'PAID' : 'PROCESSING',
              completedAt: isPaid ? new Date() : null,
              rawResponse: flwJson.data ?? undefined,
            },
          });
          if (isPaid) {
            await tx.payslip.update({ where: { id: payslip.id }, data: { status: 'PAID' } });
            await tx.spaCommission.updateMany({
              where: { payslipId: payslip.id, status: 'APPROVED' },
              data: { status: 'PAID', paidAt: new Date() },
            });
          }
        });
        for (const a of memberAdj) {
          a.appliedPayslipId = payslip.id;
          adjDirty = true;
        }
        spentToday += member.netPay;
        let emailSent = false;
        if (isPaid) {
          const emailRes = await trySendSpaPayslipEmail({
            to: member.email || '',
            recipientName: member.displayName,
            roleLabel: member.roleLabel,
            propertyName,
            periodLabel: label,
            currency: member.currency,
            baseSalary: member.baseSalary,
            housingAllowance: member.housingAllowance,
            transportAllowance: member.transportAllowance,
            otherAllowances: member.otherAllowances,
            approvedCommissions: member.approvedCommissions,
            adjustments: memberAdj.map((a) => ({
              label: `${a.category}${a.reason ? ` — ${a.reason}` : ''}`,
              amount: a.amount,
              type: a.type === 'PENALTY' ? 'DEDUCTION' : 'EARNING',
            })),
            payeTax: member.payeTax,
            pensionEmployee: member.pensionEmployee,
            pensionEmployer: member.pensionEmployer,
            nhfDeduction: member.nhfDeduction,
            nsitfEmployer: member.nsitfEmployer,
            itfEmployer: member.itfEmployer,
            taxRegime: member.taxRegime,
            pfaName: member.pfaName,
            rsaPin: member.rsaPin,
            totalEmployerCost: member.totalEmployerCost,
            totalGross: gross,
            totalDeductions: totalDed,
            netPay: member.netPay,
            paymentMethodLabel: 'Flutterwave Bank Transfer',
            paymentReference: ref,
            paidAt: new Date(),
            bankName: member.bank.bankName,
            accountLast4: member.bank.accountLast4,
            accountName: member.bank.accountName,
          });
          emailSent = emailRes.sent;
        }
        results.push({
          staffId: member.staffId,
          name: member.displayName,
          status: isPaid ? 'PAID' : 'PROCESSING',
          reference: ref,
          emailSent,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Flutterwave transfer failed';
        await prisma.$transaction(async (tx) => {
          await tx.payrollPayout.update({
            where: { payslipId: payslip.id },
            data: { status: 'FAILED', failureReason: msg },
          });
          await tx.spaCommission.updateMany({
            where: { payslipId: payslip.id, status: 'APPROVED' },
            data: { payslipId: null },
          });
        });
        results.push({ staffId: member.staffId, name: member.displayName, status: 'FAILED', error: msg });
      }
    }

    if (adjDirty) {
      existingConfig.payrollAdjustments = adjList;
      await prisma.spaLocation.update({
        where: { id: loc.id },
        data: { deliveryFeeConfig: existingConfig as any },
      });
    }

    // Roll up PayrollPeriod totals
    const periodPayslips = await prisma.payslip.findMany({
      where: { payrollPeriodId: period.id },
      include: { payout: true },
    });
    const totalGross = periodPayslips.reduce((s, p) => s + Number(p.grossEarnings), 0);
    const totalDeductions = periodPayslips.reduce((s, p) => s + Number(p.totalDeductions), 0);
    const totalNet = periodPayslips.reduce((s, p) => s + Number(p.netPay), 0);
    const totalPAYE = periodPayslips.reduce((s, p) => s + Number(p.payeTax), 0);
    const totalEmployerPension = periodPayslips.reduce((s, p) => s + Number(p.pensionEmployer), 0);
    const allPaid = periodPayslips.length > 0 && periodPayslips.every((p) => p.status === 'PAID');
    const anyPaid = periodPayslips.some((p) => p.status === 'PAID');
    await prisma.payrollPeriod.update({
      where: { id: period.id },
      data: {
        totalGross,
        totalDeductions,
        totalNet,
        totalPAYE,
        totalEmployerPension,
        paymentStatus: allPaid ? 'PAID' : anyPaid ? 'PARTIAL' : 'PROCESSING',
        status: allPaid ? 'PAID' : 'APPROVED',
        processedBy: authRes.userId,
        processedAt: now,
      },
    });

    await prisma.auditLog.create({
      data: {
        organizationId,
        propertyId,
        userId: authRes.userId,
        requestId: `spa_payroll_${body.action}_${Date.now()}`,
        action: `SPA_PAYROLL_${body.action}`,
        resource: 'PayrollPeriod',
        resourceId: period.id,
        newValue: { periodKey: body.periodKey, results },
      },
    });

    return NextResponse.json({ periodId: period.id, results });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to process Spa payroll action');
  }
}
