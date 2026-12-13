import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, BellRing, Check } from 'lucide-react';
import type { AppNotification, Locale } from '../shared/types';
import { byForm } from '../shared/i18n';
import {
  acknowledgeNotification,
  disablePush,
  enablePush,
  getNotifyConfig,
  getPushState,
  markNotificationRead,
  subscribeInbox,
  type NotifyConfig,
  type PushState,
} from '../lib/notifications';
import { BottomSheet, Button } from './ui';

/**
 * Header bell + inbox for every role (client, relative, doctor, admin).
 * Red items that need acknowledgement stay on top until acknowledged; acknowledging stops
 * the server's 15-minute re-sends.
 */
export function NotificationCenter({ uid, locale }: { uid: string; locale: Locale }) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [pushState, setPushState] = useState<PushState>('unsupported');
  const [cfg, setCfg] = useState<NotifyConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const ar = locale === 'ar';

  useEffect(() => subscribeInbox(uid, setItems), [uid]);
  useEffect(() => {
    getNotifyConfig().then(setCfg);
    getPushState().then(setPushState).catch(() => {});
  }, [uid]);

  // A click on a system notification focuses the app: open the inbox.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'itmen-notification-click') setOpen(true);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);

  const pendingAck = useMemo(() => items.filter((n) => n.requiresAck && !n.ackAt), [items]);
  const unread = useMemo(() => items.filter((n) => !n.readAt).length, [items]);
  const ordered = useMemo(
    () => [...pendingAck, ...items.filter((n) => !(n.requiresAck && !n.ackAt))],
    [items, pendingAck]
  );

  const openInbox = () => {
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    // Opening the inbox marks plain items as read; red items still need an explicit acknowledgement.
    items.filter((n) => !n.readAt && !n.requiresAck && n.id).forEach((n) => markNotificationRead(n.id!));
  };

  const togglePush = async () => {
    setBusy(true);
    try {
      setPushState(pushState === 'on' ? await disablePush(uid) : await enablePush(uid));
    } catch {
      setPushState(await getPushState().catch(() => 'off' as PushState));
    } finally {
      setBusy(false);
    }
  };

  const fmt = (n: AppNotification) => {
    const c = n.createdAt as { toDate?: () => Date } | undefined;
    const d = typeof c?.toDate === 'function' ? c.toDate() : null;
    return d ? d.toLocaleString(ar ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  };

  const urgent = pendingAck.length > 0;
  const Icon = urgent ? BellRing : Bell;

  return (
    <>
      <button
        type="button"
        onClick={openInbox}
        aria-label={ar ? `الإشعارات${unread ? ` (${unread} جديدة)` : ''}` : `Notifications${unread ? ` (${unread} new)` : ''}`}
        className={`relative inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-full border cursor-pointer ${
          urgent
            ? 'border-[var(--danger)] bg-[var(--danger)]/10 text-[var(--danger)] animate-pulse motion-reduce:animate-none'
            : 'border-[var(--line)] bg-[var(--bg)] text-[var(--ink-2)] hover:border-[var(--primary)]/50'
        }`}
      >
        <Icon className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      <BottomSheet open={open} onClose={close} title={ar ? 'الإشعارات' : 'Notifications'}>
        {/* Device push setting */}
        <div className="rounded-[16px] border border-[var(--line)] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {pushState === 'on' ? <BellRing className="w-4 h-4 text-[var(--sage)]" /> : <BellOff className="w-4 h-4 text-[var(--mute)]" />}
              <span>{ar ? 'إشعارات على الجهاز ده' : 'Notifications on this device'}</span>
            </div>
            {(pushState === 'on' || pushState === 'off') && (
              <Button variant={pushState === 'on' ? 'ghost' : 'primary'} className="!min-h-[38px] !py-1.5 !px-3 text-sm" disabled={busy} onClick={togglePush}>
                {pushState === 'on' ? (ar ? 'إيقاف' : 'Turn off') : ar ? 'تفعيل' : 'Turn on'}
              </Button>
            )}
          </div>
          <p className="text-xs text-[var(--mute)]">
            {pushState === 'on' && (ar ? 'التنبيهات المهمة هتوصلك حتى لو التطبيق مقفول.' : 'Important alerts reach you even when the app is closed.')}
            {pushState === 'off' &&
              (ar
                ? byForm('فعّل الإشعارات عشان توصلك تنبيهات الأمان والمواعيد حتى لو التطبيق مقفول.', 'فعّلي الإشعارات عشان توصلك تنبيهات الأمان والمواعيد حتى لو التطبيق مقفول.')
                : 'Turn on notifications so safety alerts and reminders reach you when the app is closed.')}
            {pushState === 'denied' &&
              (ar
                ? byForm('الإشعارات مقفولة من إعدادات المتصفح أو الموبايل. افتحها من الإعدادات لو حابب.', 'الإشعارات مقفولة من إعدادات المتصفح أو الموبايل. افتحيها من الإعدادات لو حابة.')
                : 'Notifications are blocked in your browser or phone settings.')}
            {pushState === 'unsupported' &&
              (ar ? 'الجهاز أو المتصفح ده مش بيدعم الإشعارات. على الآيفون: ضيف التطبيق للشاشة الرئيسية الأول.' : 'This device or browser does not support notifications. On iPhone, add the app to the Home Screen first.')}
            {pushState === 'unavailable' &&
              (ar ? 'إشعارات الجهاز لسه مش مفعّلة على السيرفر. التنبيهات بتظهر هنا جوه التطبيق.' : 'Device notifications are not enabled on the server yet. Alerts appear here in the app.')}
          </p>
          {cfg && !cfg.server && (
            <p className="text-[11px] text-[var(--warm)]">
              {ar ? 'خدمة الإرسال من السيرفر مش شغالة حاليًا — التنبيهات جوه التطبيق بس.' : 'Server delivery is not running — in-app alerts only.'}
            </p>
          )}
        </div>

        {ordered.length === 0 ? (
          <p className="text-sm text-[var(--mute)] py-6 text-center">{ar ? 'مفيش إشعارات لحد دلوقتي.' : 'No notifications yet.'}</p>
        ) : (
          <ul className="space-y-2.5">
            {ordered.map((n) => {
              const needsAck = n.requiresAck && !n.ackAt;
              return (
                <li
                  key={n.id}
                  className={`rounded-[16px] border p-3.5 space-y-1.5 ${
                    needsAck
                      ? 'border-[var(--danger)] bg-[var(--danger)]/5'
                      : n.readAt
                        ? 'border-[var(--line)]'
                        : 'border-[var(--primary)]/40 bg-[var(--primary-soft)]/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className={`text-[15px] font-semibold ${needsAck ? 'text-[var(--danger)]' : ''}`}>{ar ? n.titleAr : n.titleEn}</h3>
                    <span className="text-[11px] text-[var(--mute)] whitespace-nowrap">{fmt(n)}</span>
                  </div>
                  <p className="text-sm text-[var(--ink-2)] leading-relaxed">{ar ? n.bodyAr : n.bodyEn}</p>
                  {needsAck && (
                    <Button
                      variant="danger"
                      className="w-full !min-h-[42px] !py-2 text-sm"
                      onClick={() => acknowledgeNotification(n).catch(() => {})}
                    >
                      <Check className="w-4 h-4" />
                      {ar ? byForm('استلمت — أنا متابع', 'استلمت — أنا متابعة') : 'Received — I’m on it'}
                    </Button>
                  )}
                  {n.requiresAck && !!n.ackAt && (
                    <p className="text-xs text-[var(--sage)] flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      {ar ? 'تم تأكيد الاستلام' : 'Acknowledged'}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </BottomSheet>
    </>
  );
}
