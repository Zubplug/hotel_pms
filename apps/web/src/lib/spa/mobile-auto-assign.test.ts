import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectBestMobileTherapists,
  type AutoAssignTherapistCandidate,
} from './mobile-auto-assign';

const BASE_CANDIDATES: AutoAssignTherapistCandidate[] = [
  {
    id: 't-abuja-busy',
    displayName: 'Chidi Abuja',
    isActive: true,
    assignedZoneIds: ['abuja-central'],
    serviceCountry: 'Nigeria',
    serviceState: 'FCT',
    qualifiedServiceIds: ['svc-massage'],
    dailyBookingCount: 3,
    ratingAvg: 4.9,
    isFreeForWindow: true,
  },
  {
    id: 't-abuja-free',
    displayName: 'Amina Abuja',
    isActive: true,
    assignedZoneIds: ['abuja-central'],
    serviceCountry: 'Nigeria',
    serviceState: 'FCT',
    qualifiedServiceIds: ['svc-massage'],
    dailyBookingCount: 1,
    ratingAvg: 4.6,
    isFreeForWindow: true,
  },
  {
    id: 't-lagos',
    displayName: 'Tunde Lagos',
    isActive: true,
    assignedZoneIds: ['lagos-island'],
    serviceCountry: 'Nigeria',
    serviceState: 'Lagos',
    qualifiedServiceIds: ['svc-massage'],
    dailyBookingCount: 0,
    ratingAvg: 5.0,
    isFreeForWindow: true,
  },
  {
    id: 't-abuja-barber',
    displayName: 'Musa Barber',
    isActive: true,
    assignedZoneIds: ['abuja-central'],
    serviceCountry: 'Nigeria',
    serviceState: 'FCT',
    qualifiedServiceIds: ['svc-haircut'],
    dailyBookingCount: 0,
    ratingAvg: 4.8,
    isFreeForWindow: true,
  },
];

describe('selectBestMobileTherapists', () => {
  it('picks the least busy qualified therapist inside the matching zone', () => {
    const res = selectBestMobileTherapists({
      candidates: BASE_CANDIDATES,
      serviceId: 'svc-massage',
      zoneTarget: { zoneId: 'abuja-central', country: 'Nigeria', state: 'Abuja' },
      strategy: 'LEAST_BUSY',
    });
    assert.equal(res.reason, 'ASSIGNED');
    assert.deepEqual(res.therapistIds, ['t-abuja-free']);
  });

  it('picks the highest rated qualified therapist inside the matching zone', () => {
    const res = selectBestMobileTherapists({
      candidates: BASE_CANDIDATES,
      serviceId: 'svc-massage',
      zoneTarget: { zoneId: 'abuja-central', country: 'Nigeria', state: 'Abuja' },
      strategy: 'HIGHEST_RATED',
    });
    assert.equal(res.reason, 'ASSIGNED');
    assert.deepEqual(res.therapistIds, ['t-abuja-busy']);
  });

  it('never assigns a Lagos therapist to an Abuja booking', () => {
    const res = selectBestMobileTherapists({
      candidates: BASE_CANDIDATES.filter((c) => c.id === 't-lagos'),
      serviceId: 'svc-massage',
      zoneTarget: { zoneId: 'abuja-central', country: 'Nigeria', state: 'Abuja' },
    });
    assert.equal(res.reason, 'NO_ZONE_MATCH');
    assert.deepEqual(res.therapistIds, []);
  });

  it('returns NO_AVAILABLE_SPECIALIST when all qualified in-zone therapists are booked', () => {
    const res = selectBestMobileTherapists({
      candidates: BASE_CANDIDATES.map((c) =>
        c.id.startsWith('t-abuja') ? { ...c, isFreeForWindow: false } : c,
      ),
      serviceId: 'svc-massage',
      zoneTarget: { zoneId: 'abuja-central', country: 'Nigeria', state: 'Abuja' },
    });
    assert.equal(res.reason, 'NO_AVAILABLE_SPECIALIST');
    assert.deepEqual(res.therapistIds, []);
  });
});
