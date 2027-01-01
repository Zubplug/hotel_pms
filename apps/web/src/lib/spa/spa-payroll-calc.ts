import type { SpaPayrollConfig } from '@hotel-pms/types';
import {
  NigerianPayrollEngine,
  type StatutoryConfigurationRule,
} from '@/lib/services/payroll-engine-service';

export interface SpaPayrollBreakdownInput {
  staffId: string;
  name: string;
  roleLabel: string;
  compensationType?: 'SALARY_ONLY' | 'COMMISSION_ONLY' | 'SALARY_PLUS_COMMISSION' | string | null;
  basicSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  otherAllowances: number;
  approvedCommissions: number;
  bonusesTotal: number;
  penaltiesTotal: number;
  loanDeductions?: number;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankSortCode?: string | null;
  bankAccountName?: string | null;
  pfaName?: string | null;
  rsaPin?: string | null;
  taxId?: string | null;
  pensionApplicable?: boolean;
  nhfApplicable?: boolean;
}

export interface SpaPayrollBreakdownResult {
  statutoryApplied: boolean;
  taxRegime: 'NTA_2026' | 'PITA_2011' | null;
  basicSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  otherAllowances: number;
  approvedCommissions: number;
  bonusesTotal: number;
  grossPay: number;
  taxableIncome: number;
  cra: number;
  payeTax: number;
  pensionEmployee: number;
  pensionEmployer: number;
  nhfDeduction: number;
  nsitfEmployer: number;
  itfEmployer: number;
  loanDeductions: number;
  penaltiesTotal: number;
  totalDeductions: number;
  netPay: number;
  totalEmployerCost: number;
  exceptions: string[];
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Pure adapter that delegates all Nigerian statutory math to NigerianPayrollEngine.
 * When `config.statutoryEnabled` is false (default), preserves exact legacy standalone
 * Spa payroll behavior: Net Pay = Gross Earnings - Penalties (all statutory fields = 0).
 */
export function calculateSpaMemberPayroll(
  input: SpaPayrollBreakdownInput,
  config: SpaPayrollConfig,
): SpaPayrollBreakdownResult {
  const isCommissionOnly = input.compensationType === 'COMMISSION_ONLY';
  const basicSalary = isCommissionOnly ? 0 : Math.max(0, round2(input.basicSalary));
  const housingAllowance = isCommissionOnly ? 0 : Math.max(0, round2(input.housingAllowance));
  const transportAllowance = isCommissionOnly ? 0 : Math.max(0, round2(input.transportAllowance));
  const otherAllowances = isCommissionOnly ? 0 : Math.max(0, round2(input.otherAllowances));
  const approvedCommissions = Math.max(0, round2(input.approvedCommissions));
  const bonusesTotal = Math.max(0, round2(input.bonusesTotal));
  const penaltiesTotal = Math.max(0, round2(input.penaltiesTotal));
  const loanDeductions = Math.max(0, round2(input.loanDeductions ?? 0));

  const grossPay = round2(
    basicSalary + housingAllowance + transportAllowance + otherAllowances + approvedCommissions + bonusesTotal,
  );

  if (!config.statutoryEnabled) {
    const totalDeductions = round2(penaltiesTotal + loanDeductions);
    const netPay = Math.max(0, round2(grossPay - totalDeductions));
    return {
      statutoryApplied: false,
      taxRegime: null,
      basicSalary,
      housingAllowance,
      transportAllowance,
      otherAllowances,
      approvedCommissions,
      bonusesTotal,
      grossPay,
      taxableIncome: 0,
      cra: 0,
      payeTax: 0,
      pensionEmployee: 0,
      pensionEmployer: 0,
      nhfDeduction: 0,
      nsitfEmployer: 0,
      itfEmployer: 0,
      loanDeductions,
      penaltiesTotal,
      totalDeductions,
      netPay,
      totalEmployerCost: grossPay,
      exceptions: [],
    };
  }

  const taxRegime = config.taxRegime === 'PITA_2011' ? 'PITA_2011' : 'NTA_2026';
  const baseBands =
    taxRegime === 'NTA_2026'
      ? NigerianPayrollEngine.NTA_2026_TAX_BRACKETS
      : NigerianPayrollEngine.DEFAULT_TAX_BRACKETS;

  const statutoryConfig: StatutoryConfigurationRule = {
    taxRegime,
    taxBands: config.payeEnabled ? baseBands : [{ cap: Infinity, rate: 0 }],
    minimumTaxRate: config.payeEnabled && taxRegime === 'PITA_2011' ? 0.01 : 0,
    minimumWageFloor: Math.max(0, Number(config.minimumWageFloor) || 70000),
    pensionEnabled: config.pensionEnabled && !isCommissionOnly && input.pensionApplicable !== false,
    pensionEmployeeRate: 0.08,
    pensionEmployerRate: 0.10,
    nhfEnabled: config.nhfEnabled && !isCommissionOnly && input.nhfApplicable !== false,
    nhfRate: 0.025,
    nsitfRate: config.nsitfEnabled ? 0.01 : 0,
    itfRate: config.itfEnabled ? 0.01 : 0,
  };

  // Pass approved commissions + bonuses through `bonuses` so they are included in taxable gross
  // without inflating the Pension/NHF base emoluments (Basic + Housing + Transport).
  const calc = NigerianPayrollEngine.calculateEmployee(
    {
      staffId: input.staffId,
      name: input.name,
      employeeCode: input.staffId.slice(0, 8),
      department: 'Spa & Wellness',
      position: input.roleLabel,
      bankName: input.bankName || '',
      bankAccountNumber: input.bankAccountNumber || '',
      bankSortCode: input.bankSortCode || '',
      bankAccountName: input.bankAccountName || input.name,
      taxId: input.taxId || '',
      rsaPin: input.rsaPin || '',
      pfaName: input.pfaName || '',
      baseSalary: basicSalary,
      housingAllowance,
      transportAllowance,
      otherAllowances,
      bonuses: round2(approvedCommissions + bonusesTotal),
      loanRepayment: loanDeductions,
      penaltyDeduction: penaltiesTotal,
      pensionApplicable: statutoryConfig.pensionEnabled,
      nhfApplicable: statutoryConfig.nhfEnabled,
      hasNhf: statutoryConfig.nhfEnabled,
    },
    statutoryConfig,
  );

  const clampedNet = Math.max(0, calc.netPay);
  return {
    statutoryApplied: true,
    taxRegime,
    basicSalary: calc.basicSalary,
    housingAllowance: calc.housingAllowance,
    transportAllowance: calc.transportAllowance,
    otherAllowances: calc.otherAllowances,
    approvedCommissions,
    bonusesTotal,
    grossPay: calc.grossPay,
    taxableIncome: calc.taxableIncome,
    cra: calc.cra,
    payeTax: config.payeEnabled ? calc.payeTax : 0,
    pensionEmployee: calc.pensionEmployee,
    pensionEmployer: calc.pensionEmployer,
    nhfDeduction: calc.nhfDeduction,
    nsitfEmployer: calc.nsitfEmployer,
    itfEmployer: calc.itfEmployer,
    loanDeductions: calc.loanRepayment,
    penaltiesTotal: calc.penaltyDeduction,
    totalDeductions: calc.totalDeductions,
    netPay: clampedNet,
    // Employer liabilities NEVER reduce employee net pay.
    totalEmployerCost: calc.totalEmployerCost,
    exceptions: calc.exceptions,
  };
}

/**
 * Helper to split a flat monthly salary package into Nigerian standard emoluments
 * (50% Basic, 25% Housing, 15% Transport, 10% Other). Adjusts Other for rounding.
 */
export function splitMonthlyGrossPackage(totalMonthly: number): {
  basicSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  otherAllowances: number;
} {
  const total = Math.max(0, round2(totalMonthly));
  if (total === 0) {
    return { basicSalary: 0, housingAllowance: 0, transportAllowance: 0, otherAllowances: 0 };
  }
  const basicSalary = round2(total * 0.5);
  const housingAllowance = round2(total * 0.25);
  const transportAllowance = round2(total * 0.15);
  const otherAllowances = round2(total - basicSalary - housingAllowance - transportAllowance);
  return { basicSalary, housingAllowance, transportAllowance, otherAllowances };
}
