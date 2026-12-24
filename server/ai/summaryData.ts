import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { QUESTION_BANK, MODULE_CATALOGUE, CONCERN_CHIPS, RELATIVE_PRE_SESSION_QUESTIONS } from '../../src/shared/questionBank.ts';
import { bandFor, QUESTIONNAIRES } from '../../src/shared/questionnaires.ts';
import { isValidDateId } from '../../src/shared/medications.ts';
import type { ClinicalAlert, DailyCheckin, DailyMedicationLog, Medication, QuestionnaireResult, RelativeReport } from '../../src/shared/types.ts';
import { serverRedactor } from './privacy.ts';

function date(value: unknown): string | undefined {
  const day = value instanceof Timestamp ? value.toDate().toISOString().slice(0, 10)
    : typeof value === 'string' ? value.slice(0, 10) : '';
  return isValidDateId(day) ? day : undefined;
}

function number(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

function choice<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((option) => option === value);
}

function list<T>(value: T[] | undefined, max: number): T[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

const dose = (amount: unknown, unit: unknown) => ({
  amount: number(amount, 0, 100000),
  unit: choice(unit, ['mg', 'ml', 'mcg', 'g', 'tab', 'drop']),
});

const medicationStatus = ['tapering', 'active', 'stopped'];

interface SummaryRecords {
  checkins: DailyCheckin[];
  reports: RelativeReport[];
  alerts: ClinicalAlert[];
  medications: Medication[];
  medicationLogs: DailyMedicationLog[];
  questionnaires: QuestionnaireResult[];
  protocolIds: string[];
}

/** Project explicitly approved fields. Strip direct identifiers from every retained free-text field. */
export function preVisitModelData(records: SummaryRecords, names: readonly unknown[]) {
  const redact = serverRedactor([
    ...names, ...records.reports.map((record) => record.relativeName),
    ...records.medications.map((record) => record.prescribedByName),
  ]);
  const reasons = (values: string[] | undefined) => list(values, 10).map((value) => redact(value, 400)).filter(Boolean);
  return {
    protocolIds: ['mood', ...MODULE_CATALOGUE.map(({ id }) => id)].filter((id) => records.protocolIds.includes(id)),
    checkins: records.checkins.slice(0, 14).map((record) => {
      const scores = record.scores ?? {};
      return {
        date: date(record.date),
        mood: number(scores.mood, 0, 10),
        energy: number(scores.energy, 0, 5),
        sleepHours: number(scores.sleepHours, 0, 24),
        medicationTaken: typeof scores.medicationTaken === 'boolean' ? scores.medicationTaken : undefined,
        stabilityScore: number(scores.stabilityScore, 0, 100),
        dailyIndicators: Object.entries(scores.indicators ?? {}).slice(0, 20).flatMap(([id, value]) => {
          if (!Object.hasOwn(QUESTION_BANK, id) || typeof value !== 'number' || !Number.isFinite(value)) return [];
          const question = QUESTION_BANK[id];
          const answer = question.options?.find((option) => option.value === value)?.labelEn;
          return answer ? [{ question: question.promptEn, answer }] : [];
        }),
        missedMedications: list(scores.missedMedicationNames, 20).map((name) => redact(name, 120)),
        riskLevel: number(record.riskLevel, 0, 3),
        riskReasons: reasons(record.riskReasons),
        freeText: redact(record.freeText) || undefined,
      };
    }),
    reports: records.reports.slice(0, 5).map((record) => ({
      type: choice(record.type, ['pre_session', 'concern']),
      date: date(record.submittedAt) ?? date(record.createdAt),
      answers: list(record.answers, 12).flatMap((answer) => {
        const question = RELATIVE_PRE_SESSION_QUESTIONS.find((item) => item.id === answer.questionId);
        const option = question?.options.find((item) => [item.value, item.labelEn, item.labelAr].includes(answer.value));
        return question && option ? [{ question: question.promptEn, answer: option.labelEn }] : [];
      }),
      concerns: CONCERN_CHIPS.filter(({ id }) => list(record.concernChips, 10).includes(id)).map(({ labelEn }) => labelEn),
      freeText: redact(record.freeText) || undefined,
    })),
    alerts: records.alerts.slice(0, 10).map((record) => ({
      level: number(record.level, 1, 3), reasons: reasons(record.reasons),
      date: date(record.createdAt), acknowledgedOn: date(record.ackAt),
    })),
    medications: [...records.medications].sort((a, b) =>
      medicationStatus.indexOf(a.status) - medicationStatus.indexOf(b.status)).slice(0, 15).map((record) => ({
      name: redact(record.name, 100),
      dose: dose(record.doseAmount, record.doseUnit),
      frequency: choice(record.frequency, ['once_daily', 'twice_daily', 'three_times_daily', 'as_needed', 'weekly']),
      status: choice(record.status, medicationStatus),
      startDate: date(record.startDate), stopDate: date(record.stopDate),
      taperSteps: list(record.taperSteps, 12).map((step) => ({
        dose: dose(step.doseAmount, step.doseUnit), startDate: date(step.startDate), endDate: date(step.endDate),
      })),
    })),
    medicationLogs: records.medicationLogs.slice(0, 14).map((record) => ({
      date: date(record.date),
      takenCount: number(record.takenCount, 0, 20), missedCount: number(record.missedCount, 0, 20),
      missed: list(record.entries, 20).filter((entry) => entry.status === 'missed').map((entry) => ({
        medName: redact(entry.medName, 100),
        dose: dose(entry.prescribedDoseAmount, entry.prescribedDoseUnit),
        isTapering: entry.isTapering === true,
        reason: choice(entry.missedReason, ['forgot', 'side_effects', 'ran_out', 'felt_better', 'cost', 'other']),
      })),
    })),
    questionnaires: records.questionnaires.slice(0, 6).flatMap((record) => {
      const id = choice(record.instrument, ['phq9', 'gad7']);
      const total = number(record.total, 0, id === 'phq9' ? 27 : 21);
      if (!id || total === undefined) return [];
      return [{
        instrument: QUESTIONNAIRES[id].name, date: date(record.date), total, band: bandFor(id, total).labelEn,
        ...(id === 'phq9' ? { item9: number(record.items?.[8], 0, 3) } : {}),
      }];
    }),
  };
}

export async function loadSummaryData(db: Firestore, subjectUid: string, protocols: string[], names: unknown[]) {
  const subject = db.collection('subjects').doc(subjectUid);
  async function recent<T>(collection: string, limit: number, order?: string): Promise<T[]> {
    const ref = subject.collection(collection);
    const query = order ? ref.orderBy(order, 'desc') : ref;
    const snapshot = await query.limit(limit).get();
    return snapshot.docs.map((doc) => doc.data() as T);
  }
  const [checkins, reports, alerts, medications, medicationLogs, questionnaires, links] = await Promise.all([
    recent<DailyCheckin>('checkins', 14, 'date'),
    recent<RelativeReport>('relativeReports', 5, 'createdAt'),
    recent<ClinicalAlert>('alerts', 10, 'createdAt'),
    recent<Medication>('medications', 30),
    recent<DailyMedicationLog>('medicationLogs', 14, 'date'),
    recent<QuestionnaireResult>('questionnaires', 6, 'date'),
    db.collection('links').where('subjectUid', '==', subjectUid).get(),
  ]);
  const circleNames = links.docs.flatMap((doc) => [doc.get('memberName'), doc.get('subjectName')]);
  return preVisitModelData({ checkins, reports, alerts, medications, medicationLogs, questionnaires, protocolIds: protocols },
    [...names, ...circleNames]);
}
