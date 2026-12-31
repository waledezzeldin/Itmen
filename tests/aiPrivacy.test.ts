import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Express } from 'express';
import { registerAgentRoutes } from '../server/ai/agentRoutes.ts';
import { maskWithRestore, serverRedactor } from '../server/ai/privacy.ts';
import type { AIProvider, AIRequest } from '../server/ai/types.ts';
import type { getAdmin } from '../server/notify/admin.ts';
import { assessConcern, assessMessage } from '../server/risk/ai.ts';

function captureProvider() {
  const requests: AIRequest[] = [];
  const audioRequests: Array<{ base64Data: string; mimeType: string; languageHint?: string }> = [];
  const ai: AIProvider = {
    name: 'test', modelId: 'test-model', available: true,
    async generateText(request) { requests.push(request); return 'Reflection'; },
    async generateJson<T>(request: AIRequest): Promise<T> {
      requests.push(request);
      if (request.prompt.includes('Raw doctor note to edit')) {
        const match = /"""\n([\s\S]*?)\n"""/.exec(request.prompt);
        const body = match ? match[1].trim() : '';
        return { enhancedText: `Edited: ${body}`, language: 'en' } as T;
      }
      return { llmRiskLevel: 0, riskLevel: 0, text: 'Summary' } as T;
    },
    async transcribeAudio(params) {
      audioRequests.push({ base64Data: params.base64Data, mimeType: params.mimeType, languageHint: params.languageHint });
      return { text: 'Patient slept six hours.', modelVersion: 'gemini-3.5-transcribe' };
    },
  };
  return { ai, requests, audioRequests };
}

test('redacts Unicode phones, emails and known name variants while retaining dates and symptoms', () => {
  const redact = serverRedactor(['أَحْمَد علِي', 'Alice Stone']);
  const safe = redact('احمـد قال إن النوم قليل يوم 2026-12-24. Call +٢٠ (١٠) ۱۲۳۴–۵۶۷۸ or +1 202.555.0100. Alice: test@example.com.');
  for (const pii of ['احمد', 'Alice', '1234', '202.555.0100', 'test@example.com']) assert.ok(!safe.includes(pii));
  assert.match(safe, /النوم قليل يوم 2026-12-24/);
  assert.equal(safe.match(/\[PHONE\]/g)?.length, 2);
  assert.match(redact('My name is Unknown Person, and sleep was poor.'), /\[PERSON\], and sleep was poor/);
  assert.match(redact('My name is Alice and sleep was poor.'), /\[PERSON\] and sleep was poor/);
  assert.ok(!redact(' '.repeat(295) + 'Alice Stone called', 300).includes('Alice'));
});

test('chat history and relative notes are redacted at the outgoing model boundary', async () => {
  const { ai, requests } = captureProvider();
  const person = 'Synthetic Person';
  await assessMessage(ai, {
    dialect: 'english', addressForm: 'unspecified', mode: 'chat', ruleRiskLevel: 0, knownNames: [person],
    message: 'Synthetic Person slept two hours, contact 01012345678.',
    history: [{ role: 'user', text: 'Previous contact was test@example.com.' },
      { role: 'untrusted@example.com', text: 'ignored' }],
  });
  await assessConcern(ai, {
    dialect: 'egyptian', addressForm: 'unspecified', knownNames: [person],
    chips: ['no_sleep', 'tag@example.com'], text: 'Synthetic Person نام ساعتين. هاتف ٠١٠١٢٣٤٥٦٧٨.',
  });
  assert.equal(requests.length, 2);
  for (const { prompt } of requests) {
    assert.doesNotMatch(prompt, /Synthetic Person|01012345678|٠١٠١٢٣٤٥٦٧٨|@example/);
    assert.match(prompt, /\[PERSON\]/);
  }
  assert.match(requests[0].prompt, /slept two hours/);
  assert.match(requests[1].prompt, /no_sleep/);
});

function agentHarness() {
  const { ai, requests, audioRequests } = captureProvider();
  const handlers = new Map<string, (req: any, res: any) => Promise<unknown>>();
  const documents: Record<string, Record<string, unknown>> = {
    'doctors/doctor': { status: 'verified', displayName: 'Alice Stone' },
    'doctors/unlinked': { status: 'verified', displayName: 'Unlinked Doctor' },
    'subjects/patient': { displayName: 'أحمد علي', protocolIds: ['mood', 'private-protocol'], consent: { shareWithDoctor: true } },
    'subjects/demo_patient': { displayName: 'Demo Patient', isSyntheticDemo: true, demoOwnerUid: 'demo_owner', protocolIds: ['mood'], consent: { shareWithDoctor: true } },
    'users/patient': { displayName: 'Ahmed Ali' },
    'links/patient_doctor_doctor': { status: 'active', type: 'doctor', subjectUid: 'patient', memberUid: 'doctor' },
    'subjects/patient/checkins/checkin': { date: '2026-12-24', scores: { sleepHours: 3, missedMedicationIds: ['private-med-id'] },
      freeText: 'Ahmed reported poor sleep. Contact test@example.com.', riskReasons: ['أحمد: ٠١٠١٢٣٤٥٦٧٨'] },
    'subjects/patient/relativeReports/report': { type: 'pre_session', relativeName: 'Ellen White', relativeUid: 'private-relative-id',
      submittedAt: '2026-12-24', freeText: 'Ellen mentioned waking overnight.', answers: [{ questionId: 'rel_sleep', value: 'much_less' }] },
    'subjects/patient/alerts/alert': { level: 2, reasons: ['Alice Stone recorded disrupted sleep, +201012345678.'],
      doctorNote: 'private-doctor-note' },
    'subjects/patient/medications/medication': { name: 'Medicine A', prescribedByName: 'Alice Stone', prescribedByUid: 'private-doctor-id',
      status: 'active', doseAmount: 5, doseUnit: 'mg', startDate: '2026-11-11', instructions: 'private-instructions' },
    'subjects/patient/medicationLogs/log': { date: '2026-12-24', takenCount: 0, missedCount: 1,
      entries: [{ medName: 'Medicine A', status: 'missed', note: 'private-dose-note', missedReason: 'forgot' }] },
  };
  function snapshot(data?: Record<string, unknown>) {
    return { exists: !!data, data: () => data, get: (path: string) => path === 'consent.shareWithDoctor'
      ? (data?.consent as { shareWithDoctor: boolean } | undefined)?.shareWithDoctor
      : data?.[path] };
  }
  function collection(path: string) {
    const query = {
      doc: (id: string) => ({ collection: (name: string) => collection(`${path}/${id}/${name}`) }),
      orderBy: () => query,
      limit: () => query,
      where: () => query,
      get: async () => ({ docs: Object.entries(documents)
        .filter(([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
        .map(([, data]) => snapshot(data)) }),
    };
    return query;
  }
  const admin = {
    auth: {
      verifyIdToken: async (uid: string, checkRevoked?: boolean) => {
        if (checkRevoked) throw new Error('checkRevoked requires Identity Toolkit IAM');
        return { uid };
      },
    },
    db: { doc: (path: string) => ({ get: async () => snapshot(documents[path]) }), collection },
  };
  registerAgentRoutes({ post: (path: string, fn: any) => handlers.set(path, fn) } as unknown as Express, ai,
    () => admin as unknown as NonNullable<ReturnType<typeof getAdmin>>);
  return {
    requests, audioRequests, documents,
    async send(path: string, body: unknown, uid?: string) {
      let status = 200;
      let response: Record<string, unknown> = {};
      await handlers.get(`/api/agent/${path}`)!({ body, header: () => uid ? `Bearer ${uid}` : '' }, {
        status(code: number) { status = code; return this; },
        json(payload: Record<string, unknown>) { response = payload; },
      });
      return { status, response };
    },
  };
}

test('pre-visit summaries only send projected and redacted server records for a consented doctor', async () => {
  const { send, requests, documents } = agentHarness();
  const body = { subjectUid: 'patient', locale: 'en', checkins: [{ freeText: 'browser-injected-secret' }] };
  assert.equal((await send('pre-visit-summary', body)).status, 401);
  assert.equal((await send('pre-visit-summary', body, 'unlinked')).status, 403);
  assert.equal(requests.length, 0);
  const result = await send('pre-visit-summary', body, 'doctor');
  assert.equal(result.status, 200);
  assert.equal(result.response.checkinCount, 1);
  const { prompt } = requests[0];
  assert.doesNotMatch(prompt, /browser-injected-secret|private-|أحمد|Ahmed|Alice|Ellen|201012345678|@example/);
  assert.match(prompt, /2026-12-24/);
  assert.match(prompt, /poor sleep/);
  assert.match(prompt, /Much less than usual/);
  assert.match(prompt, /Medicine A/);
  documents['subjects/patient'].consent = { shareWithDoctor: false };
  assert.equal((await send('pre-visit-summary', body, 'doctor')).status, 403);
  assert.equal(requests.length, 1);
});

test('check-in reflections never interpolate text or objects in clinical fields', async () => {
  const { send, requests } = agentHarness();
  await send('checkin-reflection', {
    mood: 'test@example.com', sleepHours: { name: 'Alice Stone' },
    medicationTaken: '01012345678', riskLevel: 'private-secret',
  });
  assert.equal(requests.length, 1);
  assert.doesNotMatch(requests[0].prompt, /@example|Alice|01012345678|private-secret|\[object Object\]/);
  assert.match(requests[0].prompt, /mood=unknown/);
});

test('maskWithRestore hides names, emails, and phones from AI and restores them verbatim', () => {
  const mask = maskWithRestore(['Ahmed Ali', 'Alice Stone']);
  const raw = 'On 2026-12-24 Ahmed reported better sleep; call +201012345678 or mail test@example.com with Dr. Alice.';
  const result = mask(raw);
  assert.equal(result.count >= 3, true);
  assert.doesNotMatch(result.masked, /Ahmed|Alice|201012345678|test@example\.com/);
  assert.match(result.masked, /2026-12-24/);
  assert.equal(result.restore(result.masked), raw);
});

test('enhance-note enforces doctor auth, masks outgoing PII, and restores clinician text', async () => {
  const { send, requests } = agentHarness();
  const payload = {
    subjectUid: 'patient',
    text: 'Ahmed slept 5 hours on 2026-12-24, call +201012345678.',
    language: 'en',
  };
  assert.equal((await send('enhance-note', payload)).status, 401);
  assert.equal((await send('enhance-note', payload, 'unlinked')).status, 403);
  assert.equal((await send('enhance-note', { subjectUid: 'patient', text: 'ab' }, 'doctor')).status, 400);
  assert.equal(requests.length, 0);

  const ok = await send('enhance-note', payload, 'doctor');
  assert.equal(ok.status, 200);
  assert.equal(ok.response.changed, true);
  assert.doesNotMatch(requests[0].prompt, /Ahmed|201012345678/);
  assert.match(requests[0].prompt, /2026-12-24/);
  assert.match(String(ok.response.enhancedText), /Ahmed slept 5 hours on 2026-12-24/);
  assert.match(String(ok.response.enhancedText), /\+201012345678/);

  // Synthetic demo owner (no doctors/{uid} record) can enhance notes for their own demo patient
  const demoOk = await send('enhance-note', { subjectUid: 'demo_patient', text: 'Demo Patient feels calmer today.' }, 'demo_owner');
  assert.equal(demoOk.status, 200);
  const demoDenied = await send('enhance-note', { subjectUid: 'demo_patient', text: 'Demo Patient feels calmer today.' }, 'unlinked');
  assert.equal(demoDenied.status, 403);
});

test('transcribe-note enforces doctor auth and validates audio mime type and size', async () => {
  const { send, audioRequests } = agentHarness();
  const fakeBase64 = 'A'.repeat(200);
  assert.equal(
    (await send('transcribe-note', { subjectUid: 'patient', audioBase64: fakeBase64, mimeType: 'audio/webm' })).status,
    401
  );
  assert.equal(
    (await send('transcribe-note', { subjectUid: 'patient', audioBase64: fakeBase64, mimeType: 'audio/webm' }, 'unlinked')).status,
    403
  );
  assert.equal(
    (await send('transcribe-note', { subjectUid: 'patient', audioBase64: fakeBase64, mimeType: 'text/plain' }, 'doctor')).status,
    400
  );
  assert.equal(
    (await send('transcribe-note', { subjectUid: 'patient', audioBase64: 'short', mimeType: 'audio/webm' }, 'doctor')).status,
    400
  );
  const ok = await send(
    'transcribe-note',
    { subjectUid: 'patient', audioBase64: fakeBase64, mimeType: 'audio/webm;codecs=opus', language: 'en' },
    'doctor'
  );
  assert.equal(ok.status, 200);
  assert.equal(ok.response.text, 'Patient slept six hours.');
  assert.equal(audioRequests[0].mimeType, 'audio/webm');
});

