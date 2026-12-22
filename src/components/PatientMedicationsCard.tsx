import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Pill,
  TrendingDown,
  X,
} from 'lucide-react';
import {
  DailyMedicationLog,
  Locale,
  Medication,
  MedicationMissedReason,
} from '../shared/types';
import { byForm } from '../shared/i18n';
import {
  buildLogEntry,
  formatDose,
  FREQUENCY_LABELS,
  localDateId,
  MISSED_REASON_LABELS,
  resolveEffectiveMedicationForDate,
  TIME_OF_DAY_LABELS,
} from '../shared/medications';
import { Button, Card } from './ui';

const REASON_OPTIONS: MedicationMissedReason[] = [
  'forgot',
  'side_effects',
  'ran_out',
  'felt_better',
  'cost',
  'other',
];

export function PatientMedicationsCard({
  locale,
  medications,
  medicationLogs,
  onSaveEntry,
  onSaveEntries,
}: {
  locale: Locale;
  medications: Medication[];
  medicationLogs: DailyMedicationLog[];
  onSaveEntry: (entry: ReturnType<typeof buildLogEntry>) => Promise<void>;
  onSaveEntries?: (entries: ReturnType<typeof buildLogEntry>[]) => Promise<void>;
}) {
  const todayId = localDateId();
  const [missedPickerMedId, setMissedPickerMedId] = useState<string | null>(null);
  const [selectedReason, setSelectedReason] = useState<MedicationMissedReason>('forgot');
  const [noteDraft, setNoteDraft] = useState('');
  const [savingMedId, setSavingMedId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [expandedTimelineId, setExpandedTimelineId] = useState<string | null>(null);
  const [showStopped, setShowStopped] = useState(false);
  const [editingToday, setEditingToday] = useState(false);

  const todayLog = useMemo(
    () => medicationLogs.find((l) => l.date === todayId),
    [medicationLogs, todayId]
  );

  const { dueToday, recentlyStopped } = useMemo(() => {
    const due: { med: Medication; eff: ReturnType<typeof resolveEffectiveMedicationForDate> }[] = [];
    const stopped: { med: Medication; eff: ReturnType<typeof resolveEffectiveMedicationForDate> }[] = [];

    for (const med of medications) {
      const eff = resolveEffectiveMedicationForDate(med, todayId);
      if (eff.state === 'active' || eff.state === 'tapering') {
        due.push({ med, eff });
      } else if (eff.state === 'stopped' || eff.state === 'taper_completed') {
        stopped.push({ med, eff });
      }
    }
    return { dueToday: due, recentlyStopped: stopped };
  }, [medications, todayId]);

  if (dueToday.length === 0 && recentlyStopped.length === 0) {
    return null;
  }

  const loggedEntriesByMed = new Map(
    (todayLog?.entries ?? []).map((e) => [e.medId, e])
  );
  const takenDue = dueToday.filter(({ med }) => loggedEntriesByMed.get(med.id)?.status === 'taken');
  const unloggedDue = dueToday.filter(({ med }) => !loggedEntriesByMed.has(med.id));
  const missedDue = dueToday.filter(({ med }) => loggedEntriesByMed.get(med.id)?.status === 'missed');
  const allDueTaken = dueToday.length > 0 && takenDue.length === dueToday.length;
  const loggedCount = takenDue.length + missedDue.length;
  const allDueLogged = dueToday.length > 0 && loggedCount === dueToday.length;

  const handleMarkTaken = async (med: Medication) => {
    setSavingMedId(med.id);
    try {
      await onSaveEntry(buildLogEntry({ med, dateId: todayId, status: 'taken' }));
      setMissedPickerMedId(null);
      setEditingToday(false);
    } finally {
      setSavingMedId(null);
    }
  };

  const handleMarkAllTaken = async () => {
    if (dueToday.length === 0) return;
    setSavingAll(true);
    try {
      const entries = dueToday.map(({ med }) =>
        buildLogEntry({ med, dateId: todayId, status: 'taken' })
      );
      if (onSaveEntries) {
        await onSaveEntries(entries);
      } else {
        for (const entry of entries) {
          await onSaveEntry(entry);
        }
      }
      setMissedPickerMedId(null);
      setEditingToday(false);
    } finally {
      setSavingAll(false);
    }
  };

  const handleConfirmMissed = async (med: Medication) => {
    setSavingMedId(med.id);
    try {
      await onSaveEntry(
        buildLogEntry({
          med,
          dateId: todayId,
          status: 'missed',
          missedReason: selectedReason,
          note: noteDraft,
        })
      );
      setMissedPickerMedId(null);
      setNoteDraft('');
      setSelectedReason('forgot');
    } finally {
      setSavingMedId(null);
    }
  };

  // All due medications logged (taken and/or missed with reasons) → hide individual cards and show a calm dimmed card until tomorrow.
  if (allDueLogged && !editingToday) {
    return (
      <Card
        className={`opacity-70 space-y-2 transition-opacity ${
          allDueTaken
            ? 'bg-[var(--sage-soft)]/35 border-[var(--sage)]/25'
            : 'bg-[var(--surface)]/75 border-[var(--line)]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
                allDueTaken
                  ? 'bg-[var(--sage-soft)] text-[var(--sage)]'
                  : 'bg-[var(--warm-soft)] text-[var(--warm)]'
              }`}
            >
              <CheckCheck className="w-4.5 h-4.5" strokeWidth={2} />
            </div>
            <div className="min-w-0 space-y-0.5">
              <h3 className="font-semibold text-sm text-[var(--ink)]">
                {allDueTaken
                  ? locale === 'ar'
                    ? `تم تسجيل جميع أدوية اليوم (${dueToday.length}/${dueToday.length})`
                    : `All medications logged for today (${dueToday.length}/${dueToday.length})`
                  : locale === 'ar'
                  ? `تم تسجيل أدوية اليوم (${takenDue.length} مأخوذ · ${missedDue.length} فائت)`
                  : `Today’s medications logged (${takenDue.length} taken · ${missedDue.length} missed)`}
              </h3>
              {missedDue.length > 0 && (
                <p className="text-[11px] text-[var(--ink-2)]">
                  {missedDue
                    .map(({ med }) => {
                      const e = loggedEntriesByMed.get(med.id);
                      const reason = e?.missedReason ? MISSED_REASON_LABELS[e.missedReason][locale] : '';
                      return reason ? `${med.name} (${reason})` : med.name;
                    })
                    .join(' · ')}
                </p>
              )}
              <p className="text-[11px] text-[var(--mute)]">
                {locale === 'ar'
                  ? 'مؤرشف حتى الغد — ستعود القائمة تلقائيًا غدًا.'
                  : 'Paused until tomorrow — your checklist resets automatically on the next day.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setEditingToday(true)}
            className="text-[11px] font-medium text-[var(--primary)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            {locale === 'ar' ? 'تعديل' : 'Edit'}
          </button>
        </div>
      </Card>
    );
  }

  // When not explicitly editing, hide individual cards that were already logged (taken or missed) today.
  const visibleDue = editingToday
    ? dueToday
    : dueToday.filter(({ med }) => !loggedEntriesByMed.has(med.id));

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center">
            <Pill className="w-4.5 h-4.5" strokeWidth={1.9} />
          </div>
          <div>
            <h3 className="font-bold text-[16px]">
              {locale === 'ar' ? 'أدويتي اليوم' : 'My Medications Today'}
            </h3>
            <p className="text-[11px] text-[var(--mute)] font-code">{todayId}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dueToday.length > 0 && (
            <span className="text-xs font-medium text-[var(--mute)] tabular-nums">
              {loggedCount} / {dueToday.length}
            </span>
          )}
          {unloggedDue.length >= 2 && (
            <button
              type="button"
              disabled={savingAll}
              onClick={handleMarkAllTaken}
              className="min-h-[34px] px-3 rounded-[10px] border border-[var(--safe)]/40 bg-[var(--safe)]/10 text-[var(--safe)] hover:bg-[var(--safe)] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>{locale === 'ar' ? 'أخذت الكل اليوم' : 'Took all today'}</span>
            </button>
          )}
          {allDueLogged && editingToday && (
            <button
              type="button"
              onClick={() => setEditingToday(false)}
              className="text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer"
            >
              {locale === 'ar' ? 'تم' : 'Done'}
            </button>
          )}
        </div>
      </div>

      {/* Subtle summary strip for doses already logged while others remain */}
      {!editingToday && loggedCount > 0 && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] bg-[var(--sage-soft)]/35 border border-[var(--sage)]/20 text-xs text-[var(--ink-2)]">
          <span className="inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-[var(--sage)]" />
            <span>
              {locale === 'ar'
                ? `تم تسجيل ${loggedCount} ${loggedCount === 1 ? 'دواء' : 'أدوية'} اليوم`
                : `${loggedCount} ${loggedCount === 1 ? 'medication' : 'medications'} logged today`}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setEditingToday(true)}
            className="text-[11px] font-medium text-[var(--primary)] hover:underline cursor-pointer"
          >
            {locale === 'ar' ? 'عرض الكل' : 'Show all'}
          </button>
        </div>
      )}

      <div className="space-y-3">
        {visibleDue.map(({ med, eff }) => {
          const entry = loggedEntriesByMed.get(med.id);
          const isTapering = eff.state === 'tapering';
          const isSaving = savingMedId === med.id || savingAll;
          const pickerOpen = missedPickerMedId === med.id;
          const timelineOpen = expandedTimelineId === med.id;

          return (
            <div
              key={med.id}
              className={`p-3.5 rounded-[16px] border space-y-2.5 ${
                isTapering
                  ? 'border-[var(--warm)]/50 bg-[var(--warm-soft)]/20'
                  : 'border-[var(--line)] bg-[var(--bg)]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-sm">{med.name}</span>
                    {isTapering && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-[6px] bg-[var(--warm-soft)] text-[var(--warm)]">
                        <TrendingDown className="w-3 h-3" />
                        {locale === 'ar' ? 'تخفيف تدريجي' : 'Tapering'}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--ink-2)] flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-[var(--primary)] font-code">
                      {formatDose(eff.effectiveDoseAmount, eff.effectiveDoseUnit, locale)}
                    </span>
                    {isTapering && eff.effectiveDoseAmount !== med.doseAmount && (
                      <span className="text-[11px] text-[var(--mute)]">
                        ({eff.doseRatioPercent}%)
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{FREQUENCY_LABELS[med.frequency][locale]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{med.timesOfDay.map((s) => TIME_OF_DAY_LABELS[s][locale]).join(' / ')}</span>
                  </div>
                  {med.instructions && (
                    <p className="text-[11px] text-[var(--mute)]">{med.instructions}</p>
                  )}
                </div>

                {/* Status Badge or Taken/Missed buttons */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleMarkTaken(med)}
                    className={`min-h-[34px] px-3 rounded-[10px] border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      entry?.status === 'taken'
                        ? 'bg-[var(--safe)] border-[var(--safe)] text-white'
                        : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink-2)] hover:border-[var(--safe)]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{locale === 'ar' ? 'أخذته' : 'Taken'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => {
                      setMissedPickerMedId(pickerOpen ? null : med.id);
                      if (!pickerOpen) {
                        setSelectedReason(entry?.missedReason || 'forgot');
                        setNoteDraft(entry?.note || '');
                      }
                    }}
                    className={`min-h-[34px] px-3 rounded-[10px] border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      entry?.status === 'missed'
                        ? 'bg-[var(--danger)] border-[var(--danger)] text-white'
                        : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink-2)] hover:border-[var(--danger)]'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{locale === 'ar' ? 'فوّته' : 'Missed'}</span>
                  </button>
                </div>
              </div>

              {/* Active Taper Notice */}
              {isTapering && eff.activeStep && (
                <div className="p-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--warm)]/40 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-[var(--warm)] flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {locale === 'ar'
                        ? `الجرعة الحالية حتى ${eff.activeStep.endDate}`
                        : `Current dose until ${eff.activeStep.endDate}`}
                    </span>
                    {eff.effectiveStopDate && (
                      <span className="font-code text-[11px] text-[var(--ink-2)]" dir="ltr">
                        {locale === 'ar' ? 'الإيقاف:' : 'Stop:'} {eff.effectiveStopDate}
                      </span>
                    )}
                  </div>
                  {eff.activeStep.note && (
                    <p className="text-[11px] text-[var(--mute)]">{eff.activeStep.note}</p>
                  )}
                  {med.taperSteps.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedTimelineId(timelineOpen ? null : med.id)}
                      className="text-[11px] font-medium text-[var(--primary)] cursor-pointer inline-flex items-center gap-1"
                    >
                      <span>
                        {timelineOpen
                          ? locale === 'ar'
                            ? 'إخفاء خطة التخفيف'
                            : 'Hide taper schedule'
                          : locale === 'ar'
                          ? 'عرض خطة التخفيف بالتواريخ'
                          : 'View full taper schedule'}
                      </span>
                      {timelineOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  )}
                  {timelineOpen && (
                    <div className="pt-1.5 flex flex-wrap gap-1.5">
                      {[...med.taperSteps]
                        .sort((a, b) => a.startDate.localeCompare(b.startDate))
                        .map((st, idx) => (
                          <span
                            key={idx}
                            dir="ltr"
                            className="font-code text-[11px] px-2 py-1 rounded-[8px] bg-[var(--bg)] border border-[var(--line)]"
                          >
                            {formatDose(st.doseAmount, st.doseUnit, locale)} ({st.startDate} → {st.endDate})
                          </span>
                        ))}
                      {eff.effectiveStopDate && (
                        <span
                          dir="ltr"
                          className="font-code text-[11px] px-2 py-1 rounded-[8px] bg-[var(--danger)]/10 border border-[var(--danger)]/30 text-[var(--danger)] font-semibold"
                        >
                          {locale === 'ar' ? 'إيقاف كامل' : 'STOP'} {eff.effectiveStopDate}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Logged missed reason summary */}
              {entry?.status === 'missed' && !pickerOpen && (
                <div className="text-[11px] text-[var(--danger)] font-medium">
                  {locale === 'ar' ? 'تم التسجيل: جرعة فائتة' : 'Logged as missed'}
                  {entry.missedReason ? ` · ${MISSED_REASON_LABELS[entry.missedReason][locale]}` : ''}
                  {entry.note ? ` · “${entry.note}”` : ''}
                </div>
              )}

              {/* Inline Missed Reason Picker */}
              {pickerOpen && (
                <div className="p-3 rounded-[12px] bg-[var(--surface)] border border-[var(--danger)]/35 space-y-2.5">
                  <div className="text-xs font-semibold">
                    {locale === 'ar' ? 'ليه فوت الجرعة؟ (اختياري، يساعد طبيبك)' : 'Why was this dose missed?'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {REASON_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSelectedReason(r)}
                        className={`text-[11px] px-2.5 py-1.5 rounded-[8px] border cursor-pointer ${
                          selectedReason === r
                            ? 'bg-[var(--danger)] text-white border-[var(--danger)]'
                            : 'bg-[var(--bg)] border-[var(--line)] text-[var(--ink-2)]'
                        }`}
                      >
                        {MISSED_REASON_LABELS[r][locale]}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    maxLength={200}
                    placeholder={
                      locale === 'ar' ? 'ملاحظة قصيرة لطبيبك (اختياري)…' : 'Short note for your doctor (optional)…'
                    }
                    className="w-full min-h-[38px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      className="min-h-[34px] px-3 text-xs"
                      onClick={() => setMissedPickerMedId(null)}
                    >
                      {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                    </Button>
                    <Button
                      variant="primary"
                      className="min-h-[34px] px-3 text-xs"
                      disabled={isSaving}
                      onClick={() => handleConfirmMissed(med)}
                    >
                      {locale === 'ar' ? 'حفظ' : 'Save'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Recently Stopped Notice */}
      {recentlyStopped.length > 0 && (
        <div className="pt-2 border-t border-[var(--line)] space-y-2">
          <button
            type="button"
            onClick={() => setShowStopped((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-medium text-[var(--mute)] cursor-pointer"
          >
            <span>
              {locale === 'ar'
                ? `أدوية تم إيقافها بقرار طبيبك (${recentlyStopped.length})`
                : `Stopped by your doctor (${recentlyStopped.length})`}
            </span>
            {showStopped ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {showStopped && (
            <div className="space-y-1.5">
              {recentlyStopped.map(({ med, eff }) => (
                <div
                  key={med.id}
                  className="text-xs px-3 py-2 rounded-[10px] bg-[var(--bg)] border border-[var(--line)] flex items-center justify-between gap-2"
                >
                  <span className="line-through text-[var(--mute)] font-medium">{med.name}</span>
                  <span className="font-code text-[11px] text-[var(--mute)]">
                    {locale === 'ar' ? 'متوقف منذ' : 'Stopped'} {eff.effectiveStopDate || med.stopDate || ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <p className="text-[11px] text-[var(--mute)]">
        {locale === 'ar'
          ? byForm(
              'لا تغيّر أو توقف جرعة أي دواء من تلقاء نفسك — أي تعديل يتم فقط بناءً على خطة طبيبك.',
              'لا تغيّري أو توقفي جرعة أي دواء من تلقاء نفسك — أي تعديل يتم فقط بناءً على خطة طبيبك.'
            )
          : 'Do not change or stop any dose on your own — follow your doctor’s medication plan.'}
      </p>
    </Card>
  );
}
