import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockPropertyFindUnique = vi.fn();
const mockPosOrderFindMany = vi.fn();
const mockPosSessionFindFirst = vi.fn();
const mockVerifyOperatorToken = vi.fn();

vi.mock('@hotel-pms/db', () => ({
  default: {
    property: { findUnique: mockPropertyFindUnique },
    posOrder: { findMany: mockPosOrderFindMany },
    posSession: { findFirst: mockPosSessionFindFirst },
  },
}));

vi.mock('@/lib/pos/operatorAuth', () => ({
  verifyOperatorToken: mockVerifyOperatorToken,
}));

describe('POS server-sales & server-orders businessDate anchoring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyOperatorToken.mockResolvedValue({
      staffId: 'staff-1',
      propertyId: 'prop-1',
    });
    mockPropertyFindUnique.mockResolvedValue({
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      timezone: 'Africa/Lagos',
    });
    mockPosOrderFindMany.mockResolvedValue([]);
  });

  it('server-sales anchors range=today to property.businessDate rather than host clock', async () => {
    const { GET } = await import('./server-sales/route');
    const req = new NextRequest('http://localhost/api/v1/pos/reports/server-sales?range=today', {
      headers: { Authorization: 'Bearer test-token' },
    });

    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(mockPosOrderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          propertyId: 'prop-1',
          serverStaffId: 'staff-1',
          businessDate: {
            gte: new Date('2026-12-24T00:00:00.000Z'),
            lt: new Date('2026-12-25T00:00:00.000Z'),
          },
        }),
      }),
    );
  });

  it('server-orders anchors range=today and range=yesterday to property.businessDate', async () => {
    const { GET } = await import('./server-orders/route');
    const reqToday = new NextRequest('http://localhost/api/v1/pos/reports/server-orders?range=today&status=all', {
      headers: { Authorization: 'Bearer test-token' },
    });
    const resToday = await GET(reqToday);
    expect(resToday.status).toBe(200);
    expect(mockPosOrderFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          propertyId: 'prop-1',
          serverStaffId: 'staff-1',
          businessDate: {
            gte: new Date('2026-12-24T00:00:00.000Z'),
            lt: new Date('2026-12-25T00:00:00.000Z'),
          },
        }),
      }),
    );

    const reqYesterday = new NextRequest('http://localhost/api/v1/pos/reports/server-orders?range=yesterday&status=all', {
      headers: { Authorization: 'Bearer test-token' },
    });
    const resYesterday = await GET(reqYesterday);
    expect(resYesterday.status).toBe(200);
    expect(mockPosOrderFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessDate: {
            gte: new Date('2026-12-23T00:00:00.000Z'),
            lt: new Date('2026-12-24T00:00:00.000Z'),
          },
        }),
      }),
    );
  });
});
