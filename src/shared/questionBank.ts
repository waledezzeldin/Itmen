import { DailyCheckin, ProtocolModuleId } from './types';
import { byForm } from './i18n';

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

export const QUESTION_BANK: Record<string, QuestionDef> = {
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
  },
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
  },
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
  },
  cssrs_intent: {
    id: 'cssrs_intent',
    module: 'risk',
    kind: 'choice_list',
    promptAr: 'هل عندك أي أفكار إنك تأذي نفسك أو تنهي حياتك؟',
    promptEn: 'Have you had any thoughts of hurting yourself or ending your life?',
    options: YES_NO_OPTIONS,
  },
  open_thought: {
    id: 'open_thought',
    module: 'mood',
    kind: 'text_answer',
    promptAr: 'في حاجة شاغلة بالك النهارده؟',
    promptEn: 'Is there anything on your mind today?',
  },
};

/**
 * Deterministic select_questions tool (max 5 questions per daily check-in, CHK-02).
 * Applies clinical rules such as adding mania screener after 2 nights of <=4h sleep.
 */
export function selectQuestions(
  protocolIds: ProtocolModuleId[],
  recentCheckins: DailyCheckin[]
): QuestionDef[] {
  const selected: QuestionDef[] = [
    QUESTION_BANK.mood_daily,
    QUESTION_BANK.sleep_hours,
  ];

  // Check if last 2 check-ins had short sleep (<= 4 hours)
  const lastTwo = recentCheckins.slice(0, 2);
  const shortSleepStreak =
    lastTwo.length >= 2 &&
    lastTwo.every((c) => typeof c.scores.sleepHours === 'number' && c.scores.sleepHours <= 4);

  const lastMoodLow =
    recentCheckins.length >= 1 &&
    typeof recentCheckins[0].scores.mood === 'number' &&
    recentCheckins[0].scores.mood <= 4;

  if ((protocolIds.includes('bipolar') && shortSleepStreak) || shortSleepStreak) {
    selected.push(QUESTION_BANK.asrm_elevated);
  } else if (protocolIds.includes('depression')) {
    selected.push(QUESTION_BANK.phq_interest);
  } else if (protocolIds.includes('anxiety')) {
    selected.push(QUESTION_BANK.gad_nervous);
  } else {
    selected.push(QUESTION_BANK.energy_daily);
  }

  // Add C-SSRS screener if risk module is enabled and mood dropped, or med adherence otherwise
  if (protocolIds.includes('risk') && (lastMoodLow || recentCheckins.length % 3 === 0)) {
    selected.push(QUESTION_BANK.cssrs_intent);
  } else {
    selected.push(QUESTION_BANK.med_adherence);
  }

  selected.push(QUESTION_BANK.open_thought);
  return selected.slice(0, 5);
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
