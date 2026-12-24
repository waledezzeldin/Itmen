import type { Express, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { adminUnavailableReason, getAdmin } from './admin.ts';
import { dispatchPendingAlert, dispatchEvent, NotifyError, notifyStatus, runCron, type EventBody } from './dispatch.ts';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const EVENT_TYPES = new Set(['appointment_scheduled', 'medication_plan_updated', 'doctor_application', 'doctor_verification_result', 'circle_joined']);

async function caller(req: Request): Promise<{ uid: string; email?: string }> {
  const admin = getAdmin();
  if (!admin) throw new NotifyError(503, adminUnavailableReason());
  const m = /^Bearer (.+)$/.exec(req.header('authorization') || '');
  if (!m) throw new NotifyError(401, 'Missing sign-in token');
  try {
    const t = await admin.auth.verifyIdToken(m[1]);
    return { uid: t.uid, email: t.email };
  } catch {
    throw new NotifyError(401, 'Invalid sign-in token');
  }
}

function fail(res: Response, err: unknown) {
  if (err instanceof NotifyError) return res.status(err.status).json({ ok: false, error: err.message });
  console.error('[notify]', err);
  return res.status(500).json({ ok: false, error: 'Notification failed' });
}

function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const got = req.header('x-cron-secret') || '';
  if (!secret || got.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

let cronRunning = false;
async function cronOnce(): Promise<void> {
  const admin = getAdmin();
  if (!admin || cronRunning) return;
  cronRunning = true;
  try {
    const r = await runCron({ db: admin.db, auth: admin.auth });
    if (r.resent || r.reportRequests || r.reminders) console.log('[notify] cron', JSON.stringify(r));
  } catch (err) {
    console.error('[notify] cron failed', (err as Error).message);
  } finally {
    cronRunning = false;
  }
}

export function registerNotifyRoutes(app: Express): void {
  app.get('/api/notify/config', (_req, res) => {
    res.json(notifyStatus(!!getAdmin(), adminUnavailableReason()));
  });

  app.post('/api/notify/alert', async (req, res) => {
    try {
      const { uid } = await caller(req);
      const { subjectUid, alertId } = req.body ?? {};
      if (!ID.test(String(subjectUid)) || !ID.test(String(alertId))) throw new NotifyError(400, 'Bad ids');
      const admin = getAdmin()!;
      res.json(await dispatchPendingAlert({ db: admin.db, auth: admin.auth }, uid, subjectUid, alertId));
    } catch (err) {
      fail(res, err);
    }
  });

  app.post('/api/notify/event', async (req, res) => {
    try {
      const { uid, email } = await caller(req);
      const body = req.body ?? {};
      if (!EVENT_TYPES.has(body.type)) throw new NotifyError(400, 'Unknown event type');
      for (const k of ['subjectUid', 'doctorUid', 'linkId'] as const) {
        if (k in body && !ID.test(String(body[k]))) throw new NotifyError(400, `Bad ${k}`);
      }
      const admin = getAdmin()!;
      res.json(await dispatchEvent({ db: admin.db, auth: admin.auth }, uid, email, body as EventBody));
    } catch (err) {
      fail(res, err);
    }
  });

  // External scheduler (Cloud Scheduler every 5 min) — survives Cloud Run scaling to zero.
  app.post('/api/notify/cron', async (req, res) => {
    if (!cronAuthorized(req)) return res.status(401).json({ ok: false });
    const admin = getAdmin();
    if (!admin) return res.status(503).json({ ok: false, error: adminUnavailableReason() });
    try {
      res.json({ ok: true, ...(await runCron({ db: admin.db, auth: admin.auth })) });
    } catch (err) {
      fail(res, err);
    }
  });

  // Best-effort in-process loop while an instance is running.
  if (process.env.NOTIFY_INTERNAL_CRON !== 'false' && getAdmin()) {
    const t = setInterval(cronOnce, 5 * 60_000);
    t.unref();
    console.log('[notify] server notifications enabled');
  } else if (!getAdmin()) {
    console.warn(`[notify] server notifications disabled: ${adminUnavailableReason()}`);
  }
}
