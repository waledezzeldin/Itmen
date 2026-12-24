import type { LoginRole, NotificationKind, NotificationPreferences } from './types.ts';

export type NotificationCategory = 'safety' | 'clinical' | 'care' | 'reminders' | 'circle' | 'admin';

export interface NotificationTypeMeta {
  kind: NotificationKind;
  category: NotificationCategory;
  roles: LoginRole[];
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  /** Shows a clear safety caution note when the user turns this type off. */
  isCritical?: boolean;
  /** Linked with UserProfile.reminderEnabled and UserProfile.checkinTime. */
  syncReminderEnabled?: boolean;
}

export const ALL_NOTIFICATION_KINDS: NotificationKind[] = [
  'safety_alert_relative',
  'clinical_alert_doctor',
  'relative_concern_doctor',
  'appointment_scheduled',
  'medication_plan_updated',
  'report_request_relative',
  'checkin_reminder',
  'circle_joined',
  'doctor_verification_result',
  'doctor_application',
];

export const NOTIFICATION_TYPE_META: Record<NotificationKind, NotificationTypeMeta> = {
  safety_alert_relative: {
    kind: 'safety_alert_relative',
    category: 'safety',
    roles: ['client'],
    titleAr: 'تنبيهات الأمان لمن أدعمهم',
    titleEn: 'Safety alerts for people I support',
    descAr: 'تنبيه عاجل مع إعادة إرسال حتى تؤكد الاستلام عندما يحتاج قريبك مساعدة فورية.',
    descEn: 'Urgent alerts with follow-up reminders until acknowledged when someone you support needs immediate help.',
    isCritical: true,
  },
  clinical_alert_doctor: {
    kind: 'clinical_alert_doctor',
    category: 'safety',
    roles: ['doctor'],
    titleAr: 'التنبيهات الإكلينيكية للمرضى',
    titleEn: 'Clinical patient alerts',
    descAr: 'تنبيهات المستوى الأصفر والبرتقالي والأحمر بناءً على المتابعة اليومية للمريض.',
    descEn: 'Yellow, orange, and red alerts triggered by patient check-ins and safety rules.',
    isCritical: true,
  },
  relative_concern_doctor: {
    kind: 'relative_concern_doctor',
    category: 'clinical',
    roles: ['doctor'],
    titleAr: 'بلاغات قلق الأقارب',
    titleEn: 'Relative concern reports',
    descAr: 'عندما يرسل أحد أفراد أسرة المريض بلاغًا أو ملاحظة قلق.',
    descEn: 'When a trusted relative submits a concern notice about a linked patient.',
  },
  appointment_scheduled: {
    kind: 'appointment_scheduled',
    category: 'care',
    roles: ['client'],
    titleAr: 'مواعيد الجلسات الجديدة',
    titleEn: 'Scheduled appointments',
    descAr: 'إشعار عندما يحدد طبيبك موعد جلستك القادمة.',
    descEn: 'Notifies you when your doctor schedules your next session.',
  },
  medication_plan_updated: {
    kind: 'medication_plan_updated',
    category: 'care',
    roles: ['client'],
    titleAr: 'تحديثات خطة الأدوية',
    titleEn: 'Medication plan updates',
    descAr: 'ملخص يومي واحد عند تعديل أو إضافة أدوية من طبيبك.',
    descEn: 'At most one summary per day when your doctor updates your medication plan.',
  },
  report_request_relative: {
    kind: 'report_request_relative',
    category: 'reminders',
    roles: ['client'],
    titleAr: 'طلب تقرير قبل الجلسة (للقريب)',
    titleEn: 'Pre-visit report requests',
    descAr: 'تذكير قصير قبل موعد جلسة من تدعمه بحوالي ٤٨ ساعة.',
    descEn: 'A short reminder about 48 hours before a supported person’s upcoming session.',
  },
  checkin_reminder: {
    kind: 'checkin_reminder',
    category: 'reminders',
    roles: ['client'],
    titleAr: 'التذكير اليومي للمتابعة',
    titleEn: 'Daily check-in reminder',
    descAr: 'تذكير لطيف يوميًا في الوقت الذي تختاره إذا لم تسجل متابعتك بعد.',
    descEn: 'A gentle daily reminder at your chosen time if you have not checked in yet.',
    syncReminderEnabled: true,
  },
  circle_joined: {
    kind: 'circle_joined',
    category: 'circle',
    roles: ['client', 'doctor'],
    titleAr: 'دعوات وانضمام دائرة الرعاية',
    titleEn: 'Care circle joins & requests',
    descAr: 'عند قبول دعوتك أو انضمام طبيب أو قريب إلى دائرة الرعاية.',
    descEn: 'When someone accepts your invite or joins your care circle.',
  },
  doctor_verification_result: {
    kind: 'doctor_verification_result',
    category: 'admin',
    roles: ['doctor'],
    titleAr: 'نتيجة توثيق حساب الطبيب',
    titleEn: 'Doctor verification result',
    descAr: 'إشعار عند اعتماد حسابك الطبي أو طلب مراجعة البيانات.',
    descEn: 'Notifies you when your doctor licence is approved or needs attention.',
  },
  doctor_application: {
    kind: 'doctor_application',
    category: 'admin',
    roles: ['admin'],
    titleAr: 'طلبات تسجيل أطباء جدد',
    titleEn: 'New doctor applications',
    descAr: 'إشعار للمسؤولين عند تقديم طبيب جديد لبيانات الترخيص.',
    descEn: 'Notifies admins when a new doctor submits licence details for review.',
  },
};

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, { ar: string; en: string }> = {
  safety: { ar: 'الأمان والطوارئ', en: 'Safety & urgent alerts' },
  clinical: { ar: 'المتابعة الإكلينيكية', en: 'Clinical updates' },
  care: { ar: 'خطة الرعاية والمواعيد', en: 'Care & appointments' },
  reminders: { ar: 'التذكيرات والتقارير', en: 'Reminders & reports' },
  circle: { ar: 'دائرة الرعاية', en: 'Care circle' },
  admin: { ar: 'إدارة الحساب والنظام', en: 'Account & admin' },
};

/** Default opt-out policy: all types default to ON unless explicitly disabled. */
export function isNotificationKindEnabled(
  prefs: NotificationPreferences | undefined,
  kind: NotificationKind,
  reminderEnabled?: boolean
): boolean {
  if (prefs && typeof prefs[kind] === 'boolean') return prefs[kind]!;
  if (kind === 'checkin_reminder' && typeof reminderEnabled === 'boolean') return reminderEnabled;
  return true;
}

/** Sanitize a preferences object to contain only valid NotificationKind boolean entries. */
export function sanitizeNotificationPrefs(prefs: NotificationPreferences | undefined): NotificationPreferences {
  const clean: NotificationPreferences = {};
  if (!prefs) return clean;
  for (const kind of ALL_NOTIFICATION_KINDS) {
    if (typeof prefs[kind] === 'boolean') {
      clean[kind] = prefs[kind];
    }
  }
  return clean;
}

/** Primary notification types strictly relevant to the active role. */
export function getKindsForRole(role: LoginRole | null, isAdmin = false): NotificationKind[] {
  if (role === 'admin' || (!role && isAdmin)) {
    return ['doctor_application'];
  }
  if (!role) return [];
  return ALL_NOTIFICATION_KINDS.filter((kind) => NOTIFICATION_TYPE_META[kind].roles.includes(role));
}

/** Whether a notification kind belongs to the active role's inbox and preferences. */
export function isNotificationRelevantForRole(
  kind: NotificationKind,
  role: LoginRole | null,
  isAdmin = false
): boolean {
  return getKindsForRole(role, isAdmin).includes(kind);
}

/** Filter a notification list to items relevant to the active user role only. */
export function filterNotificationsForRole<T extends { kind: NotificationKind }>(
  items: T[],
  role: LoginRole | null,
  isAdmin = false
): T[] {
  const allowed = new Set<NotificationKind>(getKindsForRole(role, isAdmin));
  return items.filter((item) => allowed.has(item.kind));
}
