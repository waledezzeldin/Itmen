import { CountryCode, PlatformConfig } from './types';

export const BUNDLED_SAFETY_CONFIG: Record<CountryCode, PlatformConfig> = {
  EG: {
    country: 'EG',
    emergencyAmbulance: '123',
    emergencyPolice: '122',
    mentalHealthHotline: '16328',
    consentVersion: 2,
  },
  AE: {
    country: 'AE',
    emergencyAmbulance: '998',
    emergencyPolice: '999',
    mentalHealthHotline: '8004673',
    consentVersion: 2,
  },
  SA: {
    country: 'SA',
    emergencyAmbulance: '997',
    emergencyPolice: '911',
    mentalHealthHotline: '920033360',
    consentVersion: 2,
  },
};

export const COUNTRY_META: Record<CountryCode, { nameAr: string; nameEn: string; dialCode: string }> = {
  EG: { nameAr: 'مصر', nameEn: 'Egypt', dialCode: '+20' },
  AE: { nameAr: 'الإمارات', nameEn: 'UAE', dialCode: '+971' },
  SA: { nameAr: 'السعودية', nameEn: 'Saudi Arabia', dialCode: '+966' },
};

export const CONSENT_VERSION = 2;
export const DAILY_CHAT_CAP = 40;
