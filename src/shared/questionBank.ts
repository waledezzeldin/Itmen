import type { DailyCheckin, ProtocolModuleId } from './types.ts';
import { byForm } from './i18n.ts';

export type QuestionKind = 'answer_scale' | 'number_stepper' | 'choice_list' | 'text_answer';

export interface ScaleOption {
  value: number;
  labelAr: string;
  /** Feminine Arabic label, only where the wording changes. */
  labelArF?: string;
  labelEn: string;
}

export interface QuestionDef {
  id: string;
  module: ProtocolModuleId;
  kind: QuestionKind;
  periodLabelAr?: string;
  periodLabelEn?: string;
  promptAr: string;
  /** Feminine Arabic prompt, only where the wording changes (same meaning). */
  promptArF?: string;
  promptEn: string;
  options?: ScaleOption[];
  /**
   * Rule-engine flag: an answer >= at raises the check-in to at least this level.
   * Placeholder thresholds pending the clinical consultant (open issue 7).
   */
  concern?: { at: number; level: 1 | 2; reason: string };
}

export const MOOD_SCALE_OPTIONS: ScaleOption[] = [
  { value: 1, labelAr: 'وحش جدًا', labelEn: 'Very low' },
  { value: 2, labelAr: 'وحش', labelEn: 'Low' },
  { value: 3, labelAr: 'نص نص', labelEn: 'Okay' },
  { value: 4, labelAr: 'كويس', labelEn: 'Good' },
  { value: 5, labelAr: 'كويس جدًا', labelEn: 'Very good' },
];

export const DAILY_INTENSITY_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'أبدًا النهارده', labelEn: 'Not at all today' },
  { value: 1, labelAr: 'شوية / على خفيف', labelEn: 'A little today' },
  { value: 2, labelAr: 'أكثر من نص اليوم', labelEn: 'More than half the day' },
  { value: 3, labelAr: 'طول اليوم تقريبًا', labelEn: 'Nearly all day' },
];

export const YES_NO_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'لأ', labelEn: 'No' },
  { value: 1, labelAr: 'أيوه', labelEn: 'Yes' },
];

export const SAFETY_PASSIVE_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'لأ، خالص', labelEn: 'Not at all' },
  { value: 1, labelAr: 'فكرة عابرة ومشيت بسرعة', labelEn: 'Brief, passing wish' },
  { value: 2, labelAr: 'جتلي كذا مرة الأيام دي', labelEn: 'A few times over the past few days' },
  { value: 3, labelAr: 'بتجيلي تقريبًا كل يوم أو مستمرة', labelEn: 'Frequently / most days (persistent)' },
];

/**
 * 5-level C-SSRS + Self-Control psychiatric scale (0..4):
 * - 0: No active thoughts → Safe
 * - 1: Mild / few brief thoughts, no action, full control → Quiet Yellow log (no relative alert)
 * - 2: Moderate thoughts, no plan or action, can stay safe → Calm Orange doctor notice (no relative alert)
 * - 3: Strong / frequent thoughts, hard to control or thinking of how → Urgent Orange doctor notice + hotline (no automatic relative panic)
 * - 4: Severe — cannot control it, intent, plan, or imminent action → Red Safety Screen + urgent doctor + consented relative alert
 */
export const SAFETY_ACTIVE_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'لأ، مفيش أفكار إني أأذي نفسي', labelEn: 'No active thoughts of hurting myself' },
  { value: 1, labelAr: 'أفكار بسيطة/عابرة، بدون فعل ومسيطر عليها تمامًا', labelEn: 'Mild or brief thoughts — no urge or action, in full control' },
  { value: 2, labelAr: 'أفكار متوسطة أحيانًا، بدون خطة أو فعل وقادر أحمي نفسي', labelEn: 'Moderate thoughts at times — no plan or action, able to stay safe' },
  { value: 3, labelAr: 'أفكار قوية وصعب أسيطر عليها / بفكر في طريقة', labelEn: 'Strong thoughts — hard to control, or thinking about how' },
  { value: 4, labelAr: 'شديدة ومش قادر أسيطر عليها / في نية أو خطة دلوقتي', labelEn: 'Severe — cannot control it, with intent, plan, or risk of acting now' },
];

const AVOIDANCE_LEVEL_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'لأ، متجنبتش حاجة', labelEn: 'Not at all' },
  { value: 1, labelAr: 'حاجة بسيطة مرة واحدة', labelEn: 'Mild — avoided something small' },
  { value: 2, labelAr: 'أكتر من مرة وضيقت يومي', labelEn: 'Moderate — affected parts of my day' },
  { value: 3, labelAr: 'منعتني أطلع أو أعمل حاجات أساسية', labelEn: 'Severe — stopped me from daily routines' },
];

const PERCEPTION_LEVEL_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'لأ، خالص', labelEn: 'Not at all' },
  { value: 1, labelAr: 'لحظة عابرة ومكنتش واضحة', labelEn: 'Brief or unclear moment' },
  { value: 2, labelAr: 'كذا مرة النهارده وواضحة', labelEn: 'Clear and happened more than once' },
  { value: 3, labelAr: 'مستمرة ومقلقاني جدًا', labelEn: 'Frequent or strongly distressing' },
];

const SUBSTANCE_LEVEL_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'لأ، مستخدمتش', labelEn: 'None today' },
  { value: 1, labelAr: 'كمية بسيطة / أقل من العادي', labelEn: 'Small / limited amount' },
  { value: 2, labelAr: 'كمية متوسطة أو أكتر من المخطط', labelEn: 'Moderate / more than planned' },
  { value: 3, labelAr: 'كمية كبيرة أو بدون تحكم', labelEn: 'Heavy / felt out of control' },
];

const SAME_LESS_MORE = (
  less: [string, string],
  more: [string, string]
): ScaleOption[] => [
  { value: 0, labelAr: 'زي العادي', labelEn: 'Same as usual' },
  { value: 1, labelAr: less[0], labelEn: less[1] },
  { value: 2, labelAr: more[0], labelEn: more[1] },
];

const PANIC_COUNT_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'لأ', labelEn: 'No' },
  { value: 1, labelAr: 'مرة واحدة', labelEn: 'Once' },
  { value: 2, labelAr: 'مرتين أو أكتر', labelEn: 'Twice or more' },
];

const OCD_TIME_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'مفيش', labelEn: 'None' },
  { value: 1, labelAr: 'أقل من ساعة', labelEn: 'Less than 1 hour' },
  { value: 2, labelAr: 'من ساعة لـ ٣ ساعات', labelEn: '1–3 hours' },
  { value: 3, labelAr: 'أكتر من ٣ ساعات', labelEn: 'More than 3 hours' },
];

const SEVERITY_OPTIONS: ScaleOption[] = [
  { value: 0, labelAr: 'مفيش', labelEn: 'None' },
  { value: 1, labelAr: 'خفيفة', labelEn: 'Mild' },
  { value: 2, labelAr: 'مضايقاني', labelEn: 'Bothering me' },
  { value: 3, labelAr: 'شديدة', labelEn: 'Severe' },
];

/**
 * Question bank. Wording and concern thresholds of every item marked DRAFT are placeholders
 * pending the clinical consultant's approval (ADM-05). Ids are stable: never reuse an id for a
 * reworded item; add a new id instead so old answers are not mixed with new ones on charts.
 */
export const QUESTION_BANK: Record<string, QuestionDef> = {
  // ─── Core (every day) ────────────────────────────────────────────────────
  mood_daily: {
    id: 'mood_daily',
    module: 'mood',
    kind: 'answer_scale',
    promptAr: 'عامل إيه النهارده؟',
    promptArF: 'عاملة إيه النهارده؟',
    promptEn: 'How are you feeling today?',
    options: MOOD_SCALE_OPTIONS,
  },
  sleep_hours: {
    id: 'sleep_hours',
    module: 'mood',
    kind: 'number_stepper',
    promptAr: 'نمت كام ساعة امبارح؟',
    promptArF: 'نمتي كام ساعة امبارح؟',
    promptEn: 'How many hours did you sleep last night?',
  },
  energy_daily: {
    id: 'energy_daily',
    module: 'mood',
    kind: 'answer_scale',
    promptAr: 'طاقتك النهارده عاملة إزاي؟',
    promptEn: 'How is your energy level today?',
    options: MOOD_SCALE_OPTIONS,
  },
  med_adherence: {
    id: 'med_adherence',
    module: 'mood',
    kind: 'choice_list',
    promptAr: 'خدت دواك في ميعاده امبارح؟',
    promptArF: 'خدتي دواكي في ميعاده امبارح؟',
    promptEn: 'Did you take your medication as scheduled yesterday?',
    options: [
      { value: 1, labelAr: 'أيوه، خدته في ميعاده', labelEn: 'Yes, taken on schedule' },
      { value: 0, labelAr: 'لأ، ما خدتهوش امبارح', labelEn: 'No, missed yesterday' },
      { value: 2, labelAr: 'مش باخد دوا حاليًا', labelEn: 'Not currently prescribed' },
    ],
  },
  open_thought: {
    id: 'open_thought',
    module: 'mood',
    kind: 'text_answer',
    promptAr: 'في حاجة شاغلة بالك النهارده؟',
    promptEn: 'Is there anything on your mind today?',
  },

  // ─── Lifestyle (rotating 4th tap) — DRAFT ───────────────────────────────
  life_eating: {
    id: 'life_eating',
    module: 'lifestyle',
    kind: 'choice_list',
    promptAr: 'أكلك النهارده كان عامل إزاي مقارنة بالعادي؟',
    promptEn: 'How was your eating today compared with usual?',
    options: [
      { value: -2, labelAr: 'أقل بكتير', labelEn: 'Much less' },
      { value: -1, labelAr: 'أقل شوية', labelEn: 'A bit less' },
      { value: 0, labelAr: 'زي العادي', labelEn: 'Usual' },
      { value: 1, labelAr: 'أكتر شوية', labelEn: 'A bit more' },
      { value: 2, labelAr: 'أكتر بكتير', labelEn: 'Much more' },
    ],
  },
  life_activity: {
    id: 'life_activity',
    module: 'lifestyle',
    kind: 'choice_list',
    promptAr: 'اتحركت أو خرجت النهارده قد إيه؟',
    promptArF: 'اتحركتي أو خرجتي النهارده قد إيه؟',
    promptEn: 'How much did you move or get out today?',
    options: [
      { value: 0, labelAr: 'فضلت في السرير أغلب اليوم', labelEn: 'Stayed in bed most of the day' },
      { value: 1, labelAr: 'في البيت بس', labelEn: 'At home only' },
      { value: 2, labelAr: 'مشوار قصير', labelEn: 'A short errand' },
      { value: 3, labelAr: 'مشيت أو اتمرنت ٢٠ دقيقة أو أكتر', labelEn: 'Walked or exercised 20+ minutes' },
      { value: 4, labelAr: 'نشاط كتير', labelEn: 'Very active' },
    ],
  },
  life_social: {
    id: 'life_social',
    module: 'lifestyle',
    kind: 'choice_list',
    promptAr: 'اتكلمت مع حد قريب منك النهارده؟',
    promptArF: 'اتكلمتي مع حد قريب منك النهارده؟',
    promptEn: 'Did you talk with someone close to you today?',
    options: [
      { value: 0, labelAr: 'لأ', labelEn: 'No' },
      { value: 1, labelAr: 'رسايل بس', labelEn: 'Messages only' },
      { value: 2, labelAr: 'مكالمة أو قعدة', labelEn: 'A call or met in person' },
    ],
  },
  life_sleep_quality: {
    id: 'life_sleep_quality',
    module: 'lifestyle',
    kind: 'answer_scale',
    promptAr: 'نومك امبارح كان مريح؟',
    promptEn: 'Was last night’s sleep restful?',
    options: [
      { value: 1, labelAr: 'خالص', labelEn: 'Not at all' },
      { value: 2, labelAr: 'شوية', labelEn: 'A little' },
      { value: 3, labelAr: 'نص نص', labelEn: 'Somewhat' },
      { value: 4, labelAr: 'مريح', labelEn: 'Restful' },
      { value: 5, labelAr: 'مريح جدًا', labelEn: 'Very restful' },
    ],
  },

  // ─── Depression ─────────────────────────────────────────────────────────
  phq_interest: {
    id: 'phq_interest',
    module: 'depression',
    kind: 'choice_list',
    periodLabelAr: 'النهارده…',
    periodLabelEn: 'Today…',
    promptAr: 'حسيت بقلة اهتمام أو إنك مش مستمتع بالحاجات اللي بتعملها النهارده؟',
    promptArF: 'حسيتي بقلة اهتمام أو إنك مش مستمتعة بالحاجات اللي بتعمليها النهارده؟',
    promptEn: 'Did you feel little interest or pleasure in doing things today?',
    options: DAILY_INTENSITY_OPTIONS,
    concern: { at: 2, level: 2, reason: 'Daily indicator: loss of interest most of the day' },
  },
  dep_hopeless: {
    id: 'dep_hopeless',
    module: 'depression',
    kind: 'choice_list',
    promptAr: 'حاسس إن الأيام الجاية ممكن تبقى أحسن؟',
    promptArF: 'حاسة إن الأيام الجاية ممكن تبقى أحسن؟',
    promptEn: 'Do you feel the coming days could get better?',
    options: [
      { value: 0, labelAr: 'أيوه أكيد', labelEn: 'Yes, definitely' },
      { value: 1, labelAr: 'غالبًا', labelEn: 'Probably' },
      { value: 2, labelAr: 'مش متأكد', labelArF: 'مش متأكدة', labelEn: 'Not sure' },
      { value: 3, labelAr: 'لأ خالص', labelEn: 'Not at all' },
    ],
    concern: { at: 3, level: 2, reason: 'Daily indicator: hopelessness (worst answer)' },
  },
  dep_concentration: {
    id: 'dep_concentration',
    module: 'depression',
    kind: 'choice_list',
    promptAr: 'قدرت تركز في اللي بتعمله النهارده؟',
    promptArF: 'قدرتي تركزي في اللي بتعمليه النهارده؟',
    promptEn: 'Could you concentrate on what you were doing today?',
    options: [
      { value: 0, labelAr: 'أيوه عادي', labelEn: 'Yes, as usual' },
      { value: 1, labelAr: 'أقل شوية', labelEn: 'A bit less' },
      { value: 2, labelAr: 'بصعوبة', labelEn: 'With difficulty' },
      { value: 3, labelAr: 'مقدرتش خالص', labelArF: 'مقدرتش خالص', labelEn: 'Not at all' },
    ],
    concern: { at: 3, level: 1, reason: 'Daily indicator: unable to concentrate' },
  },

  // ─── Anxiety ────────────────────────────────────────────────────────────
  gad_nervous: {
    id: 'gad_nervous',
    module: 'anxiety',
    kind: 'choice_list',
    periodLabelAr: 'النهارده…',
    periodLabelEn: 'Today…',
    promptAr: 'حسيت بعصبية أو قلق أو توتر زيادة النهارده؟',
    promptArF: 'حسيتي بعصبية أو قلق أو توتر زيادة النهارده؟',
    promptEn: 'Did you feel nervous, anxious, or on edge today?',
    options: DAILY_INTENSITY_OPTIONS,
    concern: { at: 2, level: 2, reason: 'Daily indicator: nervous or on edge most of the day' },
  },
  anx_worry_control: {
    id: 'anx_worry_control',
    module: 'anxiety',
    kind: 'choice_list',
    promptAr: 'لما القلق جالك النهارده، قدرت توقفه؟',
    promptArF: 'لما القلق جالك النهارده، قدرتي توقفيه؟',
    promptEn: 'When worry came today, could you stop it?',
    options: [
      { value: 0, labelAr: 'مجاليش قلق', labelEn: 'No worry today' },
      { value: 1, labelAr: 'أيوه بسهولة', labelEn: 'Yes, easily' },
      { value: 2, labelAr: 'بصعوبة', labelEn: 'With difficulty' },
      { value: 3, labelAr: 'لأ، مقدرتش', labelEn: 'No, I couldn’t' },
    ],
    concern: { at: 3, level: 1, reason: 'Daily indicator: uncontrollable worry' },
  },
  anx_tension: {
    id: 'anx_tension',
    module: 'anxiety',
    kind: 'choice_list',
    promptAr: 'حسيت بشد في جسمك أو مش قادر تقعد مرتاح النهارده؟',
    promptArF: 'حسيتي بشد في جسمك أو مش قادرة تقعدي مرتاحة النهارده؟',
    promptEn: 'Did you feel tense or unable to sit still today?',
    options: DAILY_INTENSITY_OPTIONS,
  },
  anx_avoidance: {
    id: 'anx_avoidance',
    module: 'anxiety',
    kind: 'choice_list',
    promptAr: 'بعدت عن حاجة أو مكان النهارده عشان القلق؟',
    promptArF: 'بعدتي عن حاجة أو مكان النهارده عشان القلق؟',
    promptEn: 'Did you avoid something or somewhere today because of anxiety?',
    options: AVOIDANCE_LEVEL_OPTIONS,
    concern: { at: 3, level: 1, reason: 'Daily indicator: severe anxiety avoidance' },
  },

  // ─── Panic — DRAFT ──────────────────────────────────────────────────────
  panic_attacks: {
    id: 'panic_attacks',
    module: 'panic',
    kind: 'choice_list',
    promptAr: 'جالك النهارده خوف مفاجئ مع دقات قلب سريعة أو ضيق نفس؟',
    promptEn: 'Today, did you have sudden fear with a racing heart or shortness of breath?',
    options: PANIC_COUNT_OPTIONS,
    concern: { at: 2, level: 1, reason: 'Daily indicator: repeated panic attacks' },
  },
  panic_fear: {
    id: 'panic_fear',
    module: 'panic',
    kind: 'choice_list',
    promptAr: 'خايف إن النوبة تيجي تاني؟',
    promptArF: 'خايفة إن النوبة تيجي تاني؟',
    promptEn: 'Are you worried another attack will come?',
    options: DAILY_INTENSITY_OPTIONS,
  },
  panic_avoid: {
    id: 'panic_avoid',
    module: 'panic',
    kind: 'choice_list',
    promptAr: 'بعدت عن أماكن النهارده خوفًا من النوبة؟',
    promptArF: 'بعدتي عن أماكن النهارده خوفًا من النوبة؟',
    promptEn: 'Did you avoid places today for fear of an attack?',
    options: AVOIDANCE_LEVEL_OPTIONS,
    concern: { at: 3, level: 1, reason: 'Daily indicator: severe panic avoidance' },
  },

  // ─── Bipolar ────────────────────────────────────────────────────────────
  asrm_elevated: {
    id: 'asrm_elevated',
    module: 'bipolar',
    kind: 'choice_list',
    promptAr: 'هل حاسس بنشاط أو سرعة كلام أكتر من العادي بكتير؟',
    promptArF: 'هل حاسة بنشاط أو سرعة كلام أكتر من العادي بكتير؟',
    promptEn: 'Are you feeling unusually energized, restless, or talking faster than usual?',
    options: [
      { value: 0, labelAr: 'زي العادي', labelEn: 'Same as usual' },
      { value: 1, labelAr: 'أكتر شوية', labelEn: 'Slightly more than usual' },
      { value: 2, labelAr: 'أكتر بشكل واضح', labelEn: 'Noticeably more than usual' },
      { value: 3, labelAr: 'أكتر بكتير ومش قادر أهدى', labelArF: 'أكتر بكتير ومش قادرة أهدى', labelEn: 'Much more and hard to slow down' },
    ],
    concern: { at: 2, level: 2, reason: 'Daily indicator: elevated activity or speech' },
  },
  bip_sleep_need: {
    id: 'bip_sleep_need',
    module: 'bipolar',
    kind: 'choice_list',
    promptAr: 'نمت قليل ومع ذلك حاسس إنك مليان طاقة؟',
    promptArF: 'نمتي قليل ومع ذلك حاسة إنك مليانة طاقة؟',
    promptEn: 'Did you sleep little and still feel full of energy?',
    options: [
      { value: 0, labelAr: 'لأ', labelEn: 'No' },
      { value: 1, labelAr: 'شوية', labelEn: 'A little' },
      { value: 2, labelAr: 'أيوه بوضوح', labelEn: 'Yes, clearly' },
    ],
    concern: { at: 2, level: 2, reason: 'Daily indicator: reduced need for sleep' },
  },
  bip_racing: {
    id: 'bip_racing',
    module: 'bipolar',
    kind: 'choice_list',
    promptAr: 'أفكارك كانت بتجري ورا بعض النهارده؟',
    promptEn: 'Were your thoughts racing today?',
    options: DAILY_INTENSITY_OPTIONS,
    concern: { at: 3, level: 1, reason: 'Daily indicator: racing thoughts nearly all day' },
  },
  bip_irritable: {
    id: 'bip_irritable',
    module: 'bipolar',
    kind: 'choice_list',
    promptAr: 'اتعصبت بسرعة على حاجات صغيرة النهارده؟',
    promptArF: 'اتعصبتي بسرعة على حاجات صغيرة النهارده؟',
    promptEn: 'Did you get irritated quickly over small things today?',
    options: DAILY_INTENSITY_OPTIONS,
  },
  bip_impulsive: {
    id: 'bip_impulsive',
    module: 'bipolar',
    kind: 'choice_list',
    promptAr: 'صرفت فلوس أو عملت حاجات من غير تفكير النهارده؟',
    promptArF: 'صرفتي فلوس أو عملتي حاجات من غير تفكير النهارده؟',
    promptEn: 'Did you spend money or do things without thinking today?',
    options: [
      { value: 0, labelAr: 'لأ', labelEn: 'No' },
      { value: 1, labelAr: 'حاجة بسيطة', labelEn: 'Something small' },
      { value: 2, labelAr: 'أيوه، حاجة كبيرة', labelEn: 'Yes, something big' },
    ],
    concern: { at: 2, level: 2, reason: 'Daily indicator: impulsive spending or acts' },
  },

  // ─── Psychosis — DRAFT, specialist wording required ─────────────────────
  psy_perceptions: {
    id: 'psy_perceptions',
    module: 'psychosis',
    kind: 'choice_list',
    promptAr: 'سمعت أو شفت النهارده حاجات غيرك مش بيسمعها أو يشوفها؟',
    promptArF: 'سمعتي أو شفتي النهارده حاجات غيرك مش بيسمعها أو يشوفها؟',
    promptEn: 'Today, did you hear or see things others did not?',
    options: PERCEPTION_LEVEL_OPTIONS,
    concern: { at: 1, level: 2, reason: 'Daily indicator: unusual perceptions reported' },
  },
  psy_suspicion: {
    id: 'psy_suspicion',
    module: 'psychosis',
    kind: 'choice_list',
    promptAr: 'حسيت إن في حد بيراقبك أو عايز يأذيك؟',
    promptArF: 'حسيتي إن في حد بيراقبك أو عايز يأذيكي؟',
    promptEn: 'Did you feel someone was watching you or wanted to harm you?',
    options: DAILY_INTENSITY_OPTIONS,
    concern: { at: 2, level: 1, reason: 'Daily indicator: suspiciousness' },
  },
  psy_distress: {
    id: 'psy_distress',
    module: 'psychosis',
    kind: 'choice_list',
    promptAr: 'الأفكار أو الحاجات الغريبة دي ضايقتك قد إيه النهارده؟',
    promptEn: 'How much did these unusual thoughts or experiences upset you today?',
    options: SEVERITY_OPTIONS,
  },

  // ─── OCD — DRAFT ────────────────────────────────────────────────────────
  ocd_time: {
    id: 'ocd_time',
    module: 'ocd',
    kind: 'choice_list',
    promptAr: 'قضيت قد إيه النهارده في أفكار متكررة أو حاجات حاسس إنك لازم تعملها؟',
    promptArF: 'قضيتي قد إيه النهارده في أفكار متكررة أو حاجات حاسة إنك لازم تعمليها؟',
    promptEn: 'How much time today went on repeated thoughts or things you felt you had to do?',
    options: OCD_TIME_OPTIONS,
    concern: { at: 3, level: 1, reason: 'Daily indicator: obsessions/compulsions over 3 hours' },
  },
  ocd_resist: {
    id: 'ocd_resist',
    module: 'ocd',
    kind: 'choice_list',
    promptAr: 'قدرت تقاوم الأفكار أو الأفعال دي النهارده؟',
    promptArF: 'قدرتي تقاومي الأفكار أو الأفعال دي النهارده؟',
    promptEn: 'Could you resist these thoughts or actions today?',
    options: [
      { value: 0, labelAr: 'مكانش فيه', labelEn: 'There were none' },
      { value: 1, labelAr: 'أيوه أغلب الوقت', labelEn: 'Yes, most of the time' },
      { value: 2, labelAr: 'أحيانًا', labelEn: 'Sometimes' },
      { value: 3, labelAr: 'لأ خالص', labelEn: 'Not at all' },
    ],
  },
  ocd_interfere: {
    id: 'ocd_interfere',
    module: 'ocd',
    kind: 'choice_list',
    promptAr: 'الأفكار أو الأفعال دي أثرت على يومك قد إيه؟',
    promptEn: 'How much did these thoughts or actions affect your day?',
    options: SEVERITY_OPTIONS,
  },

  // ─── Trauma (PTSD) — DRAFT ──────────────────────────────────────────────
  ptsd_intrusions: {
    id: 'ptsd_intrusions',
    module: 'ptsd',
    kind: 'choice_list',
    promptAr: 'جالك كوابيس أو ذكريات صعبة فجأة من آخر مرة؟',
    promptEn: 'Since last time, have you had nightmares or sudden painful memories?',
    options: DAILY_INTENSITY_OPTIONS,
    concern: { at: 3, level: 1, reason: 'Daily indicator: frequent intrusions' },
  },
  ptsd_startle: {
    id: 'ptsd_startle',
    module: 'ptsd',
    kind: 'choice_list',
    promptAr: 'اتخضيت بسرعة من أصوات أو حركة النهارده؟',
    promptArF: 'اتخضيتي بسرعة من أصوات أو حركة النهارده؟',
    promptEn: 'Were you easily startled by sounds or movement today?',
    options: DAILY_INTENSITY_OPTIONS,
  },
  ptsd_avoid: {
    id: 'ptsd_avoid',
    module: 'ptsd',
    kind: 'choice_list',
    promptAr: 'بعدت عن حاجات بتفكرك باللي حصل النهارده؟',
    promptArF: 'بعدتي عن حاجات بتفكرك باللي حصل النهارده؟',
    promptEn: 'Did you avoid reminders of what happened today?',
    options: AVOIDANCE_LEVEL_OPTIONS,
    concern: { at: 3, level: 1, reason: 'Daily indicator: severe trauma avoidance' },
  },

  // ─── Substance use — DRAFT, specialist + consent required ───────────────
  sub_use: {
    id: 'sub_use',
    module: 'substance',
    kind: 'choice_list',
    promptAr: 'استخدمت أي مادة (كحول أو مخدرات) النهارده؟',
    promptArF: 'استخدمتي أي مادة (كحول أو مخدرات) النهارده؟',
    promptEn: 'Did you use any substance (alcohol or drugs) today?',
    options: SUBSTANCE_LEVEL_OPTIONS,
    concern: { at: 2, level: 1, reason: 'Daily indicator: elevated substance use reported' },
  },
  sub_craving: {
    id: 'sub_craving',
    module: 'substance',
    kind: 'choice_list',
    promptAr: 'الرغبة في استخدامها كانت قوية قد إيه النهارده؟',
    promptEn: 'How strong was the urge to use today?',
    options: SEVERITY_OPTIONS,
    concern: { at: 3, level: 1, reason: 'Daily indicator: severe craving' },
  },

  // ─── Medication side effects — DRAFT (auto when a medication plan exists) ─
  se_any: {
    id: 'se_any',
    module: 'side_effects',
    kind: 'choice_list',
    promptAr: 'حسيت بأعراض مضايقاك من الدوا الأيام دي؟',
    promptArF: 'حسيتي بأعراض مضايقاكي من الدوا الأيام دي؟',
    promptEn: 'Have you noticed side effects from your medication lately?',
    options: SEVERITY_OPTIONS,
    concern: { at: 3, level: 2, reason: 'Patient-reported severe medication side effects' },
  },

  // ─── Safety steps (asked when triggered) — graded 4-level C-SSRS-inspired screener ─
  safety_passive: {
    id: 'safety_passive',
    module: 'risk',
    kind: 'choice_list',
    promptAr: 'الأيام اللي فاتت، قد إيه حصل إنك تمنيت تكون مش موجود أو تنام وما تصحاش؟',
    promptArF: 'الأيام اللي فاتت، قد إيه حصل إنك تمنيتي تكوني مش موجودة أو تنامي وما تصحيش؟',
    promptEn: 'In the past few days, how often have you wished you weren’t alive, or could go to sleep and not wake up?',
    options: SAFETY_PASSIVE_OPTIONS,
  },
  safety_active: {
    id: 'safety_active',
    module: 'risk',
    kind: 'choice_list',
    promptAr: 'لما بتفكر في إنك تنهي حياتك، إيه أكتر وصف قريب للي حاسس بيه دلوقتي؟',
    promptArF: 'لما بتفكري في إنك تنهي حياتك، إيه أكتر وصف قريب للي حاسة بيه دلوقتي؟',
    promptEn: 'Which best describes any thoughts you have had about ending your life?',
    options: SAFETY_ACTIVE_OPTIONS,
  },
  /** @deprecated legacy single-question screener; kept so old answers still render. */
  cssrs_intent: {
    id: 'cssrs_intent',
    module: 'risk',
    kind: 'choice_list',
    promptAr: 'هل عندك أي أفكار إنك تأذي نفسك أو تنهي حياتك؟',
    promptEn: 'Have you had any thoughts of hurting yourself or ending your life?',
    options: SAFETY_ACTIVE_OPTIONS,
  },
};

// ─── Module catalogue (doctor picker, DOC-03) ─────────────────────────────────

/**
 * in_use: in the app before the module redesign (wording still awaits consultant sign-off).
 * draft: new, selectable, shown to the doctor as "draft — pending clinical review".
 * specialist_required: not selectable until the consultant writes or approves the items.
 */
export type ModuleStatus = 'in_use' | 'draft' | 'specialist_required';

export interface ModuleDef {
  id: ProtocolModuleId;
  labelAr: string;
  labelEn: string;
  status: ModuleStatus;
  /** Rotating item pool for tap 3. */
  items: string[];
  noteAr?: string;
  noteEn?: string;
}

export const MODULE_CATALOGUE: ModuleDef[] = [
  { id: 'depression', labelAr: 'الاكتئاب', labelEn: 'Depression', status: 'in_use', items: ['phq_interest', 'energy_daily', 'dep_hopeless', 'dep_concentration'], noteAr: 'يضيف PHQ-9 كل أسبوعين', noteEn: 'Adds PHQ-9 every two weeks' },
  { id: 'anxiety', labelAr: 'القلق', labelEn: 'Anxiety', status: 'in_use', items: ['gad_nervous', 'anx_worry_control', 'anx_tension', 'anx_avoidance'], noteAr: 'يضيف GAD-7 كل أسبوعين', noteEn: 'Adds GAD-7 every two weeks' },
  { id: 'panic', labelAr: 'نوبات الهلع', labelEn: 'Panic', status: 'draft', items: ['panic_attacks', 'panic_fear', 'panic_avoid'], noteAr: 'يضيف GAD-7 كل أسبوعين', noteEn: 'Adds GAD-7 every two weeks' },
  { id: 'bipolar', labelAr: 'ثنائي القطب', labelEn: 'Bipolar', status: 'in_use', items: ['asrm_elevated', 'bip_sleep_need', 'bip_racing', 'bip_irritable', 'bip_impulsive'] },
  { id: 'ocd', labelAr: 'الوسواس القهري', labelEn: 'OCD', status: 'draft', items: ['ocd_time', 'ocd_resist', 'ocd_interfere'] },
  { id: 'ptsd', labelAr: 'اضطراب ما بعد الصدمة', labelEn: 'Trauma (PTSD)', status: 'draft', items: ['ptsd_intrusions', 'ptsd_startle', 'ptsd_avoid'] },
  { id: 'psychosis', labelAr: 'الذهان', labelEn: 'Psychosis', status: 'specialist_required', items: ['psy_perceptions', 'psy_suspicion', 'psy_distress'] },
  { id: 'substance', labelAr: 'التعاطي', labelEn: 'Substance use', status: 'specialist_required', items: ['sub_use', 'sub_craving'], noteAr: 'محتاج موافقة منفصلة من المريض', noteEn: 'Needs separate patient consent' },
  { id: 'eating', labelAr: 'اضطرابات الأكل', labelEn: 'Eating disorders', status: 'specialist_required', items: [] },
  { id: 'risk', labelAr: 'فحص الأمان الدوري', labelEn: 'Scheduled safety screen', status: 'in_use', items: [], noteAr: 'أسئلة الأمان كل ٧ أيام، غير المحفزات', noteEn: 'Safety questions every 7 days, on top of triggers' },
];

/** Modules whose items rotate through tap 3 (side_effects is added automatically). */
const ROTATING_MODULES: ProtocolModuleId[] = ['depression', 'anxiety', 'panic', 'bipolar', 'ocd', 'ptsd', 'psychosis', 'substance'];
const SIDE_EFFECT_ITEMS = ['se_any'];
const DEFAULT_POOL = ['energy_daily'];
const LIFESTYLE_ITEMS = ['life_eating', 'life_activity', 'life_social', 'life_sleep_quality'];

export const MODULE_BY_ID: Partial<Record<ProtocolModuleId, ModuleDef>> = Object.fromEntries(
  MODULE_CATALOGUE.map((m) => [m.id, m])
);

/** A module can be assigned by a doctor only when it is not waiting on a specialist. */
export function isModuleSelectable(id: ProtocolModuleId): boolean {
  const m = MODULE_BY_ID[id];
  return !!m && m.status !== 'specialist_required';
}

/** Days between scheduled safety screens when the 'risk' module is on (placeholder). */
export const SAFETY_INTERVAL_CHECKINS = 7;

function askedIndex(id: string, recent: DailyCheckin[]): number {
  for (let i = 0; i < recent.length; i++) {
    if (recent[i].answers?.some((a) => a.questionId === id)) return i;
  }
  return Number.POSITIVE_INFINITY;
}

/** The item from the pool asked longest ago (never-asked first, pool order breaks ties). */
function leastRecent(pool: string[], recent: DailyCheckin[], exclude: Set<string>): string | undefined {
  let best: string | undefined;
  let bestIdx = -1;
  for (const id of pool) {
    if (exclude.has(id) || !QUESTION_BANK[id]) continue;
    const idx = askedIndex(id, recent);
    if (idx > bestIdx) {
      best = id;
      bestIdx = idx;
    }
  }
  return best;
}

function answerValue(c: DailyCheckin | undefined, id: string): number | undefined {
  const v = c?.answers?.find((a) => a.questionId === id)?.value;
  return typeof v === 'number' ? v : undefined;
}

export interface SelectOptions {
  /** The doctor recorded an active medication plan for this patient. */
  hasMedicationPlan?: boolean;
  /** Force the safety step today (e.g. PHQ-9 item 9 above zero). */
  forceSafety?: boolean;
}

/** Why the safety step is due today, or null. Placeholder triggers pending consultant review. */
export function safetyTrigger(
  protocolIds: ProtocolModuleId[],
  recent: DailyCheckin[],
  opts: SelectOptions = {}
): string | null {
  const done = recent.filter((c) => !c.missed);
  if (opts.forceSafety) return 'questionnaire';
  const last = done[0];
  const lowMood = (c?: DailyCheckin) => typeof c?.scores.mood === 'number' && c.scores.mood <= 4;
  if (done.length >= 2 && lowMood(done[0]) && lowMood(done[1])) return 'low_mood_2_days';
  if (answerValue(last, 'dep_hopeless') === 3) return 'hopelessness';
  if (last && last.riskLevel >= 2) return 'recent_risk';
  if (last && (last.scores.safetyStep ?? 0) >= 1) return 'follow_up';
  if (protocolIds.includes('risk')) {
    const lastAsked = Math.min(askedIndex('safety_passive', done), askedIndex('cssrs_intent', done));
    if (lastAsked >= SAFETY_INTERVAL_CHECKINS - 1) return 'scheduled';
  }
  return null;
}

/**
 * Deterministic select_questions tool (CHK-02/03): mood, sleep, one item from the doctor's
 * modules (round-robin, triggers first), one rotating lifestyle item (or the safety step when
 * triggered), medication adherence (or a second module item), then the optional free text.
 */
export function selectQuestions(
  protocolIds: ProtocolModuleId[],
  recentCheckins: DailyCheckin[],
  opts: SelectOptions = {}
): QuestionDef[] {
  const recent = recentCheckins.filter((c) => !c.missed);
  const chosen: string[] = ['mood_daily', 'sleep_hours'];
  const used = new Set(chosen);

  const modules = ROTATING_MODULES.filter((m) => protocolIds.includes(m) && isModuleSelectable(m));
  const pools: string[][] = modules.map((m) => MODULE_BY_ID[m]!.items);
  // Side effects take a turn about once a week, not every round.
  if (opts.hasMedicationPlan && (pools.length === 0 || askedIndex('se_any', recent) >= 6)) pools.push(SIDE_EFFECT_ITEMS);
  if (pools.length === 0) pools.push(DEFAULT_POOL);

  // Triggers jump the queue.
  const lastTwo = recent.slice(0, 2);
  const shortSleepStreak =
    lastTwo.length >= 2 && lastTwo.every((c) => typeof c.scores.sleepHours === 'number' && c.scores.sleepHours <= 4);
  const lowMoodStreak =
    lastTwo.length >= 2 && lastTwo.every((c) => typeof c.scores.mood === 'number' && c.scores.mood <= 4);
  let moduleItem: string | undefined;
  if (shortSleepStreak && modules.includes('bipolar')) {
    moduleItem = askedIndex('bip_sleep_need', recent) === 0 ? 'asrm_elevated' : 'bip_sleep_need';
  } else if (lowMoodStreak && modules.includes('depression') && askedIndex('dep_hopeless', recent) > 0) {
    moduleItem = 'dep_hopeless';
  }

  // Round-robin across the doctor's modules: the module asked longest ago goes next.
  const poolAge = (pool: string[]) => Math.min(...pool.map((id) => askedIndex(id, recent)));
  const order = pools.map((p, i) => ({ p, i, age: poolAge(p) })).sort((a, b) => b.age - a.age || a.i - b.i);
  if (!moduleItem) moduleItem = leastRecent(order[0].p, recent, used);
  if (moduleItem) {
    chosen.push(moduleItem);
    used.add(moduleItem);
  }

  // Tap 4: Always include the gentle graded safety screening question so it is never hidden.
  // Tapping 0 takes 1 second and causes zero alert fatigue; tapping 1..3 smoothly opens the 5-level control/intent check.
  chosen.push('safety_passive');
  chosen.forEach((id) => used.add(id));

  // Tap 5: medication adherence is never pushed out when there is a plan.
  const saidNoMeds = recent.slice(0, 14).some((c) => answerValue(c, 'med_adherence') === 2);
  if (opts.hasMedicationPlan || !saidNoMeds) {
    chosen.push('med_adherence');
  } else {
    const life = leastRecent(LIFESTYLE_ITEMS, recent, used);
    const nextPool = (order[1] ?? order[0]).p;
    const extra = life ?? leastRecent(nextPool, recent, used);
    if (extra) chosen.push(extra);
  }

  chosen.push('open_thought');
  return chosen.map((id) => QUESTION_BANK[id]);
}

/** Next safety step to insert after any non-zero passive wish level (>= 1), or null. */
export function nextSafetyStep(questionId: string, value: unknown): QuestionDef | null {
  if (questionId === 'safety_passive' && typeof value === 'number' && value >= 1) {
    return QUESTION_BANK.safety_active;
  }
  return null;
}

/** Item ids shown as indicator rows on the doctor's heat strip, in catalogue order. */
export function indicatorRowsFor(protocolIds: ProtocolModuleId[], hasMedicationPlan: boolean): string[] {
  const rows: string[] = [];
  for (const m of ROTATING_MODULES) if (protocolIds.includes(m)) rows.push(...(MODULE_BY_ID[m]?.items ?? []));
  if (hasMedicationPlan) rows.push(...SIDE_EFFECT_ITEMS);
  if (!rows.length) rows.push(...DEFAULT_POOL);
  rows.push(...LIFESTYLE_ITEMS);
  return Array.from(new Set(rows));
}

/** Highest answer value of an item, used to colour the doctor's heat strip. */
export function itemMaxValue(id: string): number {
  const opts = QUESTION_BANK[id]?.options;
  if (!opts?.length) return 1;
  return Math.max(...opts.map((o) => Math.abs(o.value)));
}

export interface RelativeQuestionDef {
  id: string;
  promptAr: string;
  /** Feminine form addressing a female relative (the subject stays third person). */
  promptArF?: string;
  promptEn: string;
  options: { value: string; score: number; labelAr: string; labelEn: string }[];
}

export const RELATIVE_PRE_SESSION_QUESTIONS: RelativeQuestionDef[] = [
  {
    id: 'rel_sleep',
    promptAr: 'في الأسبوعين اللي فاتوا، نومه كان عامل إزاي؟',
    promptEn: 'Over the past two weeks, how has their sleep seemed?',
    options: [
      { value: 'much_less', score: 2, labelAr: 'أقل من العادي بكتير', labelEn: 'Much less than usual' },
      { value: 'slightly_less', score: 1, labelAr: 'أقل شوية', labelEn: 'Slightly less' },
      { value: 'normal', score: 0, labelAr: 'زي العادي', labelEn: 'About normal' },
      { value: 'more', score: 0, labelAr: 'أكتر من العادي', labelEn: 'More than usual' },
    ],
  },
  {
    id: 'rel_mood_swings',
    promptAr: 'هل لاحظت تقلبات مزاج حادة أو عصبية زيادة؟',
    promptArF: 'هل لاحظتي تقلبات مزاج حادة أو عصبية زيادة؟',
    promptEn: 'Have you noticed sharp mood swings or increased irritability?',
    options: [
      { value: 'none', score: 0, labelAr: 'لأ، مستقر تقريبًا', labelEn: 'No, mostly steady' },
      { value: 'mild', score: 1, labelAr: 'شوية تقلبات خفيفة', labelEn: 'Mild fluctuations' },
      { value: 'marked', score: 2, labelAr: 'تقلبات واضحة أو عصبية شديدة', labelEn: 'Marked swings or strong irritability' },
    ],
  },
  {
    id: 'rel_medication',
    promptAr: 'الالتزام بالدواء كان عامل إزاي؟',
    promptEn: 'How has medication adherence looked from your perspective?',
    options: [
      { value: 'regular', score: 0, labelAr: 'منتظم في ميعاده', labelEn: 'Consistent on schedule' },
      { value: 'missed_some', score: 1, labelAr: 'فوّت أيام قليلة', labelEn: 'Missed a few doses' },
      { value: 'stopped', score: 2, labelAr: 'وقّف الدواء تقريبًا', labelEn: 'Mostly stopped taking it' },
    ],
  },
  {
    id: 'rel_functioning',
    promptAr: 'الأكل والنشاط اليومي والاهتمام بنفسه؟',
    promptEn: 'How are their eating, daily routine, and self-care?',
    options: [
      { value: 'normal', score: 0, labelAr: 'طبيعي وقريب من العادي', labelEn: 'Normal and steady' },
      { value: 'withdrawn', score: 1, labelAr: 'أقل من العادي / منعزل شوية', labelEn: 'Reduced / somewhat withdrawn' },
      { value: 'impaired', score: 2, labelAr: 'متأثر جدًا أو رافض الأكل/الخروج', labelEn: 'Strongly affected' },
    ],
  },
  {
    id: 'rel_worrying_behavior',
    promptAr: 'هل سمعت أو شفت أي كلام عن إيذاء النفس أو تصرف مقلق جدًا؟',
    promptArF: 'هل سمعتي أو شفتي أي كلام عن إيذاء النفس أو تصرف مقلق جدًا؟',
    promptEn: 'Have you heard or noticed any talk of self-harm or very concerning behavior?',
    options: [
      { value: 'no', score: 0, labelAr: 'لأ', labelEn: 'No' },
      { value: 'concerning', score: 2, labelAr: 'تصرف مقلق محتاج متابعة', labelEn: 'Concerning behavior needing attention' },
      { value: 'self_harm_talk', score: 3, labelAr: 'أيوه، كلام عن الموت أو إيذاء النفس', labelEn: 'Yes, talk of death or self-harm' },
    ],
  },
];

export const CONCERN_CHIPS = [
  { id: 'no_sleep', labelAr: 'مش بينام', labelEn: 'Not sleeping', riskWeight: 2 },
  { id: 'talk_death', labelAr: 'بيتكلم عن الموت', labelEn: 'Talking about death', riskWeight: 3 },
  { id: 'stopped_meds', labelAr: 'ساب الدوا', labelEn: 'Stopped medication', riskWeight: 1 },
  { id: 'very_irritable', labelAr: 'عصبي جدًا', labelEn: 'Very irritable', riskWeight: 1 },
  { id: 'overspending', labelAr: 'بيصرف كتير', labelEn: 'Excessive spending', riskWeight: 2 },
  { id: 'isolated', labelAr: 'منعزل', labelEn: 'Withdrawn / isolated', riskWeight: 1 },
  { id: 'other', labelAr: 'حاجة تانية', labelEn: 'Something else', riskWeight: 0 },
];

/** Arabic prompt in the signed-in user's address form. */
export function promptArFor(q: { promptAr: string; promptArF?: string }): string {
  return byForm(q.promptAr, q.promptArF);
}

/** Arabic option label in the signed-in user's address form. */
export function labelArFor(o: { labelAr: string; labelArF?: string }): string {
  return byForm(o.labelAr, o.labelArF);
}
