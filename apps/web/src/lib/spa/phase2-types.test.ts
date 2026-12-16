import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSessionElapsedSeconds,
  formatDurationClock,
  resolveDeliverySurcharge,
  suggestAppointmentSlots,
  windowsOverlap,
} from './phase2-types';

test('windowsOverlap detects partial and exact overlaps while allowing back-to-back boundaries', () => {
  assert.equal(windowsOverlap(100, 200, 150, 250), true);
  assert.equal(windowsOverlap(100, 200, 200, 300), false);
  assert.equal(windowsOverlap(200, 300, 100, 200), false);
  assert.equal(windowsOverlap(100, 200, 120, 180), true);
});

test('computeSessionElapsedSeconds excludes accumulated paused time and stops on completion', () => {
  const start = '2026-12-13T10:00:00.000Z';
  const activeNow = new Date('2026-12-13T10:25:00.000Z').getTime();
  assert.equal(
    computeSessionElapsedSeconds(
      { id: 's1', status: 'IN_PROGRESS', startedAt: start, totalPausedSeconds: 300 },
      activeNow,
    ),
    1200,
  );

  assert.equal(
    computeSessionElapsedSeconds(
      {
        id: 's2',
        status: 'PAUSED',
        startedAt: start,
        pausedAt: '2026-12-13T10:15:00.000Z',
        totalPausedSeconds: 60,
      },
      activeNow,
    ),
    840,
  );
  assert.equal(formatDurationClock(840), '14:00');
});

test('suggestAppointmentSlots avoids double-booking therapist or room including turnaround buffer', () => {
  const futureDate = '2099-05-01';
  const existingStart = new Date(`${futureDate}T09:00:00`).toISOString();
  const existingEnd = new Date(`${futureDate}T10:00:00`).toISOString();

  const suggestions = suggestAppointmentSlots({
    dateStr: futureDate,
    service: { id: 'svc1', name: 'Deep Tissue', durationMinutes: 60, bufferMinutes: 15, price: 35000 },
    therapists: [{ id: 't1', displayName: 'Ada', isActive: true }],
    rooms: [{ id: 'r1', name: 'Suite 1', status: 'AVAILABLE', isActive: true }],
    appointments: [
      {
        id: 'a1',
        spaLocationId: 'loc1',
        source: 'WALK_IN',
        customerType: 'EXTERNAL',
        customerName: 'Guest A',
        status: 'CONFIRMED',
        scheduledStart: existingStart,
        scheduledEnd: existingEnd,
        items: [
          {
            id: 'i1',
            spaServiceId: 'svc1',
            therapistId: 't1',
            roomId: 'r1',
            scheduledStart: existingStart,
            scheduledEnd: existingEnd,
            bufferMinutes: 15,
            price: 35000,
            status: 'BOOKED',
          },
        ],
      },
    ],
    limit: 2,
  });

  assert.equal(suggestions.length, 2);
  // 09:00..10:15 is blocked by existing appointment + 15m buffer; 09:30 and 10:00 overlap it -> earliest valid 30m slot is 10:30
  assert.equal(new Date(suggestions[0].startIso).getHours(), 10);
  assert.equal(new Date(suggestions[0].startIso).getMinutes(), 30);
});

test('resolveDeliverySurcharge prioritizes service overrides over location defaults and zeroes IN_SPA', () => {
  assert.equal(
    resolveDeliverySurcharge({
      deliveryMode: 'IN_SPA',
      locationFeeConfig: { HOME_SERVICE: 5000 },
      serviceSurcharges: { HOME_SERVICE: 8000 },
    }),
    0,
  );
  assert.equal(
    resolveDeliverySurcharge({
      deliveryMode: 'HOME_SERVICE',
      locationFeeConfig: { HOME_SERVICE: 5000, OFFICE_SERVICE: 7500 },
      serviceSurcharges: { HOME_SERVICE: 9000 },
    }),
    9000,
  );
  assert.equal(
    resolveDeliverySurcharge({
      deliveryMode: 'OFFICE_SERVICE',
      locationFeeConfig: { HOME_SERVICE: 5000, OFFICE_SERVICE: 7500 },
      serviceSurcharges: { HOME_SERVICE: 9000 },
    }),
    7500,
  );
});
