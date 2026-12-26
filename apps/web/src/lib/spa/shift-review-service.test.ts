import { describe, expect, it } from 'vitest';
import {
  canReviewSpaShift,
  computeSpaExpectedCash,
  formatVarianceReasonLabel,
  getVarianceClassification,
  SPA_VARIANCE_REASON_CODES,
} from './shift-review-service';

describe('shift-review-service helpers', () => {
  it('computes expected cash using Spa PosSession columns accurately', () => {
    expect(
      computeSpaExpectedCash({
        openingCash: 10000,
        cashSales: 45500.5,
        cashIn: 5000,
        cashOut: 12000.25,
        cashRefunds: 3500,
      }),
    ).toBe(45000.25);

    expect(
      computeSpaExpectedCash({
        openingCash: 0,
        cashSales: 0,
        cashIn: 0,
        cashOut: 0,
        cashRefunds: 0,
      }),
    ).toBe(0);
  });

  it('classifies balanced, overage, and shortage variances accurately', () => {
    expect(getVarianceClassification(0)).toBe('BALANCED');
    expect(getVarianceClassification(0.005)).toBe('BALANCED');
    expect(getVarianceClassification(500)).toBe('OVERAGE');
    expect(getVarianceClassification(-1200)).toBe('SHORTAGE');
  });

  it('authorizes managers, supervisors, accountants, and admins to review Spa shifts while excluding cashiers/therapists', () => {
    expect(canReviewSpaShift({ role: 'SPA_MANAGER' })).toBe(true);
    expect(canReviewSpaShift({ role: 'SPA_SUPERVISOR' })).toBe(true);
    expect(canReviewSpaShift({ role: 'ACCOUNTANT' })).toBe(true);
    expect(canReviewSpaShift({ role: 'FINANCE_MANAGER' })).toBe(true);
    expect(canReviewSpaShift({ role: 'GENERAL_MANAGER' })).toBe(true);
    expect(canReviewSpaShift({ role: 'SPA_CASHIER', capabilities: ['spa.pos.operate'] })).toBe(false);
    expect(canReviewSpaShift({ role: 'SPA_RECEPTIONIST', capabilities: ['spa.appointments.manage'] })).toBe(false);
    expect(canReviewSpaShift({ role: 'SPA_THERAPIST', capabilities: ['spa.sessions.execute'] })).toBe(false);
    expect(canReviewSpaShift({ role: 'CUSTOM_ROLE', capabilities: ['spa.pos.refund'] })).toBe(true);
    expect(canReviewSpaShift({ role: 'CUSTOM_ROLE', isLodgeCoreAdmin: true })).toBe(true);
  });

  it('exposes canonical VarianceReasonCode values with readable labels', () => {
    expect(SPA_VARIANCE_REASON_CODES).toContain('CASH_COUNTING_ERROR');
    expect(SPA_VARIANCE_REASON_CODES).toContain('MISSING_RECEIPT');
    expect(formatVarianceReasonLabel('CASH_COUNTING_ERROR')).toBe('Cash Counting Error');
    expect(formatVarianceReasonLabel(null)).toBe('—');
  });
});
