import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_NOTIFICATION_KINDS,
  filterNotificationsForRole,
  getKindsForRole,
  isNotificationRelevantForRole,
} from '../src/shared/notificationPrefs.ts';
import type { NotificationKind } from '../src/shared/types.ts';

describe('notification role filtering', () => {
  it('returns only client-relevant notification types for clients (even if isAdmin flag is set)', () => {
    const expected: NotificationKind[] = [
      'safety_alert_relative',
      'appointment_scheduled',
      'medication_plan_updated',
      'report_request_relative',
      'checkin_reminder',
      'circle_joined',
    ];
    assert.deepEqual(getKindsForRole('client', false), expected);
    assert.deepEqual(getKindsForRole('client', true), expected);
    assert.equal(isNotificationRelevantForRole('doctor_application', 'client', true), false);
    assert.equal(isNotificationRelevantForRole('clinical_alert_doctor', 'client', false), false);
  });

  it('returns only doctor-relevant notification types for doctors', () => {
    const expected: NotificationKind[] = [
      'clinical_alert_doctor',
      'relative_concern_doctor',
      'circle_joined',
      'doctor_verification_result',
    ];
    assert.deepEqual(getKindsForRole('doctor', false), expected);
    assert.deepEqual(getKindsForRole('doctor', true), expected);
    assert.equal(isNotificationRelevantForRole('checkin_reminder', 'doctor', false), false);
    assert.equal(isNotificationRelevantForRole('medication_plan_updated', 'doctor', false), false);
    assert.equal(isNotificationRelevantForRole('doctor_application', 'doctor', true), false);
  });

  it('returns only admin-relevant notification types for admins', () => {
    assert.deepEqual(getKindsForRole('admin', true), ['doctor_application']);
    assert.deepEqual(getKindsForRole('admin', false), ['doctor_application']);
    assert.equal(isNotificationRelevantForRole('checkin_reminder', 'admin', true), false);
    assert.equal(isNotificationRelevantForRole('clinical_alert_doctor', 'admin', true), false);
    assert.equal(isNotificationRelevantForRole('circle_joined', 'admin', true), false);
  });

  it('filters inbox notifications strictly by active role', () => {
    const allItems = ALL_NOTIFICATION_KINDS.map((kind, i) => ({ id: `n_${i}`, kind }));

    const clientItems = filterNotificationsForRole(allItems, 'client', false).map((i) => i.kind);
    assert.deepEqual(clientItems, getKindsForRole('client'));

    const doctorItems = filterNotificationsForRole(allItems, 'doctor', false).map((i) => i.kind);
    assert.deepEqual(doctorItems, getKindsForRole('doctor'));

    const adminItems = filterNotificationsForRole(allItems, 'admin', true).map((i) => i.kind);
    assert.deepEqual(adminItems, ['doctor_application']);

    assert.deepEqual(filterNotificationsForRole(allItems, null, false), []);
  });
});
