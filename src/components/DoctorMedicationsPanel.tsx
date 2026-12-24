import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Lock,
  Pill,
  Plus,
  RotateCcw,
  Trash2,
  TrendingDown,
  XCircle,
} from 'lucide-react';
import {
  DoseUnit,
  Locale,
  Medication,
  MedicationForm,
  MedicationFrequency,
  DailyMedicationLog,
  TaperStep,
  TimeOfDaySlot,
} from '../shared/types';
import {
  addDaysToDateId,
  buildTaperPreset,
  computeMedicationAdherence,
  daysBetweenDateIds,
  formatDose,
  formatDoseRatioLabel,
  FREQUENCY_LABELS,
  localDateId,
  MEDICATION_FORM_LABELS,
  MISSED_REASON_LABELS,
  resolveEffectiveMedicationForDate,
  roundDose,
  summarizeAllMedicationsAdherence,
  TIME_OF_DAY_LABELS,
  validateTaperSchedule,
} from '../shared/medications';
import {
  cancelMedicationTaper,
  createMedication,
  startMedicationTaper,
  stopMedicationImmediately,
  updateMedicationDetails,
} from '../lib/repository';
import { Button, Card } from './ui';
import { notifyEvent } from '../lib/notifications';

const COMMON_MED_SUGGESTIONS = [
  'Sertraline (Lustral)',
  'Escitalopram (Cipralex)',
  'Fluoxetine (Prozac)',
  'Venlafaxine (Effexor)',
  'Quetiapine (Seroquel)',
  'Lithium Carbonate',
  'Lamotrigine (Lamictal)',
  'Mirtazapine (Remeron)',
];

const DOSE_UNITS: DoseUnit[] = ['mg', 'ml', 'mcg', 'g', 'tab', 'drop'];
const MED_FORMS: MedicationForm[] = ['tablet', 'capsule', 'liquid', 'drops', 'injection', 'other'];
const MED_FREQS: MedicationFrequency[] = [
  'once_daily',
  'twice_daily',
  'three_times_daily',
  'as_needed',
  'weekly',
];
const TIME_SLOTS: TimeOfDaySlot[] = ['morning', 'afternoon', 'evening', 'bedtime'];

export function DoctorMedicationsPanel({
  locale,
  subjectUid,
  doctorUid,
  doctorName,
  medications,
  medicationLogs,
  canPrescribe = true,
  doctorRoleLabel,
  onChanged,
}: {
  locale: Locale;
  subjectUid: string;
  doctorUid: string;
  doctorName: string;
  medications: Medication[];
  medicationLogs: DailyMedicationLog[];
  canPrescribe?: boolean;
  doctorRoleLabel?: string;
  onChanged: () => Promise<void>;
}) {
  const todayId = localDateId();

  // Add / Edit Medication state
  const [showForm, setShowForm] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [medName, setMedName] = useState('');
  const [medForm, setMedForm] = useState<MedicationForm>('tablet');
  const [doseAmount, setDoseAmount] = useState('50');
  const [doseUnit, setDoseUnit] = useState<DoseUnit>('mg');
  const [frequency, setFrequency] = useState<MedicationFrequency>('once_daily');
  const [timesOfDay, setTimesOfDay] = useState<TimeOfDaySlot[]>(['morning']);
  const [instructions, setInstructions] = useState('');
  const [startDate, setStartDate] = useState(todayId);
  const [savingMed, setSavingMed] = useState(false);
  const [formError, setFormError] = useState('');

  // Taper / Remove state
  const [taperTarget, setTaperTarget] = useState<Medication | null>(null);
  const [removeMode, setRemoveMode] = useState<'taper' | 'immediate'>('taper');
  const [taperSteps, setTaperSteps] = useState<TaperStep[]>([]);
  const [immediateStopDate, setImmediateStopDate] = useState(todayId);
  const [stopReason, setStopReason] = useState('');
  const [savingTaper, setSavingTaper] = useState(false);
  const [taperError, setTaperError] = useState('');

  // Stopped history toggle
  const [showStopped, setShowStopped] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 3500);
  };

  const openAddForm = () => {
    setEditingMed(null);
    setMedName('');
    setMedForm('tablet');
    setDoseAmount('50');
    setDoseUnit('mg');
    setFrequency('once_daily');
    setTimesOfDay(['morning']);
    setInstructions('');
    setStartDate(todayId);
    setFormError('');
    setTaperTarget(null);
    setShowForm(true);
  };

  const openEditForm = (med: Medication) => {
    setEditingMed(med);
    setMedName(med.name);
    setMedForm(med.form);
    setDoseAmount(String(med.doseAmount));
    setDoseUnit(med.doseUnit);
    setFrequency(med.frequency);
    setTimesOfDay(med.timesOfDay.length > 0 ? med.timesOfDay : ['morning']);
    setInstructions(med.instructions || '');
    setStartDate(med.startDate);
    setFormError('');
    setTaperTarget(null);
    setShowForm(true);
  };

  const openTaperBuilder = (med: Medication) => {
    const preset = buildTaperPreset('half_7d', med.doseAmount, med.doseUnit, todayId, locale);
    setTaperTarget(med);
    setShowForm(false);
    setRemoveMode('taper');
    setTaperSteps(med.status === 'tapering' && med.taperSteps.length > 0 ? med.taperSteps : preset.steps);
    setImmediateStopDate(todayId);
    setStopReason(med.stopReason || '');
    setTaperError('');
  };

  const applyPreset = (preset: 'half_7d' | 'half_7d_quarter_7d' | 'gentle_3_step') => {
    if (!taperTarget) return;
    const built = buildTaperPreset(
      preset,
      taperTarget.doseAmount,
      taperTarget.doseUnit,
      todayId,
      locale
    );
    setTaperSteps(built.steps);
    setTaperError('');
  };

  const addTaperStepRow = () => {
    if (!taperTarget || taperSteps.length >= 12) return;
    const prev = taperSteps[taperSteps.length - 1];
    const nextStart = prev ? addDaysToDateId(prev.endDate, 1) : todayId;
    const nextEnd = addDaysToDateId(nextStart, 6);
    const nextDose = prev
      ? roundDose(Math.max(0.25, prev.doseAmount * 0.5))
      : roundDose(Math.max(0.25, taperTarget.doseAmount * 0.5));
    setTaperSteps([
      ...taperSteps,
      {
        stepOrder: taperSteps.length + 1,
        doseAmount: nextDose,
        doseUnit: taperTarget.doseUnit,
        doseRatioLabel: formatDoseRatioLabel(nextDose, taperTarget.doseAmount, locale),
        startDate: nextStart,
        endDate: nextEnd,
        note: '',
      },
    ]);
  };

  const handleSaveMedication = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericDose = Number(doseAmount);
    if (!medName.trim()) {
      setFormError(locale === 'ar' ? 'أدخل اسم الدواء.' : 'Enter the medication name.');
      return;
    }
    if (!Number.isFinite(numericDose) || numericDose <= 0) {
      setFormError(locale === 'ar' ? 'أدخل جرعة صحيحة أكبر من صفر.' : 'Enter a valid dose > 0.');
      return;
    }
    if (timesOfDay.length === 0) {
      setFormError(locale === 'ar' ? 'اختر وقت واحد على الأقل.' : 'Select at least one time of day.');
      return;
    }
    setSavingMed(true);
    setFormError('');
    try {
      if (editingMed) {
        await updateMedicationDetails({
          subjectUid,
          doctorUid,
          medId: editingMed.id,
          patch: {
            name: medName,
            form: medForm,
            doseAmount: numericDose,
            doseUnit,
            frequency,
            timesOfDay,
            instructions,
            startDate,
          },
        });
        flash(locale === 'ar' ? 'تم تحديث بيانات الدواء والجرعة.' : 'Medication updated.');
      } else {
        await createMedication({
          subjectUid,
          doctorUid,
          doctorName,
          name: medName,
          form: medForm,
          doseAmount: numericDose,
          doseUnit,
          frequency,
          timesOfDay,
          instructions,
          startDate,
        });
        flash(locale === 'ar' ? 'تمت إضافة الدواء لقائمة المريض.' : 'Medication added to patient plan.');
      }
      setShowForm(false);
      setEditingMed(null);
      notifyEvent({ type: 'medication_plan_updated', subjectUid });
      await onChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save medication');
    } finally {
      setSavingMed(false);
    }
  };

  const handleConfirmTaperOrStop = async () => {
    if (!taperTarget) return;
    setTaperError('');
    setSavingTaper(true);
    try {
      if (removeMode === 'immediate') {
        await stopMedicationImmediately({
          subjectUid,
          doctorUid,
          medId: taperTarget.id,
          medName: taperTarget.name,
          stopDate: immediateStopDate || todayId,
          stopReason,
        });
        flash(
          locale === 'ar'
            ? `تم إيقاف ${taperTarget.name} بتاريخ ${immediateStopDate || todayId}.`
            : `${taperTarget.name} stopped on ${immediateStopDate || todayId}.`
        );
      } else {
        const validation = validateTaperSchedule(taperSteps, taperTarget.doseAmount, locale);
        if (!validation.valid) {
          setTaperError(validation.errors[0]);
          return;
        }
        await startMedicationTaper({
          subjectUid,
          doctorUid,
          medId: taperTarget.id,
          medName: taperTarget.name,
          taperSteps: taperSteps.map((s, idx) => ({
            ...s,
            stepOrder: idx + 1,
            doseRatioLabel: formatDoseRatioLabel(s.doseAmount, taperTarget.doseAmount, locale),
          })),
          stopDate: validation.computedStopDate,
          stopReason,
        });
        flash(
          locale === 'ar'
            ? `تم تفعيل خطة التخفيف التدريجي لـ ${taperTarget.name} حتى الإيقاف يوم ${validation.computedStopDate}.`
            : `Taper plan saved for ${taperTarget.name}. Complete stop on ${validation.computedStopDate}.`
        );
      }
      setTaperTarget(null);
      notifyEvent({ type: 'medication_plan_updated', subjectUid });
      await onChanged();
    } catch (err) {
      setTaperError(err instanceof Error ? err.message : 'Failed to update medication plan');
    } finally {
      setSavingTaper(false);
    }
  };

  const resolvedGroups = useMemo(() => {
    const active: { med: Medication; eff: ReturnType<typeof resolveEffectiveMedicationForDate> }[] = [];
    const tapering: { med: Medication; eff: ReturnType<typeof resolveEffectiveMedicationForDate> }[] = [];
    const stopped: { med: Medication; eff: ReturnType<typeof resolveEffectiveMedicationForDate> }[] = [];

    for (const med of medications) {
      const eff = resolveEffectiveMedicationForDate(med, todayId);
      if (eff.state === 'stopped' || eff.state === 'taper_completed') {
        stopped.push({ med, eff });
      } else if (med.status === 'tapering') {
        tapering.push({ med, eff });
      } else {
        active.push({ med, eff });
      }
    }
    return { active, tapering, stopped };
  }, [medications, todayId]);

  const overallAdherence = useMemo(
    () => summarizeAllMedicationsAdherence(medicationLogs),
    [medicationLogs]
  );

  const taperValidation = useMemo(() => {
    if (!taperTarget || removeMode !== 'taper') return null;
    return validateTaperSchedule(taperSteps, taperTarget.doseAmount, locale);
  }, [taperTarget, removeMode, taperSteps, locale]);

  return (
    <div className="space-y-6">
      {/* Header + Add Medication CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Pill className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.85} />
            <span>
              {locale === 'ar'
                ? 'خطة الأدوية من الطبيب'
                : "Doctor's Medication Plan"}
            </span>
          </h2>
          <p className="text-xs text-[var(--mute)] mt-0.5">
            {locale === 'ar'
              ? 'سجّل الأدوية والجرعات اللي قررتها للمريض، وتابع أي دواء فاته، أو سجّل خطة التخفيف التدريجي اللي حددتها بالتواريخ.'
              : 'Record the medications and doses you have decided on, track which ones were missed, or record the date-based taper plan you set.'}
          </p>
        </div>

        {canPrescribe ? (
          <Button variant="primary" onClick={openAddForm}>
            <Plus className="w-4 h-4" />
            <span>{locale === 'ar' ? 'إضافة دواء جديد' : 'Add Medication'}</span>
          </Button>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-xs font-medium text-[var(--mute)]">
            <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
            <span>{locale === 'ar' ? 'عرض فقط' : 'Read-only'}</span>
          </div>
        )}
      </div>

      {!canPrescribe && (
        <div className="p-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink-2)] flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-[var(--primary)] shrink-0 mt-0.5" strokeWidth={1.75} />
          <div className="space-y-0.5">
            <div className="font-semibold text-[var(--ink)]">
              {locale === 'ar'
                ? 'صلاحية الاطلاع فقط على الأدوية'
                : 'Read-only medication access'}
            </div>
            <p className="text-xs text-[var(--mute)] leading-relaxed">
              {locale === 'ar'
                ? `دورك الحالي لدى هذا المريض هو «${doctorRoleLabel || 'معالج'}». إضافة أو تعديل أو إيقاف الأدوية متاح فقط للطبيب النفسي المعيّن من قِبل المريض. يمكنك إضافة ملاحظة للطبيب النفسي من تبويب «ملاحظات الأطباء».`
                : `Your role on this care team is ${doctorRoleLabel || 'Therapist'}. Only the patient's assigned Psychiatrist can prescribe, edit, taper, or stop medications. Use the Team Notes tab to leave a note for the prescribing psychiatrist.`}
            </p>
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-[12px] border border-[var(--safe)]/40 bg-[var(--safe-soft)]/35 text-sm text-[var(--safe)] font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="py-3.5 px-4">
          <div className="text-xs text-[var(--mute)]">
            {locale === 'ar' ? 'أدوية نشطة' : 'Active Meds'}
          </div>
          <div className="text-2xl font-bold tabular-nums mt-0.5">
            {resolvedGroups.active.length}
          </div>
        </Card>
        <Card className="py-3.5 px-4 border-[var(--warm)]/35">
          <div className="text-xs text-[var(--mute)]">
            {locale === 'ar' ? 'قيد التخفيف التدريجي' : 'Tapering'}
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--warm)] mt-0.5">
            {resolvedGroups.tapering.length}
          </div>
        </Card>
        <Card className="py-3.5 px-4">
          <div className="text-xs text-[var(--mute)]">
            {locale === 'ar' ? 'نسبة الالتزام' : 'Adherence Rate'}
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--primary)] mt-0.5">
            {overallAdherence.overallPct !== null ? `${overallAdherence.overallPct}%` : '—'}
          </div>
        </Card>
        <Card className="py-3.5 px-4">
          <div className="text-xs text-[var(--mute)]">
            {locale === 'ar' ? 'جرعات فائتة' : 'Missed Doses'}
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--danger)] mt-0.5">
            {overallAdherence.missedTotal}
          </div>
          {overallAdherence.mostMissedMed && (
            <div className="text-[11px] text-[var(--mute)] truncate mt-0.5">
              {overallAdherence.mostMissedMed.medName} ({overallAdherence.mostMissedMed.count})
            </div>
          )}
        </Card>
      </div>

      {/* Add / Edit Medication Form */}
      {showForm && (
        <Card className="border-[var(--primary)]/40 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base">
              {editingMed
                ? locale === 'ar'
                  ? `تعديل الدواء: ${editingMed.name}`
                  : `Edit Medication: ${editingMed.name}`
                : locale === 'ar'
                ? 'إضافة دواء لخطة الطبيب'
                : "Add to Doctor's Medication Plan"}
            </h3>
            <Button variant="ghost" onClick={() => setShowForm(false)}>
              {locale === 'ar' ? 'إغلاق' : 'Close'}
            </Button>
          </div>

          <form onSubmit={handleSaveMedication} className="space-y-4">
            <div className="space-y-2">
              <label className="block text-sm font-medium">
                {locale === 'ar' ? 'اسم الدواء' : 'Medication Name'}
              </label>
              <input
                type="text"
                value={medName}
                onChange={(e) => setMedName(e.target.value)}
                maxLength={100}
                placeholder={locale === 'ar' ? 'مثال: Sertraline (Lustral)' : 'e.g. Sertraline (Lustral)'}
                className="w-full min-h-[44px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
              />
              {!editingMed && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {COMMON_MED_SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setMedName(s)}
                      className="text-[11px] px-2.5 py-1 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--primary)] cursor-pointer"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--mute)]">
                  {locale === 'ar' ? 'الجرعة' : 'Dose Amount'}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max="100000"
                  step="any"
                  value={doseAmount}
                  onChange={(e) => setDoseAmount(e.target.value)}
                  dir="ltr"
                  className="w-full min-h-[44px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--mute)]">
                  {locale === 'ar' ? 'الوحدة' : 'Unit'}
                </label>
                <select
                  value={doseUnit}
                  onChange={(e) => setDoseUnit(e.target.value as DoseUnit)}
                  className="w-full min-h-[44px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                >
                  {DOSE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--mute)]">
                  {locale === 'ar' ? 'الشكل الدوائي' : 'Dosage Form'}
                </label>
                <select
                  value={medForm}
                  onChange={(e) => setMedForm(e.target.value as MedicationForm)}
                  className="w-full min-h-[44px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                >
                  {MED_FORMS.map((f) => (
                    <option key={f} value={f}>
                      {MEDICATION_FORM_LABELS[f][locale]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--mute)]">
                  {locale === 'ar' ? 'التكرار' : 'Frequency'}
                </label>
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as MedicationFrequency)}
                  className="w-full min-h-[44px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                >
                  {MED_FREQS.map((fq) => (
                    <option key={fq} value={fq}>
                      {FREQUENCY_LABELS[fq][locale]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--mute)]">
                  {locale === 'ar' ? 'تاريخ البداية' : 'Start Date'}
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  dir="ltr"
                  className="w-full min-h-[44px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--mute)]">
                {locale === 'ar' ? 'مواعيد الجرعة' : 'Time(s) of Day'}
              </label>
              <div className="flex flex-wrap gap-2">
                {TIME_SLOTS.map((slot) => {
                  const selected = timesOfDay.includes(slot);
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() =>
                        setTimesOfDay((prev) =>
                          prev.includes(slot)
                            ? prev.filter((x) => x !== slot)
                            : [...prev, slot]
                        )
                      }
                      className={`min-h-[38px] px-3.5 rounded-[10px] border text-xs font-medium cursor-pointer ${
                        selected
                          ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                          : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink-2)]'
                      }`}
                    >
                      {TIME_OF_DAY_LABELS[slot][locale]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--mute)]">
                {locale === 'ar' ? 'تعليمات للمريض (اختياري)' : 'Instructions for patient (optional)'}
              </label>
              <input
                type="text"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                maxLength={300}
                placeholder={
                  locale === 'ar' ? 'مثال: بعد الفطار مع كوب ماء' : 'e.g. Take after breakfast with water'
                }
                className="w-full min-h-[44px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
              />
            </div>

            {formError && <p className="text-xs text-[var(--danger)] font-medium">{formError}</p>}

            <div className="flex flex-wrap gap-2 justify-end">
              <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
                {locale === 'ar' ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" disabled={savingMed}>
                {savingMed
                  ? locale === 'ar'
                    ? 'جاري الحفظ…'
                    : 'Saving…'
                  : editingMed
                  ? locale === 'ar'
                    ? 'حفظ التعديل'
                    : 'Save Changes'
                  : locale === 'ar'
                  ? 'حفظ الدواء'
                  : 'Save Medication'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Interactive Taper / Discontinuation Builder */}
      {taperTarget && (
        <Card className="border-[var(--warm)]/60 bg-[var(--warm-soft)]/15 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-bold text-base flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-[var(--warm)]" />
                <span>
                  {locale === 'ar'
                    ? `تخفيف تدريجي أو إيقاف: ${taperTarget.name}`
                    : `Taper or Discontinue: ${taperTarget.name}`}
                </span>
              </h3>
              <p className="text-xs text-[var(--mute)] mt-0.5">
                {locale === 'ar'
                  ? `الجرعة الحالية: ${formatDose(taperTarget.doseAmount, taperTarget.doseUnit, locale)} · حدد مراحل تخفيف الجرعة بالتواريخ الدقيقة قبل الإيقاف الكامل.`
                  : `Current base dose: ${formatDose(taperTarget.doseAmount, taperTarget.doseUnit, locale)} · Define exact date ranges for gradual dose reduction before complete stop.`}
              </p>
            </div>
            <Button variant="ghost" onClick={() => setTaperTarget(null)}>
              {locale === 'ar' ? 'إغلاق' : 'Close'}
            </Button>
          </div>

          {/* Mode Toggle */}
          <div className="inline-flex p-1 rounded-[12px] bg-[var(--surface)] border border-[var(--line)]">
            <button
              type="button"
              onClick={() => setRemoveMode('taper')}
              className={`px-3.5 py-2 rounded-[8px] text-xs font-semibold cursor-pointer ${
                removeMode === 'taper'
                  ? 'bg-[var(--warm)] text-white'
                  : 'text-[var(--ink-2)]'
              }`}
            >
              {locale === 'ar'
                ? 'تخفيف تدريجي بالتواريخ (موصى به)'
                : 'Gradual Taper by Dates (Recommended)'}
            </button>
            <button
              type="button"
              onClick={() => setRemoveMode('immediate')}
              className={`px-3.5 py-2 rounded-[8px] text-xs font-semibold cursor-pointer ${
                removeMode === 'immediate'
                  ? 'bg-[var(--danger)] text-white'
                  : 'text-[var(--ink-2)]'
              }`}
            >
              {locale === 'ar' ? 'إيقاف فوري' : 'Stop Immediately'}
            </button>
          </div>

          {removeMode === 'taper' ? (
            <div className="space-y-4">
              {/* Quick Clinical Presets */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--mute)]">
                  {locale === 'ar' ? 'قوالب سريعة:' : 'Quick Clinical Presets:'}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyPreset('half_7d')}
                    className="min-h-[36px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--warm)] text-xs font-medium cursor-pointer"
                  >
                    {locale === 'ar'
                      ? '½ الجرعة أسبوع ثم إيقاف'
                      : '½ dose × 7d → Stop'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('half_7d_quarter_7d')}
                    className="min-h-[36px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--warm)] text-xs font-medium cursor-pointer"
                  >
                    {locale === 'ar'
                      ? '½ أسبوع ← ¼ أسبوع ← إيقاف'
                      : '½ × 7d → ¼ × 7d → Stop'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('gentle_3_step')}
                    className="min-h-[36px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--warm)] text-xs font-medium cursor-pointer"
                  >
                    {locale === 'ar'
                      ? '¾ أسبوع ← ½ أسبوع ← ¼ أسبوع ← إيقاف'
                      : '¾ × 7d → ½ × 7d → ¼ × 7d → Stop'}
                  </button>
                </div>
              </div>

              {/* Step Rows */}
              <div className="space-y-3">
                {taperSteps.map((step, idx) => {
                  const durationDays =
                    step.startDate && step.endDate && step.endDate >= step.startDate
                      ? daysBetweenDateIds(step.startDate, step.endDate) + 1
                      : 0;
                  const ratioLabel = formatDoseRatioLabel(
                    step.doseAmount,
                    taperTarget.doseAmount,
                    locale
                  );
                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-bold text-[var(--warm)]">
                          {locale === 'ar' ? `المرحلة ${idx + 1}` : `Step ${idx + 1}`}
                          {ratioLabel ? ` · ${ratioLabel}` : ''}
                          {durationDays > 0
                            ? ` · ${durationDays} ${locale === 'ar' ? 'أيام' : 'days'}`
                            : ''}
                        </div>
                        {taperSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setTaperSteps((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-[var(--danger)] hover:opacity-80 p-1 cursor-pointer"
                            aria-label="Remove step"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-[var(--mute)] mb-0.5">
                            {locale === 'ar'
                              ? `الجرعة (${taperTarget.doseUnit})`
                              : `Dose (${taperTarget.doseUnit})`}
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0.01"
                            max="100000"
                            step="any"
                            value={step.doseAmount}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setTaperSteps((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, doseAmount: val } : item
                                )
                              );
                            }}
                            dir="ltr"
                            className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--mute)] mb-0.5">
                            {locale === 'ar' ? 'من تاريخ' : 'Start Date'}
                          </label>
                          <input
                            type="date"
                            value={step.startDate}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTaperSteps((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, startDate: val } : item
                                )
                              );
                            }}
                            dir="ltr"
                            className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--mute)] mb-0.5">
                            {locale === 'ar' ? 'إلى تاريخ' : 'End Date'}
                          </label>
                          <input
                            type="date"
                            value={step.endDate}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTaperSteps((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, endDate: val } : item
                                )
                              );
                            }}
                            dir="ltr"
                            className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--mute)] mb-0.5">
                            {locale === 'ar' ? 'ملاحظة للمريض' : 'Step Note'}
                          </label>
                          <input
                            type="text"
                            value={step.note || ''}
                            maxLength={200}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTaperSteps((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, note: val } : item
                                )
                              );
                            }}
                            placeholder={locale === 'ar' ? 'مثال: نصف حبة' : 'e.g. half pill'}
                            className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {taperSteps.length < 12 && (
                <Button variant="secondary" onClick={addTaperStepRow} className="min-h-[38px] text-xs">
                  <Plus className="w-3.5 h-3.5" />
                  <span>{locale === 'ar' ? 'إضافة مرحلة تخفيف أخرى' : 'Add Another Step'}</span>
                </Button>
              )}

              {/* Live Visual Timeline Preview */}
              {taperValidation?.computedStopDate && (
                <div className="p-3.5 rounded-[14px] bg-[var(--surface)] border border-[var(--warm)]/40 space-y-2">
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[var(--warm)]" />
                    <span>
                      {locale === 'ar'
                        ? 'معاينة الجدول الزمني الكامل للمريض:'
                        : 'Patient Timeline Preview:'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {[...taperSteps]
                      .sort((a, b) => a.startDate.localeCompare(b.startDate))
                      .map((s, i) => (
                        <div
                          key={i}
                          className="px-2.5 py-1.5 rounded-[10px] bg-[var(--warm-soft)]/50 border border-[var(--warm)]/40 font-code"
                          dir="ltr"
                        >
                          {formatDose(s.doseAmount, s.doseUnit, locale)} ({s.startDate} → {s.endDate})
                        </div>
                      ))}
                    <div
                      className="px-2.5 py-1.5 rounded-[10px] bg-[var(--danger)]/10 border border-[var(--danger)]/40 text-[var(--danger)] font-bold font-code"
                      dir="ltr"
                    >
                      0 {taperTarget.doseUnit} · STOP {taperValidation.computedStopDate}
                    </div>
                  </div>
                </div>
              )}

              {taperValidation && taperValidation.warnings.length > 0 && (
                <div className="text-xs text-[var(--warm)] space-y-1">
                  {taperValidation.warnings.map((w, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
              {taperValidation && taperValidation.errors.length > 0 && (
                <div className="text-xs text-[var(--danger)] font-medium space-y-1">
                  {taperValidation.errors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 p-3.5 rounded-[14px] border border-[var(--danger)]/40 bg-[var(--danger)]/5">
              <div className="flex items-start gap-2 text-xs text-[var(--danger)] font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {locale === 'ar'
                    ? 'تنبيه طبي: إيقاف بعض الأدوية النفسية بشكل مفاجئ قد يسبب أعراض انسحاب. يُفضّل استخدام التخفيف التدريجي متى أمكن.'
                    : 'Clinical caution: Abruptly stopping many psychiatric medications can cause withdrawal or relapse. Prefer gradual tapering when clinically appropriate.'}
                </span>
              </div>
              <div className="max-w-xs space-y-1">
                <label className="block text-xs text-[var(--mute)]">
                  {locale === 'ar' ? 'تاريخ الإيقاف الفعلي' : 'Effective Stop Date'}
                </label>
                <input
                  type="date"
                  value={immediateStopDate}
                  onChange={(e) => setImmediateStopDate(e.target.value)}
                  dir="ltr"
                  className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] font-code text-sm"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--mute)]">
              {locale === 'ar'
                ? 'سبب التخفيف أو الإيقاف (اختياري)'
                : 'Reason for taper / discontinuation (optional)'}
            </label>
            <input
              type="text"
              value={stopReason}
              onChange={(e) => setStopReason(e.target.value)}
              maxLength={300}
              placeholder={
                locale === 'ar'
                  ? 'مثال: تحسن الحالة السريرية أو تبديل بدواء آخر'
                  : 'e.g. Clinical remission, side effects, cross-taper'
              }
              className="w-full min-h-[42px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] text-sm"
            />
          </div>

          {taperError && <p className="text-xs text-[var(--danger)] font-medium">{taperError}</p>}

          <div className="flex flex-wrap gap-2 justify-end">
            <Button variant="ghost" onClick={() => setTaperTarget(null)}>
              {locale === 'ar' ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              variant={removeMode === 'immediate' ? 'secondary' : 'primary'}
              disabled={savingTaper || (removeMode === 'taper' && Boolean(taperValidation && !taperValidation.valid))}
              onClick={handleConfirmTaperOrStop}
            >
              {savingTaper
                ? locale === 'ar'
                  ? 'جاري الحفظ…'
                  : 'Saving…'
                : removeMode === 'immediate'
                ? locale === 'ar'
                  ? 'تأكيد الإيقاف الفوري'
                  : 'Confirm Immediate Stop'
                : locale === 'ar'
                ? 'حفظ خطة التخفيف التدريجي'
                : 'Save Gradual Taper Plan'}
            </Button>
          </div>
        </Card>
      )}

      {/* Active & Tapering Medications List */}
      {resolvedGroups.tapering.length === 0 && resolvedGroups.active.length === 0 ? (
        <Card className="py-10 text-center space-y-3">
          <Pill className="w-8 h-8 text-[var(--mute)] mx-auto opacity-60" strokeWidth={1.75} />
          <p className="text-sm text-[var(--mute)]">
            {!canPrescribe
              ? locale === 'ar'
                ? 'لا توجد أدوية مسجلة لهذا المريض حالياً.'
                : 'No medications have been prescribed for this patient yet.'
              : locale === 'ar'
              ? 'خطة الأدوية فاضية لحد دلوقتي. اضغط «إضافة دواء» لبدء تتبع الجرعات والالتزام.'
              : "The doctor's medication plan is empty. Click Add Medication to start dose and adherence tracking."}
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {[...resolvedGroups.tapering, ...resolvedGroups.active].map(({ med, eff }) => {
            const adh = computeMedicationAdherence(med.id, medicationLogs);
            const isTapering = med.status === 'tapering';
            return (
              <Card
                key={med.id}
                className={`space-y-4 ${
                  isTapering ? 'border-[var(--warm)]/50 bg-[var(--warm-soft)]/10' : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold">{med.name}</h3>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-[8px] ${
                          isTapering
                            ? 'bg-[var(--warm-soft)] text-[var(--warm)] border border-[var(--warm)]/40'
                            : 'bg-[var(--safe-soft)] text-[var(--safe)] border border-[var(--safe)]/30'
                        }`}
                      >
                        {isTapering
                          ? locale === 'ar'
                            ? 'قيد التخفيف التدريجي'
                            : 'Tapering'
                          : locale === 'ar'
                          ? 'نشط'
                          : 'Active'}
                      </span>
                    </div>
                    <div className="text-sm text-[var(--ink-2)] flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--primary)] font-code">
                        {isTapering && eff.effectiveDoseAmount > 0
                          ? formatDose(eff.effectiveDoseAmount, eff.effectiveDoseUnit, locale)
                          : formatDose(med.doseAmount, med.doseUnit, locale)}
                      </span>
                      {isTapering && eff.effectiveDoseAmount > 0 && eff.effectiveDoseAmount !== med.doseAmount && (
                        <span className="text-xs text-[var(--mute)] line-through font-code">
                          {formatDose(med.doseAmount, med.doseUnit, locale)}
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{MEDICATION_FORM_LABELS[med.form][locale]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{FREQUENCY_LABELS[med.frequency][locale]}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {med.timesOfDay.map((s) => TIME_OF_DAY_LABELS[s][locale]).join(' / ')}
                      </span>
                    </div>
                    {med.instructions && (
                      <p className="text-xs text-[var(--mute)]">{med.instructions}</p>
                    )}
                  </div>

                  {/* Doctor Action Buttons (Psychiatrist / prescriber only) */}
                  {canPrescribe && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => openEditForm(med)}
                        className="min-h-[36px] px-3 text-xs"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{locale === 'ar' ? 'تعديل الجرعة' : 'Edit Dose'}</span>
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => openTaperBuilder(med)}
                        className="min-h-[36px] px-3 text-xs border-[var(--warm)]/50 text-[var(--warm)]"
                      >
                        <TrendingDown className="w-3.5 h-3.5" />
                        <span>
                          {isTapering
                            ? locale === 'ar'
                              ? 'تعديل التخفيف'
                              : 'Edit Taper'
                            : locale === 'ar'
                            ? 'تخفيف أو إيقاف'
                            : 'Taper / Remove'}
                        </span>
                      </Button>
                      {isTapering && (
                        <Button
                          variant="ghost"
                          onClick={async () => {
                            await cancelMedicationTaper({
                              subjectUid,
                              doctorUid,
                              medId: med.id,
                              medName: med.name,
                            });
                            flash(
                              locale === 'ar'
                                ? `تم إلغاء التخفيف وإعادة ${med.name} لجرعته الأساسية.`
                                : `Taper cancelled. ${med.name} returned to base dose.`
                            );
                            notifyEvent({ type: 'medication_plan_updated', subjectUid });
                            await onChanged();
                          }}
                          className="min-h-[36px] px-2.5 text-xs"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{locale === 'ar' ? 'إلغاء التخفيف' : 'Cancel Taper'}</span>
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {/* Active Taper Timeline */}
                {isTapering && med.taperSteps.length > 0 && (
                  <div className="p-3 rounded-[12px] bg-[var(--surface)] border border-[var(--warm)]/40 space-y-2">
                    <div className="text-xs font-semibold text-[var(--warm)] flex items-center justify-between flex-wrap gap-2">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {locale === 'ar' ? 'جدول التخفيف التدريجي:' : 'Gradual Taper Schedule:'}
                      </span>
                      {eff.effectiveStopDate && (
                        <span className="font-code" dir="ltr">
                          {locale === 'ar' ? 'تاريخ الإيقاف الكامل:' : 'Complete Stop:'}{' '}
                          {eff.effectiveStopDate}
                          {eff.daysUntilStop !== undefined
                            ? ` (${eff.daysUntilStop} ${locale === 'ar' ? 'أيام' : 'days'})`
                            : ''}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[...med.taperSteps]
                        .sort((a, b) => a.startDate.localeCompare(b.startDate))
                        .map((st, idx) => {
                          const isCurrent = todayId >= st.startDate && todayId <= st.endDate;
                          return (
                            <div
                              key={idx}
                              className={`px-3 py-1.5 rounded-[10px] border text-xs ${
                                isCurrent
                                  ? 'border-[var(--warm)] bg-[var(--warm-soft)]/50 font-semibold'
                                  : 'border-[var(--line)] bg-[var(--bg)]'
                              }`}
                            >
                              <div className="font-code" dir="ltr">
                                {formatDose(st.doseAmount, st.doseUnit, locale)} · {st.startDate} → {st.endDate}
                              </div>
                              {st.note && <div className="text-[11px] text-[var(--mute)] mt-0.5">{st.note}</div>}
                            </div>
                          );
                        })}
                    </div>
                    {med.stopReason && (
                      <div className="text-[11px] text-[var(--mute)]">
                        {locale === 'ar' ? 'السبب:' : 'Reason:'} {med.stopReason}
                      </div>
                    )}
                  </div>
                )}

                {/* Per-Medication Adherence Strip */}
                <div className="pt-3 border-t border-[var(--line)] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[var(--ink-2)]">
                      {locale === 'ar' ? 'الالتزام المسجّل:' : 'Logged Adherence:'}{' '}
                      <strong className="font-code tabular-nums">
                        {adh.adherencePct !== null ? `${adh.adherencePct}%` : '—'}
                      </strong>{' '}
                      ({adh.takenCount} {locale === 'ar' ? 'أُخذت' : 'taken'} · {adh.missedCount}{' '}
                      {locale === 'ar' ? 'فائتة' : 'missed'})
                    </span>
                    {adh.lastMissedDate && (
                      <span className="text-[var(--danger)] font-medium">
                        {locale === 'ar' ? 'آخر جرعة فائتة:' : 'Last missed:'}{' '}
                        <span className="font-code">{adh.lastMissedDate}</span>
                        {adh.lastMissedReason
                          ? ` (${MISSED_REASON_LABELS[adh.lastMissedReason][locale]})`
                          : ''}
                      </span>
                    )}
                  </div>
                  {adh.adherencePct !== null && (
                    <div className="h-2 rounded-full bg-[var(--line)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${adh.adherencePct}%`,
                          backgroundColor:
                            adh.adherencePct >= 85
                              ? 'var(--safe)'
                              : adh.adherencePct >= 60
                              ? 'var(--warm)'
                              : 'var(--danger)',
                        }}
                      />
                    </div>
                  )}
                  {adh.lastMissedNote && (
                    <p className="text-xs text-[var(--mute)] italic">“{adh.lastMissedNote}”</p>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Daily Medication Log (Which Exact Med Was Taken / Missed) */}
      <Card className="space-y-3">
        <h3 className="font-semibold text-base">
          {locale === 'ar'
            ? 'سجل التزام المريض التفصيلي (أي دواء فاته ومتى)'
            : 'Detailed Adherence Log (By Medication)'}
        </h3>
        {medicationLogs.length === 0 ? (
          <p className="text-sm text-[var(--mute)]">
            {locale === 'ar'
              ? 'لا توجد سجلات جرعات من المريض بعد.'
              : 'No daily medication logs recorded by the patient yet.'}
          </p>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {medicationLogs.slice(0, 14).map((log) => (
              <div key={log.date} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-code font-bold text-sm">{log.date}</span>
                  <span className="text-[var(--mute)]">
                    {log.takenCount} {locale === 'ar' ? 'أُخذت' : 'taken'} · {log.missedCount}{' '}
                    {locale === 'ar' ? 'فائتة' : 'missed'} ·{' '}
                    {log.source === 'checkin'
                      ? locale === 'ar'
                        ? 'من المتابعة اليومية'
                        : 'via check-in'
                      : locale === 'ar'
                      ? 'من قائمة الأدوية'
                      : 'via home checklist'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {log.entries.map((entry) => (
                    <div
                      key={entry.medId}
                      className={`px-3 py-1.5 rounded-[10px] border text-xs flex flex-wrap items-center gap-1.5 ${
                        entry.status === 'taken'
                          ? 'bg-[var(--safe-soft)]/40 border-[var(--safe)]/30 text-[var(--safe)]'
                          : entry.status === 'missed'
                          ? 'bg-[var(--danger)]/10 border-[var(--danger)]/40 text-[var(--danger)]'
                          : 'bg-[var(--bg)] border-[var(--line)] text-[var(--mute)]'
                      }`}
                    >
                      {entry.status === 'taken' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="font-semibold">{entry.medName}</span>
                      <span className="font-code">
                        {formatDose(entry.prescribedDoseAmount, entry.prescribedDoseUnit, locale)}
                      </span>
                      {entry.isTapering && (
                        <span className="text-[10px] underline">
                          {locale === 'ar' ? '(تخفيف)' : '(taper)'}
                        </span>
                      )}
                      {entry.status === 'missed' && entry.missedReason && (
                        <span>· {MISSED_REASON_LABELS[entry.missedReason][locale]}</span>
                      )}
                      {entry.note && <span className="text-[var(--ink-2)]">“{entry.note}”</span>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Stopped Medications Archive */}
      {resolvedGroups.stopped.length > 0 && (
        <Card className="space-y-3">
          <button
            type="button"
            onClick={() => setShowStopped((v) => !v)}
            className="w-full flex items-center justify-between text-sm font-semibold text-[var(--mute)] cursor-pointer"
          >
            <span>
              {locale === 'ar'
                ? `الأدوية المتوقفة سابقًا (${resolvedGroups.stopped.length})`
                : `Discontinued Medications (${resolvedGroups.stopped.length})`}
            </span>
            {showStopped ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showStopped && (
            <div className="divide-y divide-[var(--line)]">
              {resolvedGroups.stopped.map(({ med, eff }) => (
                <div key={med.id} className="py-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[var(--ink-2)]">{med.name}</span>
                    <span className="font-code text-[var(--mute)]">
                      {locale === 'ar' ? 'توقف في' : 'Stopped'}: {eff.effectiveStopDate || med.stopDate || '—'}
                    </span>
                  </div>
                  <div className="text-[var(--mute)]">
                    {locale === 'ar' ? 'الجرعة السابقة:' : 'Previous dose:'}{' '}
                    <span className="font-code">
                      {formatDose(med.doseAmount, med.doseUnit, locale)}
                    </span>
                    {med.stopReason ? ` · ${med.stopReason}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
