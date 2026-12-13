import { deidentifyText } from '../shared/riskEngine';
import { getAddressForm } from '../shared/i18n';
import { QUESTION_BANK } from '../shared/questionBank';
import { bandFor, QUESTIONNAIRES } from '../shared/questionnaires';
import {
  QuestionnaireResult,
  AddressForm,
  ClinicalAlert,
  DailyCheckin,
  DailyMedicationLog,
  Dialect,
  DiscrepancyItem,
  Locale,
  Medication,
  ProtocolModuleId,
  RelativeReport,
  RiskLevel,
} from '../shared/types';

export async function fetchCheckinReflection(params: {
  dialect: Dialect;
  mood?: number;
  sleepHours?: number;
  medicationTaken?: boolean;
  riskLevel: RiskLevel;
  /** Grammar only. Defaults to the signed-in user's choice. */
  addressForm?: AddressForm;
}): Promise<string> {
  try {
    const res = await fetch('/api/agent/checkin-reflection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, addressForm: params.addressForm ?? getAddressForm() }),
    });
    if (!res.ok) return '';
    const data = await res.json();
    return data.reflection || '';
  } catch {
    return '';
  }
}

export async function assessAndReplyWithAgent(params: {
  dialect: Dialect;
  message: string;
  knownNames?: string[];
  history?: { role: string; text: string }[];
  ruleRiskLevel: RiskLevel;
  mode?: 'chat' | 'checkin_open';
  /** Grammar only. Defaults to the signed-in user's choice. */
  addressForm?: AddressForm;
}): Promise<{
  llmRiskLevel: RiskLevel;
  llmReason: string;
  reply: string;
  needsFollowupClarification: boolean;
  fallback?: boolean;
}> {
  const safeMessage = deidentifyText(params.message, params.knownNames || []);
  const safeHistory = (params.history || []).map((h) => ({
    role: h.role,
    text: deidentifyText(h.text, params.knownNames || []),
  }));

  try {
    const res = await fetch('/api/agent/assess-and-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dialect: params.dialect,
        message: safeMessage,
        history: safeHistory,
        ruleRiskLevel: params.ruleRiskLevel,
        mode: params.mode || 'chat',
        addressForm: params.addressForm ?? getAddressForm(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        llmRiskLevel: 0,
        llmReason: data.llmReason || 'fallback_on_error',
        reply: '',
        needsFollowupClarification: false,
        fallback: true,
      };
    }
    return {
      llmRiskLevel: (Math.min(3, Math.max(0, Number(data.llmRiskLevel) || 0)) as RiskLevel),
      llmReason: data.llmReason || '',
      reply: data.reply || '',
      needsFollowupClarification: Boolean(data.needsFollowupClarification),
    };
  } catch {
    return {
      llmRiskLevel: 0,
      llmReason: 'network_fallback',
      reply: '',
      needsFollowupClarification: false,
      fallback: true,
    };
  }
}

export async function submitRelativeConcernToAgent(params: {
  dialect: Dialect;
  chips: string[];
  text: string;
  knownNames?: string[];
  /** The relative's own address form (grammar only). Defaults to the signed-in user's choice. */
  addressForm?: AddressForm;
}): Promise<{ riskLevel: RiskLevel; reason: string; guidanceToRelative: string }> {
  const safeText = deidentifyText(params.text, params.knownNames || []);
  try {
    const res = await fetch('/api/agent/relative-concern', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dialect: params.dialect,
        chips: params.chips,
        text: safeText,
        addressForm: params.addressForm ?? getAddressForm(),
      }),
    });
    if (!res.ok) throw new Error('Failed');
    const data = await res.json();
    return {
      riskLevel: (Math.min(3, Math.max(0, Number(data.riskLevel) || 0)) as RiskLevel),
      reason: data.reason || 'Relative concern report',
      guidanceToRelative: data.guidanceToRelative || '',
    };
  } catch {
    return {
      riskLevel: params.chips.includes('talk_death') ? 3 : 1,
      reason: 'Relative concern report (rule fallback)',
      guidanceToRelative: '',
    };
  }
}

export async function generatePreVisitSummary(params: {
  locale: Locale;
  checkins: DailyCheckin[];
  relativeReports: RelativeReport[];
  alerts: ClinicalAlert[];
  protocolIds: ProtocolModuleId[];
  medications?: Medication[];
  medicationLogs?: DailyMedicationLog[];
  questionnaires?: QuestionnaireResult[];
  knownNames?: string[];
}): Promise<{
  text: string;
  trendSummary: string;
  discrepancies: DiscrepancyItem[];
  suggestedQuestions: string[];
  citations: string[];
  modelVersion: string;
  promptVersion: string;
}> {
  // Name each raw daily indicator so the model reads "question → answer", not item ids.
  const namedIndicators = (c: DailyCheckin) =>
    Object.entries(c.scores.indicators ?? {}).map(([id, v]) => {
      const q = QUESTION_BANK[id];
      return {
        question: q?.promptEn ?? id,
        answer: q?.options?.find((o) => o.value === v)?.labelEn ?? v,
      };
    });
  const deidentifiedCheckins = params.checkins.map((c) => ({
    date: c.date,
    scores: { ...c.scores, indicators: undefined },
    dailyIndicators: namedIndicators(c),
    riskLevel: c.riskLevel,
    riskReasons: c.riskReasons,
    freeText: c.freeText ? deidentifyText(c.freeText, params.knownNames || []) : undefined,
  }));

  const deidentifiedReports = params.relativeReports.map((r) => ({
    type: r.type,
    submittedAt: r.submittedAt,
    answers: r.answers,
    concernChips: r.concernChips,
    freeText: r.freeText ? deidentifyText(r.freeText, params.knownNames || []) : undefined,
    riskLevel: r.riskLevel,
  }));

  const deidentifiedMeds = (params.medications || []).map((m) => ({
    name: m.name,
    dose: `${m.doseAmount} ${m.doseUnit}`,
    frequency: m.frequency,
    status: m.status,
    startDate: m.startDate,
    stopDate: m.stopDate,
    taperSteps: m.taperSteps.map((s) => ({
      dose: `${s.doseAmount} ${s.doseUnit}`,
      startDate: s.startDate,
      endDate: s.endDate,
    })),
  }));

  const deidentifiedMedLogs = (params.medicationLogs || []).slice(0, 14).map((l) => ({
    date: l.date,
    takenCount: l.takenCount,
    missedCount: l.missedCount,
    missed: l.entries
      .filter((e) => e.status === 'missed')
      .map((e) => ({
        medName: e.medName,
        dose: `${e.prescribedDoseAmount} ${e.prescribedDoseUnit}`,
        isTapering: e.isTapering,
        reason: e.missedReason,
      })),
  }));

  const res = await fetch('/api/agent/pre-visit-summary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locale: params.locale,
      checkins: deidentifiedCheckins,
      relativeReports: deidentifiedReports,
      alerts: params.alerts.map((a) => ({
        level: a.level,
        reasons: a.reasons,
        source: a.source,
        ackAt: a.ackAt,
      })),
      protocolIds: params.protocolIds,
      medications: deidentifiedMeds,
      medicationLogs: deidentifiedMedLogs,
      questionnaires: (params.questionnaires || []).slice(0, 6).map((q) => ({
        instrument: QUESTIONNAIRES[q.instrument].name,
        date: q.date,
        total: q.total,
        band: bandFor(q.instrument, q.total).labelEn,
        ...(q.instrument === 'phq9' ? { item9: q.items[8] } : {}),
      })),
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to generate pre-visit summary');
  }
  return res.json();
}
