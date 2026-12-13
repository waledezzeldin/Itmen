import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePatientEntitlement,
  extractTimestampMs,
} from '../src/shared/subscription';
import type { UserProfile } from '../src/shared/types';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const DAY = 86400000;

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'u1',
    displayName: 'Test User',
    locale: 'ar',
    dialect: 'egyptian',
    country: 'EG',
    checkinTime: '21:00',
    reminderEnabled: true,
    consentVersion: 2,
    isDoctor: false,
    doctorStatus: 'none',
    theme: 'light',
    createdAt: new Date(NOW - 3 * DAY).toISOString(),
    ...overrides,
  };
}

describe('subscription.extractTimestampMs', () => {
  it('supports ISO strings, numbers, Firestore-like timestamps, and fallback', () => {
    assert.equal(extractTimestampMs(NOW, 0), NOW);
    assert.equal(extractTimestampMs('2026-12-12T12:00:00Z', 0), NOW);
    assert.equal(extractTimestampMs({ toMillis: () => 12345 }, 0), 12345);
    assert.equal(extractTimestampMs({ seconds: 10 }, 0), 10000);
    assert.equal(extractTimestampMs('not-a-date', 999), 999);
  });
});

describe('subscription.evaluatePatientEntitlement', () => {
  it('grants active_trial when account age is within trialDays', () => {
    const res = evaluatePatientEntitlement({
      profile: makeProfile({ createdAt: new Date(NOW - 3 * DAY).toISOString() }),
      subscription: null,
      payments: [],
      doctorActivePatientsCount: 0,
      nowMs: NOW,
    });
    assert.equal(res.status, 'active_trial');
    assert.equal(res.canAccessPatientService, true);
    assert.equal(res.trialDaysRemaining, 11);
  });

  it('requires subscription after trial expires with no active plan or pending payment', () => {
    const res = evaluatePatientEntitlement({
      profile: makeProfile({ createdAt: new Date(NOW - 20 * DAY).toISOString() }),
      subscription: null,
      payments: [],
      doctorActivePatientsCount: 0,
      nowMs: NOW,
    });
    assert.equal(res.status, 'subscription_required');
    assert.equal(res.canAccessPatientService, false);
    assert.equal(res.requiresSubscription, true);
  });

  it('marks pending_approval when a payment request awaits review', () => {
    const res = evaluatePatientEntitlement({
      profile: makeProfile({ createdAt: new Date(NOW - 20 * DAY).toISOString() }),
      subscription: null,
      payments: [
        {
          id: 'p1',
          patientUid: 'u1',
          patientName: 'Test',
          planId: 'monthly',
          planName: 'Monthly',
          durationMonths: 1,
          amount: 200,
          currency: 'EGP',
          method: 'instapay',
          status: 'pending',
        },
      ],
      doctorActivePatientsCount: 0,
      nowMs: NOW,
    });
    assert.equal(res.status, 'pending_approval');
    assert.equal(res.hasPendingPayment, true);
    assert.equal(res.canAccessPatientService, false);
  });

  it('grants active_subscription when subscription expires in the future', () => {
    const res = evaluatePatientEntitlement({
      profile: makeProfile({ createdAt: new Date(NOW - 60 * DAY).toISOString() }),
      subscription: {
        subjectUid: 'u1',
        patientName: 'Test',
        planId: 'monthly',
        planName: 'Monthly',
        durationMonths: 1,
        amountPaid: 200,
        currency: 'EGP',
        status: 'active',
        startedAt: new Date(NOW - 5 * DAY).toISOString(),
        expiresAt: new Date(NOW + 25 * DAY).toISOString(),
      },
      payments: [],
      doctorActivePatientsCount: 0,
      nowMs: NOW,
    });
    assert.equal(res.status, 'active_subscription');
    assert.equal(res.canAccessPatientService, true);
  });

  it('grants doctor_free_tier to verified doctors with more than 10 active patients', () => {
    const res = evaluatePatientEntitlement({
      profile: makeProfile({
        createdAt: new Date(NOW - 60 * DAY).toISOString(),
        isDoctor: true,
        doctorStatus: 'verified',
      }),
      subscription: null,
      payments: [],
      doctorActivePatientsCount: 11,
      nowMs: NOW,
    });
    assert.equal(res.status, 'doctor_free_tier');
    assert.equal(res.isDoctorFreeTier, true);
    assert.equal(res.canAccessPatientService, true);
  });
});
