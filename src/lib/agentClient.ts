import { getAddressForm } from '../shared/i18n';
import type { AddressForm, Dialect, DiscrepancyItem, Locale, RiskLevel } from '../shared/types';
import { auth } from './firebase';

export async function fetchCheckinReflection(params: {
  dialect: Dialect;
  mood?: number;
  sleepHours?: number;
  medicationTaken?: boolean;
  riskLevel: RiskLevel;
  /** Grammar only. Defaults to the signed-in user's choice. */
  addressForm?: AddressForm;
}): Promise<string> {
  try {
    const res = await fetch('/api/agent/checkin-reflection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, addressForm: params.addressForm ?? getAddressForm() }),
    });
    if (!res.ok) return '';
    const data = await res.json();
    return data.reflection || '';
  } catch {
    return '';
  }
}

export async function generatePreVisitSummary(params: { locale: Locale; subjectUid: string }): Promise<{
  text: string;
  trendSummary: string;
  discrepancies: DiscrepancyItem[];
  suggestedQuestions: string[];
  citations: string[];
  checkinCount: number;
  modelVersion: string;
  promptVersion: string;
}> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Sign in to generate a summary');
  const res = await fetch('/api/agent/pre-visit-summary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ locale: params.locale, subjectUid: params.subjectUid }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to generate pre-visit summary');
  }
  return res.json();
}
