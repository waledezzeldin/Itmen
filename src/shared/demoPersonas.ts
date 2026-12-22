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
  safetyPassive?: 0 | 1;
  safetyActive?: 0 | 1;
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
      if (spec.safetyPassive === 1 && spec.safetyActive !== undefined) {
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
      doseLabel: 'قرص ونص (15mg)',
      frequency: 'once_daily',
      timesOfDay: ['morning'],
      instructions: 'بعد الفطار يوميًا',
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
      instructions: 'قبل النوم بنصف ساعة للمساعدة على النوم والشهية',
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
      instructions: 'أُوقف واستُبدل بسبب الأرق والتوتر',
      status: 'stopped',
      startDate: d(-45),
      taperSteps: [],
      stopDate: d(-14),
      stopReason: 'أرق مستمر وزيادة القلق — التحويل إلى Escitalopram + Mirtazapine',
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
  ];

  const mariamSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 2, sleepHours: 5.5, item: { id: 'phq_interest', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken', text: 'صحيت متضايقة وحاسة بتقل في اليوم.' },
    { offset: -28, mood1to5: 2, sleepHours: 5, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken' },
    { offset: -27, mood1to5: 2, sleepHours: 5, item: { id: 'dep_hopeless', value: 2 }, life: { id: 'life_social', value: 0 }, medStatus: 'all_taken' },
    { offset: -25, mood1to5: 2, sleepHours: 4.5, item: { id: 'anx_worry_control', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'none', missedReason: 'forgot', missedNote: 'نسيت آخد الكبسولة الصبح' },
    { offset: -24, mood1to5: 2, sleepHours: 5, item: { id: 'phq_interest', value: 3 }, life: { id: 'life_eating', value: -2 }, medStatus: 'all_taken', text: 'نفسي مسدودة ومليش طاقة أتكلم.' },
    { offset: -22, mood1to5: 2, sleepHours: 4.5, item: { id: 'panic_attacks', value: 2 }, life: { id: 'life_activity', value: 0 }, medStatus: 'all_taken', text: 'جالي خوف مفاجئ مرتين ودقات قلب سريعة.' }, // Historical item outside current protocol!
    { offset: -21, mood1to5: 3, sleepHours: 5.5, item: { id: 'dep_concentration', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken' },
    { offset: -19, mood1to5: 2, sleepHours: 5, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'none', missedReason: 'ran_out', missedNote: 'العلبة خلصت قبل ما أجيب غيرها' },
    { offset: -18, mood1to5: 2, sleepHours: 5, item: { id: 'dep_hopeless', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken' },
    { offset: -16, mood1to5: 2, sleepHours: 4.5, item: { id: 'phq_interest', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken', text: 'لسه النوم مقطع والتعب مستمر.' },
    { offset: -14, mood1to5: 2, sleepHours: 5, item: { id: 'anx_tension', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken', text: 'اليوم غيرنا الخطة العلاجية مع الدكتور.' },
    { offset: -13, mood1to5: 3, sleepHours: 6.5, item: { id: 'se_any', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'all_taken' },
    { offset: -12, mood1to5: 3, sleepHours: 7, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken', text: 'النوم أهدى شوية بعد الدواء الجديد.' },
    { offset: -11, mood1to5: 3, sleepHours: 7, item: { id: 'gad_nervous', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -9, mood1to5: 3, sleepHours: 7.5, item: { id: 'dep_concentration', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken', text: 'نزلت مشوار قصير وقابلت أختي.' },
    { offset: -8, mood1to5: 3, sleepHours: 6.5, item: { id: 'anx_worry_control', value: 1 }, life: { id: 'life_eating', value: 1 }, medStatus: 'all_taken' },
    { offset: -7, mood1to5: 2, sleepHours: 6, item: { id: 'dep_hopeless', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'partial', missedMedId: 'med_mariam_mirtazapine', missedReason: 'side_effects', missedNote: 'دوخة وتقل جامد الصبح' },
    { offset: -5, mood1to5: 2, sleepHours: 5.5, item: { id: 'se_any', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken', text: 'باخد الدوا بس حاسة بدوخة وغثيان.' },
    { offset: -4, mood1to5: 2, sleepHours: 4.5, item: { id: 'phq_interest', value: 3 }, life: { id: 'life_activity', value: 0 }, medStatus: 'partial', missedMedId: 'med_mariam_mirtazapine', missedReason: 'side_effects', missedNote: 'وقفت قرص بالليل عشان الغثيان' },
    { offset: -3, mood1to5: 1, sleepHours: 4, item: { id: 'gad_nervous', value: 3 }, life: { id: 'life_social', value: 0 }, medStatus: 'none', missedReason: 'side_effects', missedNote: 'مقدرتش آخد ولا قرص النهارده' },
    { offset: -2, mood1to5: 1, sleepHours: 3.5, item: { id: 'dep_concentration', value: 3 }, safetyPassive: 1, safetyActive: 0, medStatus: 'none', missedReason: 'side_effects', missedNote: 'الأعراض الجانبية مضايقاني جدًا', text: 'تعبت ومش قادرة أركز، الدنيا تقيلة عليا.' },
    { offset: -1, mood1to5: 1, sleepHours: 3.5, item: { id: 'se_any', value: 3 }, safetyPassive: 1, safetyActive: 0, medStatus: 'partial', missedMedId: 'med_mariam_mirtazapine', missedReason: 'side_effects', missedNote: 'أعراض جانبية شديدة', text: 'مش بنام خالص وبقيت أخاف من الليل.' },
    { offset: 0, mood1to5: 1, sleepHours: 3.5, item: { id: 'dep_hopeless', value: 3 }, safetyPassive: 1, safetyActive: 1, medStatus: 'none', missedReason: 'side_effects', missedNote: 'خايفة من الدوخة وتعبانة نفسيًا', text: 'حاسة مفيش فايدة ومش عايزة أكمل كده، محتاجة أتكلم مع الدكتور النهارده.' },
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
    displayName: 'مريم خالد (حالة افتراضية - اكتئاب حاد)',
    country: 'EG',
    dialect: 'egyptian',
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
        doctorNote: 'تمت مراجعة الحالة في الجلسة وتحويلها إلى Escitalopram + Mirtazapine.',
        contactCalledBack: true,
        deliveries: ['doctor_dashboard'],
      },
    ],
    relativeReports: [
      {
        id: 'relrep_mariam_concern',
        relativeUid: `rel_demo_mariam_${prefix}`,
        relativeName: 'والدة مريم (حالة افتراضية)',
        type: 'concern',
        concernChips: ['isolated', 'stopped_meds', 'talk_death'],
        answers: [
          { questionId: 'rel_medication', label: 'الالتزام بالدواء', value: 'وقّفت الدواء تقريبًا آخر ٣ أيام', score: 2 },
          { questionId: 'rel_functioning', label: 'الأكل والنشاط', value: 'منعزلة ورافضة الأكل', score: 2 },
          { questionId: 'rel_worrying_behavior', label: 'تصرف مقلق', value: 'قالت إنها تعبانة ونفسها تنام ومتصحاش', score: 3 },
        ],
        freeText: 'مريم بتقول إنها بتاخد الدواء، لكن علبة Mirtazapine لسه مليانة وبتقضي اليوم في السرير.',
        riskLevel: 3,
        riskReasons: ['Relative flagged talk of death and stopped medication'],
        submittedAt: isoAtOffset(-1, 18, baseDate),
      },
      {
        id: 'relrep_mariam_presession',
        relativeUid: `rel_demo_mariam_${prefix}`,
        relativeName: 'والدة مريم (حالة افتراضية)',
        type: 'pre_session',
        answers: [
          { questionId: 'rel_sleep', label: 'النوم', value: 'تحسن بسيط أول أسبوع ثم تراجع شديد آخر ٤ أيام', score: 2 },
          { questionId: 'rel_mood_swings', label: 'تقلبات المزاج', value: 'حزن عميق وبكاء يومي', score: 2 },
        ],
        freeText: 'كان في تحسن واضح بعد تغيير الدواء يوم ' + d(-14) + ' لكن الدوخة خلتها تبطّله.',
        riskLevel: 2,
        riskReasons: ['Observed relapse after side-effect-driven non-adherence'],
        submittedAt: isoAtOffset(-5, 16, baseDate),
      },
    ],
    messages: [
      { id: 'msg_mariam_1', role: 'user', text: 'الدواء الجديد كان مريحني في النوم أول أسبوع، بس من كام يوم بدوخ أول ما أقوم.', riskLevel: 1, dayKey: d(-4) },
      { id: 'msg_mariam_2', role: 'agent', text: 'شكرًا إنك شاركتيني ده. الدوخة العرضية من أعراض البداية اللي لازم الدكتور يعرفها قبل ما توقفي أي جرعة بنفسك. تحبي نسجل ده في متابعتك للجلسة الجاية؟', riskLevel: 1, dayKey: d(-4) },
      { id: 'msg_mariam_3', role: 'user', text: 'أنا تعبت ومش قادرة أكمل الدوا ده، والنوم رجع أسوأ.', riskLevel: 2, riskReason: 'Medication discontinuation distress', dayKey: d(-2) },
      { id: 'msg_mariam_4', role: 'user', text: 'حاسة إني حمل على البيت ومش عارفة أستمر.', riskLevel: 3, riskReason: 'Elevated distress / passive-to-active safety check triggered', dayKey: d(0) },
      { id: 'msg_mariam_5', role: 'agent', text: 'أنا معاكِ ومش لوحدك دلوقتي. الأهم إنك تكوني بأمان — من فضلك تواصلي فورًا مع طبيبك أو خط الدعم أو خلي والدتك جنبك دلوقتي.', riskLevel: 3, riskReason: 'Safety guidance displayed', dayKey: d(0) },
    ],
    appointments: [
      { id: 'appt_mariam_next', at: isoAtOffset(1, 15, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'مراجعة عاجلة للأمان وتقييم الأعراض الجانبية لـ Mirtazapine.' },
      { id: 'appt_mariam_prev', at: isoAtOffset(-14, 15, baseDate), doctorUid, doctorName: safeDoctorName, status: 'completed', notes: 'إيقاف Fluoxetine وبدء Escitalopram 15mg + Mirtazapine 15mg.' },
    ],
    summaries: [
      {
        id: 'sum_mariam_latest',
        period: `آخر 30 يوم (${d(-29)} – ${d(0)})`,
        text: `حالة اكتئاب حاد مصحوبة بقلق شديد. لوحظ تحسن مؤقت في النوم والمزاج خلال الأيام التالية لتغيير العلاج يوم ${d(-14)} (بدء Escitalopram 15mg + Mirtazapine 15mg وإيقاف Fluoxetine)، تلاه انتكاس سريع آخر ٤ أيام بالتزامن مع ظهور أعراض جانبية شديدة (دوخة وغثيان) وتوقف متكرر عن الجرعة المسائية. ارتفع مقياس PHQ-9 إلى 21 (شديد) مع تسجيل البند 9 بقيمة 2، وارتفع GAD-7 إلى 15، كما أظهر فحص الأمان الخطوة الثانية إيجابية مع بلاغ قلق من الأسرة.`,
        trendSummary: `تحسن أولي بعد ${d(-14)} (متوسط المزاج 4.6 → 5.6 والنوم 5.0س → 6.8س) أعقبه هبوط حاد آخر ٤ أيام (المزاج 2.0، النوم 3.6س). التزام الدواء تراجع من منتظم إلى تفويت متكرر بسبب الأعراض الجانبية.`,
        discrepancies: [
          {
            topic: 'الالتزام بالجرعة المسائية',
            dateRef: d(-5),
            subjectStatement: 'أفادت بأنها مستمرة على الدواء مع دوخة خفيفة.',
            relativeStatement: 'أكدت الأم أن علبة Mirtazapine لم يُسحب منها أقراص آخر أيام.',
          },
          {
            topic: 'درجة الأمان والأفكار السلبية',
            dateRef: d(-1),
            subjectStatement: 'ذكرت في التسجيل اليومي عدم الرغبة في النوم أو الخوف من الليل فقط.',
            relativeStatement: 'أبلغت عن تصريح مباشر بأنها تتمنى ألا تستيقظ وطلب انعزال تام.',
          },
        ],
        suggestedQuestions: [
          'تقييم فوري لخطة الأمان الحالية ومن يتواجد معها بالمنزل خلال الـ ٤٨ ساعة القادمة.',
          'مراجعة شدة الدوخة والغثيان والنظر في بديل أو تعديل توقيت/جرعة Mirtazapine.',
          'استكشاف ما الذي ساعدها في الأسبوع الأول بعد تغيير العلاج وكيف يمكن دعم الالتزام.',
          'مراجعة نوبات الهلع التاريخية المسجلة يوم ' + d(-22) + ' للتأكد من عدم تكررها.',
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
      instructions: 'مع الأكل وشرب ماء كفاية يوميًا',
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
      instructions: 'قبل النوم بنصف ساعة',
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
    { offset: -16, mood1to5: 3, sleepHours: 6.5, item: { id: 'bip_racing', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken', text: 'الأسبوع بدأ هادي والشغل منتظم.' },
    { offset: -14, mood1to5: 4, sleepHours: 6, item: { id: 'asrm_elevated', value: 1 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken' },
    { offset: -12, mood1to5: 4, sleepHours: 5.5, item: { id: 'bip_irritable', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'حاسس إن نومي تمام ومش محتاجه' },
    { offset: -10, mood1to5: 2, sleepHours: 5.5, item: { id: 'bip_irritable', value: 2 }, safetyPassive: 1, safetyActive: 0, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'قللته من نفسي', text: 'مودي اتقلب فجأة وكنت مضايق.' },
    { offset: -9, mood1to5: 4, sleepHours: 5.5, item: { id: 'asrm_elevated', value: 1 }, life: { id: 'life_activity', value: 4 }, medStatus: 'all_taken' },
    { offset: -7, mood1to5: 4, sleepHours: 5, item: { id: 'bip_racing', value: 2 }, life: { id: 'life_eating', value: -1 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better' },
    { offset: -6, mood1to5: 4, sleepHours: 4.5, item: { id: 'bip_impulsive', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'forgot' },
    { offset: -5, mood1to5: 4, sleepHours: 5, item: { id: 'bip_irritable', value: 2 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -4, mood1to5: 5, sleepHours: 4.5, item: { id: 'asrm_elevated', value: 2 }, life: { id: 'life_activity', value: 4 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'طاقتي عالية جدًا الصبح' },
    { offset: -3, mood1to5: 5, sleepHours: 4.5, item: { id: 'bip_racing', value: 3 }, life: { id: 'life_eating', value: -1 }, medStatus: 'none', missedReason: 'felt_better', missedNote: 'حسيت إني مش محتاج دوا دلوقتي', llmRisk: 2, text: 'أفكار مشاريع جديدة كتير بتيجي ورا بعض.' },
    { offset: -2, mood1to5: 5, sleepHours: 4, item: { id: 'bip_impulsive', value: 2 }, life: { id: 'life_social', value: 2 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', missedNote: 'اشتريت أجهزة جديدة للمشروع' },
    { offset: -1, mood1to5: 5, sleepHours: 3.5, item: { id: 'bip_sleep_need', value: 2 }, life: { id: 'life_activity', value: 4 }, medStatus: 'partial', missedMedId: 'med_karim_quetiapine', missedReason: 'felt_better', text: 'نمت قليل جدًا ومع ذلك مليان طاقة ومش محتاج راحة.' },
    { offset: 0, mood1to5: 5, sleepHours: 3, item: { id: 'asrm_elevated', value: 3 }, life: { id: 'life_sleep_quality', value: 5 }, medStatus: 'none', missedReason: 'felt_better', missedNote: 'مستعجل أخلص شغلي ومش عايز أنام', text: 'دماغي شغالة بسرعة ومبسوط جدًا، بس أهلي بيقولوا إني بتكلم بسرعة.' },
  ];

  const karimTimeline = materializeTimeline({
    specs: karimSpecs,
    medications: karimMeds,
    hasMedicationPlan: true,
    baseDate,
  });

  const karimBundle: DemoPersonaBundle = {
    uid: `demo_karim_${prefix}`,
    displayName: 'كريم (حالة افتراضية - ثنائي القطب)',
    country: 'EG',
    dialect: 'egyptian',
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
        doctorNote: 'تم التنبيه على أهمية الاستمرار على Quetiapine وتقديم ميعاد الجلسة.',
        contactCalledBack: true,
        deliveries: ['doctor_dashboard'],
      },
    ],
    relativeReports: [
      {
        id: 'relrep_karim_1',
        relativeUid: `rel_demo_karim_${prefix}`,
        relativeName: 'منى (أخت كريم - حالة افتراضية)',
        type: 'pre_session',
        answers: [
          { questionId: 'rel_sleep', label: 'النوم', value: 'أقل من العادي بكتير (صاحي لحد ٥ الفجر)', score: 2 },
          { questionId: 'rel_mood_swings', label: 'تقلبات المزاج', value: 'نشيط زيادة وعصبية على حاجات صغيرة', score: 2 },
          { questionId: 'rel_medication', label: 'الالتزام بالدواء', value: 'فوّت جرعات المساء تمامًا آخر أسبوع', score: 2 },
        ],
        freeText: 'هو بيقول إنه نايم كويس، بس بيفضل صاحي للفجر واشترى معدات أونلاين بمبلغ كبير من يومين.',
        riskLevel: 2,
        riskReasons: ['Observed marked sleep reduction, irritability, and overspending'],
        submittedAt: isoAtOffset(-1, 20, baseDate),
      },
    ],
    messages: [],
    appointments: [
      { id: 'appt_karim_next', at: isoAtOffset(2, 18, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'تقييم نوبة تحت هوسية ومراجعة الالتزام بـ Quetiapine ومستوى Lithium.' },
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
      instructions: 'بعد الفطار',
      status: 'tapering',
      startDate: d(-65),
      taperSteps: [
        {
          stepOrder: 1,
          doseAmount: 25,
          doseUnit: 'mg',
          doseRatioLabel: 'نصف الجرعة (50%)',
          startDate: d(-10),
          endDate: d(-1),
          note: 'نصف الجرعة لمدة ١٠ أيام مع متابعة المزاج والنوم',
        },
        {
          stepOrder: 2,
          doseAmount: 12.5,
          doseUnit: 'mg',
          doseRatioLabel: 'ربع الجرعة (25%)',
          startDate: d(0),
          endDate: d(6),
          note: 'ربع الجرعة لمدة أسبوع ثم إيقاف كامل',
        },
      ],
      stopDate: d(7),
      stopReason: 'خطة تخفيف تدريجي تمهيدًا للإيقاف الآمن بعد استقرار دام ٦ شهور',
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
    { offset: -10, mood1to5: 3, sleepHours: 7, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken', text: 'بدأت خطوة نصف الجرعة النهارده.' },
    { offset: -9, mood1to5: 3, sleepHours: 7, item: { id: 'se_any', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'all_taken' },
    { offset: -7, mood1to5: 3, sleepHours: 6.5, item: { id: 'dep_concentration', value: 1 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken', text: 'دوار خفيف شوية الصبح بس محتمل.' },
    { offset: -6, mood1to5: 3, sleepHours: 8, item: { id: 'energy_daily', value: 2 }, life: { id: 'life_eating', value: 1 }, medStatus: 'all_taken' },
    { offset: -5, mood1to5: 3, sleepHours: 8, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -4, mood1to5: 3, sleepHours: 8.5, item: { id: 'dep_hopeless', value: 1 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken' },
    { offset: -3, mood1to5: 2, sleepHours: 9, item: { id: 'dep_concentration', value: 2 }, life: { id: 'life_eating', value: 1 }, medStatus: 'all_taken', text: 'تعبانة شوية وماليش نفس أخرج.' },
    { offset: -2, mood1to5: 2, sleepHours: 9.5, item: { id: 'energy_daily', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'none', missedReason: 'forgot', missedNote: 'نسيت الجرعة بسبب السفر' },
    { offset: -1, mood1to5: 2, sleepHours: 8.5, item: { id: 'phq_interest', value: 1 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken', text: 'أهدى شوية النهارده وراجعت خطة ربع الجرعة.' },
    { offset: 0, mood1to5: 2, sleepHours: 8, item: { id: 'se_any', value: 1 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken', text: 'أول يوم في ربع الجرعة، شوية خمول خفيف.' },
  ];

  const saraTimeline = materializeTimeline({
    specs: saraSpecs,
    medications: saraMeds,
    hasMedicationPlan: true,
    baseDate,
  });

  const saraBundle: DemoPersonaBundle = {
    uid: `demo_sara_${prefix}`,
    displayName: 'سارة (حالة افتراضية - اكتئاب)',
    country: 'AE',
    dialect: 'gulf',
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
      { id: 'msg_sara_1', role: 'user', text: 'من ساعة ما نزلت الجرعة للنص وأنا بنام أكتر وبحس بخمول.', riskLevel: 0, dayKey: d(-6) },
      { id: 'msg_sara_2', role: 'agent', text: 'مهم جدًا تتابعي الأعراض دي يوم بيوم مع الدكتور. حاولي تحافظي على روتين خفيف ومتواصليش تغيير الجرعة إلا بتوجيهه.', riskLevel: 0, dayKey: d(-6) },
      { id: 'msg_sara_3', role: 'user', text: 'نسيت الجرعة أول امبارح وخايفة أكون رجعت لورا.', riskLevel: 1, dayKey: d(-2) },
    ],
    appointments: [
      { id: 'appt_sara_next', at: isoAtOffset(4, 16, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'مراجعة استجابة التخفيف التدريجي قبل إيقاف Sertraline.' },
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
      instructions: 'مع الفطار بانتظام',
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
      instructions: 'عند اللزوم فقط لنوبات الهلع الشديدة',
      status: 'stopped',
      startDate: d(-35),
      taperSteps: [],
      stopDate: d(-7),
      stopReason: 'انتهى استخدام الطوارئ بعد تحسن نوبات الهلع واستقرار القلق',
      prescribedByUid: doctorUid,
      prescribedByName: safeDoctorName,
    },
  ];

  const nourSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 2, sleepHours: 5.5, item: { id: 'gad_nervous', value: 3 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'all_taken', text: 'توتر شديد طول اليوم وخوف من الزحمة.' },
    { offset: -28, mood1to5: 2, sleepHours: 5.5, item: { id: 'panic_attacks', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken' },
    { offset: -27, mood1to5: 2, sleepHours: 5, item: { id: 'anx_worry_control', value: 3 }, life: { id: 'life_social', value: 0 }, medStatus: 'all_taken' },
    { offset: -26, mood1to5: 3, sleepHours: 6, item: { id: 'panic_avoid', value: 1 }, life: { id: 'life_eating', value: -1 }, medStatus: 'all_taken' },
    { offset: -24, mood1to5: 2, sleepHours: 5.5, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'all_taken' },
    { offset: -23, mood1to5: 3, sleepHours: 6, item: { id: 'panic_fear', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken' },
    { offset: -21, mood1to5: 2, sleepHours: 5.5, item: { id: 'anx_tension', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'none', missedReason: 'cost', missedNote: 'تأخرت في شراء العلبة يومين' },
    { offset: -20, mood1to5: 3, sleepHours: 6, item: { id: 'panic_attacks', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -18, mood1to5: 2, sleepHours: 5.5, item: { id: 'anx_worry_control', value: 2 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'all_taken' },
    { offset: -16, mood1to5: 3, sleepHours: 6, item: { id: 'panic_attacks', value: 2 }, life: { id: 'life_activity', value: 1 }, medStatus: 'all_taken', text: 'نوبة هلع قبل اجتماع مهم.' },
    { offset: -15, mood1to5: 3, sleepHours: 6, item: { id: 'gad_nervous', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'all_taken' },
    { offset: -14, mood1to5: 3, sleepHours: 6.5, item: { id: 'anx_tension', value: 2 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken', text: 'بدأت Escitalopram اليوم.' },
    { offset: -13, mood1to5: 3, sleepHours: 6.5, item: { id: 'se_any', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'all_taken' },
    { offset: -12, mood1to5: 3, sleepHours: 7, item: { id: 'gad_nervous', value: 1 }, life: { id: 'life_activity', value: 2 }, medStatus: 'all_taken' },
    { offset: -11, mood1to5: 4, sleepHours: 7, item: { id: 'panic_attacks', value: 0 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -10, mood1to5: 4, sleepHours: 7.5, item: { id: 'anx_worry_control', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -9, mood1to5: 4, sleepHours: 7.5, item: { id: 'panic_fear', value: 1 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -8, mood1to5: 4, sleepHours: 7.5, item: { id: 'panic_avoid', value: 0 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken', text: 'خرجت أتمشى وزرت المول بهدوء.' },
    { offset: -7, mood1to5: 4, sleepHours: 7.5, item: { id: 'gad_nervous', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -6, mood1to5: 4, sleepHours: 8, item: { id: 'se_any', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -5, mood1to5: 4, sleepHours: 7.5, item: { id: 'panic_attacks', value: 0 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'all_taken' },
    { offset: -4, mood1to5: 4, sleepHours: 7.5, item: { id: 'anx_tension', value: 0 }, life: { id: 'life_activity', value: 3 }, medStatus: 'all_taken' },
    { offset: -3, mood1to5: 4, sleepHours: 7.5, item: { id: 'anx_worry_control', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'all_taken' },
    { offset: -2, mood1to5: 4, sleepHours: 8, item: { id: 'panic_fear', value: 0 }, life: { id: 'life_eating', value: 0 }, medStatus: 'all_taken' },
    { offset: -1, mood1to5: 4, sleepHours: 8, item: { id: 'gad_nervous', value: 0 }, life: { id: 'life_sleep_quality', value: 5 }, medStatus: 'all_taken', text: 'أسبوع مستقر وبدون أي نوبات.' },
    { offset: 0, mood1to5: 4, sleepHours: 8, item: { id: 'panic_attacks', value: 0 }, life: { id: 'life_activity', value: 4 }, medStatus: 'all_taken', text: 'نوم مريح وهدوء ممتاز.' },
  ];

  const nourTimeline = materializeTimeline({
    specs: nourSpecs,
    medications: nourMeds,
    hasMedicationPlan: true,
    baseDate,
  });

  const nourBundle: DemoPersonaBundle = {
    uid: `demo_nour_${prefix}`,
    displayName: 'نور (حالة افتراضية - قلق وهلع)',
    country: 'SA',
    dialect: 'msa',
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
        doctorNote: 'تم بدء Escitalopram 10mg وإيقاف اللزوم تدريجيًا. استجابة ممتازة.',
        contactCalledBack: true,
        deliveries: ['doctor_dashboard'],
      },
    ],
    relativeReports: [
      {
        id: 'relrep_nour_ok',
        relativeUid: `rel_demo_nour_${prefix}`,
        relativeName: 'زوج نور (حالة افتراضية)',
        type: 'pre_session',
        answers: [
          { questionId: 'rel_sleep', label: 'النوم', value: 'طبيعي ومنتظم جدًا', score: 0 },
          { questionId: 'rel_mood_swings', label: 'التوتر', value: 'هادئة ومستقرة مقارنة بالشهر الماضي', score: 0 },
          { questionId: 'rel_medication', label: 'الالتزام بالدواء', value: 'منتظمة يوميًا في الموعد', score: 0 },
        ],
        freeText: 'تحسن واضح جدًا، وعادت للخروج والأنشطة اليومية بدون توتر.',
        riskLevel: 0,
        riskReasons: [],
        submittedAt: isoAtOffset(-1, 19, baseDate),
      },
    ],
    messages: [
      { id: 'msg_nour_1', role: 'user', text: 'الحمد لله ما جاتني أي نوبة هلع الأسبوع هذا.', riskLevel: 0, dayKey: d(-2) },
      { id: 'msg_nour_2', role: 'agent', text: 'هذا خبر جميل ويشجع على الاستمرار في روتينك الهادئ ومشاركة هذا التقدم مع طبيبك.', riskLevel: 0, dayKey: d(-2) },
    ],
    appointments: [
      { id: 'appt_nour_next', at: isoAtOffset(7, 17, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'متابعة استقرار القلق وتثبيت الجرعة.' },
    ],
    summaries: [],
  };

  // ── 5. YOUSSEF: OCD (Draft Module, No Meds, No Questionnaires, Locked Chat, Gap) ──
  const youssefSpecs: DaySpec[] = [
    { offset: -29, mood1to5: 3, sleepHours: 6.5, item: { id: 'ocd_time', value: 2 }, life: { id: 'life_activity', value: 2 }, medStatus: 'unlogged' },
    { offset: -27, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_resist', value: 2 }, life: { id: 'life_social', value: 1 }, medStatus: 'unlogged' },
    { offset: -25, mood1to5: 3, sleepHours: 6.5, item: { id: 'ocd_interfere', value: 2 }, life: { id: 'life_eating', value: 0 }, medStatus: 'unlogged' },
    { offset: -22, mood1to5: 2, sleepHours: 6, item: { id: 'ocd_time', value: 3 }, life: { id: 'life_sleep_quality', value: 2 }, medStatus: 'unlogged', text: 'التكرار والتأكد من القفل أخذ أكتر من ٣ ساعات.' },
    { offset: -20, mood1to5: 3, sleepHours: 6.5, item: { id: 'ocd_resist', value: 2 }, life: { id: 'life_activity', value: 2 }, medStatus: 'unlogged' },
    { offset: -17, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_interfere', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'unlogged' },
    { offset: -15, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_time', value: 2 }, life: { id: 'life_eating', value: 0 }, medStatus: 'unlogged' },
    { offset: -12, mood1to5: 4, sleepHours: 7.5, item: { id: 'ocd_resist', value: 1 }, life: { id: 'life_activity', value: 3 }, medStatus: 'unlogged', text: 'نجحت أقاوم الفكرة وأخرج بسرعة.' },
    { offset: -10, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_interfere', value: 1 }, life: { id: 'life_sleep_quality', value: 3 }, medStatus: 'unlogged' },
    { offset: -8, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_time', value: 1 }, life: { id: 'life_social', value: 2 }, medStatus: 'unlogged' },
    { offset: -6, mood1to5: 4, sleepHours: 7.5, item: { id: 'ocd_resist', value: 1 }, life: { id: 'life_activity', value: 3 }, medStatus: 'unlogged' },
    { offset: -4, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_interfere', value: 1 }, life: { id: 'life_eating', value: 0 }, medStatus: 'unlogged' },
    { offset: -3, mood1to5: 3, sleepHours: 7, item: { id: 'ocd_time', value: 1 }, life: { id: 'life_sleep_quality', value: 4 }, medStatus: 'unlogged', text: 'يوم هادي بدون طقوس متعبة.' },
  ];

  const youssefTimeline = materializeTimeline({
    specs: youssefSpecs,
    medications: [],
    hasMedicationPlan: false,
    baseDate,
  });

  const youssefBundle: DemoPersonaBundle = {
    uid: `demo_youssef_${prefix}`,
    displayName: 'يوسف (حالة افتراضية - وسواس قهري)',
    country: 'EG',
    dialect: 'egyptian',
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
      { id: 'appt_youssef_next', at: isoAtOffset(10, 14, baseDate), doctorUid, doctorName: safeDoctorName, status: 'scheduled', notes: 'متابعة تمارين التعرض ومنع الاستجابة (ERP) بدون علاج دوائي.' },
    ],
    summaries: [],
  };

  return [mariamBundle, karimBundle, saraBundle, nourBundle, youssefBundle];
}
