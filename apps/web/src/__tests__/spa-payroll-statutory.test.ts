import { describe, it, expect } from 'vitest';
import { DEFAULT_SPA_PAYROLL_CONFIG, extractSpaPayrollConfig } from '@hotel-pms/types';
import {
  calculateSpaMemberPayroll,
  splitMonthlyGrossPackage,
} from '@/lib/spa/spa-payroll-calc';
import { buildSpaPayslipPdfBuffer } from '@/lib/email/spa-payslip-pdf';

describe('Standalone Spa Statutory Payroll', () => {
  it('defaults statutoryEnabled to OFF for full backward compatibility', () => {
    expect(DEFAULT_SPA_PAYROLL_CONFIG.statutoryEnabled).toBe(false);
    expect(extractSpaPayrollConfig(null).statutoryEnabled).toBe(false);
    expect(extractSpaPayrollConfig({ payrollConfig: {} }).statutoryEnabled).toBe(false);
    expect(extractSpaPayrollConfig({ payrollConfig: {} }).nhfEnabled).toBe(false);
    expect(extractSpaPayrollConfig({ payrollConfig: {} }).itfEnabled).toBe(false);
  });

  it('preserves exact legacy behavior when statutoryEnabled is false', () => {
    const res = calculateSpaMemberPayroll(
      {
        staffId: 'staff-legacy-1',
        name: 'Ada Obi',
        roleLabel: 'Therapist',
        compensationType: 'SALARY_PLUS_COMMISSION',
        basicSalary: 150000,
        housingAllowance: 50000,
        transportAllowance: 30000,
        otherAllowances: 20000,
        approvedCommissions: 40000,
        bonusesTotal: 10000,
        penaltiesTotal: 5000,
      },
      { ...DEFAULT_SPA_PAYROLL_CONFIG, statutoryEnabled: false },
    );

    expect(res.statutoryApplied).toBe(false);
    expect(res.grossPay).toBe(300000);
    expect(res.payeTax).toBe(0);
    expect(res.pensionEmployee).toBe(0);
    expect(res.pensionEmployer).toBe(0);
    expect(res.nhfDeduction).toBe(0);
    expect(res.nsitfEmployer).toBe(0);
    expect(res.itfEmployer).toBe(0);
    expect(res.totalDeductions).toBe(5000);
    expect(res.netPay).toBe(295000);
    expect(res.totalEmployerCost).toBe(300000);
  });

  it('computes NTA 2026 statutory deductions using NigerianPayrollEngine', () => {
    const res = calculateSpaMemberPayroll(
      {
        staffId: 'staff-nta-1',
        name: 'Chidi Eze',
        roleLabel: 'Spa Manager',
        compensationType: 'SALARY_ONLY',
        basicSalary: 200000,
        housingAllowance: 100000,
        transportAllowance: 60000,
        otherAllowances: 40000,
        approvedCommissions: 0,
        bonusesTotal: 0,
        penaltiesTotal: 0,
      },
      {
        ...DEFAULT_SPA_PAYROLL_CONFIG,
        statutoryEnabled: true,
        taxRegime: 'NTA_2026',
        payeEnabled: true,
        pensionEnabled: true,
        nhfEnabled: true,
        nsitfEnabled: true,
        itfEnabled: true,
        minimumWageFloor: 70000,
      },
    );

    expect(res.statutoryApplied).toBe(true);
    expect(res.grossPay).toBe(400000);
    // Pension base = Basic (200k) + Housing (100k) + Transport (60k) = 360,000
    expect(res.pensionEmployee).toBe(28800);
    expect(res.pensionEmployer).toBe(36000);
    // NHF = 2.5% of Basic (200k) = 5,000
    expect(res.nhfDeduction).toBe(5000);
    // Employer-only on-costs: 1% of gross (400k) each
    expect(res.nsitfEmployer).toBe(4000);
    expect(res.itfEmployer).toBe(4000);
    expect(res.payeTax).toBeGreaterThan(0);
    expect(res.totalDeductions).toBe(Math.round((res.payeTax + 28800 + 5000) * 100) / 100);
    expect(res.netPay).toBe(Math.round((400000 - res.totalDeductions) * 100) / 100);
    expect(res.totalEmployerCost).toBe(444000);
  });

  it('guarantees NSITF and ITF never reduce employee net pay', () => {
    const baseInput = {
      staffId: 'staff-emp-1',
      name: 'Bola Ade',
      roleLabel: 'Receptionist',
      compensationType: 'SALARY_ONLY',
      basicSalary: 120000,
      housingAllowance: 60000,
      transportAllowance: 30000,
      otherAllowances: 0,
      approvedCommissions: 0,
      bonusesTotal: 0,
      penaltiesTotal: 0,
    };

    const withoutOnCosts = calculateSpaMemberPayroll(baseInput, {
      ...DEFAULT_SPA_PAYROLL_CONFIG,
      statutoryEnabled: true,
      nsitfEnabled: false,
      itfEnabled: false,
    });
    const withOnCosts = calculateSpaMemberPayroll(baseInput, {
      ...DEFAULT_SPA_PAYROLL_CONFIG,
      statutoryEnabled: true,
      nsitfEnabled: true,
      itfEnabled: true,
    });

    expect(withOnCosts.netPay).toBe(withoutOnCosts.netPay);
    expect(withOnCosts.totalDeductions).toBe(withoutOnCosts.totalDeductions);
    expect(withOnCosts.totalEmployerCost).toBeGreaterThan(withoutOnCosts.totalEmployerCost);
  });

  it('exempts income at or below the national minimum wage from PAYE tax', () => {
    const res = calculateSpaMemberPayroll(
      {
        staffId: 'staff-min-1',
        name: 'Kemi Yusuf',
        roleLabel: 'Cleaner',
        compensationType: 'SALARY_ONLY',
        basicSalary: 70000,
        housingAllowance: 0,
        transportAllowance: 0,
        otherAllowances: 0,
        approvedCommissions: 0,
        bonusesTotal: 0,
        penaltiesTotal: 0,
      },
      {
        ...DEFAULT_SPA_PAYROLL_CONFIG,
        statutoryEnabled: true,
        taxRegime: 'NTA_2026',
        payeEnabled: true,
        pensionEnabled: false,
        nhfEnabled: false,
        minimumWageFloor: 70000,
      },
    );

    expect(res.payeTax).toBe(0);
    expect(res.netPay).toBe(70000);
  });

  it('keeps commission-only therapists free of fixed emoluments, pension, and NHF', () => {
    const res = calculateSpaMemberPayroll(
      {
        staffId: 'staff-comm-1',
        name: 'Tola Peters',
        roleLabel: 'Therapist',
        compensationType: 'COMMISSION_ONLY',
        basicSalary: 100000, // Should be ignored for COMMISSION_ONLY
        housingAllowance: 50000,
        transportAllowance: 25000,
        otherAllowances: 10000,
        approvedCommissions: 120000,
        bonusesTotal: 0,
        penaltiesTotal: 0,
      },
      {
        ...DEFAULT_SPA_PAYROLL_CONFIG,
        statutoryEnabled: true,
        taxRegime: 'NTA_2026',
        payeEnabled: true,
        pensionEnabled: true,
        nhfEnabled: true,
        nsitfEnabled: true,
        itfEnabled: false,
      },
    );

    expect(res.basicSalary).toBe(0);
    expect(res.housingAllowance).toBe(0);
    expect(res.transportAllowance).toBe(0);
    expect(res.pensionEmployee).toBe(0);
    expect(res.pensionEmployer).toBe(0);
    expect(res.nhfDeduction).toBe(0);
    expect(res.grossPay).toBe(120000);
  });

  it('splits gross packages accurately with rounding absorbed into otherAllowances', () => {
    const split = splitMonthlyGrossPackage(123456.79);
    const sum = Math.round((split.basicSalary + split.housingAllowance + split.transportAllowance + split.otherAllowances) * 100) / 100;
    expect(sum).toBe(123456.79);
    expect(split.basicSalary).toBe(61728.4);
  });

  it('generates a valid corporate A4 PDF payslip buffer with statutory breakdown', () => {
    const pdf = buildSpaPayslipPdfBuffer({
      to: 'chidi@example.com',
      recipientName: 'Chidi Eze',
      roleLabel: 'Spa Manager',
      propertyName: 'Psyche Wellness & Spa',
      periodLabel: 'January 2027',
      currency: 'NGN',
      baseSalary: 200000,
      housingAllowance: 100000,
      transportAllowance: 60000,
      otherAllowances: 40000,
      approvedCommissions: 25000,
      adjustments: [{ label: 'Target Bonus', amount: 10000, type: 'EARNING' }],
      payeTax: 39150,
      pensionEmployee: 28800,
      pensionEmployer: 36000,
      nhfDeduction: 5000,
      nsitfEmployer: 4350,
      itfEmployer: 4350,
      taxRegime: 'NTA_2026',
      pfaName: 'Stanbic IBTC Pension',
      rsaPin: 'PEN100123456',
      totalGross: 435000,
      totalDeductions: 72950,
      netPay: 362050,
      paymentMethodLabel: 'BANK TRANSFER',
      paymentReference: 'MAN-SPA-2027-01-TEST',
      paidAt: new Date('2027-01-28T10:00:00Z'),
      bankName: 'GTBank',
      accountLast4: '1234',
      accountName: 'Chidi Eze',
    });

    const content = pdf.toString('utf8');
    expect(content.startsWith('%PDF-1.4')).toBe(true);
    expect(content.trim().endsWith('%%EOF')).toBe(true);
    expect(content).toContain('Housing Allowance');
    expect(content).toContain('PAYE Income Tax');
    expect(content).toContain('Pension Contribution');
    expect(content).toContain('NSITF 1%');
    expect(content).toContain('ITF 1%');
    expect(content).toContain('OFFICIAL PAYMENT RECEIPT');
  });
});
