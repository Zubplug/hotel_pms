import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSpaCheckoutSummary,
  calculateSpaDiscountAmount,
  evaluateSpaVoucher,
  validateSpaSplitPayments,
} from './pos-utils';

test('calculateSpaCheckoutSummary separates service and retail totals and applies discount and tip cleanly', () => {
  const summary = calculateSpaCheckoutSummary({
    items: [
      { kind: 'SERVICE', name: 'Deep Tissue Massage', quantity: 1, unitPrice: 35000, taxRate: 7.5 },
      { kind: 'RETAIL', name: 'Massage Oil', quantity: 1, unitPrice: 12000, taxRate: 7.5 },
      { kind: 'RETAIL', name: 'Body Scrub', quantity: 1, unitPrice: 8000, taxRate: 7.5 },
    ],
    discountAmount: 5000,
    tipAmount: 2500,
    taxMode: 'INCLUSIVE',
  });

  assert.equal(summary.serviceSubtotal, 35000);
  assert.equal(summary.retailSubtotal, 20000);
  assert.equal(summary.subtotal, 55000);
  assert.equal(summary.discount, 5000);
  assert.equal(summary.tipAmount, 2500);
  assert.equal(summary.netBeforeTip, 50000);
  assert.equal(summary.netTotal, 52500);
  assert.equal(calculateSpaDiscountAmount({ grossTotal: 50000, mode: 'PERCENTAGE', value: 10 }), 5000);
  assert.equal(calculateSpaDiscountAmount({ grossTotal: 50000, mode: 'FIXED', value: 70000 }), 50000);
});

test('validateSpaSplitPayments allows mixed cash + room charge on HOTEL_INTEGRATED, supports partial when enabled, and blocks overpayment or room charge on STANDALONE', () => {
  assert.deepEqual(
    validateSpaSplitPayments({
      payments: [
        { method: 'CASH', amount: 20000 },
        { method: 'ROOM_CHARGE', amount: 30000 },
      ],
      netTotal: 50000,
      operatingMode: 'HOTEL_INTEGRATED',
      hasFolioId: true,
    }),
    { paidSum: 50000, balanceDue: 0, paymentStatus: 'PAID' },
  );

  assert.deepEqual(
    validateSpaSplitPayments({
      payments: [{ method: 'CASH', amount: 20000 }],
      netTotal: 50000,
      operatingMode: 'STANDALONE',
      hasFolioId: false,
      allowPartial: true,
    }),
    { paidSum: 20000, balanceDue: 30000, paymentStatus: 'PARTIAL' },
  );

  assert.deepEqual(
    validateSpaSplitPayments({
      payments: [],
      netTotal: 50000,
      operatingMode: 'STANDALONE',
      hasFolioId: false,
      allowPartial: true,
    }),
    { paidSum: 0, balanceDue: 50000, paymentStatus: 'UNPAID' },
  );

  assert.throws(
    () =>
      validateSpaSplitPayments({
        payments: [{ method: 'CASH', amount: 60000 }],
        netTotal: 50000,
        operatingMode: 'STANDALONE',
        hasFolioId: false,
        allowPartial: true,
      }),
    /cannot exceed the checkout total/i,
  );

  assert.throws(
    () =>
      validateSpaSplitPayments({
        payments: [{ method: 'ROOM_CHARGE', amount: 50000 }],
        netTotal: 50000,
        operatingMode: 'STANDALONE',
        hasFolioId: false,
      }),
    /only available for Hotel-integrated/i,
  );

  assert.throws(
    () =>
      validateSpaSplitPayments({
        payments: [{ method: 'CASH', amount: 45000 }],
        netTotal: 50000,
        operatingMode: 'STANDALONE',
        hasFolioId: false,
      }),
    /must equal the checkout total/i,
  );
});

test('evaluateSpaVoucher computes percentage/fixed discounts and enforces expiry, usage cap, minSpend, and active status', () => {
  const pct = evaluateSpaVoucher({
    voucher: {
      code: 'RELAX15',
      name: 'Midweek 15% Off',
      discountType: 'PERCENTAGE',
      value: 15,
      minSpend: 20000,
      maxUses: 10,
      usedCount: 2,
      isActive: true,
    },
    grossAmount: 40000,
  });
  assert.equal(pct.discountAmount, 6000);

  const fixed = evaluateSpaVoucher({
    voucher: {
      code: 'FLAT10K',
      name: 'VIP ₦10,000 Off',
      discountType: 'FIXED_AMOUNT',
      value: 10000,
      isActive: true,
    },
    grossAmount: 8500,
  });
  assert.equal(fixed.discountAmount, 8500);

  assert.throws(
    () =>
      evaluateSpaVoucher({
        voucher: { code: 'MIN30', name: 'Min 30k', discountType: 'FIXED_AMOUNT', value: 5000, minSpend: 30000, isActive: true },
        grossAmount: 15000,
      }),
    /minimum spend/i,
  );

  assert.throws(
    () =>
      evaluateSpaVoucher({
        voucher: { code: 'CAPPED', name: 'Capped', discountType: 'PERCENTAGE', value: 10, maxUses: 5, usedCount: 5, isActive: true },
        grossAmount: 20000,
      }),
    /redemption limit/i,
  );

  assert.throws(
    () =>
      evaluateSpaVoucher({
        voucher: {
          code: 'OLD',
          name: 'Expired',
          discountType: 'PERCENTAGE',
          value: 10,
          expiresAt: '2020-01-01T00:00:00.000Z',
          isActive: true,
        },
        grossAmount: 20000,
        now: new Date('2026-12-14T10:00:00.000Z'),
      }),
    /expired/i,
  );
});
