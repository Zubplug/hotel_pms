import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCommandCenterState, recommendIntelligentSlots } from './scheduler-engine';
import type { SpaAppointmentLite, SpaResourceLite, SpaRoomLite, SpaServiceLite, SpaTherapistLite } from './phase2-types';

const service: SpaServiceLite = {
  id: 'svc-1',
  name: '60m Deep Tissue',
  treatmentType: 'MASSAGE',
  durationMinutes: 60,
  bufferMinutes: 15,
  price: 35000,
  requiresRoomType: 'SINGLE',
};

const therapists: SpaTherapistLite[] = [
  { id: 't1', displayName: 'Adaeze', specialties: ['MASSAGE'], isActive: true, services: [{ spaServiceId: 'svc-1' }] },
  { id: 't2', displayName: 'Chidi', specialties: ['FACIAL'], isActive: true, services: [{ spaServiceId: 'svc-1' }] },
];

const rooms: SpaRoomLite[] = [
  { id: 'r1', name: 'Suite 1', roomType: 'SINGLE', status: 'AVAILABLE', isActive: true },
  { id: 'r2', name: 'Suite 2', roomType: 'SINGLE', status: 'AVAILABLE', isActive: true },
];

test('recommendIntelligentSlots balances workload away from already-booked therapist', () => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 10);
  const existingApps: SpaAppointmentLite[] = [
    {
      id: 'app-1',
      spaLocationId: 'loc-1',
      source: 'WALK_IN',
      customerType: 'EXTERNAL',
      customerName: 'Ngozi',
      status: 'CONFIRMED',
      scheduledStart: `${tomorrow}T11:00:00`,
      scheduledEnd: `${tomorrow}T12:00:00`,
      items: [
        {
          id: 'item-1',
          spaServiceId: 'svc-1',
          therapistId: 't1',
          roomId: 'r1',
          scheduledStart: `${tomorrow}T11:00:00`,
          scheduledEnd: `${tomorrow}T12:00:00`,
          bufferMinutes: 15,
          status: 'CONFIRMED',
        },
      ],
    },
  ];

  const slots = recommendIntelligentSlots({
    dateStr: tomorrow,
    service,
    therapists,
    rooms,
    appointments: existingApps,
    preferredTimeHm: '10:00',
    limit: 5,
  });

  assert.ok(slots.length > 0);
  // 10:00 should prefer Chidi (0 bookings today) over Adaeze (already 1 booking today), and match target time.
  const tenAm = slots[0];
  assert.equal(tenAm.therapistId, 't2');
  assert.ok(tenAm.matchReasons.includes('Balanced Workload'));
});

test('recommendIntelligentSlots returns empty on closed operating hours weekday', () => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 10);
  const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const dayKey = weekdayNames[new Date(`${tomorrow}T12:00:00`).getDay()];

  const slots = recommendIntelligentSlots({
    dateStr: tomorrow,
    service,
    therapists,
    rooms,
    appointments: [],
    operatingHours: { [dayKey]: { open: '09:00', close: '18:00', closed: true } },
  });

  assert.equal(slots.length, 0);
});

test('computeCommandCenterState classifies delayed, waiting, active, and awaiting-checkout queues', () => {
  const nowMs = Date.now();
  const pastIso = new Date(nowMs - 20 * 60_000).toISOString();
  const futureIso = new Date(nowMs + 60 * 60_000).toISOString();

  const apps: SpaAppointmentLite[] = [
    {
      id: 'delayed',
      spaLocationId: 'loc-1',
      source: 'PHONE',
      customerType: 'EXTERNAL',
      customerName: 'Late Guest',
      status: 'CONFIRMED',
      scheduledStart: pastIso,
      scheduledEnd: futureIso,
      items: [
        {
          id: 'i-del',
          spaServiceId: 'svc-1',
          therapistId: 't1',
          roomId: 'r1',
          scheduledStart: pastIso,
          scheduledEnd: futureIso,
          status: 'CONFIRMED',
          session: { id: 's-del', status: 'READY' },
        },
      ],
    },
    {
      id: 'active',
      spaLocationId: 'loc-1',
      source: 'WALK_IN',
      customerType: 'HOTEL_GUEST',
      customerName: 'In Session Guest',
      status: 'IN_PROGRESS',
      scheduledStart: pastIso,
      scheduledEnd: futureIso,
      items: [
        {
          id: 'i-act',
          spaServiceId: 'svc-1',
          therapistId: 't2',
          roomId: 'r2',
          scheduledStart: pastIso,
          scheduledEnd: futureIso,
          status: 'IN_PROGRESS',
          service: { id: 'svc-1', name: 'Hot Stone', durationMinutes: 60, bufferMinutes: 15 },
          session: { id: 's-act', status: 'IN_PROGRESS', startedAt: pastIso },
        },
      ],
    },
    {
      id: 'unpaid',
      spaLocationId: 'loc-1',
      source: 'WALK_IN',
      customerType: 'EXTERNAL',
      customerName: 'Finished Guest',
      status: 'COMPLETED',
      scheduledStart: pastIso,
      scheduledEnd: pastIso,
      posOrderId: null,
      items: [],
    },
  ];

  const cc = computeCommandCenterState({
    appointments: apps,
    therapists,
    rooms: [
      { id: 'r1', name: 'Suite 1', status: 'CLEANING', isActive: true },
      { id: 'r2', name: 'Suite 2', status: 'OCCUPIED', isActive: true },
    ],
    nowMs,
  });

  assert.equal(cc.counts.delayedAppointments, 1);
  assert.equal(cc.counts.activeTreatments, 1);
  assert.equal(cc.counts.completedAwaitingCheckout, 1);
  assert.equal(cc.counts.workingTherapists, 1);
  assert.equal(cc.counts.availableTherapists, 1);
  assert.equal(cc.counts.cleaningRooms, 1);
  assert.equal(cc.counts.roomUtilizationPct, 50);
});

test('recommendIntelligentSlots enforces weekly shift schedules and approved leave blocks', () => {
  const futureDate = new Date(Date.now() + 2 * 24 * 60 * 60_000).toISOString().slice(0, 10);
  const dow = new Date(`${futureDate}T12:00:00`).getDay();

  const shiftTherapists: SpaTherapistLite[] = [
    {
      id: 't1',
      displayName: 'Adaeze',
      isActive: true,
      services: [{ spaServiceId: 'svc-1' }],
      schedules: [{ dayOfWeek: dow, startTime: '14:00', endTime: '19:00', isWorking: true }],
      leaves: [],
    },
    {
      id: 't2',
      displayName: 'Chidi',
      isActive: true,
      services: [{ spaServiceId: 'svc-1' }],
      schedules: [{ dayOfWeek: dow, startTime: '09:00', endTime: '18:00', isWorking: true }],
      leaves: [
        {
          leaveType: 'DAY_OFF',
          startsAt: `${futureDate}T09:00:00`,
          endsAt: `${futureDate}T15:00:00`,
          status: 'APPROVED',
        },
      ],
    },
  ];

  // Morning slot 10:00 -> Adaeze starts at 14:00; Chidi is on APPROVED leave 09:00-15:00
  const morningSlots = recommendIntelligentSlots({
    dateStr: futureDate,
    service,
    therapists: shiftTherapists,
    rooms,
    appointments: [],
    preferredTimeHm: '10:00',
    limit: 20,
  });
  assert.equal(
    morningSlots.some((s) => s.startIso.includes('T10:00')),
    false,
  );

  // Afternoon 15:30 slot -> Both Adaeze (14:00-19:00) and Chidi (back from leave at 15:00) are eligible
  const afternoonSlots = recommendIntelligentSlots({
    dateStr: futureDate,
    service,
    therapists: shiftTherapists,
    rooms,
    appointments: [],
    preferredTimeHm: '15:30',
    limit: 5,
  });
  assert.ok(afternoonSlots.length > 0);
});

test('recommendIntelligentSlots pairs multi-therapist treatments and skips room lock for HOME_SERVICE', () => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 10);
  const fourHandsService: SpaServiceLite = {
    ...service,
    id: 'svc-4h',
    name: 'Four-Hands Royal Synchrony',
    requiredTherapists: 2,
    supportedDeliveryModes: ['IN_SPA', 'HOME_SERVICE'],
  };

  // Rooms array is empty -> off-site HOME_SERVICE still succeeds when 2 qualified therapists are free
  const homeSlots = recommendIntelligentSlots({
    dateStr: tomorrow,
    service: fourHandsService,
    therapists,
    rooms: [],
    appointments: [],
    deliveryMode: 'HOME_SERVICE',
    preferredTimeHm: '12:00',
    limit: 3,
  });
  assert.ok(homeSlots.length > 0);
  assert.equal(homeSlots[0].therapistIds?.length, 2);
  assert.equal(homeSlots[0].roomId, '');

  // If 1 of 2 therapists is booked at 12:00, 12:00 cannot satisfy requiredTherapists = 2
  const singleBooked: SpaAppointmentLite[] = [
    {
      id: 'app-busy',
      spaLocationId: 'loc-1',
      source: 'WALK_IN',
      customerType: 'EXTERNAL',
      customerName: 'Busy Slot Guest',
      status: 'CONFIRMED',
      scheduledStart: `${tomorrow}T12:00:00`,
      scheduledEnd: `${tomorrow}T13:00:00`,
      items: [
        {
          id: 'i-busy',
          spaServiceId: 'svc-1',
          therapistId: 't1',
          roomId: 'r1',
          scheduledStart: `${tomorrow}T12:00:00`,
          scheduledEnd: `${tomorrow}T13:00:00`,
          bufferMinutes: 15,
          status: 'CONFIRMED',
        },
      ],
    },
  ];
  const constrained = recommendIntelligentSlots({
    dateStr: tomorrow,
    service: fourHandsService,
    therapists,
    rooms,
    appointments: singleBooked,
    deliveryMode: 'IN_SPA',
    preferredTimeHm: '12:00',
    limit: 10,
  });
  assert.equal(
    constrained.some((s) => new Date(s.startIso).getHours() === 12 && new Date(s.startIso).getMinutes() === 0),
    false,
  );
});

test('recommendIntelligentSlots enforces strict resource kind and never falls back to any room', () => {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 10);
  const hairService: SpaServiceLite = {
    id: 'svc-hair',
    name: 'Hair Cut',
    treatmentType: 'HAIR',
    durationMinutes: 45,
    bufferMinutes: 15,
    price: 15000,
    resourceRequirements: [
      { id: 'req-1', spaServiceId: 'svc-hair', resourceKind: 'HAIR_CHAIR', resourceId: null, quantity: 1, allowFallback: false },
    ],
  };
  const chair: SpaResourceLite = {
    id: 'res-chair',
    name: 'Chair 1',
    code: 'CH1',
    kind: 'HAIR_CHAIR',
    status: 'AVAILABLE',
    isActive: true,
  };

  const withChair = recommendIntelligentSlots({
    dateStr: tomorrow,
    service: hairService,
    therapists,
    rooms,
    resources: [chair],
    appointments: [],
    limit: 3,
  });
  assert.ok(withChair.length > 0);
  assert.equal(withChair[0].resourceId, 'res-chair');
  assert.ok(withChair[0].matchReasons.includes('Station Ready'));

  const wrongKind = recommendIntelligentSlots({
    dateStr: tomorrow,
    service: hairService,
    therapists,
    rooms,
    resources: [{ ...chair, kind: 'NAIL_STATION' }],
    appointments: [],
    limit: 3,
  });
  assert.equal(wrongKind.length, 0);

  const busyChair = recommendIntelligentSlots({
    dateStr: tomorrow,
    service: hairService,
    therapists,
    rooms,
    resources: [chair],
    appointments: [
      {
        id: 'app-r',
        spaLocationId: 'loc-1',
        source: 'WALK_IN',
        customerType: 'EXTERNAL',
        customerName: 'Bola',
        status: 'CONFIRMED',
        scheduledStart: `${tomorrow}T10:00:00`,
        scheduledEnd: `${tomorrow}T10:45:00`,
        items: [
          {
            id: 'item-r',
            spaServiceId: 'svc-1',
            therapistId: 't1',
            roomId: null,
            resourceId: 'res-chair',
            scheduledStart: `${tomorrow}T10:00:00`,
            scheduledEnd: `${tomorrow}T10:45:00`,
            bufferMinutes: 15,
            status: 'CONFIRMED',
          },
        ],
      },
    ],
    preferredTimeHm: '10:00',
    limit: 20,
  });
  assert.equal(
    busyChair.some((s) => new Date(s.startIso).getHours() === 10 && new Date(s.startIso).getMinutes() === 0),
    false,
  );
});
