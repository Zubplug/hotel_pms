import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function periodStartDate(periodKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(periodKey);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return null;
  return new Date(Date.UTC(year, monthIdx, 1));
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const propertyId = searchParams.get('propertyId');
  const periodKey = searchParams.get('periodKey') || '';

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.commissions', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  const startDate = periodStartDate(periodKey);
  if (!startDate) {
    return NextResponse.json({ error: 'Valid periodKey (YYYY-MM) is required' }, { status: 400 });
  }

  try {
    const period = await prisma.payrollPeriod.findUnique({
      where: {
        organizationId_propertyId_startDate: {
          organizationId: authRes.ctx.organizationId,
          propertyId: authRes.ctx.propertyId,
          startDate,
        },
      },
      include: {
        payslips: {
          include: {
            staff: {
              select: { firstName: true, lastName: true, position: true, email: true },
            },
            components: true,
            payout: { select: { status: true, provider: true, providerReference: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!period || period.payslips.length === 0) {
      return NextResponse.json(
        { error: `No finalized payslips found for ${periodKey}.` },
        { status: 404 },
      );
    }

    const headers = [
      'Period',
      'Staff Name',
      'Role',
      'Status',
      'Basic Salary',
      'Housing Allowance',
      'Transport Allowance',
      'Other Allowances & Bonuses',
      'Spa Commission',
      'Gross Earnings',
      'PAYE Tax',
      'Pension (Employee 8%)',
      'NHF (2.5% Basic)',
      'Other Deductions / Penalties',
      'Total Deductions',
      'Net Pay',
      'Pension (Employer 10%)',
      'NSITF (Employer 1%)',
      'ITF (Employer 1%)',
      'Total Employer Cost',
      'PFA Name',
      'RSA PIN',
      'Bank Name',
      'Account Number',
      'Payout Provider',
      'Payment Reference',
    ];

    const rows = period.payslips.map((ps) => {
      const itfComp = ps.components.find(
        (c) => c.type === 'EMPLOYER' && c.name.toUpperCase().includes('ITF'),
      );
      const itfAmt = Number(itfComp?.amount ?? 0);
      const gross = Number(ps.grossEarnings);
      const penEr = Number(ps.pensionEmployer);
      const nsitf = Number(ps.nsitf);
      const totalErCost = Math.round((gross + penEr + nsitf + itfAmt) * 100) / 100;
      const staffName = `${ps.staff.firstName} ${ps.staff.lastName}`.trim();

      return [
        periodKey,
        staffName,
        ps.staff.position || 'Spa Staff',
        ps.payout?.status || ps.status,
        Number(ps.basicSalary).toFixed(2),
        Number(ps.housingAllowance).toFixed(2),
        Number(ps.transportAllowance).toFixed(2),
        Number(ps.otherAllowances).toFixed(2),
        Number(ps.spaCommission).toFixed(2),
        gross.toFixed(2),
        Number(ps.payeTax).toFixed(2),
        Number(ps.pensionEmployee).toFixed(2),
        Number(ps.nhf).toFixed(2),
        Number(ps.otherDeductions).toFixed(2),
        Number(ps.totalDeductions).toFixed(2),
        Number(ps.netPay).toFixed(2),
        penEr.toFixed(2),
        nsitf.toFixed(2),
        itfAmt.toFixed(2),
        totalErCost.toFixed(2),
        ps.pfaName || '',
        ps.rsaPin || '',
        ps.bankName || '',
        ps.accountNumber || '',
        ps.payout?.provider || '',
        ps.payout?.providerReference || '',
      ]
        .map(csvCell)
        .join(',');
    });

    const csv = [headers.map(csvCell).join(','), ...rows].join('\r\n');
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="spa-payroll-statutory-${periodKey}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to export Spa statutory payroll CSV');
  }
}
