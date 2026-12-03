import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockResolveUser,
  mockRequireOrganizationContext,
  mockPropertyFindUnique,
  mockNightAuditFindUnique,
  mockNightAuditFindFirst,
} = vi.hoisted(() => ({
  mockResolveUser: vi.fn(),
  mockRequireOrganizationContext: vi.fn(),
  mockPropertyFindUnique: vi.fn(),
  mockNightAuditFindUnique: vi.fn(),
  mockNightAuditFindFirst: vi.fn(),
}));

vi.mock('@/lib/resolve-user', () => ({
  resolveUser: mockResolveUser,
}));

vi.mock('@/lib/organization-access', () => ({
  requireOrganizationContext: mockRequireOrganizationContext,
}));

vi.mock('@hotel-pms/db', () => {
  const mockPrisma = {
    property: { findUnique: mockPropertyFindUnique },
    nightAudit: {
      findUnique: mockNightAuditFindUnique,
      findFirst: mockNightAuditFindFirst,
    },
  };
  return { default: mockPrisma, ...mockPrisma };
});

import { GET as progressGET } from '../app/api/v1/night-audit/progress/route';
import {
  executeAndPollNightAudit,
  type NightAuditExecutionPhase,
} from '../lib/night-audit-execution';

describe('Night Audit progress API & execution polling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveUser.mockResolvedValue({ id: 'user-1', role: 'NIGHT_AUDITOR' });
    mockRequireOrganizationContext.mockResolvedValue({ propertyIds: ['prop-1'] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects unauthenticated requests on /api/v1/night-audit/progress', async () => {
    mockResolveUser.mockResolvedValueOnce(null);
    const req = new NextRequest('http://localhost/api/v1/night-audit/progress?propertyId=prop-1');
    const res = await progressGET(req);
    expect(res.status).toBe(401);
  });

  it('returns the closed businessDate run metrics even after property businessDate has rolled', async () => {
    mockPropertyFindUnique.mockResolvedValueOnce({
      id: 'prop-1',
      businessDate: new Date('2026-12-03T00:00:00Z'),
      timezone: 'Africa/Lagos',
      auditStatus: 'COMPLETED',
      lastAuditAt: new Date('2026-12-03T01:00:00Z'),
    });
    mockNightAuditFindUnique.mockResolvedValueOnce({
      id: 'audit-1',
      businessDate: new Date('2026-12-02T00:00:00Z'),
      status: 'COMPLETED',
      startedAt: new Date('2026-12-03T00:58:00Z'),
      completedAt: new Date('2026-12-03T01:00:00Z'),
      updatedAt: new Date('2026-12-03T01:00:00Z'),
      runReference: 'NA-001',
      roomChargesPosted: 42,
      tasksCreated: 42,
      tasksSkipped: 0,
      errors: 1,
      notes: null,
      closePackage: { status: 'COMPLETED_WITH_EXCEPTIONS' },
    });
    mockNightAuditFindFirst.mockResolvedValueOnce(null);

    const req = new NextRequest(
      'http://localhost/api/v1/night-audit/progress?propertyId=prop-1&businessDate=2026-12-02',
    );
    const res = await progressGET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.businessDate).toBe('2026-12-02');
    expect(body.data.currentPropertyBusinessDate).toBe('2026-12-03');
    expect(body.data.auditState).toBe('COMPLETED_WITH_EXCEPTIONS');
    expect(body.data.run).toMatchObject({
      roomChargesPosted: 42,
      tasksCreated: 42,
      errors: 1,
      completedWithExceptions: true,
    });
  });

  it('polls progress sequentially after 202 acceptance until completion', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              accepted: true,
              propertyId: 'prop-1',
              businessDate: '2026-12-02',
              acceptedAt: '2026-12-03T01:00:00.000Z',
            },
          }),
          { status: 202, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              propertyId: 'prop-1',
              auditState: 'POSTING',
              activeAudit: { id: 'audit-1', status: 'POSTING', businessDate: '2026-12-02' },
              run: {
                id: 'audit-1',
                status: 'POSTING',
                businessDate: '2026-12-02',
                completedWithExceptions: false,
                roomChargesPosted: 0,
                tasksCreated: 0,
                tasksSkipped: 0,
                errors: 0,
                notes: null,
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              propertyId: 'prop-1',
              auditState: 'COMPLETED',
              activeAudit: null,
              run: {
                id: 'audit-1',
                status: 'COMPLETED',
                businessDate: '2026-12-02',
                completedWithExceptions: false,
                roomChargesPosted: 18,
                tasksCreated: 18,
                tasksSkipped: 1,
                errors: 0,
                notes: null,
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const phases: NightAuditExecutionPhase[] = [];
    const result = await executeAndPollNightAudit({
      propertyId: 'prop-1',
      expectedBusinessDate: '2026-12-02',
      onPhaseChange: (p) => phases.push(p),
      initialDelayMs: 5,
      pollIntervalMs: 5,
    });

    expect(phases).toEqual(['STARTING', 'IN_PROGRESS', 'POSTING', 'COMPLETED']);
    expect(result).toEqual({
      status: 'COMPLETED',
      completedWithExceptions: false,
      roomChargesPosted: 18,
      tasksCreated: 18,
      errors: 0,
      businessDate: '2026-12-02',
      notes: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws the server diagnostic message when polled run transitions to FAILED', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              accepted: true,
              propertyId: 'prop-1',
              businessDate: '2026-12-02',
              acceptedAt: '2026-12-03T01:00:00.000Z',
            },
          }),
          { status: 202, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              propertyId: 'prop-1',
              auditState: 'FAILED',
              activeAudit: null,
              run: {
                id: 'audit-1',
                status: 'FAILED',
                businessDate: '2026-12-02',
                updatedAt: '2026-12-03T01:00:02.000Z',
                completedWithExceptions: false,
                roomChargesPosted: 0,
                tasksCreated: 0,
                tasksSkipped: 0,
                errors: 1,
                notes: 'Balanced journal check failed due to missing account mapping.',
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      executeAndPollNightAudit({
        propertyId: 'prop-1',
        expectedBusinessDate: '2026-12-02',
        initialDelayMs: 5,
        pollIntervalMs: 5,
      }),
    ).rejects.toThrow('Balanced journal check failed due to missing account mapping.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
