import type { CountryCode } from './types.ts';

export const SUPER_ADMIN_EMAIL = 'waled.ezzeldin@gmail.com';

export function normalizeEmail(raw: string | null | undefined): string {
  return String(raw ?? '').trim().toLowerCase().slice(0, 120);
}

export function isValidEmail(email: string): boolean {
  const clean = normalizeEmail(email);
  return clean.length >= 5 && clean.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function isSyntheticPhoneEmail(email: string | null | undefined): boolean {
  const clean = normalizeEmail(email);
  return /^p\d+@phone\.itmen\.app$/.test(clean);
}

/**
 * Normalizes a country dial code + phone input into canonical E.164 format (+[country][number]).
 * Handles leading zeros after dial code (e.g. +20 + 01012345678 -> +201012345678).
 */
export function normalizePhoneE164Input(dialCode: string, rawInput: string): string {
  const trimmed = String(rawInput ?? '').trim();
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return '';

  // If user pasted a full international number starting with + or 00
  if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
    const noPrefix = trimmed.startsWith('00') ? digits.slice(2) : digits;
    return normalizeCanonicalE164(`+${noPrefix}`);
  }

  if (dialCode === '+') {
    return normalizeCanonicalE164(`+${digits}`);
  }

  const dialDigits = dialCode.replace(/[^\d]/g, '');
  if (digits.startsWith(dialDigits) && digits.length >= dialDigits.length + 8) {
    const localAfterDial = digits.slice(dialDigits.length).replace(/^0+/, '');
    return normalizeCanonicalE164(`+${dialDigits}${localAfterDial}`);
  }

  const strippedLocal = digits.replace(/^0+/, '');
  return normalizeCanonicalE164(`+${dialDigits}${strippedLocal}`);
}

/**
 * Normalizes an already international or semi-formatted phone string to canonical E.164.
 */
export function normalizeCanonicalE164(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  if (!digits) return '';
  // Normalize common country-code + leading-zero mistakes (EG +20 01..., AE +971 05..., SA +966 05...)
  for (const cc of ['20', '971', '966']) {
    if (digits.startsWith(`${cc}0`) && digits.length >= cc.length + 9) {
      return `+${cc}${digits.slice(cc.length + 1)}`;
    }
  }
  return `+${digits}`;
}

export function isValidE164Phone(e164: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(String(e164 ?? '').trim());
}

export function phoneToIdentityKey(e164: string): string {
  const digits = normalizeCanonicalE164(e164).replace(/[^\d]/g, '');
  return `ph_${digits}`;
}

export function isValidCountryCode(country: unknown): country is CountryCode {
  return country === 'EG' || country === 'AE' || country === 'SA';
}
