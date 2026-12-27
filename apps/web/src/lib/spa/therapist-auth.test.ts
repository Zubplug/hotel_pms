import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isOwnedByTherapist,
  isSpaManagerRole,
  isTherapistIsolatedUser,
  isTherapistRole,
} from './therapist-auth';
import { resolveSpaWorkspaceAccess } from './workspace-access';
import { SPA_ROLE_TEMPLATES } from './permissions';

test('isTherapistRole and isSpaManagerRole classify roles strictly', () => {
  assert.equal(isTherapistRole('SPA_THERAPIST'), true);
  assert.equal(isTherapistRole('spa_therapist'), true);
  assert.equal(isTherapistRole('SPA_MANAGER'), false);
  assert.equal(isTherapistRole('SPA_CASHIER'), false);

  assert.equal(isSpaManagerRole('SPA_MANAGER'), true);
  assert.equal(isSpaManagerRole('SUPER_ADMIN'), true);
  assert.equal(isSpaManagerRole('SPA_THERAPIST'), false);
});

test('isTherapistIsolatedUser locks therapist-only accounts away from Admin/Desk/POS', () => {
  assert.equal(
    isTherapistIsolatedUser({
      role: 'SPA_THERAPIST',
      capabilities: SPA_ROLE_TEMPLATES.SPA_THERAPIST.permissions,
    }),
    true,
  );
  assert.equal(
    isTherapistIsolatedUser({
      role: 'SPA_THERAPIST',
      capabilities: ['spa.appointments.manage'],
    }),
    false,
  );
  assert.equal(
    isTherapistIsolatedUser({
      role: 'SPA_MANAGER',
      capabilities: SPA_ROLE_TEMPLATES.SPA_MANAGER.permissions,
    }),
    false,
  );
  assert.equal(
    isTherapistIsolatedUser({
      role: 'SPA_THERAPIST',
      isSuperAdmin: true,
    }),
    false,
  );
  assert.equal(
    isTherapistIsolatedUser({
      role: 'SPA_RECEPTIONIST',
      capabilities: ['spa.appointments.view'],
    }),
    false,
  );
});

test('isOwnedByTherapist strictly enforces ownership unless explicit manager override', () => {
  assert.equal(
    isOwnedByTherapist({
      resourceTherapistId: 't-1',
      callerTherapistId: 't-1',
    }),
    true,
  );
  assert.equal(
    isOwnedByTherapist({
      resourceTherapistId: 't-2',
      callerTherapistId: 't-1',
    }),
    false,
  );
  assert.equal(
    isOwnedByTherapist({
      resourceTherapistId: 't-2',
      assignedTherapistIds: ['t-1', 't-2'],
      callerTherapistId: 't-1',
    }),
    true,
  );
  assert.equal(
    isOwnedByTherapist({
      resourceTherapistId: 't-2',
      callerTherapistId: null,
      allowManagerOverride: false,
      isManagerOverride: true,
    }),
    false,
  );
  assert.equal(
    isOwnedByTherapist({
      resourceTherapistId: 't-2',
      callerTherapistId: null,
      allowManagerOverride: true,
      isManagerOverride: true,
    }),
    true,
  );
});

test('SPA_THERAPIST template excludes consultation opt-in and includes granular permissions', () => {
  const perms = SPA_ROLE_TEMPLATES.SPA_THERAPIST.permissions;
  assert.equal(perms.includes('spa.therapist.dashboard.view'), true);
  assert.equal(perms.includes('spa.therapist.sessions.start'), true);
  assert.equal(perms.includes('spa.therapist.sessions.complete'), true);
  assert.equal(perms.includes('spa.therapist.consultations.access'), false);
  assert.equal(perms.includes('spa.pos.operate'), false);
  assert.equal(perms.includes('spa.reports.view'), false);
});

test('resolveSpaWorkspaceAccess isolates therapist-only users to /spa/therapist', () => {
  const access = resolveSpaWorkspaceAccess({
    role: 'SPA_THERAPIST',
    capabilities: SPA_ROLE_TEMPLATES.SPA_THERAPIST.permissions,
  });
  assert.equal(access.canAccessTherapist, true);
  assert.equal(access.canAccessAdmin, false);
  assert.equal(access.canAccessDesk, false);
  assert.equal(access.canAccessPos, false);
  assert.equal(access.defaultWorkspaceHref, '/spa/therapist');
  assert.deepEqual(
    access.workspaces.map((w) => w.id),
    ['therapist'],
  );
});
