import type {
  DoseUnit,
  Locale,
  Medication,
  MedicationLogEntry,
  MedicationMissedReason,
  DailyMedicationLog,
  TaperStep,
} from './types.ts';

export function localDateId(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateId(dateId: string, days: number): string {
  const [y, m, d] = dateId.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function daysBetweenDateIds(startDateId: string, endDateId: string): number {
  const [y1, m1, d1] = startDateId.split('-').map(Number);
  const [y2, m2, d2] = endDateId.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86400000);
}

export function isValidDateId(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function roundDose(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatDose(amount: number, unit: DoseUnit, locale: Locale): string {
  const unitLabels: Record<DoseUnit, { ar: string; en: string }> = {
    mg: { ar: 'مجم', en: 'mg' },
    ml: { ar: 'مل', en: 'ml' },
    mcg: { ar: 'ميكروجرام', en: 'mcg' },
    g: { ar: 'جم', en: 'g' },
    tab: { ar: 'قرص', en: 'tab' },
    drop: { ar: 'نقطة', en: 'drop' },
  };
  return `${roundDose(amount)} ${unitLabels[unit][locale]}`;
}

export function formatDoseRatioLabel(
  stepDose: number,
  baseDose: number,
  locale: Locale
): string {
  if (baseDose <= 0) return '';
  const pct = Math.round((stepDose / baseDose) * 100);
  if (Math.abs(pct - 50) <= 2) return locale === 'ar' ? 'نصف الجرعة (50%)' : '½ dose (50%)';
  if (Math.abs(pct - 25) <= 2) return locale === 'ar' ? 'ربع الجرعة (25%)' : '¼ dose (25%)';
  if (Math.abs(pct - 75) <= 2) return locale === 'ar' ? '¾ الجرعة (75%)' : '¾ dose (75%)';
  return `${pct}%`;
}

export const MEDICATION_FORM_LABELS = {
  tablet: { ar: 'أقراص', en: 'Tablet' },
  capsule: { ar: 'كبسولات', en: 'Capsule' },
  liquid: { ar: 'شراب / سائل', en: 'Liquid' },
  drops: { ar: 'نقط', en: 'Drops' },
  injection: { ar: 'حقنة', en: 'Injection' },
  other: { ar: 'أخرى', en: 'Other' },
} as const;

export const FREQUENCY_LABELS = {
  once_daily: { ar: 'مرة يوميًا', en: 'Once daily' },
  twice_daily: { ar: 'مرتين يوميًا', en: 'Twice daily' },
  three_times_daily: { ar: '3 مرات يوميًا', en: '3 times daily' },
  as_needed: { ar: 'عند اللزوم', en: 'As needed (PRN)' },
  weekly: { ar: 'أسبوعيًا', en: 'Weekly' },
} as const;

export const TIME_OF_DAY_LABELS = {
  morning: { ar: 'الصباح', en: 'Morning' },
  afternoon: { ar: 'الظهر', en: 'Afternoon' },
  evening: { ar: 'المساء', en: 'Evening' },
  bedtime: { ar: 'قبل النوم', en: 'Bedtime' },
} as const;

export const MISSED_REASON_LABELS: Record<
  MedicationMissedReason,
  { ar: string; en: string }
> = {
  forgot: { ar: 'نسيت', en: 'Forgot' },
  side_effects: { ar: 'أعراض جانبية', en: 'Side effects' },
  ran_out: { ar: 'الدوا خلص', en: 'Ran out' },
  felt_better: { ar: 'حسيت بتحسن', en: 'Felt better' },
  cost: { ar: 'التكلفة', en: 'Cost' },
  other: { ar: 'سبب آخر', en: 'Other' },
};

export interface EffectiveMedicationState {
  state: 'not_started' | 'active' | 'tapering' | 'taper_completed' | 'stopped';
  shouldTakeOnDate: boolean;
  effectiveDoseAmount: number;
  effectiveDoseUnit: DoseUnit;
  doseRatioPercent: number;
  activeStep?: TaperStep;
  nextStep?: TaperStep;
  daysRemainingInStep?: number;
  daysUntilStop?: number;
  effectiveStopDate?: string;
}

/**
 * Single source of truth for resolving a medication's exact prescribed dose on any YYYY-MM-DD date.
 * Automatically transitions through taper steps and marks the medication stopped once stopDate is reached.
 */
export function resolveEffectiveMedicationForDate(
  med: Medication,
  dateId: string
): EffectiveMedicationState {
  const orderedSteps = [...(med.taperSteps || [])].sort(
    (a, b) => a.startDate.localeCompare(b.startDate)
  );
  const lastStep = orderedSteps[orderedSteps.length - 1];
  const inferredStopDate =
    med.stopDate || (lastStep ? addDaysToDateId(lastStep.endDate, 1) : undefined);

  if (med.status === 'stopped') {
    return {
      state: 'stopped',
      shouldTakeOnDate: false,
      effectiveDoseAmount: 0,
      effectiveDoseUnit: med.doseUnit,
      doseRatioPercent: 0,
      effectiveStopDate: inferredStopDate,
    };
  }

  if (dateId < med.startDate) {
    return {
      state: 'not_started',
      shouldTakeOnDate: false,
      effectiveDoseAmount: med.doseAmount,
      effectiveDoseUnit: med.doseUnit,
      doseRatioPercent: 100,
      effectiveStopDate: inferredStopDate,
    };
  }

  if (med.status === 'tapering') {
    if (inferredStopDate && dateId >= inferredStopDate) {
      return {
        state: 'taper_completed',
        shouldTakeOnDate: false,
        effectiveDoseAmount: 0,
        effectiveDoseUnit: med.doseUnit,
        doseRatioPercent: 0,
        effectiveStopDate: inferredStopDate,
      };
    }

    const activeStep = orderedSteps.find(
      (s) => dateId >= s.startDate && dateId <= s.endDate
    );
    if (activeStep) {
      const nextStep = orderedSteps.find((s) => s.startDate > activeStep.endDate);
      const pct =
        med.doseAmount > 0
          ? Math.round((activeStep.doseAmount / med.doseAmount) * 100)
          : 0;
      return {
        state: 'tapering',
        shouldTakeOnDate: med.frequency !== 'as_needed',
        effectiveDoseAmount: activeStep.doseAmount,
        effectiveDoseUnit: activeStep.doseUnit,
        doseRatioPercent: pct,
        activeStep,
        nextStep,
        daysRemainingInStep: Math.max(0, daysBetweenDateIds(dateId, activeStep.endDate) + 1),
        daysUntilStop: inferredStopDate
          ? Math.max(0, daysBetweenDateIds(dateId, inferredStopDate))
          : undefined,
        effectiveStopDate: inferredStopDate,
      };
    }

    // Before first taper step starts, patient stays on current base dose until taper begins
    const firstStep = orderedSteps[0];
    if (firstStep && dateId < firstStep.startDate) {
      return {
        state: 'active',
        shouldTakeOnDate: med.frequency !== 'as_needed',
        effectiveDoseAmount: med.doseAmount,
        effectiveDoseUnit: med.doseUnit,
        doseRatioPercent: 100,
        nextStep: firstStep,
        daysUntilStop: inferredStopDate
          ? Math.max(0, daysBetweenDateIds(dateId, inferredStopDate))
          : undefined,
        effectiveStopDate: inferredStopDate,
      };
    }

    // Gap between steps or after steps before stopDate: keep last preceding step conservatively
    const prevStep = [...orderedSteps]
      .reverse()
      .find((s) => s.endDate < dateId);
    if (prevStep) {
      const nextStep = orderedSteps.find((s) => s.startDate > dateId);
      return {
        state: 'tapering',
        shouldTakeOnDate: med.frequency !== 'as_needed',
        effectiveDoseAmount: prevStep.doseAmount,
        effectiveDoseUnit: prevStep.doseUnit,
        doseRatioPercent:
          med.doseAmount > 0
            ? Math.round((prevStep.doseAmount / med.doseAmount) * 100)
            : 0,
        activeStep: prevStep,
        nextStep,
        daysUntilStop: inferredStopDate
          ? Math.max(0, daysBetweenDateIds(dateId, inferredStopDate))
          : undefined,
        effectiveStopDate: inferredStopDate,
      };
    }
  }

  return {
    state: 'active',
    shouldTakeOnDate: med.frequency !== 'as_needed',
    effectiveDoseAmount: med.doseAmount,
    effectiveDoseUnit: med.doseUnit,
    doseRatioPercent: 100,
  };
}

export function buildTaperPreset(
  preset: 'half_7d' | 'half_7d_quarter_7d' | 'gentle_3_step',
  baseDose: number,
  doseUnit: DoseUnit,
  startDate: string,
  locale: Locale
): { steps: TaperStep[]; stopDate: string } {
  const safeBase = Math.max(0.25, baseDose);
  const addStep = (
    stepOrder: number,
    ratio: number,
    stepStart: string,
    days: number
  ): TaperStep => {
    const doseAmount = roundDose(safeBase * ratio);
    const endDate = addDaysToDateId(stepStart, days - 1);
    const label = formatDoseRatioLabel(doseAmount, safeBase, locale);
    return {
      stepOrder,
      doseAmount,
      doseUnit,
      doseRatioLabel: label,
      startDate: stepStart,
      endDate,
      note:
        locale === 'ar'
          ? `${label} لمدة ${days} أيام ثم المرحلة التالية`
          : `${label} for ${days} days`,
    };
  };

  if (preset === 'half_7d') {
    const s1 = addStep(1, 0.5, startDate, 7);
    s1.note =
      locale === 'ar'
        ? 'نصف الجرعة لمدة أسبوع ثم إيقاف كامل'
        : 'Half dose for 7 days, then stop';
    return { steps: [s1], stopDate: addDaysToDateId(s1.endDate, 1) };
  }

  if (preset === 'half_7d_quarter_7d') {
    const s1 = addStep(1, 0.5, startDate, 7);
    const s2 = addStep(2, 0.25, addDaysToDateId(s1.endDate, 1), 7);
    s2.note =
      locale === 'ar'
        ? 'ربع الجرعة لمدة أسبوع ثم إيقاف كامل'
        : 'Quarter dose for 7 days, then stop';
    return { steps: [s1, s2], stopDate: addDaysToDateId(s2.endDate, 1) };
  }

  const s1 = addStep(1, 0.75, startDate, 7);
  const s2 = addStep(2, 0.5, addDaysToDateId(s1.endDate, 1), 7);
  const s3 = addStep(3, 0.25, addDaysToDateId(s2.endDate, 1), 7);
  s3.note =
    locale === 'ar'
      ? 'ربع الجرعة لمدة أسبوع ثم إيقاف كامل'
      : 'Quarter dose for 7 days, then stop';
  return { steps: [s1, s2, s3], stopDate: addDaysToDateId(s3.endDate, 1) };
}

export function validateTaperSchedule(
  steps: TaperStep[],
  baseDose: number,
  locale: Locale
): { valid: boolean; errors: string[]; warnings: string[]; computedStopDate: string } {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (steps.length === 0) {
    return {
      valid: false,
      errors: [
        locale === 'ar'
          ? 'أضف مرحلة واحدة على الأقل للتخفيف التدريجي.'
          : 'Add at least one taper step.',
      ],
      warnings: [],
      computedStopDate: '',
    };
  }
  if (steps.length > 12) {
    errors.push(
      locale === 'ar'
        ? 'الحد الأقصى 12 مرحلة للتخفيف التدريجي.'
        : 'Maximum 12 taper steps allowed.'
    );
  }

  const sorted = [...steps].sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    if (!Number.isFinite(s.doseAmount) || s.doseAmount <= 0) {
      errors.push(
        locale === 'ar'
          ? `المرحلة ${i + 1}: يجب إدخال جرعة أكبر من صفر.`
          : `Step ${i + 1}: Dose must be greater than 0.`
      );
    }
    if (!isValidDateId(s.startDate) || !isValidDateId(s.endDate)) {
      errors.push(
        locale === 'ar'
          ? `المرحلة ${i + 1}: أدخل تاريخ بداية ونهاية صحيحين.`
          : `Step ${i + 1}: Enter valid start and end dates.`
      );
      continue;
    }
    if (s.endDate < s.startDate) {
      errors.push(
        locale === 'ar'
          ? `المرحلة ${i + 1}: تاريخ النهاية يجب أن يكون بعد أو نفس تاريخ البداية.`
          : `Step ${i + 1}: End date cannot be before start date.`
      );
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      if (isValidDateId(prev.endDate) && s.startDate <= prev.endDate) {
        errors.push(
          locale === 'ar'
            ? `تعارض في التواريخ بين المرحلة ${i} والمرحلة ${i + 1}.`
            : `Date overlap between step ${i} and step ${i + 1}.`
        );
      }
      if (s.doseAmount > prev.doseAmount) {
        warnings.push(
          locale === 'ar'
            ? `تنبيه: الجرعة في المرحلة ${i + 1} أعلى من المرحلة السابقة.`
            : `Note: Step ${i + 1} dose is higher than the previous step.`
        );
      }
    } else if (baseDose > 0 && s.doseAmount >= baseDose) {
      warnings.push(
        locale === 'ar'
          ? 'تنبيه: جرعة أول مرحلة ليست أقل من الجرعة الحالية.'
          : 'Note: Step 1 dose is not lower than the current base dose.'
      );
    }
  }

  const lastEnd = sorted[sorted.length - 1]?.endDate;
  const computedStopDate = isValidDateId(lastEnd) ? addDaysToDateId(lastEnd, 1) : '';
  return { valid: errors.length === 0, errors, warnings, computedStopDate };
}

export interface MedAdherenceSummary {
  totalLogged: number;
  takenCount: number;
  missedCount: number;
  skippedCount: number;
  adherencePct: number | null;
  lastMissedDate?: string;
  lastMissedReason?: MedicationMissedReason;
  lastMissedNote?: string;
  consecutiveMissedDays: number;
}

export function computeMedicationAdherence(
  medId: string,
  logs: DailyMedicationLog[]
): MedAdherenceSummary {
  const ordered = [...logs].sort((a, b) => b.date.localeCompare(a.date));
  let takenCount = 0;
  let missedCount = 0;
  let skippedCount = 0;
  let lastMissedDate: string | undefined;
  let lastMissedReason: MedicationMissedReason | undefined;
  let lastMissedNote: string | undefined;
  let consecutiveMissedDays = 0;
  let streakOpen = true;

  for (const log of ordered) {
    const entry = log.entries.find((e) => e.medId === medId);
    if (!entry) continue;
    if (entry.status === 'taken') {
      takenCount += 1;
      streakOpen = false;
    } else if (entry.status === 'missed') {
      missedCount += 1;
      if (!lastMissedDate) {
        lastMissedDate = log.date;
        lastMissedReason = entry.missedReason;
        lastMissedNote = entry.note;
      }
      if (streakOpen) consecutiveMissedDays += 1;
    } else {
      skippedCount += 1;
      streakOpen = false;
    }
  }

  const denom = takenCount + missedCount;
  return {
    totalLogged: takenCount + missedCount + skippedCount,
    takenCount,
    missedCount,
    skippedCount,
    adherencePct: denom > 0 ? Math.round((takenCount / denom) * 100) : null,
    lastMissedDate,
    lastMissedReason,
    lastMissedNote,
    consecutiveMissedDays,
  };
}

export function summarizeAllMedicationsAdherence(
  logs: DailyMedicationLog[]
): {
  overallPct: number | null;
  takenTotal: number;
  missedTotal: number;
  mostMissedMed?: { medId: string; medName: string; count: number };
} {
  let takenTotal = 0;
  let missedTotal = 0;
  const missedByMed = new Map<string, { medId: string; medName: string; count: number }>();

  for (const log of logs) {
    for (const e of log.entries) {
      if (e.status === 'taken') {
        takenTotal += 1;
      } else if (e.status === 'missed') {
        missedTotal += 1;
        const prev = missedByMed.get(e.medId);
        if (prev) {
          prev.count += 1;
        } else {
          missedByMed.set(e.medId, { medId: e.medId, medName: e.medName, count: 1 });
        }
      }
    }
  }

  let mostMissedMed: { medId: string; medName: string; count: number } | undefined;
  for (const item of missedByMed.values()) {
    if (!mostMissedMed || item.count > mostMissedMed.count) {
      mostMissedMed = item;
    }
  }

  const denom = takenTotal + missedTotal;
  return {
    overallPct: denom > 0 ? Math.round((takenTotal / denom) * 100) : null,
    takenTotal,
    missedTotal,
    mostMissedMed,
  };
}

export function buildLogEntry(params: {
  med: Medication;
  dateId: string;
  status: 'taken' | 'missed' | 'skipped';
  missedReason?: MedicationMissedReason;
  note?: string;
}): MedicationLogEntry {
  const eff = resolveEffectiveMedicationForDate(params.med, params.dateId);
  return {
    medId: params.med.id,
    medName: params.med.name.slice(0, 100),
    prescribedDoseAmount:
      eff.effectiveDoseAmount > 0 ? eff.effectiveDoseAmount : params.med.doseAmount,
    prescribedDoseUnit: eff.effectiveDoseUnit || params.med.doseUnit,
    isTapering: eff.state === 'tapering',
    status: params.status,
    ...(params.status === 'missed' && params.missedReason
      ? { missedReason: params.missedReason }
      : {}),
    ...(params.note?.trim() ? { note: params.note.trim().slice(0, 200) } : {}),
    loggedAt: new Date().toISOString(),
  };
}
