import { DEFAULT_TRIAL_DAYS } from './safetyConfig.ts';
import type {
  PatientSubscription,
  PaymentRecord,
  PlatformConfig,
  UserProfile,
} from './types.ts';

export type PatientAccessStatus =
  | 'active_subscription'
  | 'doctor_free_tier'
  | 'active_trial'
  | 'pending_approval'
  | 'subscription_required';

export interface PatientEntitlement {
  status: PatientAccessStatus;
  canAccessPatientService: boolean;
  requiresSubscription: boolean;
  trialDaysTotal: number;
  trialDaysRemaining: number;
  trialStartedAtMs: number;
  trialEndsAtMs: number;
  isDoctorFreeTier: boolean;
  hasPendingPayment: boolean;
  subscriptionExpiresAtMs: number | null;
}

export function extractTimestampMs(val: unknown, fallbackMs: number): number {
  if (!val) return fallbackMs;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? fallbackMs : parsed;
  }
  if (typeof val === 'object' && val !== null) {
    if ('toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
      return (val as { toMillis: () => number }).toMillis();
    }
    if ('seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
      return (val as { seconds: number }).seconds * 1000;
    }
  }
  return fallbackMs;
}

export function evaluatePatientEntitlement(params: {
  profile: UserProfile;
  platformConfig?: PlatformConfig;
  subscription: PatientSubscription | null;
  payments: PaymentRecord[];
  doctorActivePatientsCount: number;
  isAdmin?: boolean;
  nowMs?: number;
}): PatientEntitlement {
  const now = params.nowMs ?? Date.now();
  const trialDaysTotal =
    typeof params.platformConfig?.trialDays === 'number'
      ? Math.min(90, Math.max(0, Math.round(params.platformConfig.trialDays)))
      : DEFAULT_TRIAL_DAYS;

  const trialStartedAtMs = extractTimestampMs(params.profile.createdAt, now);
  const trialEndsAtMs = trialStartedAtMs + trialDaysTotal * 86400000;
  const trialDaysRemaining =
    trialEndsAtMs > now ? Math.ceil((trialEndsAtMs - now) / 86400000) : 0;

  const isDoctorFreeTier =
    params.profile.isDoctor &&
    params.profile.doctorStatus === 'verified' &&
    params.doctorActivePatientsCount > 10;

  const subExpMs = params.subscription?.expiresAt
    ? Date.parse(params.subscription.expiresAt)
    : NaN;
  const hasActiveSubscription =
    params.subscription?.status === 'active' &&
    !Number.isNaN(subExpMs) &&
    subExpMs > now;

  const hasPendingPayment = params.payments.some((p) => p.status === 'pending');
  const isWithinTrial = trialDaysTotal > 0 && now < trialEndsAtMs;

  let status: PatientAccessStatus;
  if (hasActiveSubscription) {
    status = 'active_subscription';
  } else if (isDoctorFreeTier) {
    status = 'doctor_free_tier';
  } else if (isWithinTrial) {
    status = 'active_trial';
  } else if (hasPendingPayment) {
    status = 'pending_approval';
  } else {
    status = 'subscription_required';
  }

  const canAccessPatientService =
    hasActiveSubscription || isDoctorFreeTier || isWithinTrial || Boolean(params.isAdmin);

  return {
    status,
    canAccessPatientService,
    requiresSubscription: !canAccessPatientService,
    trialDaysTotal,
    trialDaysRemaining,
    trialStartedAtMs,
    trialEndsAtMs,
    isDoctorFreeTier,
    hasPendingPayment,
    subscriptionExpiresAtMs: Number.isNaN(subExpMs) ? null : subExpMs,
  };
}
