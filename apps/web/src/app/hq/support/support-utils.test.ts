import { describe, expect, it } from 'vitest';
import {
  buildTicketsCsv,
  computeDefaultSlaDueAt,
  computeSupportMetrics,
  extractSyncDiagnostics,
  extractWorklog,
  formatDurationShort,
  getSlaAssessment,
  getTicketCategory,
  getTicketSource,
  type HQSupportTicket,
} from './support-utils';

function makeTicket(overrides: Partial<HQSupportTicket> = {}): HQSupportTicket {
  return {
    id: 't-1',
    number: 'LC-2026-ABCDEF12',
    subject: 'Frontdesk folio question',
    description: 'Need help reviewing checkout balance.',
    status: 'OPEN',
    priority: 'NORMAL',
    requesterEmail: 'gm@hotel.com',
    assignee: null,
    organizationId: 'org-1',
    organization: { id: 'org-1', name: 'Stanzel Grand', slug: 'stanzel-grand' },
    slaDueAt: null,
    resolvedAt: null,
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
    metadata: null,
    ...overrides,
  };
}

describe('hq support-utils', () => {
  it('computes default SLA due timestamps by priority', () => {
    expect(computeDefaultSlaDueAt('URGENT', '2026-12-07T10:00:00.000Z')).toBe(
      '2026-12-07T12:00:00.000Z',
    );
    expect(computeDefaultSlaDueAt('HIGH', '2026-12-07T10:00:00.000Z')).toBe(
      '2026-12-07T16:00:00.000Z',
    );
    expect(computeDefaultSlaDueAt('LOW', '2026-12-07T10:00:00.000Z')).toBe(
      '2026-12-10T10:00:00.000Z',
    );
  });

  it('classifies sources and categories accurately for sync, public, and night audit tickets', () => {
    const syncTicket = makeTicket({
      number: 'LC-SYNC-1234',
      metadata: { source: 'OFFLINE_SYNC', channel: 'POS' },
    });
    expect(getTicketSource(syncTicket)).toBe('OFFLINE_SYNC');
    expect(getTicketCategory(syncTicket)).toBe('POS_RESTAURANT');

    const auditTicket = makeTicket({
      number: 'LC-PUBLIC-9999',
      subject: 'Night audit business date mismatch',
      metadata: { source: 'PUBLIC_WEBSITE' },
    });
    expect(getTicketSource(auditTicket)).toBe('PUBLIC_WEBSITE');
    expect(getTicketCategory(auditTicket)).toBe('NIGHT_AUDIT');
  });

  it('evaluates SLA breached, at-risk, on-track, and resolved states', () => {
    const now = new Date('2026-12-07T15:30:00.000Z');
    const urgentBreached = makeTicket({
      priority: 'URGENT',
      createdAt: '2026-12-07T10:00:00.000Z',
    });
    expect(getSlaAssessment(urgentBreached, now).state).toBe('BREACHED');

    const highAtRisk = makeTicket({
      priority: 'HIGH',
      createdAt: '2026-12-07T10:00:00.000Z',
    });
    // Due at 16:00 -> 30m left -> at risk
    expect(getSlaAssessment(highAtRisk, now).state).toBe('AT_RISK');

    const resolvedMet = makeTicket({
      status: 'RESOLVED',
      priority: 'HIGH',
      createdAt: '2026-12-07T10:00:00.000Z',
      resolvedAt: '2026-12-07T14:00:00.000Z',
    });
    expect(getSlaAssessment(resolvedMet, now).state).toBe('MET');
  });

  it('extracts offline sync diagnostic metadata and worklog timeline safely', () => {
    const ticket = makeTicket({
      number: 'LC-SYNC-ABCD',
      metadata: {
        source: 'OFFLINE_SYNC',
        channel: 'FRONTDESK',
        propertyId: 'prop-1',
        deviceId: 'desk-node-01',
        eventType: 'POST_CHARGE',
        aggregateType: 'FOLIO',
        aggregateId: '4225a689',
        error: 'Optimistic Concurrency Failure',
        failureClass: 'PERMANENT',
        retryable: false,
        attemptCount: 3,
        worklog: [
          {
            id: 'w-1',
            type: 'NOTE',
            author: 'hq@lodgecore.app',
            visibility: 'INTERNAL',
            body: 'Inspected folio V1 vs V3',
            createdAt: '2026-12-07T11:00:00.000Z',
          },
        ],
      },
    });
    const diag = extractSyncDiagnostics(ticket);
    expect(diag.isSyncDiagnostic).toBe(true);
    expect(diag.deviceId).toBe('desk-node-01');
    expect(diag.failureClass).toBe('PERMANENT');
    expect(diag.attemptCount).toBe(3);

    const log = extractWorklog(ticket);
    expect(log[0].body).toBe('Inspected folio V1 vs V3');
    expect(log[log.length - 1].type).toBe('SYSTEM');
  });

  it('computes queue KPIs, org hotspots, and escaped CSV', () => {
    const now = new Date('2026-12-07T15:00:00.000Z');
    const tickets = [
      makeTicket({
        id: '1',
        number: 'LC-SYNC-1',
        priority: 'URGENT',
        createdAt: '2026-12-07T10:00:00.000Z',
        metadata: { source: 'OFFLINE_SYNC', channel: 'FRONTDESK' },
      }),
      makeTicket({
        id: '2',
        number: 'LC-2',
        status: 'RESOLVED',
        priority: 'NORMAL',
        assignee: 'ops@lodgecore.app',
        createdAt: '2026-12-07T10:00:00.000Z',
        resolvedAt: '2026-12-07T12:00:00.000Z',
      }),
    ];

    const summary = computeSupportMetrics(tickets, now);
    expect(summary.activeCount).toBe(1);
    expect(summary.breachedCount).toBe(1);
    expect(summary.syncDiagnosticActiveCount).toBe(1);
    expect(summary.resolvedCount).toBe(1);
    expect(summary.slaCompliancePct).toBe(100);
    expect(summary.medianResolutionMs).toBe(2 * 3_600_000);
    expect(summary.orgHotspots[0].organizationName).toBe('Stanzel Grand');

    const csv = buildTicketsCsv(tickets, now);
    expect(csv).toContain('LC-SYNC-1');
    expect(csv).toContain('BREACHED');
    expect(formatDurationShort(90 * 60_000)).toBe('1h 30m');
  });
});
