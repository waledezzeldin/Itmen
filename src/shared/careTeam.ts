import type {
  CareLink,
  CurrencyCode,
  DoctorCommission,
  DoctorNoteCategory,
  DoctorRole,
  DoctorSettlement,
  DoctorSettlementMethod,
  Locale,
  PaymentRecord,
  SubjectRecord,
} from './types.ts';

export const DEFAULT_DOCTOR_COMMISSION_PCT = 20;
export const EXTRA_DOCTOR_SURCHARGE_RATE = 0.5;

export const DOCTOR_ROLES: DoctorRole[] = [
  'psychiatrist',
  'psychologist',
  'cbt_therapist',
  'therapist',
];

export const DOCTOR_ROLE_LABELS: Record<
  DoctorRole,
  { ar: string; en: string; descAr: string; descEn: string; canPrescribe: boolean }
> = {
  psychiatrist: {
    ar: 'طبيب نفسي',
    en: 'Psychiatrist',
    descAr: 'الطبيب الوحيد المخوّل بإضافة وتعديل وإيقاف الأدوية',
    descEn: 'The only role allowed to prescribe, update, or stop medications',
    canPrescribe: true,
  },
  psychologist: {
    ar: 'معالج نفسي',
    en: 'Psychologist',
    descAr: 'متابعة الحالة وملاحظات فريق الرعاية (عرض الأدوية فقط)',
    descEn: 'Follow-up and care-team notes (medications read-only)',
    canPrescribe: false,
  },
  cbt_therapist: {
    ar: 'معالج سلوكي معرفي (CBT)',
    en: 'CBT Therapist',
    descAr: 'متابعة الجلسات السلوكية وملاحظات الفريق (عرض الأدوية فقط)',
    descEn: 'CBT follow-up and care-team notes (medications read-only)',
    canPrescribe: false,
  },
  therapist: {
    ar: 'معالج',
    en: 'Therapist',
    descAr: 'دعم ومتابعة وتواصل مع فريق الأطباء (عرض الأدوية فقط)',
    descEn: 'Support, follow-up, and care-team notes (medications read-only)',
    canPrescribe: false,
  },
};

export const DOCTOR_NOTE_CATEGORIES: Array<{
  id: DoctorNoteCategory;
  ar: string;
  en: string;
}> = [
  { id: 'general', ar: 'ملاحظة عامة', en: 'General' },
  { id: 'medication', ar: 'الأدوية', en: 'Medication' },
  { id: 'therapy', ar: 'العلاج النفسي', en: 'Therapy' },
  { id: 'risk', ar: 'ملاحظة خطورة', en: 'Risk' },
  { id: 'followup', ar: 'متابعة قادمة', en: 'Follow-up' },
];

export const SETTLEMENT_METHOD_LABELS: Record<
  DoctorSettlementMethod,
  { ar: string; en: string }
> = {
  bank_transfer: { ar: 'تحويل بنكي', en: 'Bank Transfer' },
  instapay: { ar: 'InstaPay', en: 'InstaPay' },
  cash: { ar: 'نقدي', en: 'Cash' },
  other: { ar: 'أخرى', en: 'Other' },
};

export function isValidDoctorRole(val: unknown): val is DoctorRole {
  return typeof val === 'string' && DOCTOR_ROLES.includes(val as DoctorRole);
}

export function isPrescribingRole(role: DoctorRole): boolean {
  return role === 'psychiatrist';
}

export function resolveDoctorRole(link?: Pick<CareLink, 'doctorRole' | 'canPrescribe' | 'relation'> | null): DoctorRole {
  if (!link) return 'therapist';
  if (isValidDoctorRole(link.doctorRole)) return link.doctorRole;
  if (isValidDoctorRole(link.relation)) return link.relation;
  // Legacy single-doctor links created before role assignment default to psychiatrist.
  if (link.canPrescribe === false) return 'therapist';
  return 'psychiatrist';
}

export function getDoctorRoleLabel(role: DoctorRole | undefined, locale: Locale): string {
  const safe: DoctorRole = isValidDoctorRole(role) ? role : 'therapist';
  return locale === 'ar' ? DOCTOR_ROLE_LABELS[safe].ar : DOCTOR_ROLE_LABELS[safe].en;
}

/**
 * Determines whether a given active doctor link is authorized to prescribe/modify
 * medications for the patient. Strictly matches the rule enforced in firestore.rules.
 */
export function canLinkPrescribe(
  link?: Pick<CareLink, 'memberUid' | 'status' | 'doctorRole' | 'canPrescribe'> | null,
  subject?: Pick<SubjectRecord, 'prescribingDoctorUid'> | null
): boolean {
  if (!link || link.status !== 'active') return false;
  if (subject?.prescribingDoctorUid && subject.prescribingDoctorUid !== link.memberUid) {
    return false;
  }
  if (typeof link.canPrescribe === 'boolean') {
    return link.canPrescribe;
  }
  if (isValidDoctorRole(link.doctorRole)) {
    return isPrescribingRole(link.doctorRole);
  }
  // Legacy link without explicit role fields: allowed only if no other prescribingDoctorUid is set.
  return true;
}

export interface MultiDoctorPricing {
  baseAmount: number;
  doctorCount: number;
  extraDoctors: number;
  surchargePct: number;
  surchargeAmount: number;
  totalAmount: number;
}

/**
 * Computes subscription price with +50% surcharge for each active doctor beyond the first.
 * 0 or 1 active doctor => baseAmount (0% surcharge).
 * 2 active doctors => baseAmount * 1.5 (+50%).
 * 3 active doctors => baseAmount * 2.0 (+100%).
 */
export function calculateMultiDoctorPricing(
  baseAmount: number,
  activeDoctorCount: number
): MultiDoctorPricing {
  const safeBase = Math.max(0, Number(baseAmount) || 0);
  const safeDoctorCount = Math.max(1, Math.min(10, Math.floor(Number(activeDoctorCount) || 1)));
  const extraDoctors = Math.max(0, safeDoctorCount - 1);
  const surchargePct = extraDoctors * 50;
  const surchargeAmount = Math.round(safeBase * extraDoctors * EXTRA_DOCTOR_SURCHARGE_RATE);
  return {
    baseAmount: safeBase,
    doctorCount: safeDoctorCount,
    extraDoctors,
    surchargePct,
    surchargeAmount,
    totalAmount: safeBase + surchargeAmount,
  };
}

export function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function clampCommissionPct(pct: number | undefined | null): number {
  const num = Number(pct);
  if (!Number.isFinite(num)) return DEFAULT_DOCTOR_COMMISSION_PCT;
  return Math.min(90, Math.max(0, roundMoney(num)));
}

export interface ComputedDoctorCommission {
  doctorUid: string;
  doctorName: string;
  doctorRole: DoctorRole;
  patientUid: string;
  patientName: string;
  paymentId: string;
  planName: string;
  durationMonths: number;
  baseAmount: number;
  surchargeAmount: number;
  paymentAmount: number;
  allocatedAmount: number;
  commissionRatePct: number;
  commissionAmount: number;
  currency: CurrencyCode;
  status: 'held';
}

/**
 * Computes deterministic, exact commission rows for every active linked doctor
 * when a patient's subscription payment is marked paid.
 *
 * Payment total is split evenly across the active doctors (any rounding remainder cent
 * goes to the psychiatrist first, else the first link in list order).
 */
export function calculateDoctorCommissions(params: {
  payment: Pick<
    PaymentRecord,
    | 'id'
    | 'patientUid'
    | 'patientName'
    | 'planName'
    | 'durationMonths'
    | 'baseAmount'
    | 'surchargeAmount'
    | 'amount'
    | 'currency'
  >;
  activeDoctorLinks: CareLink[];
  commissionRatePct?: number;
}): ComputedDoctorCommission[] {
  const { payment, activeDoctorLinks } = params;
  const activeOnly = activeDoctorLinks.filter(
    (l) => l.type === 'doctor' && l.status === 'active'
  );
  const paymentAmount = roundMoney(payment.amount);
  if (activeOnly.length === 0 || paymentAmount <= 0) return [];

  const rate = clampCommissionPct(params.commissionRatePct);
  if (rate <= 0) return [];

  // Put psychiatrist first so any single rounding cent goes consistently to them.
  const ordered = [...activeOnly].sort((a, b) => {
    const aPres = resolveDoctorRole(a) === 'psychiatrist' ? 0 : 1;
    const bPres = resolveDoctorRole(b) === 'psychiatrist' ? 0 : 1;
    return aPres - bPres || a.memberUid.localeCompare(b.memberUid);
  });

  const count = ordered.length;
  const totalCents = Math.round(paymentAmount * 100);
  const baseAllocCents = Math.floor(totalCents / count);
  const allocRemainder = totalCents - baseAllocCents * count;

  const totalCommCents = Math.round(paymentAmount * (rate / 100) * 100);
  const baseCommCents = Math.floor(totalCommCents / count);
  const commRemainder = totalCommCents - baseCommCents * count;

  const baseAmount =
    typeof payment.baseAmount === 'number' && payment.baseAmount >= 0
      ? roundMoney(payment.baseAmount)
      : paymentAmount;
  const surchargeAmount =
    typeof payment.surchargeAmount === 'number' && payment.surchargeAmount >= 0
      ? roundMoney(payment.surchargeAmount)
      : Math.max(0, roundMoney(paymentAmount - baseAmount));

  return ordered.map((link, idx) => {
    const allocatedAmount = (baseAllocCents + (idx === 0 ? allocRemainder : 0)) / 100;
    const commissionAmount = (baseCommCents + (idx === 0 ? commRemainder : 0)) / 100;
    return {
      doctorUid: link.memberUid,
      doctorName: link.memberName.trim().slice(0, 80) || 'Doctor',
      doctorRole: resolveDoctorRole(link),
      patientUid: payment.patientUid,
      patientName: payment.patientName.trim().slice(0, 80) || 'Patient',
      paymentId: payment.id,
      planName: payment.planName.trim().slice(0, 100) || 'Plan',
      durationMonths: Math.max(1, Math.round(payment.durationMonths || 1)),
      baseAmount,
      surchargeAmount,
      paymentAmount,
      allocatedAmount: roundMoney(allocatedAmount),
      commissionRatePct: rate,
      commissionAmount: roundMoney(commissionAmount),
      currency: payment.currency,
      status: 'held',
    };
  });
}

export interface DoctorCurrencyBalance {
  currency: CurrencyCode;
  heldAmount: number;
  heldCount: number;
  settledAmount: number;
  settledCount: number;
  totalEarned: number;
  totalCount: number;
  lastSettledAt?: string;
}

export function summarizeDoctorBalances(
  commissions: DoctorCommission[],
  settlements: DoctorSettlement[] = []
): DoctorCurrencyBalance[] {
  const byCurrency = new Map<CurrencyCode, DoctorCurrencyBalance>();

  const ensure = (currency: CurrencyCode): DoctorCurrencyBalance => {
    let row = byCurrency.get(currency);
    if (!row) {
      row = {
        currency,
        heldAmount: 0,
        heldCount: 0,
        settledAmount: 0,
        settledCount: 0,
        totalEarned: 0,
        totalCount: 0,
      };
      byCurrency.set(currency, row);
    }
    return row;
  };

  for (const c of commissions) {
    if (c.status === 'reversed') continue;
    const row = ensure(c.currency);
    const amt = roundMoney(c.commissionAmount);
    row.totalEarned = roundMoney(row.totalEarned + amt);
    row.totalCount += 1;
    if (c.status === 'held') {
      row.heldAmount = roundMoney(row.heldAmount + amt);
      row.heldCount += 1;
    } else if (c.status === 'settled') {
      row.settledAmount = roundMoney(row.settledAmount + amt);
      row.settledCount += 1;
    }
  }

  for (const s of settlements) {
    const row = ensure(s.currency);
    if (s.settledAt && (!row.lastSettledAt || s.settledAt > row.lastSettledAt)) {
      row.lastSettledAt = s.settledAt;
    }
  }

  return Array.from(byCurrency.values()).sort((a, b) => a.currency.localeCompare(b.currency));
}
