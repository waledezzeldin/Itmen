import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  Pill,
  Settings,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  AppNotification,
  Locale,
  LoginRole,
  NotificationKind,
  NotificationPreferences,
  UserProfile,
} from '../shared/types';
import { byForm } from '../shared/i18n';
import {
  ALL_NOTIFICATION_KINDS,
  NOTIFICATION_CATEGORY_LABELS,
  NOTIFICATION_TYPE_META,
  getKindsForRole,
  isNotificationKindEnabled,
  type NotificationCategory,
} from '../shared/notificationPrefs';
import {
  acknowledgeNotification,
  disablePush,
  enablePush,
  getNotifyConfig,
  getPushState,
  markAllNotificationsRead,
  markNotificationRead,
  saveNotificationPreferences,
  type NotifyConfig,
  type PushState,
} from '../lib/notifications';
import { BackIcon, Button, Card, ConsentToggle } from './ui';

type NotificationsTab = 'inbox' | 'settings';
type InboxFilter = 'all' | 'urgent' | 'unread';

function kindIcon(kind: NotificationKind) {
  switch (kind) {
    case 'safety_alert_relative':
    case 'clinical_alert_doctor':
      return ShieldAlert;
    case 'relative_concern_doctor':
      return AlertTriangle;
    case 'appointment_scheduled':
      return Calendar;
    case 'medication_plan_updated':
      return Pill;
    case 'report_request_relative':
    case 'checkin_reminder':
      return Clock;
    case 'circle_joined':
      return Users;
    case 'doctor_application':
    case 'doctor_verification_result':
      return UserCheck;
  }
}

/**
 * Compact bell button placed in the sticky top header.
 * Opens the dedicated NotificationsPage view inside <main> (never renders a fixed modal inside <header>).
 */
export function NotificationBellButton({
  items,
  locale,
  active,
  onOpen,
}: {
  items: AppNotification[];
  locale: Locale;
  active: boolean;
  onOpen: () => void;
}) {
  const ar = locale === 'ar';
  const pendingAck = useMemo(() => items.filter((n) => n.requiresAck && !n.ackAt).length, [items]);
  const unread = useMemo(() => items.filter((n) => !n.readAt).length, [items]);
  const urgent = pendingAck > 0;
  const Icon = urgent ? BellRing : Bell;

  // Clicking a system push notification focuses the app: open the dedicated notifications page.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'itmen-notification-click') onOpen();
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [onOpen]);

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-pressed={active}
      aria-label={
        ar
          ? `الإشعارات${unread ? ` (${unread} جديدة)` : ''}`
          : `Notifications${unread ? ` (${unread} new)` : ''}`
      }
      className={`relative inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-full border cursor-pointer transition-colors ${
        active
          ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
          : urgent
            ? 'border-[var(--danger)] bg-[var(--danger)]/10 text-[var(--danger)] animate-pulse motion-reduce:animate-none'
            : 'border-[var(--line)] bg-[var(--bg)] text-[var(--ink-2)] hover:border-[var(--primary)]/50'
      }`}
    >
      <Icon className="w-4 h-4" strokeWidth={1.85} />
      {unread > 0 && (
        <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  );
}

/**
 * Full-page Notifications inbox & per-type preference settings for every role.
 * Rendered inside <main> so it is never clipped by the sticky header's backdrop-filter.
 */
export function NotificationsPage({
  uid,
  locale,
  loginRole,
  isAdmin,
  profile,
  items,
  onClose,
  onProfilePatch,
}: {
  uid: string;
  locale: Locale;
  loginRole: LoginRole | null;
  isAdmin: boolean;
  profile: UserProfile | null;
  items: AppNotification[];
  onClose: () => void;
  onProfilePatch: (patch: Partial<UserProfile>) => void;
}) {
  const ar = locale === 'ar';
  const [tab, setTab] = useState<NotificationsTab>('inbox');
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [pushState, setPushState] = useState<PushState>('unsupported');
  const [cfg, setCfg] = useState<NotifyConfig | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [showAllKinds, setShowAllKinds] = useState(false);

  const [prefs, setPrefs] = useState<NotificationPreferences>(() => profile?.notificationPrefs ?? {});
  const [reminderEnabled, setReminderEnabled] = useState<boolean>(profile?.reminderEnabled ?? false);
  const [checkinTime, setCheckinTime] = useState<string>(profile?.checkinTime || '21:00');
  const [saveFeedback, setSaveFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [ackError, setAckError] = useState('');
  const [ackingId, setAckingId] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(profile?.notificationPrefs ?? {});
    setReminderEnabled(profile?.reminderEnabled ?? false);
    if (profile?.checkinTime) setCheckinTime(profile.checkinTime);
  }, [profile?.notificationPrefs, profile?.reminderEnabled, profile?.checkinTime]);

  useEffect(() => {
    getNotifyConfig().then(setCfg);
    getPushState().then(setPushState).catch(() => {});
  }, [uid]);

  const pendingAck = useMemo(() => items.filter((n) => n.requiresAck && !n.ackAt), [items]);
  const unreadPlain = useMemo(() => items.filter((n) => !n.readAt && !n.requiresAck), [items]);
  const unreadTotal = useMemo(() => items.filter((n) => !n.readAt).length, [items]);

  const orderedItems = useMemo(() => {
    const rest = items.filter((n) => !(n.requiresAck && !n.ackAt));
    const all = [...pendingAck, ...rest];
    if (filter === 'urgent') return pendingAck;
    if (filter === 'unread') return all.filter((n) => !n.readAt);
    return all;
  }, [items, pendingAck, filter]);

  const visibleKinds = useMemo(() => {
    if (showAllKinds) return ALL_NOTIFICATION_KINDS;
    return getKindsForRole(loginRole, isAdmin);
  }, [showAllKinds, loginRole, isAdmin]);

  const groupedKinds = useMemo(() => {
    const groups = new Map<NotificationCategory, NotificationKind[]>();
    for (const kind of visibleKinds) {
      const cat = NOTIFICATION_TYPE_META[kind].category;
      const list = groups.get(cat) ?? [];
      list.push(kind);
      groups.set(cat, list);
    }
    return Array.from(groups.entries());
  }, [visibleKinds]);

  const hasDisabledVisibleKind = useMemo(
    () => visibleKinds.some((k) => !isNotificationKindEnabled(prefs, k, reminderEnabled)),
    [visibleKinds, prefs, reminderEnabled]
  );

  const togglePush = async () => {
    setPushBusy(true);
    try {
      setPushState(pushState === 'on' ? await disablePush(uid) : await enablePush(uid));
    } catch {
      setPushState(await getPushState().catch(() => 'off' as PushState));
    } finally {
      setPushBusy(false);
    }
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsRead(items);
  };

  const handleAck = async (n: AppNotification) => {
    if (!n.id) return;
    setAckError('');
    setAckingId(n.id);
    try {
      await acknowledgeNotification(n);
    } catch {
      setAckError(
        ar
          ? 'تعذر تأكيد الاستلام حاليًا. حاول مرة أخرى.'
          : 'Could not acknowledge right now. Please try again.'
      );
    } finally {
      setAckingId(null);
    }
  };

  const persistPrefs = async (
    nextPrefs: NotificationPreferences,
    nextReminderEnabled: boolean,
    nextTime: string
  ) => {
    const prevPrefs = prefs;
    const prevReminder = reminderEnabled;
    const prevTime = checkinTime;

    setPrefs(nextPrefs);
    setReminderEnabled(nextReminderEnabled);
    setCheckinTime(nextTime);
    setSaveFeedback(null);
    setSavingPrefs(true);

    try {
      await saveNotificationPreferences(uid, nextPrefs, {
        reminderEnabled: nextReminderEnabled,
        checkinTime: nextTime,
      });
      onProfilePatch({
        notificationPrefs: nextPrefs,
        reminderEnabled: nextReminderEnabled,
        checkinTime: nextTime,
      });
      setSaveFeedback({
        kind: 'ok',
        text: ar ? 'تم حفظ إعدادات الإشعارات.' : 'Notification preferences saved.',
      });
    } catch {
      setPrefs(prevPrefs);
      setReminderEnabled(prevReminder);
      setCheckinTime(prevTime);
      setSaveFeedback({
        kind: 'err',
        text: ar
          ? 'تعذر حفظ التغيير. تأكد من الاتصال وحاول مرة أخرى.'
          : 'Could not save this change. Check your connection and try again.',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleToggleKind = (kind: NotificationKind, enabled: boolean) => {
    const nextPrefs: NotificationPreferences = { ...prefs, [kind]: enabled };
    const nextReminder = kind === 'checkin_reminder' ? enabled : reminderEnabled;
    void persistPrefs(nextPrefs, nextReminder, checkinTime);
  };

  const handleEnableAllVisible = () => {
    const nextPrefs: NotificationPreferences = { ...prefs };
    let nextReminder = reminderEnabled;
    for (const kind of visibleKinds) {
      nextPrefs[kind] = true;
      if (kind === 'checkin_reminder') nextReminder = true;
    }
    void persistPrefs(nextPrefs, nextReminder, checkinTime);
  };

  const fmt = (n: AppNotification) => {
    const c = n.createdAt as { toDate?: () => Date } | undefined;
    const d = typeof c?.toDate === 'function' ? c.toDate() : null;
    return d
      ? d.toLocaleString(ar ? 'ar-EG' : 'en-GB', {
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        })
      : '';
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label={ar ? 'رجوع' : 'Back'}
            className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--primary)]/50 cursor-pointer shrink-0"
          >
            <BackIcon locale={locale} />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[var(--ink)] leading-tight">
              {ar ? 'الإشعارات' : 'Notifications'}
            </h1>
            <p className="text-xs text-[var(--mute)] mt-0.5">
              {unreadTotal > 0
                ? ar
                  ? `${unreadTotal} غير مقروء${pendingAck.length > 0 ? ` · ${pendingAck.length} يحتاج تأكيد استلام` : ''}`
                  : `${unreadTotal} unread${pendingAck.length > 0 ? ` · ${pendingAck.length} awaiting acknowledgement` : ''}`
                : ar
                  ? 'كل الإشعارات مقروءة'
                  : 'You are all caught up'}
            </p>
          </div>
        </div>

        {tab === 'inbox' && unreadPlain.length > 0 && (
          <Button
            variant="ghost"
            className="!min-h-[40px] !py-1.5 !px-3 text-sm"
            onClick={handleMarkAllRead}
          >
            <CheckCheck className="w-4 h-4" strokeWidth={1.85} />
            <span>{ar ? 'تحديد الكل كمقروء' : 'Mark all read'}</span>
          </Button>
        )}
      </div>

      {/* Primary Page Tabs: Inbox | Preferences */}
      <div className="flex gap-2 p-1 rounded-[16px] bg-[var(--surface)] border border-[var(--line)]">
        <button
          type="button"
          onClick={() => setTab('inbox')}
          className={`flex-1 min-h-[42px] px-4 rounded-[12px] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
            tab === 'inbox'
              ? 'bg-[var(--primary)] text-white'
              : 'text-[var(--ink-2)] hover:bg-[var(--bg)]'
          }`}
        >
          <Bell className="w-4 h-4" strokeWidth={1.85} />
          <span>{ar ? 'الوارد' : 'Inbox'}</span>
          {unreadTotal > 0 && (
            <span
              className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center tabular-nums ${
                tab === 'inbox' ? 'bg-white/25 text-white' : 'bg-[var(--primary-soft)] text-[var(--primary)]'
              }`}
            >
              {unreadTotal > 9 ? '9+' : unreadTotal}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`flex-1 min-h-[42px] px-4 rounded-[12px] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
            tab === 'settings'
              ? 'bg-[var(--primary)] text-white'
              : 'text-[var(--ink-2)] hover:bg-[var(--bg)]'
          }`}
        >
          <Settings className="w-4 h-4" strokeWidth={1.85} />
          <span>{ar ? 'تخصيص الإشعارات' : 'Preferences'}</span>
        </button>
      </div>

      {/* ─── Inbox Tab ──────────────────────────────────────────────────────── */}
      {tab === 'inbox' && (
        <div className="space-y-4">
          {/* Quick filter bar */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: ar ? `الكل (${items.length})` : `All (${items.length})` },
                {
                  id: 'urgent',
                  label: ar ? `يحتاج تأكيد (${pendingAck.length})` : `Needs ack (${pendingAck.length})`,
                },
                { id: 'unread', label: ar ? `غير مقروء (${unreadTotal})` : `Unread (${unreadTotal})` },
              ] as { id: InboxFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`min-h-[36px] px-3.5 rounded-[10px] border text-xs font-semibold cursor-pointer transition-colors ${
                  filter === f.id
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[var(--primary)]/40'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {ackError && (
            <div className="rounded-[12px] border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 py-2.5 text-sm text-[var(--danger)]">
              {ackError}
            </div>
          )}

          {orderedItems.length === 0 ? (
            <Card className="py-10 text-center space-y-3">
              <Bell className="w-8 h-8 text-[var(--mute)] mx-auto" strokeWidth={1.5} />
              <p className="text-sm text-[var(--mute)]">
                {filter === 'urgent'
                  ? ar
                    ? 'لا توجد تنبيهات بانتظار تأكيد الاستلام.'
                    : 'No alerts waiting for acknowledgement.'
                  : filter === 'unread'
                    ? ar
                      ? 'لا توجد إشعارات غير مقروءة.'
                      : 'No unread notifications.'
                    : ar
                      ? 'لا توجد إشعارات حتى الآن.'
                      : 'No notifications yet.'}
              </p>
              <Button
                variant="secondary"
                className="!min-h-[40px] !py-2 text-sm mx-auto"
                onClick={() => setTab('settings')}
              >
                <Settings className="w-4 h-4" strokeWidth={1.75} />
                <span>{ar ? 'إدارة أنواع الإشعارات' : 'Manage notification types'}</span>
              </Button>
            </Card>
          ) : (
            <ul className="space-y-3">
              {orderedItems.map((n) => {
                const needsAck = n.requiresAck && !n.ackAt;
                const meta = NOTIFICATION_TYPE_META[n.kind];
                const TypeIcon = kindIcon(n.kind);
                return (
                  <li key={n.id}>
                    <Card
                      className={`!p-4 space-y-2.5 ${
                        needsAck
                          ? 'border-[var(--danger)] bg-[var(--danger)]/5'
                          : n.readAt
                            ? 'border-[var(--line)]'
                            : 'border-[var(--primary)]/40 bg-[var(--primary-soft)]/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 mt-0.5 ${
                              needsAck
                                ? 'bg-[var(--danger)]/15 text-[var(--danger)]'
                                : 'bg-[var(--bg)] text-[var(--primary)] border border-[var(--line)]'
                            }`}
                          >
                            <TypeIcon className="w-4 h-4" strokeWidth={1.85} />
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[11px] font-medium text-[var(--mute)]">
                              {meta ? (ar ? meta.titleAr : meta.titleEn) : n.kind.replace(/_/g, ' ')}
                            </div>
                            <h3
                              className={`text-[15px] font-semibold leading-snug ${
                                needsAck ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
                              }`}
                            >
                              {ar ? n.titleAr : n.titleEn}
                            </h3>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {!n.readAt && !needsAck && (
                            <span
                              className="w-2 h-2 rounded-full bg-[var(--primary)]"
                              aria-label={ar ? 'غير مقروء' : 'Unread'}
                            />
                          )}
                          <span className="text-[11px] text-[var(--mute)] whitespace-nowrap tabular-nums">
                            {fmt(n)}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm text-[var(--ink-2)] leading-relaxed ps-12">
                        {ar ? n.bodyAr : n.bodyEn}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 ps-12">
                        {needsAck ? (
                          <Button
                            variant="danger"
                            className="!min-h-[40px] !py-2 text-sm w-full sm:w-auto"
                            disabled={ackingId === n.id}
                            onClick={() => handleAck(n)}
                          >
                            <Check className="w-4 h-4" />
                            <span>
                              {ackingId === n.id
                                ? ar
                                  ? 'جاري التأكيد...'
                                  : 'Acknowledging...'
                                : ar
                                  ? byForm('استلمت — أنا متابع', 'استلمت — أنا متابعة')
                                  : 'Received — I’m on it'}
                            </span>
                          </Button>
                        ) : n.requiresAck && n.ackAt ? (
                          <span className="text-xs text-[var(--sage)] font-medium inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            {ar ? 'تم تأكيد الاستلام' : 'Acknowledged'}
                          </span>
                        ) : !n.readAt && n.id ? (
                          <button
                            type="button"
                            onClick={() => markNotificationRead(n.id!)}
                            className="text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer"
                          >
                            {ar ? 'تحديد كمقروء' : 'Mark as read'}
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ─── Preferences Tab ────────────────────────────────────────────────── */}
      {tab === 'settings' && (
        <div className="space-y-5">
          {/* Device push setting */}
          <Card className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--ink)]">
                {pushState === 'on' ? (
                  <BellRing className="w-5 h-5 text-[var(--sage)]" strokeWidth={1.85} />
                ) : (
                  <BellOff className="w-5 h-5 text-[var(--mute)]" strokeWidth={1.85} />
                )}
                <span>{ar ? 'إشعارات على هذا الجهاز' : 'Notifications on this device'}</span>
              </div>
              {(pushState === 'on' || pushState === 'off') && (
                <Button
                  variant={pushState === 'on' ? 'secondary' : 'primary'}
                  className="!min-h-[38px] !py-1.5 !px-3.5 text-sm"
                  disabled={pushBusy}
                  onClick={togglePush}
                >
                  {pushState === 'on' ? (ar ? 'إيقاف' : 'Turn off') : ar ? 'تفعيل' : 'Turn on'}
                </Button>
              )}
            </div>
            <p className="text-xs text-[var(--mute)] leading-relaxed">
              {pushState === 'on' &&
                (ar
                  ? 'التنبيهات المهمة تصلك حتى لو كان التطبيق مغلقًا.'
                  : 'Important alerts reach you even when the app is closed.')}
              {pushState === 'off' &&
                (ar
                  ? byForm(
                      'فعّل الإشعارات عشان توصلك تنبيهات الأمان والمواعيد حتى لو التطبيق مقفول.',
                      'فعّلي الإشعارات عشان توصلك تنبيهات الأمان والمواعيد حتى لو التطبيق مقفول.'
                    )
                  : 'Turn on notifications so safety alerts and reminders reach you when the app is closed.')}
              {pushState === 'denied' &&
                (ar
                  ? byForm(
                      'الإشعارات مقفولة من إعدادات المتصفح أو الموبايل. افتحها من الإعدادات لو حابب.',
                      'الإشعارات مقفولة من إعدادات المتصفح أو الموبايل. افتحيها من الإعدادات لو حابة.'
                    )
                  : 'Notifications are blocked in your browser or phone settings.')}
              {pushState === 'unsupported' &&
                (ar
                  ? 'الجهاز أو المتصفح ده مش بيدعم إشعارات الدفع. على الآيفون: ضيف التطبيق للشاشة الرئيسية الأول.'
                  : 'This device or browser does not support push notifications. On iPhone, add the app to the Home Screen first.')}
              {pushState === 'unavailable' &&
                (ar
                  ? 'إشعارات الجهاز لسه مش مفعّلة على السيرفر. التنبيهات بتظهر هنا جوه التطبيق.'
                  : 'Device push notifications are not enabled on the server yet. Alerts still appear here in the app.')}
            </p>
            {cfg && !cfg.server && (
              <p className="text-xs text-[var(--warm)]">
                {ar
                  ? 'خدمة الإرسال من السيرفر غير متاحة حاليًا — الإشعارات داخل التطبيق فقط.'
                  : 'Server delivery is currently unavailable — in-app notifications only.'}
              </p>
            )}
          </Card>

          {/* Feedback banner */}
          {saveFeedback && (
            <div
              role="status"
              className={`rounded-[12px] border px-4 py-2.5 text-sm font-medium ${
                saveFeedback.kind === 'ok'
                  ? 'border-[var(--sage)]/40 bg-[var(--sage-soft)] text-[var(--sage)]'
                  : 'border-[var(--danger)]/40 bg-[var(--danger)]/10 text-[var(--danger)]'
              }`}
            >
              {saveFeedback.text}
            </div>
          )}

          {/* Per-type controls header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div>
              <h2 className="text-base font-bold text-[var(--ink)]">
                {ar ? 'اختيار أنواع الإشعارات' : 'Notification types'}
              </h2>
              <p className="text-xs text-[var(--mute)] mt-0.5">
                {ar
                  ? 'يمكنك تفعيل أو إيقاف أي نوع على حدة. الإيقاف يمنع وصوله داخل التطبيق وخارجه.'
                  : 'Enable or disable each type individually. Turning a type off stops both in-app and external delivery.'}
              </p>
            </div>
            {hasDisabledVisibleKind && (
              <Button
                variant="ghost"
                className="!min-h-[36px] !py-1 !px-3 text-xs"
                disabled={savingPrefs || !profile}
                onClick={handleEnableAllVisible}
              >
                {ar ? 'تفعيل الكل' : 'Enable all'}
              </Button>
            )}
          </div>

          {!profile && (
            <Card className="text-sm text-[var(--mute)]">
              {ar
                ? 'أكمل إعداد ملفك الشخصي أولًا لحفظ تفضيلات الإشعارات.'
                : 'Finish setting up your profile first to save notification preferences.'}
            </Card>
          )}

          {/* Grouped per-type toggles */}
          {groupedKinds.map(([category, kinds]) => (
            <Card key={category} className="!p-4 sm:!p-5 space-y-1">
              <div className="text-xs font-semibold text-[var(--primary)] pb-2 border-b border-[var(--line)]">
                {ar ? NOTIFICATION_CATEGORY_LABELS[category].ar : NOTIFICATION_CATEGORY_LABELS[category].en}
              </div>

              <div className="divide-y divide-[var(--line)]">
                {kinds.map((kind) => {
                  const meta = NOTIFICATION_TYPE_META[kind];
                  const enabled = isNotificationKindEnabled(prefs, kind, reminderEnabled);
                  return (
                    <div key={kind} className="py-1">
                      <ConsentToggle
                        label={ar ? meta.titleAr : meta.titleEn}
                        description={ar ? meta.descAr : meta.descEn}
                        checked={enabled}
                        disabled={savingPrefs || !profile}
                        onChange={(val) => handleToggleKind(kind, val)}
                      />

                      {meta.isCritical && !enabled && (
                        <p className="text-xs text-[var(--warm)] pb-2.5 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} />
                          <span>
                            {ar
                              ? 'تنبيه مهم: إيقاف هذا النوع يعني أنك لن تتلقى إشعارات الأمان العاجلة.'
                              : 'Safety notice: disabling this means you will not receive urgent safety alerts.'}
                          </span>
                        </p>
                      )}

                      {meta.syncReminderEnabled && enabled && profile && (
                        <div className="pb-3 flex flex-wrap items-center gap-3 text-xs text-[var(--mute)]">
                          <label htmlFor="notif-checkin-time" className="font-medium text-[var(--ink-2)]">
                            {ar ? 'وقت التذكير اليومي:' : 'Daily reminder time:'}
                          </label>
                          <input
                            id="notif-checkin-time"
                            type="time"
                            value={checkinTime}
                            disabled={savingPrefs}
                            onChange={(e) => {
                              const nextTime = e.target.value;
                              if (/^\d{2}:\d{2}$/.test(nextTime)) {
                                void persistPrefs(prefs, reminderEnabled, nextTime);
                              }
                            }}
                            className="min-h-[36px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)] font-code text-xs tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}

          {/* Toggle to show/hide notification types from other roles */}
          <div className="flex justify-center pt-1 pb-2">
            <button
              type="button"
              onClick={() => setShowAllKinds((v) => !v)}
              className="text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer"
            >
              {showAllKinds
                ? ar
                  ? 'عرض الأنواع الخاصة بدوري فقط'
                  : 'Show only types for my role'
                : ar
                  ? `عرض جميع أنواع الإشعارات (${ALL_NOTIFICATION_KINDS.length})`
                  : `Show all notification types (${ALL_NOTIFICATION_KINDS.length})`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
