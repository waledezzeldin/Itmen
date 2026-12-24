import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Express } from 'express';
import type { AIProvider } from '../server/ai/index.ts';
import type { getAdmin } from '../server/notify/admin.ts';
import { registerRiskRoutes } from '../server/risk/routes.ts';
import { buildMessage, type Person } from '../server/notify/messages.ts';
import { channelConfig, isE164, sendSms } from '../server/notify/channels.ts';
import { dispatchAlert, dispatchEvent, runCron, NotifyError, MAX_ATTEMPTS } from '../server/notify/dispatch.ts';

// ─── Minimal in-memory Firestore covering what server/notify uses ────────────

type Data = Record<string, any>;
class FakeDb {
  store = new Map<string, Data>();
  private auto = 0;
  private resolve(v: any, prev: any): any {
    const name = v?.constructor?.name;
    if (name === 'ArrayUnionTransform') return [...(Array.isArray(prev) ? prev : []), ...v.elements];
    if (name === 'ServerTimestampTransform') return { toMillis: () => Date.now(), toDate: () => new Date() };
    return v;
  }
  doc(path: string): any {
    const db = this;
    const id = path.split('/').pop()!;
    const ref: any = {
      id,
      path,
      async get() {
        const d = db.store.get(path);
        return { exists: !!d, id, ref, data: () => (d ? { ...d } : undefined), get: (key: string) => d?.[key] };
      },
      async create(data: Data) {
        if (db.store.has(path)) throw Object.assign(new Error('exists'), { code: 6 });
        const out: Data = {};
        for (const [k, v] of Object.entries(data)) out[k] = db.resolve(v, undefined);
        db.store.set(path, out);
      },
      async update(data: Data) {
        const cur = db.store.get(path);
        if (!cur) throw new Error(`no doc ${path}`);
        for (const [k, v] of Object.entries(data)) cur[k] = db.resolve(v, cur[k]);
      },
      async set(data: Data) {
        const out: Data = {};
        for (const [key, value] of Object.entries(data)) out[key] = db.resolve(value, undefined);
        db.store.set(path, out);
      },
      collection(name: string) {
        return db.collection(`${path}/${name}`);
      },
      async delete() {
        db.store.delete(path);
      },
    };
    return ref;
  }
  collection(path: string): any {
    const db = this;
    const filters: [string, string, any][] = [];
    let max = Infinity;
    const q: any = {
      doc: (id = `auto${++db.auto}`) => db.doc(`${path}/${id}`),
      orderBy() {
        return q;
      },
      where(f: string, op: string, v: any) {
        filters.push([f, op, v]);
        return q;
      },
      limit(n: number) {
        max = n;
        return q;
      },
      async get() {
        const depth = path.split('/').length + 1;
        const docs = [...db.store.entries()]
          .filter(([p]) => p.startsWith(`${path}/`) && p.split('/').length === depth)
          .filter(([, d]) =>
            filters.every(([f, op, v]) => {
              const x = d[f];
              if (op === '==') return x === v;
              if (typeof x !== typeof v) return false;
              if (op === '<=') return x <= v;
              if (op === '<') return x < v;
              if (op === '>=') return x >= v;
              return false;
            })
          )
          .slice(0, max)
          .map(([p, d]) => ({ id: p.split('/').pop(), data: () => ({ ...d }), get: (key: string) => d[key], ref: db.doc(p) }));
        return { docs };
      },
    };
    return q;
  }

  async runTransaction(operation: (tx: any) => Promise<unknown>) {
    const writes: (() => Promise<void>)[] = [];
    const result = await operation({
      get: (ref: any) => ref.get(),
      set: (ref: any, data: Data) => writes.push(() => ref.set(data)),
      create: (ref: any, data: Data) => writes.push(() => ref.create(data)),
      update: (ref: any, data: Data) => writes.push(() => ref.update(data)),
    });
    for (const write of writes) await write();
    return result;
  }
}

const fakeAuth: any = { getUser: async () => ({ phoneNumber: null }) };

function seed(db: FakeDb, opts: { shareWithDoctor?: boolean; alertTrusted?: boolean; level?: 1 | 2 | 3; source?: string } = {}) {
  const S = 'subj1';
  db.store.set(`subjects/${S}`, {
    uid: S,
    displayName: 'Mona',
    country: 'EG',
    consent: { shareWithDoctor: opts.shareWithDoctor ?? true, alertTrustedContact: opts.alertTrusted ?? true },
  });
  db.store.set(`users/${S}`, { displayName: 'Mona', locale: 'ar', addressForm: 'female', country: 'EG' });
  db.store.set('users/doc1', { displayName: 'Dr Sami', locale: 'en', addressForm: 'male', country: 'EG' });
  db.store.set('users/rel1', { displayName: 'Ali', locale: 'ar', addressForm: 'male', country: 'EG' });
  db.store.set('users/rel2', { displayName: 'Hoda', locale: 'ar', addressForm: 'female', country: 'EG' });
  const link = (m: string, type: string, receiveAlerts = true, status = 'active') => ({
    id: `${S}_${m}_${type}`,
    subjectUid: S,
    memberUid: m,
    subjectName: 'Mona',
    memberName: m,
    type,
    status,
    permissions: { receiveAlerts, submitReports: true, viewReportContentBySubject: false },
  });
  db.store.set(`links/${S}_doc1_doctor`, link('doc1', 'doctor'));
  db.store.set(`links/${S}_rel1_relative`, link('rel1', 'relative'));
  db.store.set(`links/${S}_rel2_relative`, link('rel2', 'relative', false)); // opted out of alerts
  db.store.set(`subjects/${S}/alerts/a1`, {
    level: opts.level ?? 3,
    reasons: ['Safety screen: active thoughts of ending life'],
    source: opts.source ?? 'rules',
    deliveries: [],
  });
  return S;
}

const notifs = (db: FakeDb): Data[] => [...db.store.entries()].filter(([p]) => p.startsWith('notifications/')).map(([p, d]) => ({ id: p.split('/')[1], ...d }));

describe('server clinical submissions', () => {
  function harness(db: FakeDb, ai = { available: false } as AIProvider) {
    const handlers = new Map<string, any>();
    const app = { post: (path: string, handle: unknown) => handlers.set(path, handle) } as unknown as Express;
    registerRiskRoutes(app, ai, () => ({
      db, auth: {
        verifyIdToken: async (uid: string) => ({ uid, email_verified: true }),
      },
    } as unknown as NonNullable<ReturnType<typeof getAdmin>>));
    return async (body: Data, uid?: string) => {
      let status = 200;
      let result: Data = {};
      await handlers.get('/api/risk/submit')({ body, header: () => uid ? `Bearer ${uid}` : '' }, {
        status(code: number) { status = code; return this; },
        json(value: Data) { result = value; },
      });
      return { status, result };
    };
  }

  it('saves a red check-in and queues exactly one alert when the request is repeated', async () => {
    const db = new FakeDb();
    const uid = seed(db);
    const send = harness(db);
    const body = { kind: 'checkin', requestId: 'case1',
      answers: [{ questionId: 'safety_active', value: 4 }, { questionId: 'sleep_hours', value: 6.5 }],
      riskLevel: 0, scores: { safetyActiveLevel: 0 } };
    const first = await send(body, uid);
    assert.equal(first.status, 200);
    assert.equal(first.result.riskLevel, 3);
    assert.equal(first.result.scores.sleepHours, 6.5);
    const alertId = first.result.alertId;
    assert.equal(db.store.get(`subjects/${uid}/alerts/${alertId}`)?.level, 3);
    assert.equal(db.store.get(`subjects/${uid}`)?.currentRiskLevel, 3);
    assert.equal(db.store.get(`pendingRiskAlerts/${alertId}`)?.subjectUid, uid);
    assert.deepEqual(await send(body, uid), first);
    assert.equal([...db.store.keys()].filter((key) => key.startsWith('pendingRiskAlerts/')).length, 1);
  });

  it('requires a sign-in and an active relative permission before writes', async () => {
    const db = new FakeDb();
    const uid = seed(db);
    const send = harness(db);
    assert.equal((await send({ kind: 'danger', requestId: 'case2' })).status, 401);
    assert.equal((await send({
      kind: 'relative', subjectUid: uid, requestId: 'case3', reportType: 'concern', chips: ['talk_death'],
    }, 'unlinked')).status, 403);
    assert.equal([...db.store.keys()].some((key) => key.startsWith('pendingRiskAlerts/')), false);
  });

  it('preserves deterministic risk when AI fails and lets a valid model result raise it', async () => {
    const db = new FakeDb();
    const uid = seed(db);
    const broken = harness(db, { available: true, generateJson: async () => { throw new Error('unavailable'); } } as unknown as AIProvider);
    const result = await broken({ kind: 'chat', requestId: 'case4', text: 'I feel hopeless today' }, uid);
    assert.equal(result.result.riskLevel, 2);
    assert.ok(result.result.messageId);
    const working = harness(db, { available: true, generateJson: async () => ({
      llmRiskLevel: 2, llmReason: 'Elevated concern', reply: 'I hear you.',
    }) } as unknown as AIProvider);
    const elevated = await working({ kind: 'chat', requestId: 'case5', text: 'Hello' }, uid);
    assert.equal(elevated.result.riskLevel, 2);
    assert.equal(elevated.result.replySaved, true);
  });

  it('recovers pending alert delivery without a browser request', async () => {
    const db = new FakeDb();
    const uid = seed(db);
    const { result } = await harness(db)({ kind: 'danger', requestId: 'case6' }, uid);
    await runCron({ db: db as any, auth: fakeAuth });
    assert.ok(notifs(db).some((n) => n.alertId === result.alertId && n.kind === 'clinical_alert_doctor'));
    assert.equal(db.store.has(`pendingRiskAlerts/${result.alertId}`), false);
  });
});

// ─── Messages ────────────────────────────────────────────────────────────────

describe('notify messages', () => {
  const rel = (form: Person['form']): Person => ({ name: 'Ali', locale: 'ar', form, country: 'EG' });
  const subj = (form: Person['form']): Person => ({ name: 'Mona', locale: 'ar', form, country: 'EG' });

  it('relative safety alert uses both address forms and never includes clinical detail', () => {
    const m = buildMessage({ kind: 'safety_alert_relative', recipient: rel('female'), subject: subj('female'), emergencyNumber: '123' });
    assert.match(m.bodyAr, /كلّميها/);
    assert.match(m.bodyAr, /اتصلي/);
    assert.match(m.bodyAr, /123/);
    const m2 = buildMessage({ kind: 'safety_alert_relative', recipient: rel('male'), subject: subj('male'), emergencyNumber: '123' });
    assert.match(m2.bodyAr, /كلّمه/);
    for (const t of [m.bodyAr, m.bodyEn, m.outBody]) assert.doesNotMatch(t, /level|مستوى|thoughts|أفكار/i);
  });

  it('doctor alert keeps reasons in the app but not in push/SMS text', () => {
    const m = buildMessage({
      kind: 'clinical_alert_doctor',
      recipient: { name: 'Dr', locale: 'en', form: 'male', country: 'EG' },
      subject: subj('female'),
      level: 3,
      reasons: ['Safety screen: active thoughts of ending life'],
    });
    assert.match(m.bodyEn, /active thoughts/);
    assert.doesNotMatch(m.outBody, /active thoughts/);
    assert.match(m.outTitle, /Red/);
  });
});

describe('notify channels', () => {
  it('reports skipped, never sent, when a channel is not configured', async () => {
    delete process.env.TWILIO_ACCOUNT_SID;
    assert.equal(channelConfig().sms, false);
    const r = await sendSms('+201001234567', 'x');
    assert.equal(r.status, 'skipped');
  });
  it('validates E.164 phone numbers', () => {
    assert.ok(isE164('+201001234567'));
    assert.ok(!isE164('01001234567'));
    assert.ok(!isE164(null));
  });
});

// ─── Dispatch ────────────────────────────────────────────────────────────────

describe('notify dispatchAlert', () => {
  let db: FakeDb;
  beforeEach(() => {
    db = new FakeDb();
  });

  it('red alert: doctor + consenting relatives get an inbox item that needs acknowledgement', async () => {
    const S = seed(db);
    const r = await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    assert.equal(r.recipientCount, 2); // doctor + rel1 (rel2 opted out)
    assert.equal(r.deliveredCount, 0); // no channel configured → nothing claimed as delivered
    assert.equal(r.inAppOnlyCount, 2);
    const items = notifs(db);
    assert.deepEqual(items.map((n) => n.recipientUid).sort(), ['doc1', 'rel1']);
    const relItem = items.find((n) => n.recipientUid === 'rel1')!;
    assert.equal(relItem.kind, 'safety_alert_relative');
    assert.equal(relItem.level, undefined, 'relatives never get the risk level');
    assert.equal(relItem.requiresAck, true);
    assert.ok(relItem.nextAttemptAt, 'red alerts are scheduled for re-send');
    const docItem = items.find((n) => n.recipientUid === 'doc1')!;
    assert.equal(docItem.level, 3);
    const alert = db.store.get(`subjects/${S}/alerts/a1`)!;
    assert.ok(alert.deliveries.every((d: string) => !/=sent/.test(d)), 'alert never records a fake delivery');
  });

  it('is idempotent: dispatching the same alert twice does not duplicate notifications', async () => {
    const S = seed(db);
    await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    assert.equal(notifs(db).length, 2);
  });

  it('respects consent: no doctor without shareWithDoctor, no relatives without alertTrustedContact', async () => {
    const S = seed(db, { shareWithDoctor: false, alertTrusted: false });
    const r = await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    assert.equal(r.recipientCount, 0);
    assert.equal(notifs(db).length, 0);
  });

  it('orange alert goes to the doctor only, without re-sends', async () => {
    const S = seed(db, { level: 2 });
    await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    const items = notifs(db);
    assert.deepEqual(items.map((n) => n.recipientUid), ['doc1']);
    assert.equal(items[0].requiresAck, false);
    assert.equal(items[0].nextAttemptAt ?? null, null);
  });

  it('rejects callers who are not the patient or their relative', async () => {
    const S = seed(db);
    await assert.rejects(dispatchAlert({ db: db as any, auth: fakeAuth }, 'stranger', S, 'a1'), (e: unknown) => e instanceof NotifyError && e.status === 403);
    // A relative may only dispatch their own concern alerts.
    await assert.rejects(dispatchAlert({ db: db as any, auth: fakeAuth }, 'rel1', S, 'a1'), (e: unknown) => e instanceof NotifyError && e.status === 403);
  });

  it('relative concern alert reaches the doctor, not other relatives', async () => {
    const S = seed(db, { source: 'relative_concern' });
    await dispatchAlert({ db: db as any, auth: fakeAuth }, 'rel1', S, 'a1');
    const items = notifs(db);
    assert.deepEqual(items.map((n) => n.recipientUid), ['doc1']);
    assert.equal(items[0].kind, 'relative_concern_doctor');
  });
});

describe('notify runCron escalation', () => {
  it('re-sends unacknowledged red alerts and stops once acknowledged', async () => {
    const db = new FakeDb();
    const S = seed(db);
    await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    const later = new Date(Date.now() + 16 * 60_000);
    const r1 = await runCron({ db: db as any, auth: fakeAuth }, later);
    assert.equal(r1.resent, 2);
    assert.ok(notifs(db).every((n) => n.attempts === 2));

    // Relative acknowledges, doctor acknowledges the alert itself.
    await db.doc(`notifications/alert_a1_rel1`).update({ ackAt: { toMillis: () => 1 } });
    await db.doc(`subjects/${S}/alerts/a1`).update({ ackAt: new Date().toISOString() });
    const r2 = await runCron({ db: db as any, auth: fakeAuth }, new Date(later.getTime() + 16 * 60_000));
    assert.equal(r2.resent, 0);
    assert.equal(r2.stopped, 2);
    assert.ok(notifs(db).every((n) => n.nextAttemptAt === null));
  });

  it('gives up after the maximum number of attempts', async () => {
    const db = new FakeDb();
    const S = seed(db);
    await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    let t = Date.now();
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      t += 16 * 60_000;
      await runCron({ db: db as any, auth: fakeAuth }, new Date(t));
    }
    assert.ok(notifs(db).every((n) => n.attempts === MAX_ATTEMPTS && n.nextAttemptAt === null));
  });
});

describe('notify dispatchEvent', () => {
  it('only the patient’s doctor can announce an appointment', async () => {
    const db = new FakeDb();
    const S = seed(db);
    await db.doc(`subjects/${S}`).update({ nextAppointmentAt: '2026-12-20T10:00:00.000Z' });
    await assert.rejects(
      dispatchEvent({ db: db as any, auth: fakeAuth }, 'rel1', undefined, { type: 'appointment_scheduled', subjectUid: S }),
      (e: unknown) => e instanceof NotifyError && e.status === 403
    );
    const ok = await dispatchEvent({ db: db as any, auth: fakeAuth }, 'doc1', undefined, { type: 'appointment_scheduled', subjectUid: S });
    assert.equal(ok.sent, 1);
    const n = notifs(db)[0];
    assert.equal(n.recipientUid, S);
    assert.equal(n.kind, 'appointment_scheduled');
  });

  it('skips event notifications when recipient disabled that type', async () => {
    const db = new FakeDb();
    const S = seed(db);
    await db.doc(`subjects/${S}`).update({ nextAppointmentAt: '2026-12-20T10:00:00.000Z' });
    await db.doc(`users/${S}`).update({ notificationPrefs: { appointment_scheduled: false } });
    const res = await dispatchEvent({ db: db as any, auth: fakeAuth }, 'doc1', undefined, {
      type: 'appointment_scheduled',
      subjectUid: S,
    });
    assert.equal(res.sent, 0);
    assert.equal(notifs(db).length, 0);
  });

  it('respects per-type opt-out in dispatchAlert and stops resends if turned off later', async () => {
    const db = new FakeDb();
    const S = seed(db);
    await db.doc('users/doc1').update({ notificationPrefs: { clinical_alert_doctor: false } });
    const r = await dispatchAlert({ db: db as any, auth: fakeAuth }, S, S, 'a1');
    assert.equal(r.recipientCount, 1); // only rel1; doc1 opted out
    assert.deepEqual(notifs(db).map((n) => n.recipientUid), ['rel1']);

    await db.doc('users/rel1').update({ notificationPrefs: { safety_alert_relative: false } });
    const later = new Date(Date.now() + 16 * 60_000);
    const cronRes = await runCron({ db: db as any, auth: fakeAuth }, later);
    assert.equal(cronRes.resent, 0);
    assert.equal(cronRes.stopped, 1);
    assert.equal(notifs(db)[0].nextAttemptAt, null);
  });
});
