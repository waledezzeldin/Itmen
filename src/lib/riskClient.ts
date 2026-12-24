import { auth } from './firebase';
import { getAddressForm } from '../shared/i18n';
import type { AlertDispatchResult, CheckinAnswer, DailyCheckin, Dialect, QuestionnaireId, RelativeReportAnswer, RiskLevel } from '../shared/types';
import { notifyAlert } from './notifications';

type Submission =
  | { kind: 'checkin'; answers: CheckinAnswer[]; text: string; missedMedicationIds: string[] }
  | { kind: 'chat'; text: string; retryMessageId?: string }
  | { kind: 'questionnaire'; instrument: QuestionnaireId; items: number[]; date: string }
  | { kind: 'relative'; subjectUid: string; reportType: 'pre_session'; answers: Pick<RelativeReportAnswer, 'questionId' | 'value'>[]; text: string }
  | { kind: 'relative'; subjectUid: string; reportType: 'concern'; dialect: Dialect; chips: string[]; text: string }
  | { kind: 'medication'; date: string; medicationId: string }
  | { kind: 'clarification'; answer: number }
  | { kind: 'danger' };

interface RiskResult {
  riskLevel: RiskLevel;
  alertId?: string;
  scores?: DailyCheckin['scores'];
  messageId?: string;
  replySaved?: boolean;
  needsFollowupClarification?: boolean;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Sign in to continue');
  const encodedBody = JSON.stringify(body);
  const send = () => fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: encodedBody,
    signal: AbortSignal.timeout(40_000),
  });
  const response = await send().catch((err: unknown) => {
    // Reuse the receipt ID if the first response was lost after the server committed it.
    if (path === '/api/risk/submit' && navigator.onLine) return send();
    throw err;
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Submission failed');
  }
  return response.json() as Promise<T>;
}

export async function submitRisk(subjectUid: string, submission: Submission): Promise<RiskResult & {
  dispatch?: Promise<AlertDispatchResult>;
}> {
  const result = await post<RiskResult>('/api/risk/submit', {
    ...submission, requestId: crypto.randomUUID(), addressForm: getAddressForm(),
  });
  return {
    ...result,
    ...(result.alertId ? { dispatch: notifyAlert(subjectUid, result.alertId, 0) } : {}),
  };
}

export async function reportImmediateDanger(subjectUid: string): Promise<AlertDispatchResult> {
  const result = await submitRisk(subjectUid, { kind: 'danger' });
  if (!result.dispatch) throw new Error('Alert unavailable');
  return result.dispatch;
}

export const seedRiskDemo = async (): Promise<void> => { await post('/api/risk/demo', {}); };
