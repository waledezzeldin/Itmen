import { createHash } from 'node:crypto';
import type { Express, Request } from 'express';
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import type { AIProvider } from '../ai/index.ts';
import { getAdmin } from '../notify/admin.ts';
import { TIME_ZONES } from '../notify/messages.ts';
import { assessConcern, assessMessage } from './ai.ts';
import { seedDemo } from './demo.ts';
import { assessRelativeReportRisk, assessRiskRules, combineRisk, scoreAssessment } from '../../src/shared/riskEngine.ts';
import { CONCERN_CHIPS, QUESTION_BANK, RELATIVE_PRE_SESSION_QUESTIONS, SAFETY_ACTIVE_OPTIONS } from '../../src/shared/questionBank.ts';
import { hasSelfHarmItem, QUESTIONNAIRES } from '../../src/shared/questionnaires.ts';
import { addDaysToDateId, isValidDateId, resolveEffectiveMedicationForDate } from '../../src/shared/medications.ts';
import { DAILY_CHAT_CAP } from '../../src/shared/safetyConfig.ts';
import type { AddressForm, CheckinAnswer, DailyCheckin, DailyMedicationLog, Medication, RelativeReportAnswer, RiskLevel, SubjectRecord } from '../../src/shared/types.ts';

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const DEMO_USERS = new Set(['L7YwcuQHiwTM3zsHrFZdtkm9zHA2', 'rX5Y2zlncqaATYF30XDsT0lqjeh1', 'ZyftlYR1v2QdkXsAvYStffMIBgm2']);
const KINDS = ['checkin', 'chat', 'questionnaire', 'relative', 'danger', 'clarification', 'medication'] as const;
type Kind = typeof KINDS[number];
type Body = Record<string, unknown>;
type Result = {
  riskLevel: RiskLevel;
  alertId?: string;
  scores?: DailyCheckin['scores'];
  replySaved?: boolean;
  needsFollowupClarification?: boolean;
  messageId?: string;
};

class RiskError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw new RiskError(400, message);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

function object(value: unknown): Body {
  requireInput(value && typeof value === 'object' && !Array.isArray(value), 'Invalid input');
  return value as Body;
}

function optionalText(value: unknown, limit = 2000): string {
  if (value === undefined) return '';
  requireInput(typeof value === 'string' && value.length <= limit, 'Invalid text');
  return value.trim();
}

function checkinAnswers(value: unknown): CheckinAnswer[] {
  requireInput(Array.isArray(value) && value.length <= 10, 'Invalid check-in answers');
  const seen = new Set<string>();
  return value.map((input) => {
    const { questionId, value, label } = object(input);
    requireInput(isId(questionId) && Object.hasOwn(QUESTION_BANK, questionId) && !seen.has(questionId), 'Invalid question');
    const question = QUESTION_BANK[questionId];
    requireInput(typeof value === 'number' &&
      (question.kind === 'number_stepper'
        ? value >= 0 && value <= 16 && Number.isInteger(value * 2)
        : question.options?.some((option) => option.value === value)), 'Invalid answer');
    seen.add(questionId);
    return { questionId, module: question.module, value, ...(typeof label === 'string' ? { label: label.slice(0, 200) } : {}) };
  });
}

function relativeAnswers(value: unknown): RelativeReportAnswer[] {
  requireInput(Array.isArray(value) && value.length === RELATIVE_PRE_SESSION_QUESTIONS.length, 'Incomplete relative report');
  return RELATIVE_PRE_SESSION_QUESTIONS.map((question) => {
    const answer = value.find((answer) => object(answer).questionId === question.id);
    const option = question.options.find((option) => option.value === answer?.value);
    requireInput(option, 'Invalid relative report answer');
    return { questionId: question.id, value: option.labelEn, label: question.promptEn, score: option.score };
  });
}

async function caller(req: Request, admin: ReturnType<typeof getAdmin>) {
  if (!admin) throw new RiskError(503, 'Clinical submissions are temporarily unavailable');
  const token = /^Bearer (.+)$/.exec(req.header('authorization') || '')?.[1];
  if (!token) throw new RiskError(401, 'Sign in to continue');
  const identity = await admin.auth.verifyIdToken(token).catch((err) => {
    console.warn('[risk] verifyIdToken failed:', (err as { code?: string })?.code ?? (err instanceof Error ? err.message : String(err)));
    return null;
  });
  if (!identity) throw new RiskError(401, 'Sign in again to continue');
  if (!(identity.email_verified || identity.phone_number || DEMO_USERS.has(identity.uid))) {
    throw new RiskError(403, 'A verified account is required');
  }
  return { ...admin, uid: identity.uid, displayName: identity.name };
}

async function submit(req: Request, ai: AIProvider, admin: ReturnType<typeof getAdmin>): Promise<Result> {
  const { db, uid, displayName } = await caller(req, admin);
  const body = object(req.body);
  const { kind, requestId } = body;
  requireInput(KINDS.includes(kind as Kind) && isId(requestId), 'Invalid submission');
  const subjectUid = kind === 'relative' ? body.subjectUid : uid;
  requireInput(isId(subjectUid), 'Invalid subject');
  const subjectRef = db.doc(`subjects/${subjectUid}`);
  const linkRef = kind === 'relative' ? db.doc(`links/${subjectUid}_${uid}_relative`) : undefined;
  const receiptRef = subjectRef.collection('riskSubmissions').doc(`${uid}_${requestId}`);
  const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  function access(subjectData: unknown, linkData: Body | undefined): SubjectRecord {
    if (!subjectData) throw new RiskError(404, 'Patient record unavailable');
    const subject = subjectData as SubjectRecord;
    if (linkRef && (linkData?.status !== 'active' || linkData.type !== 'relative' ||
      linkData.subjectUid !== subjectUid || linkData.memberUid !== uid ||
      (body.reportType === 'pre_session' &&
        (!(linkData.permissions as { submitReports?: boolean } | undefined)?.submitReports || !subject.consent?.allowRelativeReports)))) {
      throw new RiskError(403, 'You cannot submit this report');
    }
    return subject;
  }
  function replay(data: Body | undefined): Result | undefined {
    if (!data) return;
    if (data.fingerprint !== fingerprint) throw new RiskError(409, 'Submission identifier already used');
    return data.result as Result;
  }

  const [subjectSnap, linkSnap, receiptSnap] = await Promise.all([subjectRef.get(), linkRef?.get(), receiptRef.get()]);
  const subject = access(subjectSnap.data(), linkSnap?.data());
  const previous = replay(receiptSnap.data());
  if (previous) return previous;

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const relativeName = String(linkSnap?.data()?.memberName || '');
  const names = [subject.displayName, relativeName, displayName, linkSnap?.get('subjectName')];
  const loadNames = async () => {
    const [links, patient, author] = await Promise.all([
      db.collection('links').where('subjectUid', '==', subjectUid).get(),
      db.doc(`users/${subjectUid}`).get(),
      uid === subjectUid ? undefined : db.doc(`users/${uid}`).get(),
    ]);
    return [...names, patient.get('displayName'), author?.get('displayName'),
      ...links.docs.flatMap((doc) => [doc.get('memberName'), doc.get('subjectName')])];
  };
  const addressForm: AddressForm = body.addressForm === 'male' || body.addressForm === 'female' ? body.addressForm : 'unspecified';
  const dialect = kind === 'relative' && typeof body.dialect === 'string' ? body.dialect : subject.dialect;
  let reasons: string[] = [];
  let result: Result = { riskLevel: 0 };
  let source = 'rules';
  let dataRef: DocumentReference | undefined;
  let data: Body = {};
  let replyRef: DocumentReference | undefined;
  let reply = '';
  let retryRef: DocumentReference | undefined;
  let questionnaire = false;
  let updateSubject: Body = {};

  if (kind === 'checkin' || kind === 'chat') {
    const checkin = kind === 'checkin';
    const answers = checkin ? checkinAnswers(body.answers) : [];
    const raw = optionalText(body.text);
    const messages = subjectRef.collection('messages');
    let message = raw;
    if (!checkin && body.retryMessageId !== undefined) {
      requireInput(isId(body.retryMessageId), 'Invalid message');
      retryRef = messages.doc(body.retryMessageId);
      const saved = (await retryRef.get()).data();
      if (!saved || saved.role !== 'user') throw new RiskError(404, 'Message unavailable');
      message = String(saved.text);
    }
    requireInput(checkin || message, 'Message required');
    const checkins = subjectRef.collection('checkins');
    const recent = await (checkin ? checkins.where('date', '<', day) : checkins).orderBy('date', 'desc').limit(30).get();
    const recentCheckins = recent.docs.map((doc) => doc.data() as DailyCheckin);
    const scores = scoreAssessment(answers);
    if (checkin && scores.medicationTaken === false) {
      const ids = body.missedMedicationIds ?? [];
      requireInput(Array.isArray(ids) && ids.length <= 20 && ids.every(isId), 'Invalid medication selection');
      const localDay = now.toLocaleDateString('en-CA', { timeZone: TIME_ZONES[subject.country] ?? 'UTC' });
      const referenceDay = addDaysToDateId(localDay, -1);
      const meds = await Promise.all([...new Set<string>(ids)].map((id) => subjectRef.collection('medications').doc(id).get()));
      for (const snap of meds) {
        if (!snap.exists) continue;
        const medication = snap.data() as Medication;
        const effective = resolveEffectiveMedicationForDate(medication, referenceDay);
        if (effective.state !== 'active' && effective.state !== 'tapering') continue;
        (scores.missedMedicationIds ??= []).push(snap.id);
        (scores.missedMedicationNames ??= []).push(`${medication.name} ${effective.effectiveDoseAmount}${effective.effectiveDoseUnit}`);
      }
    }
    const deterministic = assessRiskRules({ scores, freeText: message, recentCheckins });
    const model = message && deterministic.level < 3 && ai.available
      ? await (async () => {
          const knownNames = await loadNames();
          const history = checkin ? [] : (await messages.orderBy('createdAt', 'desc').limit(6).get()).docs
            .reverse().filter((doc) => doc.id !== retryRef?.id)
            .map((doc) => ({ role: String(doc.get('role')), text: doc.get('text') as string }));
          return assessMessage(ai, {
            dialect, addressForm, history, message, knownNames,
            ruleRiskLevel: deterministic.level, mode: checkin ? 'checkin_open' : 'chat',
          });
        })().catch(() => null)
      : null;
    result.riskLevel = combineRisk(deterministic.level, model?.level ?? 0);
    source = (model?.level ?? 0) > deterministic.level ? 'combined' : 'rules';
    reasons = [...deterministic.reasons, ...(model?.level && model.reason ? [model.reason] : [])];
    if (checkin) {
      Object.assign(scores, {
        stabilityScore: deterministic.stabilityScore, stabilityBand: deterministic.stabilityBand,
        riskScore: deterministic.riskScore, safetySeverity: deterministic.safetySeverity,
      });
      result.scores = scores;
      dataRef = subjectRef.collection('checkins').doc(day);
      data = { date: day, answers, scores, ...(raw ? { freeText: raw } : {}), riskLevel: result.riskLevel,
        riskReasons: reasons.length ? reasons : ['Routine check-in'], riskSource: source, missed: false };
      updateSubject = {
        currentRiskLevel: result.riskLevel, lastCheckinDate: day, missedStreak: 0,
        ...(scores.mood !== undefined ? { lastMood: scores.mood } : {}),
        ...(scores.sleepHours !== undefined ? { lastSleep: scores.sleepHours } : {}),
      };
    } else {
      const turnId = messages.doc().id;
      dataRef = retryRef ?? messages.doc(`${turnId}_0`);
      result.messageId = dataRef.id;
      data = { role: 'user', text: message, riskLevel: result.riskLevel, dayKey: day,
        ...(reasons[0] ? { riskReason: reasons[0].slice(0, 400) } : {}) };
      if (result.riskLevel < 3 && model?.reply) {
        reply = model.reply;
        replyRef = messages.doc(`${turnId}_1`);
      }
      result.needsFollowupClarification = Boolean(model?.clarify || result.riskLevel === 2);
    }
  } else if (kind === 'relative') {
    const preSession = body.reportType === 'pre_session';
    requireInput(preSession || body.reportType === 'concern', 'Invalid report type');
    const freeText = optionalText(body.text, 1500);
    const answers = preSession ? relativeAnswers(body.answers) : [];
    const chips = preSession ? [] : body.chips;
    requireInput(Array.isArray(chips) && chips.length <= CONCERN_CHIPS.length &&
      chips.every((chip) => CONCERN_CHIPS.some(({ id }) => id === chip)), 'Invalid concern tags');
    const concernChips = [...new Set<string>(chips)];
    requireInput(preSession || freeText || concernChips.length, 'Report required');
    const deterministic = assessRelativeReportRisk({ answers, concernChips, freeText });
    const model = !preSession && deterministic.level < 3 && ai.available
      ? await loadNames().then((knownNames) =>
          assessConcern(ai, { dialect, addressForm, chips: concernChips, text: freeText, knownNames })).catch(() => null)
      : null;
    result.riskLevel = combineRisk(deterministic.level, model?.level ?? 0);
    reasons = [...deterministic.reasons, ...(model?.level && model.reason ? [model.reason] : [])];
    source = 'relative_concern';
    dataRef = subjectRef.collection('relativeReports').doc();
    data = { relativeUid: uid, relativeName: relativeName.slice(0, 80) || 'Relative', type: body.reportType,
      answers, ...(concernChips.length ? { concernChips } : {}), ...(freeText ? { freeText } : {}),
      riskLevel: result.riskLevel, riskReasons: reasons.length ? reasons : ['Relative report submitted'], submittedAt: now.toISOString() };
  } else if (kind === 'questionnaire') {
    const { instrument, items, date } = body;
    requireInput(instrument === 'phq9' || instrument === 'gad7', 'Invalid questionnaire');
    requireInput(Array.isArray(items) && items.length === QUESTIONNAIRES[instrument].itemsEn.length &&
      items.every((item) => Number.isInteger(item) && item >= 0 && item <= 3), 'Invalid questionnaire answers');
    requireInput(typeof date === 'string' && isValidDateId(date) &&
      date >= addDaysToDateId(day, -1) && date <= addDaysToDateId(day, 1), 'Invalid questionnaire date');
    if (hasSelfHarmItem({ instrument, items })) {
      result.riskLevel = 2;
      reasons = ['PHQ-9 item 9 (thoughts of death or self-harm) above zero'];
    }
    questionnaire = true;
    dataRef = subjectRef.collection('questionnaires').doc(`${instrument}_${date}`);
    data = { instrument, date, items, total: items.reduce((sum, item) => sum + item, 0) };
  } else if (kind === 'danger') {
    result.riskLevel = 3;
    reasons = ['User reported immediate danger in Help'];
  } else if (kind === 'clarification') {
    const { answer } = body;
    const option = SAFETY_ACTIVE_OPTIONS.find((option) => option.value === answer);
    requireInput(typeof answer === 'number' && option, 'Invalid safety answer');
    result.riskLevel = answer === 4 ? 3 : answer >= 2 ? 2 : answer === 1 ? 1 : 0;
    reasons = [`Chat safety check: active thoughts rating ${answer}/4`];
    dataRef = subjectRef.collection('messages').doc();
    data = {
      role: 'user', text: dialect === 'english' ? option.labelEn : option.labelAr,
      riskLevel: result.riskLevel, dayKey: day,
      ...(result.riskLevel > 0 ? { riskReason: reasons[0] } : {}),
    };
  } else {
    const { date, medicationId } = body;
    requireInput(typeof date === 'string' && isValidDateId(date) &&
      date >= addDaysToDateId(day, -1) && date <= addDaysToDateId(day, 1) && isId(medicationId), 'Invalid medication log');
    const [log, med] = await Promise.all([
      subjectRef.collection('medicationLogs').doc(date).get(),
      subjectRef.collection('medications').doc(medicationId).get(),
    ]);
    const entry = (log.data() as DailyMedicationLog | undefined)?.entries.find((entry) => entry.medId === medicationId);
    if (entry?.status === 'missed' && med.exists) {
      const medication = med.data() as Medication;
      const effective = resolveEffectiveMedicationForDate(medication, date);
      if ((effective.state === 'active' || effective.state === 'tapering') &&
        (entry.missedReason === 'side_effects' || effective.state === 'tapering')) {
        result.riskLevel = 1;
        reasons = [entry.missedReason === 'side_effects'
          ? `Missed ${medication.name} due to side effects`
          : `Missed tapering dose: ${medication.name}`];
      }
    }
  }

  reasons = (reasons.length ? reasons : ['Elevated safety signal']).slice(0, 10).map((reason) => reason.slice(0, 400));
  return db.runTransaction(async (tx) => {
    const [freshSubject, freshLink, existingReceipt, existingData, todaysMessages] = await Promise.all([
      tx.get(subjectRef), linkRef ? tx.get(linkRef) : undefined,
      tx.get(receiptRef), dataRef ? tx.get(dataRef) : undefined,
      kind === 'chat' && !retryRef ? tx.get(subjectRef.collection('messages').where('dayKey', '==', day)) : undefined,
    ]);
    const current = access(freshSubject.data(), freshLink?.data());
    const committed = replay(existingReceipt.data());
    if (committed) return committed;
    if (questionnaire && existingData?.exists) throw new RiskError(409, 'Questionnaire already submitted for this date');
    if (retryRef && !existingData?.exists) throw new RiskError(404, 'Message unavailable');
    if (todaysMessages && todaysMessages.docs.filter((doc) => doc.get('role') === 'user').length >= DAILY_CHAT_CAP &&
      result.riskLevel < 3) throw new RiskError(429, 'Daily chat limit reached');
    const at = FieldValue.serverTimestamp();
    // Keep a retry from lowering the assessment already stored for the same message.
    const savedRisk = retryRef ? Number(existingData?.get('riskLevel') ?? 0) : 0;
    let response = result;
    if (retryRef && savedRisk > result.riskLevel && savedRisk <= 3) {
      response = { ...result, riskLevel: savedRisk as RiskLevel };
    }
    if (dataRef && !retryRef) {
      tx.set(dataRef, {
        ...data, createdAt: existingData?.get('createdAt') ?? at,
        ...(kind === 'checkin' ? { updatedAt: at } : {}),
      });
    } else if (retryRef && result.riskLevel > savedRisk) {
      tx.update(retryRef, { riskLevel: result.riskLevel, riskReason: reasons[0] });
    }
    if (replyRef && response.riskLevel < 3) {
      tx.create(replyRef, { role: 'agent', text: reply, riskLevel: 0, dayKey: day, createdAt: at });
      response = { ...response, replySaved: true };
    }
    if (result.riskLevel > 0 && (!retryRef || result.riskLevel > savedRisk)) {
      const alertRef = subjectRef.collection('alerts').doc();
      response = { ...response, alertId: alertRef.id };
      tx.create(alertRef, { level: result.riskLevel, reasons, source,
        safetyScreenShown: kind !== 'relative' && result.riskLevel === 3,
        deliveries: [], createdAt: at, updatedAt: at });
      tx.create(db.doc(`pendingRiskAlerts/${alertRef.id}`), { subjectUid, callerUid: uid, createdAt: at });
      if (source !== 'relative_concern' && kind !== 'checkin') {
        updateSubject = { currentRiskLevel: Math.max(current.currentRiskLevel ?? 0, result.riskLevel) };
      }
    }
    if (Object.keys(updateSubject).length) tx.update(subjectRef, { ...updateSubject, updatedAt: at });
    tx.create(receiptRef, { fingerprint, result: response, createdAt: at });
    return response;
  });
}

export function registerRiskRoutes(app: Express, ai: AIProvider, adminProvider = getAdmin): void {
  app.post('/api/risk/submit', async (req, res) => {
    try {
      res.json(await submit(req, ai, adminProvider()));
    } catch (err) {
      if (err instanceof RiskError) { res.status(err.status).json({ error: err.message }); return; }
      console.error('[risk] submission failed');
      res.status(500).json({ error: 'Clinical submission could not be saved' });
    }
  });
  app.post('/api/risk/demo', async (req, res) => {
    try {
      const { db, uid } = await caller(req, adminProvider());
      const doctor = (await db.doc(`doctors/${uid}`).get()).data();
      if (doctor?.status !== 'verified') throw new RiskError(403, 'A verified doctor is required');
      await seedDemo(db, uid, String(doctor.displayName || 'Doctor'));
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof RiskError) { res.status(err.status).json({ error: err.message }); return; }
      console.error('[risk] demo setup failed');
      res.status(500).json({ error: 'Demo records could not be saved' });
    }
  });
}
