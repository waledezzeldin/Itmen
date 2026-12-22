import type { ProtocolModuleId, QuestionnaireId, QuestionnaireResult } from './types.ts';

/**
 * Periodic validated questionnaires, taken outside the daily check-in.
 * English item text is the standard PHQ-9 / GAD-7 wording (free to use, no permission needed).
 * The Arabic text below is a DRAFT translation: replace it with a validated Arabic version
 * chosen by the clinical consultant before real-patient use.
 * Totals are shown to the doctor only, never to the patient.
 */
export interface QuestionnaireDef {
  id: QuestionnaireId;
  name: string;
  modules: ProtocolModuleId[];
  intervalDays: number;
  stemAr: string;
  stemEn: string;
  itemsAr: string[];
  itemsEn: string[];
  /** Upper bound (inclusive) of each severity band, with labels. */
  bands: { max: number; labelAr: string; labelEn: string }[];
}

export const FREQUENCY_OPTIONS = [
  { value: 0, labelAr: 'خالص', labelEn: 'Not at all' },
  { value: 1, labelAr: 'كام يوم', labelEn: 'Several days' },
  { value: 2, labelAr: 'أكتر من نص الأيام', labelEn: 'More than half the days' },
  { value: 3, labelAr: 'كل يوم تقريبًا', labelEn: 'Nearly every day' },
];

const STEM_AR = 'خلال الأسبوعين اللي فاتوا، قد إيه ضايقتك الحاجة دي؟';
const STEM_EN = 'Over the last 2 weeks, how often have you been bothered by the following?';

export const QUESTIONNAIRES: Record<QuestionnaireId, QuestionnaireDef> = {
  phq9: {
    id: 'phq9',
    name: 'PHQ-9',
    modules: ['depression'],
    intervalDays: 14,
    stemAr: STEM_AR,
    stemEn: STEM_EN,
    itemsEn: [
      'Little interest or pleasure in doing things',
      'Feeling down, depressed, or hopeless',
      'Trouble falling or staying asleep, or sleeping too much',
      'Feeling tired or having little energy',
      'Poor appetite or overeating',
      'Feeling bad about yourself — or that you are a failure or have let yourself or your family down',
      'Trouble concentrating on things, such as reading the newspaper or watching television',
      'Moving or speaking so slowly that other people could have noticed — or the opposite, being so fidgety or restless that you have been moving around a lot more than usual',
      'Thoughts that you would be better off dead, or of hurting yourself in some way',
    ],
    itemsAr: [
      'قلة الاهتمام أو المتعة في عمل الحاجات',
      'الإحساس بالضيق أو الاكتئاب أو فقدان الأمل',
      'صعوبة في النوم أو الاستمرار فيه، أو النوم الزيادة',
      'الإحساس بالتعب أو قلة الطاقة',
      'ضعف الشهية أو الأكل الزيادة',
      'الإحساس بالسوء تجاه النفس، أو بالفشل أو بخذلان النفس أو العيلة',
      'صعوبة التركيز في حاجات زي القراية أو مشاهدة التلفزيون',
      'بطء في الحركة أو الكلام لدرجة إن الناس تلاحظ، أو العكس: توتر وحركة زيادة عن العادي',
      'أفكار إن الموت أحسن، أو أفكار عن إيذاء النفس بأي شكل',
    ],
    bands: [
      { max: 4, labelAr: 'بسيط جدًا', labelEn: 'Minimal' },
      { max: 9, labelAr: 'خفيف', labelEn: 'Mild' },
      { max: 14, labelAr: 'متوسط', labelEn: 'Moderate' },
      { max: 19, labelAr: 'متوسط لشديد', labelEn: 'Moderately severe' },
      { max: 27, labelAr: 'شديد', labelEn: 'Severe' },
    ],
  },
  gad7: {
    id: 'gad7',
    name: 'GAD-7',
    modules: ['anxiety', 'panic'],
    intervalDays: 14,
    stemAr: STEM_AR,
    stemEn: STEM_EN,
    itemsEn: [
      'Feeling nervous, anxious, or on edge',
      'Not being able to stop or control worrying',
      'Worrying too much about different things',
      'Trouble relaxing',
      'Being so restless that it is hard to sit still',
      'Becoming easily annoyed or irritable',
      'Feeling afraid, as if something awful might happen',
    ],
    itemsAr: [
      'الإحساس بالعصبية أو القلق أو التوتر',
      'عدم القدرة على إيقاف القلق أو التحكم فيه',
      'القلق الزيادة على حاجات كتير مختلفة',
      'صعوبة الاسترخاء',
      'التململ لدرجة صعوبة القعدة في مكان واحد',
      'سهولة الانزعاج أو العصبية',
      'الخوف كأن حاجة وحشة ممكن تحصل',
    ],
    bands: [
      { max: 4, labelAr: 'بسيط جدًا', labelEn: 'Minimal' },
      { max: 9, labelAr: 'خفيف', labelEn: 'Mild' },
      { max: 14, labelAr: 'متوسط', labelEn: 'Moderate' },
      { max: 21, labelAr: 'شديد', labelEn: 'Severe' },
    ],
  },
};

export function bandFor(id: QuestionnaireId, total: number) {
  return QUESTIONNAIRES[id].bands.find((b) => total <= b.max) ?? QUESTIONNAIRES[id].bands.at(-1)!;
}

function daysBetween(fromId: string, toId: string): number {
  const a = Date.UTC(+fromId.slice(0, 4), +fromId.slice(5, 7) - 1, +fromId.slice(8, 10));
  const b = Date.UTC(+toId.slice(0, 4), +toId.slice(5, 7) - 1, +toId.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** Questionnaires due today for these modules, given past results (any order). */
export function dueQuestionnaires(
  protocolIds: ProtocolModuleId[],
  results: QuestionnaireResult[],
  todayId: string
): QuestionnaireId[] {
  return (Object.values(QUESTIONNAIRES) as QuestionnaireDef[])
    .filter((q) => q.modules.some((m) => protocolIds.includes(m)))
    .filter((q) => {
      const last = results
        .filter((r) => r.instrument === q.id)
        .map((r) => r.date)
        .sort()
        .at(-1);
      return !last || daysBetween(last, todayId) >= q.intervalDays;
    })
    .map((q) => q.id);
}

/** PHQ-9 item 9 above zero should trigger the safety step and alert the doctor. */
export function hasSelfHarmItem(result: Pick<QuestionnaireResult, 'instrument' | 'items'>): boolean {
  return result.instrument === 'phq9' && (result.items[8] ?? 0) > 0;
}
