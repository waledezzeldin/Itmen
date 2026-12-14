import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import type { AlertDispatchResult, AppNotification, NotificationPreferences, RelativeAlertNotice } from '../shared/types';
import { sanitizeNotificationPrefs } from '../shared/notificationPrefs';

/** Client side of the notification system: inbox, acknowledgements, Web Push, server calls. */

export interface NotifyConfig {
  server: boolean;
  reason?: string;
  push: boolean;
  sms: boolean;
  whatsapp: boolean;
  vapidPublicKey: string;
}

let configPromise: Promise<NotifyConfig> | null = null;
export function getNotifyConfig(): Promise<NotifyConfig> {
  if (!configPromise) {
    configPromise = fetch('/api/notify/config')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .catch(() => {
        configPromise = null;
        return { server: false, push: false, sms: false, whatsapp: false, vapidPublicKey: '' } as NotifyConfig;
      });
  }
  return configPromise;
}

async function authedPost<T>(path: string, body: unknown, timeoutMs = 12_000): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Not signed in');
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || `HTTP ${res.status}`);
  return json as T;
}

/**
 * Ask the server to deliver an alert that was just written. Never throws: on failure the
 * result says nothing was delivered outside the app, so the UI never over-claims.
 */
export async function notifyAlert(
  subjectUid: string,
  alertId: string,
  inAppFallbackCount: number
): Promise<AlertDispatchResult> {
  try {
    return await authedPost<AlertDispatchResult>('/api/notify/alert', { subjectUid, alertId });
  } catch (err) {
    return {
      ok: false,
      deliveredCount: 0,
      inAppOnlyCount: inAppFallbackCount,
      recipientCount: inAppFallbackCount,
      reason: (err as Error).message,
    };
  }
}

export type NotifyEvent =
  | { type: 'appointment_scheduled'; subjectUid: string }
  | { type: 'medication_plan_updated'; subjectUid: string }
  | { type: 'doctor_application' }
  | { type: 'doctor_verification_result'; doctorUid: string }
  | { type: 'circle_joined'; linkId: string };

/** Fire-and-forget event notification; failures are logged, never shown as errors. */
export function notifyEvent(e: NotifyEvent): void {
  authedPost('/api/notify/event', e).catch((err) => console.warn('[notify] event not sent:', (err as Error).message));
}

// ─── Inbox ───────────────────────────────────────────────────────────────────

function createdMs(n: AppNotification): number {
  const c = n.createdAt as { toMillis?: () => number } | undefined;
  return typeof c?.toMillis === 'function' ? c.toMillis() : Date.now();
}

/** Live inbox (newest first). Returns the unsubscribe function. */
export function subscribeInbox(uid: string, onChange: (items: AppNotification[]) => void): () => void {
  const q = query(collection(db, 'notifications'), where('recipientUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as AppNotification) }));
      items.sort((a, b) => createdMs(b) - createdMs(a));
      onChange(items.slice(0, 60));
    },
    (err) => console.warn('[notify] inbox listener:', err.message)
  );
}

/** Live relative safety notices (the older in-app path, kept as the offline-safe fallback). */
export function subscribeRelativeNotices(uid: string, onChange: (items: RelativeAlertNotice[]) => void): () => void {
  const q = query(collection(db, 'relativeAlerts'), where('relativeUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as RelativeAlertNotice) }))),
    (err) => console.warn('[notify] relative notices listener:', err.message)
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  await updateDoc(doc(db, 'notifications', id), { readAt: serverTimestamp() }).catch(() => {});
}

export async function markAllNotificationsRead(items: AppNotification[]): Promise<void> {
  const targets = items.filter((n) => !n.readAt && !n.requiresAck && n.id);
  await Promise.all(targets.map((n) => markNotificationRead(n.id!)));
}

/** Save per-type notification preferences (and keep reminderEnabled/checkinTime in sync when provided). */
export async function saveNotificationPreferences(
  uid: string,
  prefs: NotificationPreferences,
  extra?: { reminderEnabled?: boolean; checkinTime?: string }
): Promise<void> {
  const clean = sanitizeNotificationPrefs(prefs);
  const patch: Record<string, unknown> = {
    notificationPrefs: clean,
    updatedAt: serverTimestamp(),
  };
  if (typeof extra?.reminderEnabled === 'boolean') {
    patch.reminderEnabled = extra.reminderEnabled;
  }
  if (typeof extra?.checkinTime === 'string' && /^\d{2}:\d{2}$/.test(extra.checkinTime)) {
    patch.checkinTime = extra.checkinTime;
  }
  await updateDoc(doc(db, 'users', uid), patch);
}

export async function acknowledgeNotification(n: AppNotification): Promise<void> {
  if (!n.id) return;
  await updateDoc(doc(db, 'notifications', n.id), {
    ackAt: serverTimestamp(),
    ...(n.readAt ? {} : { readAt: serverTimestamp() }),
    nextAttemptAt: null,
  });
}

/** Acknowledge every notification I received for one alert (stops the 15-minute re-sends). */
export async function acknowledgeNotificationsForAlert(uid: string, alertId: string): Promise<void> {
  const snap = await getDocs(
    query(collection(db, 'notifications'), where('recipientUid', '==', uid), where('alertId', '==', alertId))
  ).catch(() => null);
  if (!snap) return;
  await Promise.all(
    snap.docs
      .filter((d) => !d.data().ackAt)
      .map((d) => acknowledgeNotification({ id: d.id, ...(d.data() as AppNotification) }).catch(() => {}))
  );
}

// ─── Web Push ────────────────────────────────────────────────────────────────

export type PushState = 'unsupported' | 'unavailable' | 'denied' | 'off' | 'on';

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function subscriptionId(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(digest))
    .slice(0, 20)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const cfg = await getNotifyConfig();
  if (!cfg.push || !cfg.vapidPublicKey) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Ask permission, subscribe this device, and register it for the signed-in user. */
export async function enablePush(uid: string): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const cfg = await getNotifyConfig();
  if (!cfg.push || !cfg.vapidPublicKey) return 'unavailable';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.vapidPublicKey) });
  }
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return 'off';
  const id = await subscriptionId(json.endpoint);
  await setDoc(doc(db, 'users', uid, 'pushSubscriptions', id), {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    userAgent: navigator.userAgent.slice(0, 200),
    createdAt: serverTimestamp(),
  }).catch(async (err) => {
    // Already registered (create-only rule) is fine.
    if (!String(err?.code || '').includes('permission-denied')) throw err;
  });
  return 'on';
}

export async function disablePush(uid: string): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    const id = await subscriptionId(sub.endpoint);
    await deleteDoc(doc(db, 'users', uid, 'pushSubscriptions', id)).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return 'off';
}
