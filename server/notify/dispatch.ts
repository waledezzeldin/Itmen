import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import type {
  AlertDispatchResult,
  AppNotification,
  CareLink,
  ClinicalAlert,
  CountryCode,
  NotificationDelivery,
  NotificationKind,
  NotificationPreferences,
  SubjectRecord,
  UserProfile,
} from '../../src/shared/types.ts';
import { BUNDLED_SAFETY_CONFIG } from '../../src/shared/safetyConfig.ts';
import { isNotificationKindEnabled } from '../../src/shared/notificationPrefs.ts';
import {
  channelConfig,
  sendPush,
  sendSms,
  sendWhatsApp,
  type DeliveryResult,
  type PushSubscriptionRecord,
} from './channels.ts';
import { buildMessage, TIME_ZONES, type Built, type MessageInput, type Person } from './messages.ts';

/** Re-send unacknowledged red notifications every 15 minutes, up to this many attempts. */
export const RESEND_MINUTES = 15;
export const MAX_ATTEMPTS = Math.max(1, Number(process.env.NOTIFY_MAX_ATTEMPTS) || 8);

export class NotifyError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Ctx {
  db: Firestore;
  auth: Auth;
}

interface Recipient {
  uid: string;
  person: Person;
  phone: string | null;
  reminderEnabled?: boolean;
  notificationPrefs?: NotificationPreferences;
}

// ─── Loading ─────────────────────────────────────────────────────────────────

async function loadRecipient(ctx: Ctx, uid: string, fallbackName = ''): Promise<Recipient | null> {
  const snap = await ctx.db.doc(`users/${uid}`).get();
  if (!snap.exists) return null;
  const u = snap.data() as UserProfile;
  let phone: string | null = null;
  const priv = await ctx.db.doc(`users/${uid}/private/info`).get().catch(() => null);
  const p = priv?.exists ? (priv.data()?.phone as string | undefined) : undefined;
  if (p) phone = p;
  if (!phone) phone = (await ctx.auth.getUser(uid).catch(() => null))?.phoneNumber ?? null;
  return {
    uid,
    phone,
    reminderEnabled: u.reminderEnabled,
    notificationPrefs: u.notificationPrefs,
    person: {
      name: u.displayName || fallbackName,
      locale: u.locale === 'en' ? 'en' : 'ar',
      form: u.addressForm ?? 'unspecified',
      country: (u.country as CountryCode) || 'EG',
    },
  };
}

async function subjectPerson(ctx: Ctx, subjectUid: string, subject: SubjectRecord): Promise<Person> {
  const u = await ctx.db.doc(`users/${subjectUid}`).get().catch(() => null);
  const prof = u?.exists ? (u.data() as UserProfile) : null;
  return {
    name: subject.displayName || prof?.displayName || '',
    locale: prof?.locale === 'en' ? 'en' : 'ar',
    form: prof?.addressForm ?? 'unspecified',
    country: subject.country || 'EG',
  };
}

async function loadPushSubs(ctx: Ctx, uid: string): Promise<PushSubscriptionRecord[]> {
  const snap = await ctx.db.collection(`users/${uid}/pushSubscriptions`).limit(10).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PushSubscriptionRecord, 'id'>) }))
    .filter((s) => s.endpoint && s.keys?.p256dh && s.keys?.auth);
}

async function activeLinks(ctx: Ctx, subjectUid: string, type: 'doctor' | 'relative'): Promise<CareLink[]> {
  const snap = await ctx.db.collection('links').where('subjectUid', '==', subjectUid).get();
  return snap.docs.map((d) => d.data() as CareLink).filter((l) => l.type === type && l.status === 'active');
}

async function isActiveLink(ctx: Ctx, subjectUid: string, memberUid: string, type: 'doctor' | 'relative') {
  const l = await ctx.db.doc(`links/${subjectUid}_${memberUid}_${type}`).get();
  return l.exists && (l.data() as CareLink).status === 'active';
}

// ─── Delivery ────────────────────────────────────────────────────────────────

interface Channels {
  push: boolean;
  sms: boolean;
  whatsapp: boolean;
}

const CH_PUSH: Channels = { push: true, sms: false, whatsapp: false };
const CH_ALL: Channels = { push: true, sms: true, whatsapp: true };
const CH_NONE: Channels = { push: false, sms: false, whatsapp: false };

async function deliver(
  ctx: Ctx,
  ref: DocumentReference,
  rec: Recipient,
  built: Built,
  opts: { channels: Channels; urgent: boolean; attempt: number; url: string; tag: string; resend: boolean }
): Promise<NotificationDelivery[]> {
  const results: DeliveryResult[] = [];
  if (opts.channels.push) {
    const subs = await loadPushSubs(ctx, rec.uid);
    const pushResults = await sendPush(subs, {
      title: built.outTitle,
      body: built.outBody,
      url: opts.url,
      tag: opts.tag,
      urgent: opts.urgent,
      notificationId: ref.id,
    });
    for (const r of pushResults) {
      if (r.expiredSubscriptionId) {
        await ctx.db.doc(`users/${rec.uid}/pushSubscriptions/${r.expiredSubscriptionId}`).delete().catch(() => {});
      }
    }
    // One line per channel: "sent" if any device accepted it.
    const anySent = pushResults.find((r) => r.status === 'sent');
    results.push(anySent ?? pushResults.find((r) => r.status === 'failed') ?? pushResults[0]);
  }
  const text = `${built.outTitle}\n${built.outBody}`;
  if (opts.channels.sms) results.push(await sendSms(rec.phone, text));
  if (opts.channels.whatsapp) results.push(await sendWhatsApp(rec.phone, text));

  const at = new Date().toISOString();
  const deliveries: NotificationDelivery[] = results.map((r) => ({
    channel: r.channel,
    status: r.status,
    attempt: opts.attempt,
    at,
    ...(r.detail ? { detail: r.detail.slice(0, 120) } : {}),
  }));
  const next =
    opts.resend && opts.attempt < MAX_ATTEMPTS ? new Date(Date.now() + RESEND_MINUTES * 60_000).toISOString() : null;
  await ref.update({
    attempts: opts.attempt,
    nextAttemptAt: next,
    deliveries: FieldValue.arrayUnion(...deliveries),
  });
  return deliveries;
}

/**
 * Creates one inbox item (idempotent when `id` is given) and delivers it.
 * Returns null when it already existed.
 */
async function notify(
  ctx: Ctx,
  p: {
    id?: string;
    rec: Recipient;
    kind: NotificationKind;
    msg: Omit<MessageInput, 'recipient' | 'kind'>;
    target?: string;
    subjectUid?: string;
    alertId?: string;
    level?: 1 | 2 | 3;
    channels: Channels;
    requiresAck?: boolean;
    urgent?: boolean;
  }
): Promise<NotificationDelivery[] | null> {
  if (!isNotificationKindEnabled(p.rec.notificationPrefs, p.kind, p.rec.reminderEnabled)) {
    return null;
  }
  const built = buildMessage({ ...p.msg, kind: p.kind, recipient: p.rec.person });
  const ref = p.id ? ctx.db.doc(`notifications/${p.id}`) : ctx.db.collection('notifications').doc();
  const doc: Omit<AppNotification, 'id'> = {
    recipientUid: p.rec.uid,
    kind: p.kind,
    titleAr: built.titleAr.slice(0, 140),
    titleEn: built.titleEn.slice(0, 140),
    bodyAr: built.bodyAr.slice(0, 600),
    bodyEn: built.bodyEn.slice(0, 600),
    ...(p.target ? { target: p.target } : {}),
    ...(p.subjectUid ? { subjectUid: p.subjectUid } : {}),
    ...(p.alertId ? { alertId: p.alertId } : {}),
    ...(p.level ? { level: p.level } : {}),
    requiresAck: !!p.requiresAck,
    attempts: 0,
    nextAttemptAt: p.requiresAck ? new Date(Date.now() + RESEND_MINUTES * 60_000).toISOString() : null,
    deliveries: [],
    createdAt: FieldValue.serverTimestamp(),
  };
  try {
    await ref.create(doc);
  } catch (err) {
    if ((err as { code?: number }).code === 6) {
      return ((await ref.get()).data() as AppNotification | undefined)?.deliveries ?? [];
    }
    throw err;
  }
  if (!p.channels.push && !p.channels.sms && !p.channels.whatsapp) return [];
  return deliver(ctx, ref, p.rec, built, {
    channels: p.channels,
    urgent: !!p.urgent,
    attempt: 1,
    url: '/',
    tag: p.alertId ? `alert-${p.alertId}` : p.kind,
    resend: !!p.requiresAck,
  });
}

const externallyDelivered = (d: NotificationDelivery[] | null) => !!d?.some((x) => x.status === 'sent');

// ─── Alerts ──────────────────────────────────────────────────────────────────

export async function dispatchAlert(ctx: Ctx, callerUid: string, subjectUid: string, alertId: string): Promise<AlertDispatchResult> {
  const subjSnap = await ctx.db.doc(`subjects/${subjectUid}`).get();
  if (!subjSnap.exists) throw new NotifyError(404, 'Subject not found');
  const subject = subjSnap.data() as SubjectRecord;
  const callerIsSubject = callerUid === subjectUid || subject.demoOwnerUid === callerUid;
  const callerIsRelative = !callerIsSubject && (await isActiveLink(ctx, subjectUid, callerUid, 'relative'));
  if (!callerIsSubject && !callerIsRelative) throw new NotifyError(403, 'Not allowed for this subject');

  const alertSnap = await ctx.db.doc(`subjects/${subjectUid}/alerts/${alertId}`).get();
  if (!alertSnap.exists) throw new NotifyError(404, 'Alert not found');
  const alert = alertSnap.data() as ClinicalAlert;
  if (callerIsRelative && alert.source !== 'relative_concern') throw new NotifyError(403, 'Relatives may only dispatch their own concern alerts');

  const subjPerson = await subjectPerson(ctx, subjectUid, subject);
  const emergencyNumber = BUNDLED_SAFETY_CONFIG[subject.country]?.emergencyAmbulance ?? '123';
  const level = alert.level;
  const isRed = level === 3;
  const summary: string[] = [];
  let delivered = 0;
  let inAppOnly = 0;
  let recipients = 0;

  // Doctors: only with the patient's consent to share with the doctor (same rule as reading alerts).
  if (subject.consent?.shareWithDoctor) {
    for (const link of await activeLinks(ctx, subjectUid, 'doctor')) {
      if (!link.permissions?.receiveAlerts) continue;
      const rec = await loadRecipient(ctx, link.memberUid, link.memberName);
      if (!rec) continue;
      const kind: NotificationKind = alert.source === 'relative_concern' ? 'relative_concern_doctor' : 'clinical_alert_doctor';
      if (!isNotificationKindEnabled(rec.notificationPrefs, kind, rec.reminderEnabled)) continue;
      recipients++;
      const d = await notify(ctx, {
        id: `alert_${alertId}_${rec.uid}`,
        rec,
        kind,
        msg: { subject: subjPerson, level, reasons: alert.reasons },
        target: `patient:${subjectUid}`,
        subjectUid,
        alertId,
        level,
        channels: isRed ? CH_ALL : level === 2 ? CH_PUSH : CH_NONE,
        requiresAck: isRed,
        urgent: isRed,
      });
      if (externallyDelivered(d)) delivered++;
      else inAppOnly++;
      summary.push(`doctor:${(d ?? []).map((x) => `${x.channel}=${x.status}`).join(',') || 'in-app'}`);
    }
  }

  // Relatives: red only, with the patient's consent, never clinical details.
  if (isRed && subject.consent?.alertTrustedContact && alert.source !== 'relative_concern') {
    for (const link of await activeLinks(ctx, subjectUid, 'relative')) {
      if (!link.permissions?.receiveAlerts) continue;
      const rec = await loadRecipient(ctx, link.memberUid, link.memberName);
      if (!rec) continue;
      if (!isNotificationKindEnabled(rec.notificationPrefs, 'safety_alert_relative', rec.reminderEnabled)) continue;
      try {
        await ctx.db.doc(`relativeAlerts/${alertId}_${rec.uid}`).create({
          subjectUid,
          subjectName: subject.displayName.slice(0, 80),
          relativeUid: rec.uid,
          alertId,
          country: subject.country,
          emergencyNumber,
          status: 'sent',
          calledAndOk: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } catch (err) {
        if ((err as { code?: number }).code !== 6) throw err;
      }
      recipients++;
      const d = await notify(ctx, {
        id: `alert_${alertId}_${rec.uid}`,
        rec,
        kind: 'safety_alert_relative',
        msg: { subject: subjPerson, emergencyNumber },
        target: 'supporting',
        subjectUid,
        alertId,
        channels: CH_ALL,
        requiresAck: true,
        urgent: true,
      });
      if (externallyDelivered(d)) delivered++;
      else inAppOnly++;
      summary.push(`relative:${(d ?? []).map((x) => `${x.channel}=${x.status}`).join(',') || 'in-app'}`);
    }
  }

  // Honest delivery record on the alert (same field and shape the rules allow).
  await alertSnap.ref.update({ deliveries: summary.slice(0, 10).map((s) => s.slice(0, 120)) }).catch(() => {});
  return { ok: true, deliveredCount: delivered, inAppOnlyCount: inAppOnly, recipientCount: recipients };
}

export async function dispatchPendingAlert(ctx: Ctx, callerUid: string, subjectUid: string, alertId: string) {
  const result = await dispatchAlert(ctx, callerUid, subjectUid, alertId);
  await ctx.db.doc(`pendingRiskAlerts/${alertId}`).delete().catch(() => {});
  return result;
}

// ─── Other events ────────────────────────────────────────────────────────────

export type EventBody =
  | { type: 'appointment_scheduled'; subjectUid: string }
  | { type: 'medication_plan_updated'; subjectUid: string }
  | { type: 'doctor_application' }
  | { type: 'doctor_verification_result'; doctorUid: string }
  | { type: 'circle_joined'; linkId: string };

async function isAdminUid(ctx: Ctx, uid: string, email?: string): Promise<boolean> {
  const supers = (process.env.SUPER_ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (email && supers.includes(email.toLowerCase())) return true;
  const a = await ctx.db.doc(`admins/${uid}`).get();
  return a.exists && a.data()?.status === 'active';
}

const localDay = (country: CountryCode, d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONES[country] ?? 'Africa/Cairo' }).format(d);

export async function dispatchEvent(ctx: Ctx, callerUid: string, callerEmail: string | undefined, body: EventBody): Promise<{ ok: true; sent: number }> {
  let sent = 0;
  const count = (d: NotificationDelivery[] | null) => {
    if (d) sent++;
  };
  switch (body.type) {
    case 'appointment_scheduled':
    case 'medication_plan_updated': {
      const subjSnap = await ctx.db.doc(`subjects/${body.subjectUid}`).get();
      if (!subjSnap.exists) throw new NotifyError(404, 'Subject not found');
      const subject = subjSnap.data() as SubjectRecord;
      const allowed = subject.demoOwnerUid === callerUid || (await isActiveLink(ctx, body.subjectUid, callerUid, 'doctor'));
      if (!allowed) throw new NotifyError(403, 'Only the patient’s doctor can send this');
      if (subject.isSyntheticDemo) return { ok: true, sent: 0 };
      const rec = await loadRecipient(ctx, body.subjectUid, subject.displayName);
      if (!rec) return { ok: true, sent: 0 };
      const doctor = await ctx.db.doc(`users/${callerUid}`).get();
      const actorName = (doctor.data()?.displayName as string | undefined) ?? undefined;
      if (body.type === 'appointment_scheduled') {
        if (!subject.nextAppointmentAt) return { ok: true, sent: 0 };
        count(
          await notify(ctx, {
            id: `appt_${body.subjectUid}_${subject.nextAppointmentAt.replace(/[^0-9]/g, '').slice(0, 12)}`,
            rec,
            kind: 'appointment_scheduled',
            msg: { actorName, when: subject.nextAppointmentAt },
            channels: CH_PUSH,
          })
        );
      } else {
        // At most one medication notice per patient per day, however many edits.
        count(
          await notify(ctx, {
            id: `med_${body.subjectUid}_${localDay(subject.country)}`,
            rec,
            kind: 'medication_plan_updated',
            msg: { actorName },
            channels: CH_PUSH,
          })
        );
      }
      break;
    }
    case 'doctor_application': {
      const d = await ctx.db.doc(`doctors/${callerUid}`).get();
      if (!d.exists || d.data()?.status !== 'pending') throw new NotifyError(400, 'No pending application');
      const admins = await ctx.db.collection('admins').where('status', '==', 'active').limit(20).get();
      for (const a of admins.docs) {
        const rec = await loadRecipient(ctx, a.id);
        if (!rec) continue;
        count(
          await notify(ctx, {
            id: `docapp_${callerUid}_${a.id}`,
            rec,
            kind: 'doctor_application',
            msg: { actorName: d.data()?.displayName as string },
            target: 'admin:doctors',
            channels: CH_PUSH,
          })
        );
      }
      break;
    }
    case 'doctor_verification_result': {
      if (!(await isAdminUid(ctx, callerUid, callerEmail))) throw new NotifyError(403, 'Admins only');
      const d = await ctx.db.doc(`doctors/${body.doctorUid}`).get();
      const status = d.data()?.status as string | undefined;
      if (!d.exists || (status !== 'verified' && status !== 'rejected')) throw new NotifyError(400, 'Doctor not decided yet');
      const rec = await loadRecipient(ctx, body.doctorUid);
      if (rec) {
        count(
          await notify(ctx, {
            id: `docver_${body.doctorUid}_${status}`,
            rec,
            kind: 'doctor_verification_result',
            msg: { approved: status === 'verified' },
            channels: CH_PUSH,
          })
        );
      }
      break;
    }
    case 'circle_joined': {
      const l = await ctx.db.doc(`links/${body.linkId}`).get();
      if (!l.exists) throw new NotifyError(404, 'Link not found');
      const link = l.data() as CareLink;
      if (link.memberUid !== callerUid && link.subjectUid !== callerUid) throw new NotifyError(403, 'Not part of this link');
      // Pending: the invitee accepted and the patient must confirm. Active: tell the other side.
      const pending = link.status === 'pending' && callerUid === link.memberUid;
      if (link.status !== 'active' && !pending) return { ok: true, sent: 0 };
      const otherUid = callerUid === link.memberUid ? link.subjectUid : link.memberUid;
      const actorName = callerUid === link.memberUid ? link.memberName : link.subjectName;
      const rec = await loadRecipient(ctx, otherUid);
      if (rec) {
        count(
          await notify(ctx, {
            id: `join_${body.linkId}_${otherUid}_${pending ? 'pending' : 'active'}`,
            rec,
            kind: 'circle_joined',
            msg: { actorName, role: link.type, pendingConfirm: pending },
            channels: CH_PUSH,
          })
        );
      }
      break;
    }
    default:
      throw new NotifyError(400, 'Unknown event type');
  }
  return { ok: true, sent };
}

// ─── Scheduled work (every ~5 minutes) ───────────────────────────────────────

export interface CronReport {
  resent: number;
  stopped: number;
  reportRequests: number;
  reminders: number;
}

async function isAcknowledged(ctx: Ctx, n: AppNotification): Promise<boolean> {
  if (n.ackAt) return true;
  if (!n.alertId || !n.subjectUid) return false;
  if (n.kind === 'clinical_alert_doctor' || n.kind === 'relative_concern_doctor') {
    const a = await ctx.db.doc(`subjects/${n.subjectUid}/alerts/${n.alertId}`).get();
    return !!a.data()?.ackAt;
  }
  if (n.kind === 'safety_alert_relative') {
    // The relative may have acknowledged the older in-app notice instead.
    const notices = await ctx.db.collection('relativeAlerts').where('alertId', '==', n.alertId).get();
    return notices.docs.some((d) => d.data().relativeUid === n.recipientUid && d.data().status === 'acknowledged');
  }
  return false;
}

export async function runCron(ctx: Ctx, now = new Date()): Promise<CronReport> {
  const report: CronReport = { resent: 0, stopped: 0, reportRequests: 0, reminders: 0 };

  // Clinical writes and this queue are committed together. Retry even when the
  // browser closed or disconnected before requesting initial delivery.
  const pending = await ctx.db.collection('pendingRiskAlerts').limit(50).get();
  for (const item of pending.docs) {
    const { callerUid, subjectUid } = item.data();
    try {
      await dispatchPendingAlert(ctx, callerUid, subjectUid, item.id);
    } catch (err) {
      if (err instanceof NotifyError && (err.status === 403 || err.status === 404)) {
        await item.ref.delete();
      } else {
        console.error('[notify] pending clinical alert delivery failed');
      }
    }
  }

  // 1. Re-send unacknowledged red notifications.
  const due = await ctx.db.collection('notifications').where('nextAttemptAt', '<=', now.toISOString()).limit(100).get();
  for (const d of due.docs) {
    const n = { id: d.id, ...(d.data() as AppNotification) };
    if (await isAcknowledged(ctx, n)) {
      await d.ref.update({ nextAttemptAt: null });
      report.stopped++;
      continue;
    }
    const rec = await loadRecipient(ctx, n.recipientUid);
    if (!rec || !isNotificationKindEnabled(rec.notificationPrefs, n.kind, rec.reminderEnabled)) {
      await d.ref.update({ nextAttemptAt: null });
      report.stopped++;
      continue;
    }
    const lang = rec.person.locale;
    const built: Built = {
      titleAr: n.titleAr,
      titleEn: n.titleEn,
      bodyAr: n.bodyAr,
      bodyEn: n.bodyEn,
      outTitle: lang === 'ar' ? `تذكير: ${n.titleAr}` : `Reminder: ${n.titleEn}`,
      outBody:
        n.kind === 'safety_alert_relative'
          ? lang === 'ar'
            ? n.bodyAr
            : n.bodyEn
          : lang === 'ar'
            ? 'التنبيه لسه من غير تأكيد استلام. افتح اطمّن.'
            : 'This alert is still unacknowledged. Open Etamman.',
    };
    await deliver(ctx, d.ref, rec, built, {
      channels: CH_ALL,
      urgent: true,
      attempt: (n.attempts || 1) + 1,
      url: '/',
      tag: n.alertId ? `alert-${n.alertId}` : n.kind,
      resend: true,
    });
    report.resent++;
  }

  // 2. Ask relatives for their pre-visit report about 48 h before the appointment (REL-02).
  const from = new Date(now.getTime() + 44 * 3600_000).toISOString();
  const to = new Date(now.getTime() + 52 * 3600_000).toISOString();
  const upcoming = await ctx.db
    .collection('subjects')
    .where('nextAppointmentAt', '>=', from)
    .where('nextAppointmentAt', '<=', to)
    .limit(200)
    .get();
  for (const s of upcoming.docs) {
    const subject = s.data() as SubjectRecord;
    if (subject.isSyntheticDemo) continue;
    const subjPerson = await subjectPerson(ctx, s.id, subject);
    for (const link of await activeLinks(ctx, s.id, 'relative')) {
      if (!link.permissions?.submitReports) continue;
      const rec = await loadRecipient(ctx, link.memberUid, link.memberName);
      if (!rec) continue;
      const d = await notify(ctx, {
        id: `rptreq_${s.id}_${link.memberUid}_${subject.nextAppointmentAt!.slice(0, 10)}`,
        rec,
        kind: 'report_request_relative',
        msg: { subject: subjPerson },
        target: 'supporting',
        subjectUid: s.id,
        channels: CH_PUSH,
      });
      if (d) report.reportRequests++;
    }
  }

  // 3. Daily check-in reminder at the user's chosen time (local to their country).
  const users = await ctx.db.collection('users').where('reminderEnabled', '==', true).limit(1000).get();
  for (const u of users.docs) {
    const prof = u.data() as UserProfile;
    if (prof.isDoctor || !/^\d{2}:\d{2}$/.test(prof.checkinTime || '')) continue;
    if (!isNotificationKindEnabled(prof.notificationPrefs, 'checkin_reminder', prof.reminderEnabled)) continue;
    const country = (prof.country as CountryCode) || 'EG';
    const tz = TIME_ZONES[country] ?? 'Africa/Cairo';
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
    const toMin = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
    const diff = toMin(hm) - toMin(prof.checkinTime);
    if (diff < 0 || diff >= 30) continue;
    const today = localDay(country, now);
    const subj = await ctx.db.doc(`subjects/${u.id}`).get();
    if (!subj.exists || (subj.data() as SubjectRecord).lastCheckinDate === today) continue;
    const rec = await loadRecipient(ctx, u.id);
    if (!rec) continue;
    const d = await notify(ctx, {
      id: `remind_${u.id}_${today}`,
      rec,
      kind: 'checkin_reminder',
      msg: {},
      channels: CH_PUSH,
    });
    if (d) report.reminders++;
  }

  return report;
}

export function notifyStatus(adminReady: boolean, reason: string) {
  const c = channelConfig();
  return {
    server: adminReady,
    reason: adminReady ? undefined : reason,
    push: adminReady && c.push,
    sms: adminReady && c.sms,
    whatsapp: adminReady && c.whatsapp,
    vapidPublicKey: c.vapidPublicKey,
  };
}
