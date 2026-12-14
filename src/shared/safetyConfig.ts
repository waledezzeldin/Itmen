import type { CountryCode, PlatformConfig } from './types.ts';

export const DEFAULT_TRIAL_DAYS = 14;
export const DEFAULT_DOCTOR_COMMISSION_PCT = 20;

export const BUNDLED_SAFETY_CONFIG: Record<CountryCode, PlatformConfig> = {
  EG: {
    country: 'EG',
    emergencyAmbulance: '123',
    emergencyPolice: '122',
    mentalHealthHotline: '16328',
    consentVersion: 2,
    trialDays: DEFAULT_TRIAL_DAYS,
    doctorCommissionPct: DEFAULT_DOCTOR_COMMISSION_PCT,
  },
  AE: {
    country: 'AE',
    emergencyAmbulance: '998',
    emergencyPolice: '999',
    mentalHealthHotline: '8004673',
    consentVersion: 2,
    trialDays: DEFAULT_TRIAL_DAYS,
    doctorCommissionPct: DEFAULT_DOCTOR_COMMISSION_PCT,
  },
  SA: {
    country: 'SA',
    emergencyAmbulance: '997',
    emergencyPolice: '911',
    mentalHealthHotline: '920033360',
    consentVersion: 2,
    trialDays: DEFAULT_TRIAL_DAYS,
    doctorCommissionPct: DEFAULT_DOCTOR_COMMISSION_PCT,
  },
};

export const COUNTRY_META: Record<CountryCode, { nameAr: string; nameEn: string; dialCode: string }> = {
  EG: { nameAr: 'مصر', nameEn: 'Egypt', dialCode: '+20' },
  AE: { nameAr: 'الإمارات', nameEn: 'UAE', dialCode: '+971' },
  SA: { nameAr: 'السعودية', nameEn: 'Saudi Arabia', dialCode: '+966' },
};

export const CONSENT_VERSION = 2;
// Max user chat messages per day. Kept at 20 so worst-case AI cost (~$3.70/month on
// gemini-4-hydrogen) stays under the 200–250 EGP subscription. Enforced in the client only.
export const DAILY_CHAT_CAP = 20;
