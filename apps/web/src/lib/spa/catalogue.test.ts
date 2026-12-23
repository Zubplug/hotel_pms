import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPA_CATALOG,
  SPA_DEPARTMENTS,
  SPA_RESOURCE_KINDS,
  SPA_ROOM_TYPES,
  SPA_SERVICE_TYPES,
  isSpaDepartment,
  isSpaResourceKind,
  isSpaServiceType,
  normalizeSpaServiceType,
  resolveSpaDepartment,
} from '@hotel-pms/types';

test('Spa catalogue: codes are unique and labels exist for every entry', () => {
  assert.equal(new Set(SPA_DEPARTMENTS).size, SPA_DEPARTMENTS.length);
  assert.equal(new Set(SPA_SERVICE_TYPES).size, SPA_SERVICE_TYPES.length);
  assert.equal(new Set(SPA_ROOM_TYPES).size, SPA_ROOM_TYPES.length);
  assert.equal(new Set(SPA_RESOURCE_KINDS).size, SPA_RESOURCE_KINDS.length);

  assert.equal(SPA_CATALOG.departments.length, SPA_DEPARTMENTS.length);
  assert.equal(SPA_CATALOG.serviceTypes.length, SPA_SERVICE_TYPES.length);
  assert.equal(SPA_CATALOG.roomTypes.length, SPA_ROOM_TYPES.length);
  assert.equal(SPA_CATALOG.resourceKinds.length, SPA_RESOURCE_KINDS.length);

  for (const item of [
    ...SPA_CATALOG.departments,
    ...SPA_CATALOG.serviceTypes,
    ...SPA_CATALOG.roomTypes,
    ...SPA_CATALOG.resourceKinds,
  ]) {
    assert.ok(item.label.trim().length > 0, `Missing label for ${item.code}`);
  }
});

test('Spa catalogue: old spa values stay valid and new salon values exist', () => {
  for (const legacy of ['MASSAGE', 'FACIAL', 'BODY_TREATMENT', 'SCRUB', 'AROMATHERAPY', 'HYDROTHERAPY', 'OTHER']) {
    assert.ok(isSpaServiceType(legacy), `Legacy type ${legacy} must stay valid`);
  }
  for (const salon of ['HAIR', 'BARBER', 'NAIL', 'WAXING', 'MAKEUP', 'LASH_BROW', 'AESTHETIC', 'WELLNESS']) {
    assert.ok(isSpaServiceType(salon), `Salon type ${salon} must be valid`);
  }
  for (const legacyRoom of ['SINGLE', 'COUPLES', 'SUITE', 'STEAM_SAUNA', 'HYDRO']) {
    assert.ok((SPA_ROOM_TYPES as readonly string[]).includes(legacyRoom));
  }
  for (const kind of ['TREATMENT_ROOM', 'HAIR_CHAIR', 'BARBER_CHAIR', 'NAIL_STATION', 'LASH_BED', 'MAKEUP_STATION']) {
    assert.ok(isSpaResourceKind(kind), `Resource kind ${kind} must be valid`);
  }
});

test('Spa catalogue: department resolution and legacy type normalization', () => {
  assert.equal(resolveSpaDepartment({ serviceType: 'HAIR' }), 'SALON');
  assert.equal(resolveSpaDepartment({ treatmentType: 'NAIL' }), 'NAILS');
  assert.equal(resolveSpaDepartment({ serviceType: 'BARBER' }), 'BARBER');
  assert.equal(resolveSpaDepartment({ department: 'BEAUTY', serviceType: 'HAIR' }), 'BEAUTY');
  assert.equal(resolveSpaDepartment({ department: 'BAD', serviceType: 'UNKNOWN' }), 'SPA');

  assert.equal(normalizeSpaServiceType({ serviceType: 'HAIR' }), 'HAIR');
  assert.equal(normalizeSpaServiceType({ treatmentType: 'MASSAGE' }), 'MASSAGE');
  assert.equal(normalizeSpaServiceType({ treatmentType: 'SOMETHING_OLD' }), 'OTHER');

  assert.ok(isSpaDepartment('SALON'));
  assert.equal(isSpaDepartment('NOT_A_DEPT'), false);
  assert.equal(isSpaServiceType('NOT_A_TYPE'), false);
});
