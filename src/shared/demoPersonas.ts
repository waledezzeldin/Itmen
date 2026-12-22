import { QUESTION_BANK } from './questionBank.ts';
import { assessRiskRules, combineRisk, scoreAssessment } from './riskEngine.ts';
import { resolveEffectiveMedicationForDate } from './medications.ts';
import type {
  Appointment,
  ChatMessage,
  CheckinAnswer,
  ClinicalAlert,
  CountryCode,
  DailyCheckin,
  DailyMedicationLog,
  Dialect,
  DoseUnit,
  Medication,
  MedicationLogEntry,
  MedicationMissedReason,
  PreVisitSummary,
  ProtocolModuleId,
  QuestionnaireId,
  QuestionnaireResult,
  RelativeReport,
  RiskLevel,
  SubjectConsent,
} from './types.ts';

export interface DemoPersonaBundle {
  uid: string;
  displayName: string;
  country: CountryCode;
  dialect: Dialect;
  protocolIds: ProtocolModuleId[];
  consent: SubjectConsent;
  currentRiskLevel: RiskLevel;
  nextAppointmentAt?: string;
  lastCheckinDate: string;
  lastMood: number;
  lastSleep: number;
  missedStreak: number;
  checkins: DailyCheckin[];
  medications: Medication[];
  medicationLogs: DailyMedicationLog[];
  questionnaires: QuestionnaireResult[];
  alerts: ClinicalAlert[];
  relativeReports: RelativeReport[];
  messages: Array<Omit<ChatMessage, 'createdAt'> & { id: string }>;
  appointments: Array<Omit<Appointment, 'createdAt' | 'updatedAt'> & { id: string }>;
  summaries: Array<Omit<PreVisitSummary, 'createdAt'> & { id: string }>;
}

interface DaySpec {
  offset: number; // -29 .. 0 (0 = today)
  mood1to5: number; // 1..5 -> stored as 2..10
  sleepHours: number;
  energy?: number; // 1..5
  item?: { id: string; value: number }; // tap 3 module item (or historical item)
  life?: { id: string; value: number }; // tap 4 lifestyle item
  safetyPassive?: 0 | 1 | 2 | 3;
  safetyActive?: 0 | 1 | 2 | 3 | 4;
  medStatus?: 'all_taken' | 'partial' | 'none' | 'unlogged';
  missedMedId?: string;
  missedReason?: MedicationMissedReason;
  missedNote?: string;
  text?: string;
  llmRisk?: RiskLevel;
}

function localDateId(offsetDays: number, baseDate: Date): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoAtOffset(offsetDays: number, hour: number, baseDate: Date): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), hour, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString();
}

function makeQuestionnaire(
  instrument: QuestionnaireId,
  date: string,
  items: number[]
): QuestionnaireResult {
  const total = items.reduce((sum, n) => sum + n, 0);
  return {
    id: `${instrument}_${date}`,
    instrument,
    date,
    items,
    total,
  };
}

function buildMedicationLogForDay(
  dateStr: string,
  medications: Medication[],
  spec: DaySpec,
  baseDate: Date
): DailyMedicationLog | null {
  if (!spec.medStatus || spec.medStatus === 'unlogged') return null;

  const dueMeds = medications
    .map((med) => ({ med, eff: resolveEffectiveMedicationForDate(med, dateStr) }))
    .filter(({ eff }) => eff.state === 'active' || eff.state === 'tapering');

  if (dueMeds.length === 0) return null;

  const loggedAt = isoAtOffset(spec.offset, 21, baseDate);
  const entries: MedicationLogEntry[] = dueMeds.map(({ med, eff }, idx) => {
    const shouldMiss =
      spec.medStatus === 'none' ||
      (spec.medStatus === 'partial' &&
        (spec.missedMedId ? med.id === spec.missedMedId : idx === dueMeds.length - 1));

    const entry: MedicationLogEntry = {
      medId: med.id,
      medName: med.name,
      prescribedDoseAmount: eff.effectiveDoseAmount,
      prescribedDoseUnit: eff.effectiveDoseUnit as DoseUnit,
      isTapering: eff.state === 'tapering',
      status: shouldMiss ? 'missed' : 'taken',
      loggedAt,
    };
    if (shouldMiss && spec.missedReason) entry.missedReason = spec.missedReason;
    if (shouldMiss && spec.missedNote) entry.note = spec.missedNote;
    return entry;
  });

  const takenCount = entries.filter((e) => e.status === 'taken').length;
  const missedCount = entries.filter((e) => e.status === 'missed').length;
  const skippedCount = entries.filter((e) => e.status === 'skipped').length;

  return {
    date: dateStr,
    entries,
    takenCount,
    missedCount,
    skippedCount,
    source: 'checkin',
  };
}

function materializeTimeline(params: {
  specs: DaySpec[];
  medications: Medication[];
  hasMedicationPlan: boolean;
  baseDate: Date;
}): {
  checkins: DailyCheckin[];
  medicationLogs: DailyMedicationLog[];
  lastCheckin: DailyCheckin;
  missedStreak: number;
} {
  const sorted = [...params.specs].sort((a, b) => a.offset - b.offset);
  const checkins: DailyCheckin[] = [];
  const medicationLogs: DailyMedicationLog[] = [];
  const recentNewestFirst: DailyCheckin[] = [];

  for (const spec of sorted) {
    const dateStr = localDateId(spec.offset, params.baseDate);
    const medLog = buildMedicationLogForDay(dateStr, params.medications, spec, params.baseDate);
    if (medLog) medicationLogs.push(medLog);

    const answers: CheckinAnswer[] = [
      { questionId: 'mood_daily', module: 'mood', value: spec.mood1to5 },
      { questionId: 'sleep_hours', module: 'mood', value: spec.sleepHours },
    ];

    if (spec.item && QUESTION_BANK[spec.item.id]) {
      answers.push({
        questionId: spec.item.id,
        module: QUESTION_BANK[spec.item.id].module,
        value: spec.item.value,
      });
    } else if (spec.energy !== undefined) {
      answers.push({
        questionId: 'energy_daily',
        module: 'mood',
        value: spec.energy,
      });
    }

    if (spec.safetyPassive !== undefined) {
      answers.push({
        questionId: 'safety_passive',
        module: 'risk',
        value: spec.safetyPassive,
      });
      if (spec.safetyPassive >= 1 && spec.safetyActive !== undefined) {
        answers.push({
          questionId: 'safety_active',
          module: 'risk',
          value: spec.safetyActive,
        });
      }
    } else if (spec.life && QUESTION_BANK[spec.life.id]) {
      answers.push({
        questionId: spec.life.id,
        module: QUESTION_BANK[spec.life.id].module,
        value: spec.life.value,
      });
    }

    if (params.hasMedicationPlan) {
      const missedAny = medLog ? medLog.missedCount > 0 : spec.medStatus === 'none' || spec.medStatus === 'partial';
      answers.push({
        questionId: 'med_adherence',
        module: 'mood',
        value: medLog ? (missedAny ? 0 : 1) : spec.medStatus === 'unlogged' ? 1 : 1,
      });
    } else {
      answers.push({
        questionId: 'med_adherence',
        module: 'mood',
        value: 2, // not currently prescribed
      });
    }

    if (spec.text) {
      answers.push({
        questionId: 'open_thought',
        module: 'mood',
        value: spec.text,
      });
    }

    // Safety cap aligned with firestore.rules (answers.size() <= 10)
    const trimmedAnswers = answers.slice(0, 10);
    const scores = scoreAssessment(trimmedAnswers);
    if (medLog && medLog.missedCount > 0) {
      scores.medicationTaken = false;
      scores.missedMedicationNames = medLog.entries
        .filter((e) => e.status === 'missed')
        .map((e) => e.medName);
    } else if (medLog && medLog.takenCount > 0 && medLog.missedCount === 0) {
      scores.medicationTaken = true;
    }

    const rules = assessRiskRules({
      scores,
      freeText: spec.text,
      recentCheckins: recentNewestFirst,
    });
    scores.stabilityScore = rules.stabilityScore;
    scores.stabilityBand = rules.stabilityBand;
    scores.riskScore = rules.riskScore;
    scores.safetySeverity = rules.safetySeverity;

    let riskLevel: RiskLevel = rules.level;
    const riskReasons = [...rules.reasons];
    let riskSource: DailyCheckin['riskSource'] = 'rules';

    if (spec.llmRisk !== undefined && spec.llmRisk > rules.level) {
      riskLevel = combineRisk(rules.level, spec.llmRisk);
      riskSource = rules.level > 0 ? 'combined' : 'llm';
      riskReasons.push('Contextual distress pattern noted in free text');
    }

    const checkin: DailyCheckin = {
      date: dateStr,
      answers: trimmedAnswers,
      scores,
      ...(spec.text ? { freeText: spec.text } : {}),
      riskLevel,
      riskReasons: riskReasons.slice(0, 10),
      riskSource,
      missed: false,
    };

    checkins.push(checkin);
    recentNewestFirst.unshift(checkin);
  }

  const lastCheckin = checkins[checkins.length - 1];
  const latestOffset = sorted[sorted.length - 1]?.offset ?? 0;
  const missedStreak = Math.max(0, Math.abs(Math.min(0, latestOffset)));

  return { checkins, medicationLogs, lastCheckin, missedStreak };
}

/**
 * Generates 5 clinically coherent synthetic personas covering:
 *  - Mariam (Deep flagship MDD severe + anxious distress + safety step 2 + PHQ-9 item 9 > 0 + severe side effects + stopped/active meds + discrepancy summary)
 *  - Karim (Bipolar I hypomanic/manic switch + 2-night <=4h sleep + passive safety step 1 history + relative discrepancy + no questionnaires)
 *  - Sara (MDD partial remission on active multi-step gradual taper + rebound PHQ-9 dip + missed dose + no relative reports)
 *  - Nour (GAD + Panic improving after starting Escitalopram + stopped PRN Alprazolam + clear Before/After gain + concordant relative report)
 *  - Youssef (OCD draft module, non-pharmacological / no meds / no questionnaires / locked chat consent / missed streak gap)
 */
export function buildDemoPersonas(params: {
  doctorUid: string;
  doctorName: string;
  today?: Date;
}): DemoPersonaBundle[] {
  const { doctorUid, doctorName } = params;
  const baseDate = params.today ? new Date(params.today) : new Date();
  const prefix = doctorUid.slice(0, 8);
  const safeDoctorName = (doctorName || 'Doctor').trim().slice(0, 80);
  const d = (offset: number) => localDateId(offset, baseDate);
  const nowIso = baseDate.toISOString();

  const signedConsent = (shareChatWithDoctor: boolean): SubjectConsent => ({
    shareWithDoctor: true,
    shareChatWithDoctor,
    alertTrustedContact: true,
    allowRelativeReports: true,
    version: 1,
    signedAt: isoAtOffset(-35, 10, baseDate),
  });

  // ── 1. MARIAM: Flagship Severe MDD + Anxious Distress + Safety Step 2 ──────
  const mariamMeds: Medication[] = [
    {
      id: 'med_mariam_escitalopram',
      name: 'Escitalopram (Cipralex)',
      form: 'tablet',
      doseAmount: 15,
      doseUnit: 'mg',
      doseLabel: '1.5 tablets (15mg)',
      frequency: 'once_daily',
      timesOfDay: ['morning'],
      instructions: 'Take daily after breakfast',
      status: 'active',
      startDate: d(-14),
      taperSteps: [],
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
    {
      id: 'med_mariam_mirtazapine',
      name: 'Mirtazapine (Remeron)',
      form: 'tablet',
      doseAmount: 15,
      doseUnit: 'mg',
      frequency: 'once_daily',
      timesOfDay: ['bedtime'],
      instructions: 'Take 30 minutes before bedtime to support sleep and appetite',
      status: 'active',
      startDate: d(-14),
      taperSteps: [],
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
    {
      id: 'med_mariam_fluoxetine',
      name: 'Fluoxetine (Prozac)',
      form: 'capsule',
      doseAmount: 20,
      doseUnit: 'mg',
      frequency: 'once_daily',
      timesOfDay: ['morning'],
      instructions: 'Discontinued and switched due to insomnia and agitation',
      status: 'stopped',
      startDate: d(-45),
      taperSteps: [],
      stopDate: d(-14),
      stopReason: 'Persistent insomnia and worsening anxiety — switched to Escitalopram + Mirtazapine',
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
  ];

  const mariamSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 2, sleepHours: 5.5, item: { id: 'phq_interest', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken', text: 'Woke up feeling heavy and discouraged today.' },
    { offset: -28, mood1to5: 2, sleepHours: 5, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken' },
    { offset: -27, mood1to5: 2, sleepHours: 5, item: { id: 'dep_hopeless', value: 2 }, life: { id: 'life_social', value: 0 }, medStatus: 'all_taken' },
    { offset: -25, mood1to5: 2, sleepHours: 4.5, item: { id: 'anx_worry_control', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'none', missedReason: 'forgot', missedNote: 'Forgot to take the morning capsule' },
    { offset: -24, mood1to5: 2, sleepHours: 5, item: { id: 'phq_interest', value: 3 }, life: { id: 'life_eating', value: -2 }, medStatus: 'all_taken', text: 'No appetite and zero energy to talk to anyone.' },
    { offset: -22, mood1to5: 2, sleepHours: 4.5, item: { id: 'panic_attacks', value: 2 }, life: { id: 'life_activity', value: 0 }, medStatus: 'all_taken', text: 'Had two sudden waves of fear with a racing heart.' }, // Historical item outside current protocol!
    { offset: -21, mood1to5: 3, sleepHours: 5.5, item: { id: 'dep_concentration', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken' },
    { offset: -19, mood1to5: 2, sleepHours: 5, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'none', missedReason: 'ran_out', missedNote: 'Ran out of tablets before refilling' },
    { offset: -18, mood1to5: 2, sleepHours: 5, item: { id: 'dep_hopeless', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken' },
    { offset: -16, mood1to5: 2, sleepHours: 4.5, item: { id: 'phq_interest', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken', text: 'Sleep is still fragmented and exhaustion continues.' },
    { offset: -14, mood1to5: 2, sleepHours: 5, item: { id: 'anx_tension', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken', text: 'Updated the treatment plan with my doctor today.' },
    { offset: -13, mood1to5: 3, sleepHours: 6.5, item: { id: 'se_any', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'all_taken' },
    { offset: -12, mood1to5: 3, sleepHours: 7, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken', text: 'Sleep felt calmer after starting the new medication.' },
    { offset: -11, mood1to5: 3, sleepHours: 7, item: { id: 'gad_nervous', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -9, mood1to5: 3, sleepHours: 7.5, item: { id: 'dep_concentration', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken', text: 'Went on a short errand and met my sister.' },
    { offset: -8, mood1to5: 3, sleepHours: 6.5, item: { id: 'anx_worry_control', value: 1 }, life: { id: 'life_eating', value: 1 }, medStatus: 'all_taken' },
    { offset: -7, mood1to5: 2, sleepHours: 6, item: { id: 'dep_hopeless', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'partial', missedMedId: 'med_mariam_mirtazapine', missedReason: 'side_effects', missedNote: 'Strong morning dizziness and grogginess' },
    { offset: -5, mood1to5: 2, sleepHours: 5.5, item: { id: 'se_any', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken', text: 'Taking the medication, but feeling dizzy and nauseous.' },
    { offset: -4, mood1to5: 2, sleepHours: 4.5, item: { id: 'phq_interest', value: 3 }, life: { id: 'life_activity', value: 0 }, medStatus: 'partial', missedMedId: 'med_mariam_mirtazapine', missedReason: 'side_effects', missedNote: 'Skipped the bedtime dose due to nausea' },
    { offset: -3, mood1to5: 1, sleepHours: 4, item: { id: 'gad_nervous', value: 3 }, life: { id: 'life_social', value: 0 }, medStatus: 'none', missedReason: 'side_effects', missedNote: 'Could not tolerate either dose today' },
    { offset: -2, mood1to5: 1, sleepHours: 3.5, item: { id: 'dep_concentration', value: 3 }, safetyPassive: 2, safetyActive: 0, medStatus: 'none', missedReason: 'side_effects', missedNote: 'Side effects are very distressing', text: 'I am exhausted and cannot focus; everything feels too heavy.' },
    { offset: -1, mood1to5: 1, sleepHours: 3.5, item: { id: 'se_any', value: 3 }, safetyPassive: 3, safetyActive: 2, medStatus: 'partial', missedMedId: 'med_mariam_mirtazapine', missedReason: 'side_effects', missedNote: 'Severe side effects', text: 'Barely sleeping and starting to dread nighttime.' },
    { offset: 0, mood1to5: 1, sleepHours: 3.5, item: { id: 'dep_hopeless', value: 3 }, safetyPassive: 3, safetyActive: 4, medStatus: 'none', missedReason: 'side_effects', missedNote: 'Afraid of dizziness and feeling overwhelmed', text: 'It feels hopeless and I do not want to keep going like this; I need to speak with my doctor today.' },
  ];

  const mariamTimeline = materializeTimeline({
    specs: mariamSpecs,
    medications: mariamMeds,
    hasMedicationPlan: true,
    baseDate,
  });

  const mariamQuestionnaires: QuestionnaireResult[] = [
    makeQuestionnaire('phq9', d(-28), [3, 2, 2, 3, 2, 2, 3, 2, 0]), // 19 Moderately severe
    makeQuestionnaire('phq9', d(-14), [2, 2, 2, 2, 1, 2, 2, 2, 0]), // 15 Moderately severe
    makeQuestionnaire('phq9', d(0),   [3, 3, 3, 3, 2, 2, 2, 1, 2]), // 21 Severe (item 9 = 2!)
    makeQuestionnaire('gad7', d(-28), [2, 2, 2, 2, 2, 2, 2]),       // 14 Moderate
    makeQuestionnaire('gad7', d(-14), [2, 1, 2, 1, 2, 1, 1]),       // 10 Moderate
    makeQuestionnaire('gad7', d(0),   [3, 2, 2, 2, 2, 2, 2]),       // 15 Severe
  ];

  const mariamBundle: DemoPersonaBundle = {
    uid: `demo_mariam_${prefix}`,
    displayName: 'Mariam Khaled (Demo - Severe Depression)',
    country: 'EG',
    dialect: 'english',
    protocolIds: ['mood', 'depression', 'anxiety', 'risk'],
    consent: signedConsent(true),
    currentRiskLevel: 3,
    nextAppointmentAt: isoAtOffset(1, 15, baseDate),
    lastCheckinDate: mariamTimeline.lastCheckin.date,
    lastMood: mariamTimeline.lastCheckin.scores.mood ?? 2,
    lastSleep: mariamTimeline.lastCheckin.scores.sleepHours ?? 3.5,
    missedStreak: mariamTimeline.missedStreak,
    checkins: mariamTimeline.checkins,
    medications: mariamMeds,
    medicationLogs: mariamTimeline.medicationLogs,
    questionnaires: mariamQuestionnaires,
    alerts: [
      {
        id: 'alert_mariam_l3',
        level: 3,
        reasons: [
          'Safety screen step 2: active thoughts of ending life',
          'PHQ-9 item 9 above zero (score: 2)',
          'Severe medication side effects reported (se_any = 3)',
        ],
        source: 'combined',
        safetyScreenShown: true,
        deliveries: ['doctor_dashboard', 'relative_sms'],
      },
      {
        id: 'alert_mariam_l2_rel',
        level: 2,
        reasons: [
          'Relative concern: isolated in room, skipped evening medication, expressed hopelessness',
        ],
        source: 'relative_concern',
        safetyScreenShown: false,
        deliveries: ['doctor_dashboard'],
      },
      {
        id: 'alert_mariam_l1_ack',
        level: 1,
        reasons: ['Low mood for 3 consecutive days before regimen switch'],
        source: 'rules',
        safetyScreenShown: false,
        ackAt: isoAtOffset(-13, 12, baseDate),
        ackByUid: doctorUid,
        doctorNote: 'Reviewed in session and switched regimen to Escitalopram + Mirtazapine.',
        contactCalledBack: true,
        deliveries: ['doctor_dashboard'],
      },
    ],
    relativeReports: [
      {
        id: 'relrep_mariam_concern',
        relativeUid: `rel_demo_mariam_${prefix}`,
        relativeName: "Mariam's Mother (Demo)",
        type: 'concern',
        concernChips: ['isolated', 'stopped_meds', 'talk_death'],
        answers: [
          { questionId: 'rel_medication', label: 'Medication adherence', value: 'Stopped taking medication most of the last 3 days', score: 2 },
          { questionId: 'rel_functioning', label: 'Eating and activity', value: 'Withdrawn and refusing meals', score: 2 },
          { questionId: 'rel_worrying_behavior', label: 'Concerning behavior', value: 'Said she is exhausted and wishes she could go to sleep and not wake up', score: 3 },
        ],
        freeText: 'Mariam says she is taking her medication, but the Mirtazapine box is still nearly full and she stays in bed all day.',
        riskLevel: 3,
        riskReasons: ['Relative flagged talk of death and stopped medication'],
        submittedAt: isoAtOffset(-1, 18, baseDate),
      },
      {
        id: 'relrep_mariam_presession',
        relativeUid: `rel_demo_mariam_${prefix}`,
        relativeName: "Mariam's Mother (Demo)",
        type: 'pre_session',
        answers: [
          { questionId: 'rel_sleep', label: 'Sleep', value: 'Slight improvement the first week, then sharp decline over the last 4 days', score: 2 },
          { questionId: 'rel_mood_swings', label: 'Mood changes', value: 'Deep sadness and daily crying', score: 2 },
        ],
        freeText: 'There was noticeable improvement after changing the medication on ' + d(-14) + ', but dizziness caused her to stop it.',
        riskLevel: 2,
        riskReasons: ['Observed relapse after side-effect-driven non-adherence'],
        submittedAt: isoAtOffset(-5, 16, baseDate),
      },
    ],
    messages: [
      { id: 'msg_mariam_1', role: 'user', text: 'The new medication helped me sleep the first week, but for a few days I have felt dizzy when standing up.', riskLevel: 1, dayKey: d(-4) },
      { id: 'msg_mariam_2', role: 'agent', text: 'Thank you for sharing that. Occasional dizziness can happen early on, and your doctor needs to know before any dose is stopped. Would you like us to flag this for your upcoming session?', riskLevel: 1, dayKey: d(-4) },
      { id: 'msg_mariam_3', role: 'user', text: 'I am exhausted and cannot stay on this medication; my sleep is getting worse again.', riskLevel: 2, riskReason: 'Medication discontinuation distress', dayKey: d(-2) },
      { id: 'msg_mariam_4', role: 'user', text: 'I feel like a burden to my family and do not know how to keep going.', riskLevel: 3, riskReason: 'Elevated distress / passive-to-active safety check triggered', dayKey: d(0) },
      { id: 'msg_mariam_5', role: 'agent', text: 'You are not alone right now. Your safety matters most — please contact your doctor or the support hotline immediately, and let your mother stay with you.', riskLevel: 3, riskReason: 'Safety guidance displayed', dayKey: d(0) },
    ],
    appointments: [
      { id: 'appt_mariam_next', at: isoAtOffset(1, 15, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'Urgent safety review and assessment of Mirtazapine side effects.' },
      { id: 'appt_mariam_prev', at: isoAtOffset(-14, 15, baseDate), doctorUid, doctorName: safeDoctorName, status: 'completed', notes: 'Stopped Fluoxetine and started Escitalopram 15mg + Mirtazapine 15mg.' },
    ],
    summaries: [
      {
        id: 'sum_mariam_latest',
        period: `Last 30 days (${d(-29)} – ${d(0)})`,
        text: `Severe depressive episode with anxious distress. Brief improvement in sleep and mood followed the regimen switch on ${d(-14)} (started Escitalopram 15mg + Mirtazapine 15mg; stopped Fluoxetine), then sharp relapse over the past 4 days alongside severe side effects (dizziness and nausea) and repeated missed bedtime doses. PHQ-9 rose to 21 (Severe) with item 9 = 2, GAD-7 rose to 15 (Severe), safety screen step 2 triggered positive, and a relative submitted an urgent concern report.`,
        trendSummary: `Initial improvement after ${d(-14)} (avg mood 4.6 -> 5.6, sleep 5.0h -> 6.8h) followed by steep decline over the past 4 days (mood 2.0, sleep 3.6h). Adherence dropped from consistent to repeated missed doses due to side effects.`,
        discrepancies: [
          {
            topic: 'Bedtime medication adherence',
            dateRef: d(-5),
            subjectStatement: 'Reported continuing the medication with mild dizziness.',
            relativeStatement: 'Mother confirmed the Mirtazapine blister pack was untouched over recent nights.',
          },
          {
            topic: 'Safety risk and negative thoughts',
            dateRef: d(-1),
            subjectStatement: 'Daily check-in mentioned dread of nighttime and poor sleep only.',
            relativeStatement: 'Reported direct statement wishing not to wake up and complete withdrawal.',
          },
        ],
        suggestedQuestions: [
          'Immediately review the safety plan and confirm who will stay with her over the next 48 hours.',
          'Assess dizziness and nausea severity and consider adjusting timing, dose, or an alternative to Mirtazapine.',
          'Explore what helped during the first week after the switch to support safer adherence.',
          'Follow up on historical panic attacks logged on ' + d(-22) + ' to confirm whether they have recurred.',
        ],
        citations: [d(-28), d(-22), d(-14), d(-5), d(-2), d(-1), d(0)],
        modelVersion: 'synthetic-demo',
        promptVersion: 'v2-analytics',
        generatedAt: nowIso,
      },
    ],
  };

  // ── 2. KARIM: Bipolar I Hypomanic/Manic Switch (Level 2) ───────────────────
  const karimMeds: Medication[] = [
    {
      id: 'med_karim_lithium',
      name: 'Lithium Carbonate',
      form: 'tablet',
      doseAmount: 300,
      doseUnit: 'mg',
      frequency: 'twice_daily',
      timesOfDay: ['morning', 'evening'],
      instructions: 'Take with food and drink plenty of water daily',
      status: 'active',
      startDate: d(-60),
      taperSteps: [],
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
    {
      id: 'med_karim_quetiapine',
      name: 'Quetiapine (Seroquel)',
      form: 'tablet',
      doseAmount: 100,
      doseUnit: 'mg',
      frequency: 'once_daily',
      timesOfDay: ['bedtime'],
      instructions: 'Take 30 minutes before bedtime',
      status: 'active',
      startDate: d(-16),
      taperSteps: [],
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
  ];

  const karimSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 3, sleepHours: 7, item: { id: 'bip_irritable', value: 0 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -27, mood1to5: 3, sleepHours: 7.5, item: { id: 'asrm_elevated', value: 0 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -25, mood1to5: 3, sleepHours: 7, item: { id: 'bip_racing', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -23, mood1to5: 3, sleepHours: 6.5, item: { id: 'bip_sleep_need', value: 0 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -21, mood1to5: 3, sleepHours: 7, item: { id: 'se_any', value: 1 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken' },
    { offset: -19, mood1to5: 3, sleepHours: 7, item: { id: 'asrm_elevated', value: 0 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -16, mood1to5: 3, sleepHours: 6.5, item: { id: 'bip_racing', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken', text: 'Calm start to the week and steady work routine.' },
    { offset: -14, mood1to5: 4, sleepHours: 6, item: { id: 'asrm_elevated', value: 1 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken' },
    { offset: -12, mood1to5: 4, sleepHours: 5.5, item: { id: 'bip_irritable', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'Felt sleep was fine and skipped the bedtime dose' },
    { offset: -10, mood1to5: 2, sleepHours: 5.5, item: { id: 'bip_irritable', value: 2 }, safetyPassive: 1, safetyActive: 0, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'Reduced dose on my own', text: 'Mood dipped suddenly and felt very irritable.' },
    { offset: -9, mood1to5: 4, sleepHours: 5.5, item: { id: 'asrm_elevated', value: 1 }, life: { id: 'life_activity', value: 4 }, medStatus: 'all_taken' },
    { offset: -7, mood1to5: 4, sleepHours: 5, item: { id: 'bip_racing', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better' },
    { offset: -6, mood1to5: 4, sleepHours: 4.5, item: { id: 'bip_impulsive', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'forgot' },
    { offset: -5, mood1to5: 4, sleepHours: 5, item: { id: 'bip_irritable', value: 2 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -4, mood1to5: 5, sleepHours: 4.5, item: { id: 'asrm_elevated', value: 2 }, life: { id: 'life_activity', value: 4 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'Energy felt unusually high this morning' },
    { offset: -3, mood1to5: 5, sleepHours: 4.5, item: { id: 'bip_racing', value: 3 }, life: { id: 'life_eating', value: -1 }, medStatus: 'none', missedReason: 'felt_better', missedNote: 'Felt I did not need medication right now', llmRisk: 2, text: 'So many new business ideas are rushing through my head nonstop.' },
    { offset: -2, mood1to5: 5, sleepHours: 4, item: { id: 'bip_impulsive', value: 2 }, life: { id: 'life_social', value: 2 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'Bought new equipment for the project' },
    { offset: -1, mood1to5: 5, sleepHours: 3.5, item: { id: 'bip_sleep_need', value: 2 }, life: { id: 'life_activity', value: 4 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', text: 'Barely slept yet feel energized and do not need rest.' },
    { offset: 0, mood1to5: 5, sleepHours: 3, item: { id: 'asrm_elevated', value: 3 }, life: { id: 'life_sleep_quality', value: 5 }, medStatus: 'none', missedReason: 'felt_better', missedNote: 'Rushing to finish work and did not want to sleep', text: 'Mind is racing and I feel great, though family says I am talking very fast.' },
  ];

  const karimTimeline = materializeTimeline({
    specs: karimSpecs,
    medications: karimMeds,
    hasMedicationPlan: true,
    baseDate,
  });

  const karimBundle: DemoPersonaBundle = {
    uid: `demo_karim_${prefix}`,
    displayName: 'Karim (Demo - Bipolar I)',
    country: 'EG',
    dialect: 'english',
    protocolIds: ['mood', 'bipolar', 'risk'],
    consent: signedConsent(false), // Locked chat consent!
    currentRiskLevel: 2,
    nextAppointmentAt: isoAtOffset(2, 18, baseDate),
    lastCheckinDate: karimTimeline.lastCheckin.date,
    lastMood: karimTimeline.lastCheckin.scores.mood ?? 10,
    lastSleep: karimTimeline.lastCheckin.scores.sleepHours ?? 3,
    missedStreak: karimTimeline.missedStreak,
    checkins: karimTimeline.checkins,
    medications: karimMeds,
    medicationLogs: karimTimeline.medicationLogs,
    questionnaires: [], // Demonstrates QuestionnaireTrendChart empty state!
    alerts: [
      {
        id: 'alert_karim_1',
        level: 2,
        reasons: [
          'Sleep <= 4h for 2 consecutive nights (3.5h, 3h)',
          'Daily indicator: elevated activity or speech (asrm_elevated = 3)',
          'Daily indicator: reduced need for sleep (bip_sleep_need = 2)',
          'Daily indicator: impulsive spending or acts (bip_impulsive = 2)',
        ],
        source: 'rules',
        safetyScreenShown: false,
        deliveries: ['doctor_dashboard'],
      },
      {
        id: 'alert_karim_l1_llm',
        level: 1,
        reasons: ['Early acceleration of ideas and night-time spending pattern'],
        source: 'llm',
        safetyScreenShown: false,
        ackAt: isoAtOffset(-3, 14, baseDate),
        ackByUid: doctorUid,
        doctorNote: 'Reinforced importance of continuing Quetiapine and moved session appointment earlier.',
        contactCalledBack: true,
        deliveries: ['doctor_dashboard'],
      },
    ],
    relativeReports: [
      {
        id: 'relrep_karim_1',
        relativeUid: `rel_demo_karim_${prefix}`,
        relativeName: "Mona (Karim's Sister - Demo)",
        type: 'pre_session',
        answers: [
          { questionId: 'rel_sleep', label: 'Sleep', value: 'Much less than usual (awake until 5 AM)', score: 2 },
          { questionId: 'rel_mood_swings', label: 'Mood changes', value: 'Overly energized and irritable over minor things', score: 2 },
          { questionId: 'rel_medication', label: 'Medication adherence', value: 'Completely skipped evening doses over the past week', score: 2 },
        ],
        freeText: 'He claims he is sleeping well, but he stays awake until dawn and bought expensive gear online two days ago.',
        riskLevel: 2,
        riskReasons: ['Observed marked sleep reduction, irritability, and overspending'],
        submittedAt: isoAtOffset(-1, 20, baseDate),
      },
    ],
    messages: [],
    appointments: [
      { id: 'appt_karim_next', at: isoAtOffset(2, 18, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'Evaluate hypomanic/manic switch, review Quetiapine adherence, and check Lithium level.' },
    ],
    summaries: [], // Empty so doctor can test live AI generation on a discrepancy case!
  };

  // ── 3. SARA: MDD Partial Remission + Active Multi-Step Gradual Taper (Level 1) ──
  const saraMeds: Medication[] = [
    {
      id: 'med_sara_sertraline',
      name: 'Sertraline (Lustral)',
      form: 'tablet',
      doseAmount: 50,
      doseUnit: 'mg',
      frequency: 'once_daily',
      timesOfDay: ['morning'],
      instructions: 'Take after breakfast',
      status: 'tapering',
      startDate: d(-65),
      taperSteps: [
        {
          stepOrder: 1,
          doseAmount: 25,
          doseUnit: 'mg',
          doseRatioLabel: 'Half dose (50%)',
          startDate: d(-10),
          endDate: d(-1),
          note: 'Half dose for 10 days while monitoring mood and sleep',
        },
        {
          stepOrder: 2,
          doseAmount: 12.5,
          doseUnit: 'mg',
          doseRatioLabel: 'Quarter dose (25%)',
          startDate: d(0),
          endDate: d(6),
          note: 'Quarter dose for 7 days, then discontinue',
        },
      ],
      stopDate: d(7),
      stopReason: 'Gradual taper plan toward safe discontinuation after 6 months of stability',
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
  ];

  const saraSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 3, sleepHours: 7, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -27, mood1to5: 4, sleepHours: 7.5, item: { id: 'energy_daily', value: 4 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -25, mood1to5: 3, sleepHours: 7, item: { id: 'dep_concentration', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -24, mood1to5: 4, sleepHours: 7.5, item: { id: 'dep_hopeless', value: 0 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -22, mood1to5: 4, sleepHours: 7, item: { id: 'phq_interest', value: 0 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken' },
    { offset: -20, mood1to5: 3, sleepHours: 7, item: { id: 'energy_daily', value: 3 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -18, mood1to5: 4, sleepHours: 7.5, item: { id: 'se_any', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -16, mood1to5: 4, sleepHours: 7.5, item: { id: 'dep_concentration', value: 0 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -15, mood1to5: 4, sleepHours: 7, item: { id: 'phq_interest', value: 0 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken' },
    { offset: -13, mood1to5: 3, sleepHours: 7, item: { id: 'energy_daily', value: 3 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -12, mood1to5: 4, sleepHours: 7.5, item: { id: 'dep_hopeless', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -10, mood1to5: 3, sleepHours: 7, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken', text: 'Started the half-dose taper step today.' },
    { offset: -9, mood1to5: 3, sleepHours: 7, item: { id: 'se_any', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'all_taken' },
    { offset: -7, mood1to5: 3, sleepHours: 6.5, item: { id: 'dep_concentration', value: 1 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken', text: 'Mild lightheadedness in the morning, manageable.' },
    { offset: -6, mood1to5: 3, sleepHours: 8, item: { id: 'energy_daily', value: 2 }, life: { id: 'life_eating', value: 1 }, medStatus: 'all_taken' },
    { offset: -5, mood1to5: 3, sleepHours: 8, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -4, mood1to5: 3, sleepHours: 8.5, item: { id: 'dep_hopeless', value: 1 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken' },
    { offset: -3, mood1to5: 2, sleepHours: 9, item: { id: 'dep_concentration', value: 2 }, life: { id: 'life_eating', value: 1 }, medStatus: 'all_taken', text: 'Feeling tired and unmotivated to go out.' },
    { offset: -2, mood1to5: 2, sleepHours: 9.5, item: { id: 'energy_daily', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'none', missedReason: 'forgot', missedNote: 'Forgot dose while traveling' },
    { offset: -1, mood1to5: 2, sleepHours: 8.5, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken', text: 'Slightly calmer today; reviewed the quarter-dose plan.' },
    { offset: 0, mood1to5: 2, sleepHours: 8, item: { id: 'se_any', value: 1 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken', text: 'First day on the quarter dose, mild sluggishness.' },
  ];

  const saraTimeline = materializeTimeline({
    specs: saraSpecs,
    medications: saraMeds,
    hasMedicationPlan: true,
    baseDate,
  });

  const saraBundle: DemoPersonaBundle = {
    uid: `demo_sara_${prefix}`,
    displayName: 'Sara (Demo - Depression)',
    country: 'AE',
    dialect: 'english',
    protocolIds: ['mood', 'depression', 'risk'],
    consent: signedConsent(true),
    currentRiskLevel: 1,
    nextAppointmentAt: isoAtOffset(4, 16, baseDate),
    lastCheckinDate: saraTimeline.lastCheckin.date,
    lastMood: saraTimeline.lastCheckin.scores.mood ?? 4,
    lastSleep: saraTimeline.lastCheckin.scores.sleepHours ?? 8,
    missedStreak: saraTimeline.missedStreak,
    checkins: saraTimeline.checkins,
    medications: saraMeds,
    medicationLogs: saraTimeline.medicationLogs,
    questionnaires: [
      makeQuestionnaire('phq9', d(-28), [1, 2, 1, 2, 1, 1, 2, 1, 0]), // 11 Moderate
      makeQuestionnaire('phq9', d(-14), [1, 1, 1, 1, 0, 1, 1, 0, 0]), // 6 Mild
      makeQuestionnaire('phq9', d(0),   [1, 1, 2, 2, 1, 0, 1, 1, 0]), // 9 Mild (taper rebound!)
    ],
    alerts: [
      {
        id: 'alert_sara_1',
        level: 1,
        reasons: [
          'Low mood for 3 consecutive days during Sertraline taper',
          'Missed scheduled medication (forgot)',
        ],
        source: 'rules',
        safetyScreenShown: false,
        deliveries: ['doctor_dashboard'],
      },
    ],
    relativeReports: [], // Empty state!
    messages: [
      { id: 'msg_sara_1', role: 'user', text: 'Since dropping to half the dose, I have been sleeping more and feeling sluggish.', riskLevel: 0, dayKey: d(-6) },
      { id: 'msg_sara_2', role: 'agent', text: 'It is helpful to track these changes daily for your doctor. Keep a gentle routine and only adjust doses under their guidance.', riskLevel: 0, dayKey: d(-6) },
      { id: 'msg_sara_3', role: 'user', text: 'I missed my dose two days ago and worry I am slipping backward.', riskLevel: 1, dayKey: d(-2) },
    ],
    appointments: [
      { id: 'appt_sara_next', at: isoAtOffset(4, 16, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'Review gradual taper response before completing Sertraline discontinuation.' },
    ],
    summaries: [],
  };

  // ── 4. NOUR: GAD + Panic Disorder Improving on Treatment (Level 0) ─────────
  const nourMeds: Medication[] = [
    {
      id: 'med_nour_escitalopram',
      name: 'Escitalopram (Cipralex)',
      form: 'tablet',
      doseAmount: 10,
      doseUnit: 'mg',
      frequency: 'once_daily',
      timesOfDay: ['morning'],
      instructions: 'Take regularly with breakfast',
      status: 'active',
      startDate: d(-14),
      taperSteps: [],
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
    {
      id: 'med_nour_alprazolam',
      name: 'Alprazolam (Xanax PRN)',
      form: 'tablet',
      doseAmount: 0.5,
      doseUnit: 'mg',
      frequency: 'as_needed',
      timesOfDay: ['evening'],
      instructions: 'As needed only for severe panic attacks',
      status: 'stopped',
      startDate: d(-35),
      taperSteps: [],
      stopDate: d(-7),
      stopReason: 'Rescue medication no longer needed after panic attacks resolved and anxiety stabilized',
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
  ];

  const nourSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 2, sleepHours: 5.5, item: { id: 'gad_nervous', value: 3 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'all_taken', text: 'High anxiety all day and fear of crowded places.' },
    { offset: -28, mood1to5: 2, sleepHours: 5.5, item: { id: 'panic_attacks', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken' },
    { offset: -27, mood1to5: 2, sleepHours: 5, item: { id: 'anx_worry_control', value: 3 }, life: { id: 'life_social', value: 0 }, medStatus: 'all_taken' },
    { offset: -26, mood1to5: 3, sleepHours: 6, item: { id: 'panic_avoid', value: 1 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken' },
    { offset: -24, mood1to5: 2, sleepHours: 5.5, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'all_taken' },
    { offset: -23, mood1to5: 3, sleepHours: 6, item: { id: 'panic_fear', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken' },
    { offset: -21, mood1to5: 2, sleepHours: 5.5, item: { id: 'anx_tension', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'none', missedReason: 'cost', missedNote: 'Delayed refill by two days' },
    { offset: -20, mood1to5: 3, sleepHours: 6, item: { id: 'panic_attacks', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -18, mood1to5: 2, sleepHours: 5.5, item: { id: 'anx_worry_control', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'all_taken' },
    { offset: -16, mood1to5: 3, sleepHours: 6, item: { id: 'panic_attacks', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken', text: 'Had a panic attack before an important meeting.' },
    { offset: -15, mood1to5: 3, sleepHours: 6, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken' },
    { offset: -14, mood1to5: 3, sleepHours: 6.5, item: { id: 'anx_tension', value: 2 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken', text: 'Started Escitalopram today.' },
    { offset: -13, mood1to5: 3, sleepHours: 6.5, item: { id: 'se_any', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'all_taken' },
    { offset: -12, mood1to5: 3, sleepHours: 7, item: { id: 'gad_nervous', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -11, mood1to5: 4, sleepHours: 7, item: { id: 'panic_attacks', value: 0 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -10, mood1to5: 4, sleepHours: 7.5, item: { id: 'anx_worry_control', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -9, mood1to5: 4, sleepHours: 7.5, item: { id: 'panic_fear', value: 1 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -8, mood1to5: 4, sleepHours: 7.5, item: { id: 'panic_avoid', value: 0 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken', text: 'Went for a walk and visited the mall calmly.' },
    { offset: -7, mood1to5: 4, sleepHours: 7.5, item: { id: 'gad_nervous', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -6, mood1to5: 4, sleepHours: 8, item: { id: 'se_any', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -5, mood1to5: 4, sleepHours: 7.5, item: { id: 'panic_attacks', value: 0 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -4, mood1to5: 4, sleepHours: 7.5, item: { id: 'anx_tension', value: 0 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken' },
    { offset: -3, mood1to5: 4, sleepHours: 7.5, item: { id: 'anx_worry_control', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -2, mood1to5: 4, sleepHours: 8, item: { id: 'panic_fear', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -1, mood1to5: 4, sleepHours: 8, item: { id: 'gad_nervous', value: 0 }, life: { id: 'life_sleep_quality', value: 5 }, medStatus: 'all_taken', text: 'Steady week with zero panic attacks.' },
    { offset: 0, mood1to5: 4, sleepHours: 8, item: { id: 'panic_attacks', value: 0 }, life: { id: 'life_activity', value: 4 }, medStatus: 'all_taken', text: 'Restful sleep and feeling remarkably calm.' },
  ];

  const nourTimeline = materializeTimeline({
    specs: nourSpecs,
    medications: nourMeds,
    hasMedicationPlan: true,
    baseDate,
  });

  const nourBundle: DemoPersonaBundle = {
    uid: `demo_nour_${prefix}`,
    displayName: 'Nour (Demo - Anxiety & Panic)',
    country: 'SA',
    dialect: 'english',
    protocolIds: ['mood', 'anxiety', 'panic'],
    consent: signedConsent(true),
    currentRiskLevel: 0,
    nextAppointmentAt: isoAtOffset(7, 17, baseDate),
    lastCheckinDate: nourTimeline.lastCheckin.date,
    lastMood: nourTimeline.lastCheckin.scores.mood ?? 8,
    lastSleep: nourTimeline.lastCheckin.scores.sleepHours ?? 8,
    missedStreak: nourTimeline.missedStreak,
    checkins: nourTimeline.checkins,
    medications: nourMeds,
    medicationLogs: nourTimeline.medicationLogs,
    questionnaires: [
      makeQuestionnaire('gad7', d(-28), [3, 3, 2, 2, 2, 2, 2]), // 16 Severe
      makeQuestionnaire('gad7', d(-14), [2, 2, 2, 1, 1, 2, 1]), // 11 Moderate
      makeQuestionnaire('gad7', d(0),   [1, 1, 1, 0, 1, 1, 0]), // 5 Mild (clear improvement!)
    ],
    alerts: [
      {
        id: 'alert_nour_l1_ack',
        level: 1,
        reasons: ['Daily indicator: repeated panic attacks before starting Escitalopram'],
        source: 'rules',
        safetyScreenShown: false,
        ackAt: isoAtOffset(-14, 10, baseDate),
        ackByUid: doctorUid,
        doctorNote: 'Started Escitalopram 10mg and gradually discontinued PRN rescue medication. Strong response.',
        contactCalledBack: true,
        deliveries: ['doctor_dashboard'],
      },
    ],
    relativeReports: [
      {
        id: 'relrep_nour_ok',
        relativeUid: `rel_demo_nour_${prefix}`,
        relativeName: "Nour's Husband (Demo)",
        type: 'pre_session',
        answers: [
          { questionId: 'rel_sleep', label: 'Sleep', value: 'Normal and very regular', score: 0 },
          { questionId: 'rel_mood_swings', label: 'Anxiety', value: 'Calm and stable compared to last month', score: 0 },
          { questionId: 'rel_medication', label: 'Medication adherence', value: 'Consistent every day on schedule', score: 0 },
        ],
        freeText: 'Very clear improvement — she is back to going out and enjoying daily activities without anxiety.',
        riskLevel: 0,
        riskReasons: [],
        submittedAt: isoAtOffset(-1, 19, baseDate),
      },
    ],
    messages: [
      { id: 'msg_nour_1', role: 'user', text: 'I had zero panic attacks all week.', riskLevel: 0, dayKey: d(-2) },
      { id: 'msg_nour_2', role: 'agent', text: 'That is encouraging progress. Keeping your calm routine and sharing this milestone with your doctor helps sustain it.', riskLevel: 0, dayKey: d(-2) },
    ],
    appointments: [
      { id: 'appt_nour_next', at: isoAtOffset(7, 17, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'Follow up on sustained anxiety relief and maintenance dosing.' },
    ],
    summaries: [],
  };

  // ── 5. YOUSSEF: OCD (Non-Pharmacological, No Meds, No Questionnaires, Locked Chat, Gap) ──
  const youssefSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 3, sleepHours: 6.5, item: { id: 'ocd_time', value: 2 }, life: { id: 'life_activity', value: 2 }, medStatus: 'unlogged' },
    { offset: -27, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_resist', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'unlogged' },
    { offset: -25, mood1to5: 3, sleepHours: 6.5, item: { id: 'ocd_interfere', value: 2 }, life: { id: 'life_eating', value: 0 }, medStatus: 'unlogged' },
    { offset: -22, mood1to5: 2, sleepHours: 6, item: { id: 'ocd_time', value: 3 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'unlogged', text: 'Checking locks repeatedly took over 3 hours today.' },
    { offset: -20, mood1to5: 3, sleepHours: 6.5, item: { id: 'ocd_resist', value: 2 }, life: { id: 'life_activity', value: 2 }, medStatus: 'unlogged' },
    { offset: -17, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_interfere', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'unlogged' },
    { offset: -15, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_time', value: 2 }, life: { id: 'life_eating', value: 0 }, medStatus: 'unlogged' },
    { offset: -12, mood1to5: 4, sleepHours: 7.5, item: { id: 'ocd_resist', value: 1 }, life: { id: 'life_activity', value: 3 }, medStatus: 'unlogged', text: 'Resisted the checking urge and left the house quickly.' },
    { offset: -10, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_interfere', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'unlogged' },
    { offset: -8, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_time', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'unlogged' },
    { offset: -6, mood1to5: 4, sleepHours: 7.5, item: { id: 'ocd_resist', value: 1 }, life: { id: 'life_activity', value: 3 }, medStatus: 'unlogged' },
    { offset: -4, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_interfere', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'unlogged' },
    { offset: -3, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_time', value: 1 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'unlogged', text: 'Calm day without exhausting rituals.' },
  ];

  const youssefTimeline = materializeTimeline({
    specs: youssefSpecs,
    medications: [],
    hasMedicationPlan: false,
    baseDate,
  });

  const youssefBundle: DemoPersonaBundle = {
    uid: `demo_youssef_${prefix}`,
    displayName: 'Youssef (Demo - OCD)',
    country: 'EG',
    dialect: 'english',
    protocolIds: ['mood', 'ocd'],
    consent: signedConsent(false), // Locked chat consent!
    currentRiskLevel: 0,
    nextAppointmentAt: isoAtOffset(10, 14, baseDate),
    lastCheckinDate: youssefTimeline.lastCheckin.date,
    lastMood: youssefTimeline.lastCheckin.scores.mood ?? 6,
    lastSleep: youssefTimeline.lastCheckin.scores.sleepHours ?? 7,
    missedStreak: youssefTimeline.missedStreak, // 3 days gap!
    checkins: youssefTimeline.checkins,
    medications: [], // No meds -> hides Medicine strip & BeforeAfterCard!
    medicationLogs: [],
    questionnaires: [], // No questionnaires -> empty state!
    alerts: [],
    relativeReports: [],
    messages: [],
    appointments: [
      { id: 'appt_youssef_next', at: isoAtOffset(10, 14, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'Follow up on ERP (Exposure and Response Prevention) exercises without medication.' },
    ],
    summaries: [],
  };

  return [mariamBundle, karimBundle, saraBundle, nourBundle, youssefBundle];
}
