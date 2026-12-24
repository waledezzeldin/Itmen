import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  Building2,
  Globe,
  FileText,
  Check,
  X,
  CreditCard,
  Users,
  Plus,
  Sparkles,
  Trash2,
  Pause,
  Play,
  RotateCcw,
  Clock,
  UserCheck,
  UserPlus,
  Mail,
  Smartphone,
  KeyRound,
  Ban,
  Search,
  Settings,
} from 'lucide-react';
import { BUNDLED_SAFETY_CONFIG, DEFAULT_TRIAL_DAYS } from '../shared/safetyConfig';
import { t } from '../shared/i18n';
import {
  AdminInvite,
  AdminMember,
  AuditLog,
  CareLink,
  Clinic,
  CountryCode,
  CurrencyCode,
  DoctorCommission,
  DoctorProfile,
  DoctorSettlement,
  DoctorSignupRequest,
  Locale,
  PatientSubscription,
  PaymentMethod,
  PaymentRecord,
  PlanCountryScope,
  PlatformConfig,
  SubscriptionPlan,
  UserProfile,
} from '../shared/types';
import {
  adminAssignPatientSubscription,
  createAdminMemberDirectly,
  createClinic,
  deleteSubscriptionPlan,
  getUserProfile,
  listAdminInvitesForAdmin,
  listAllAdminMembersForAdmin,
  listAllDoctorLinksForAdmin,
  listAllDoctorsForAdmin,
  listAllPaymentsForAdmin,
  listAllUsersForAdmin,
  listAuditLogs,
  listClinics,
  listDoctorCommissionsForAdmin,
  listDoctorSettlementsForAdmin,
  listDoctorSignupRequestsForAdmin,
  listPatientSubscriptionsForAdmin,
  listPlatformConfigs,
  listSubscriptionPlans,
  reviewAdminMember,
  reviewPaymentAndActivateSubscription,
  seedStarterSubscriptionPlans,
  toggleSubscriptionPlan,
  upsertPlatformConfig,
  upsertSubscriptionPlan,
  verifyOrRejectDoctor,
} from '../lib/repository';
import {
  createAdminInviteApi,
  formatAuthApiError,
  reviewDoctorSignupRequestApi,
  revokeAdminInviteApi,
} from '../lib/authApi';
import { notifyEvent } from '../lib/notifications';
import { AdminAccountsPanel } from '../components/AdminAccountsPanel';
import { AdminCommissionsPanel } from '../components/AdminCommissionsPanel';
import { AccountSettingsPanel } from '../components/AccountSettingsPanel';
import { BottomShortcutNav, Button, Card, type BottomShortcutNavItem } from '../components/ui';

type AdminTab = 'business' | 'payments' | 'commissions' | 'accounts' | 'verify' | 'admins' | 'config' | 'audit' | 'profile';
type DirectoryRole = 'admin' | 'doctor' | 'patient' | 'relative';
interface DirectoryEntry {
  name: string;
  role?: DirectoryRole;
}

const SUPER_ADMIN_EMAIL = 'waled.ezzeldin@gmail.com';

const AUDIT_ACTION_LABELS: Record<string, { ar: string; en: string }> = {
  doctor_open_record: { ar: 'فتح ملف مريض', en: 'Opened patient record' },
  doctor_ack_alert: { ar: 'تأكيد استلام تنبيه', en: 'Acknowledged alert' },
  safety_screen_opened: { ar: 'فتح شاشة الأمان والطوارئ', en: 'Opened safety screen' },
  payment_paid: { ar: 'تأكيد سداد اشتراك', en: 'Confirmed payment' },
  payment_requested: { ar: 'طلب اشتراك / دفع جديد', en: 'Requested payment' },
  payment_upgrade_requested: { ar: 'طلب ترقية عدد الأطباء', en: 'Requested doctor slot upgrade' },
  payment_upgrade_paid: { ar: 'تأكيد ترقية عدد الأطباء', en: 'Confirmed doctor slot upgrade' },
  payment_rejected: { ar: 'رفض طلب دفع', en: 'Rejected payment' },
  medication_created: { ar: 'إضافة دواء', en: 'Added medication' },
  medication_updated: { ar: 'تعديل دواء', en: 'Updated medication' },
  medication_taper_started: { ar: 'بدء تقليل تدريجي لدواء', en: 'Started medication taper' },
  medication_stopped: { ar: 'إيقاف دواء', en: 'Stopped medication' },
  medication_taper_cancelled: { ar: 'إلغاء التقليل التدريجي', en: 'Cancelled medication taper' },
  consent_updated: { ar: 'تحديث الموافقة والخصوصية', en: 'Updated consent' },
  link_revoked: { ar: 'إلغاء ربط متابعة', en: 'Revoked care link' },
  doctor_verified: { ar: 'مراجعة اعتماد طبيب', en: 'Reviewed doctor verification' },
  doctor_signup_requested: { ar: 'تقديم طلب تسجيل طبيب جديد', en: 'Submitted doctor signup request' },
  doctor_request_approved: { ar: 'موافقة على طلب تسجيل طبيب', en: 'Approved doctor signup request' },
  doctor_request_rejected: { ar: 'رفض طلب تسجيل طبيب', en: 'Rejected doctor signup request' },
  config_updated: { ar: 'تحديث إعدادات دولة', en: 'Updated country settings' },
  subscription_plan_saved: { ar: 'حفظ باقة اشتراك', en: 'Saved subscription plan' },
  subscription_plan_deleted: { ar: 'حذف باقة اشتراك', en: 'Deleted subscription plan' },
  admin_subscription_assigned: { ar: 'تعيين اشتراك يدوياً', en: 'Assigned subscription manually' },
  admin_access_requested: { ar: 'طلب صلاحية إدارة', en: 'Requested admin access' },
  admin_invite_claimed: { ar: 'تفعيل دعوة مسؤول', en: 'Claimed admin invite' },
  admin_invite_created: { ar: 'إنشاء دعوة مسؤول', en: 'Created admin invite' },
  admin_created_directly: { ar: 'إضافة مسؤول مباشرة', en: 'Added admin directly' },
  admin_invite_revoked: { ar: 'إلغاء دعوة مسؤول', en: 'Revoked admin invite' },
  admin_revoked: { ar: 'إيقاف صلاحية مسؤول', en: 'Revoked admin access' },
  doctor_role_assigned: { ar: 'تعيين دور طبيب/معالج', en: 'Assigned doctor/therapist role' },
  doctor_prescriber_changed: { ar: 'تغيير الطبيب النفسي المسؤول عن الأدوية', en: 'Changed prescribing psychiatrist' },
  doctor_note_created: { ar: 'إضافة ملاحظة بين الأطباء', en: 'Added inter-doctor note' },
  doctor_commission_created: { ar: 'تسجيل عمولة طبيب', en: 'Created doctor commission' },
  doctor_settlement_created: { ar: 'تسوية مستحقات طبيب', en: 'Settled doctor payout' },
  commission_rate_updated: { ar: 'تعديل نسبة عمولة الأطباء', en: 'Updated doctor commission rate' },
  account_suspended: { ar: 'إيقاف حساب مستخدم', en: 'Suspended user account' },
  account_reactivated: { ar: 'إعادة تفعيل حساب مستخدم', en: 'Reactivated user account' },
  account_updated_by_admin: { ar: 'تحديث بيانات حساب بواسطة الإدارة', en: 'Updated user account details' },
};

const ROLE_LABELS: Record<DirectoryRole, { ar: string; en: string }> = {
  admin: { ar: 'مسؤول', en: 'Admin' },
  doctor: { ar: 'طبيب', en: 'Doctor' },
  patient: { ar: 'مريض', en: 'Patient' },
  relative: { ar: 'قريب', en: 'Relative' },
};

function formatAuditAction(action: string, locale: Locale): string {
  const known = AUDIT_ACTION_LABELS[action];
  if (known) return locale === 'ar' ? known.ar : known.en;
  return action.replace(/_/g, ' ');
}

function formatAuditReason(action: string, reason: string | undefined, locale: Locale): string {
  if (!reason) return '';
  if (action === 'doctor_ack_alert' && /^Alert\s+\S+\s+acknowledged$/i.test(reason)) {
    return locale === 'ar' ? 'تم تأكيد استلام التنبيه' : 'Alert acknowledged';
  }
  if (action === 'doctor_verified') {
    if (reason === 'Approved') return locale === 'ar' ? 'موافقة واعتماد' : 'Approved';
    if (reason === 'Rejected') return locale === 'ar' ? 'رفض' : 'Rejected';
  }
  if (action === 'payment_paid' || action === 'subscription_plan_saved') {
    // Drop leading opaque doc id prefix (e.g. "pay_xxx: 250 EGP (1mo)") for readability
    const stripped = reason.replace(/^(pay|plan)_[a-zA-Z0-9_]+:\s*/, '');
    if (stripped !== reason) return stripped;
  }
  if (action === 'subscription_plan_deleted' && /^plan_[a-zA-Z0-9_]+$/.test(reason)) {
    return locale === 'ar' ? 'تم حذف الباقة' : 'Plan removed';
  }
  if (action === 'admin_invite_revoked' && /^inv_[a-zA-Z0-9_]+$/.test(reason)) {
    return locale === 'ar' ? 'تم إلغاء الدعوة' : 'Invite revoked';
  }
  if (action === 'admin_invite_claimed' && /^Invite\s+\S+$/i.test(reason)) {
    return locale === 'ar' ? 'تم تفعيل الدعوة' : 'Invite claimed';
  }
  return reason;
}

function formatAuditTimestamp(value: unknown, locale: Locale): string {
  if (!value) return '';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === 'object' && value !== null && 'seconds' in value && typeof (value as { seconds?: unknown }).seconds === 'number') {
    date = new Date((value as { seconds: number }).seconds * 1000);
  } else if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatDirectoryName(entry: DirectoryEntry | undefined, uid: string, locale: Locale): string {
  if (entry?.name) {
    if (entry.role === 'doctor' && !/^د\.\s|^Dr\.\s/i.test(entry.name)) {
      return locale === 'ar' ? `د. ${entry.name}` : `Dr. ${entry.name}`;
    }
    return entry.name;
  }
  if (uid.startsWith('demo_') || uid.startsWith('rel_demo_')) {
    return locale === 'ar' ? 'حالة تجريبية' : 'Demo case';
  }
  return locale === 'ar' ? 'مستخدم غير معروف' : 'Unknown user';
}

export function AdminPortal({
  adminUid,
  locale,
  isAdmin,
  profile,
  adminMember,
  isSuperAdmin = false,
  onUpdateProfile,
  onPhotoChanged,
  onOpenNotifications,
  onSignOut,
}: {
  adminUid: string;
  locale: Locale;
  isAdmin: boolean;
  profile: UserProfile | null;
  adminMember: AdminMember | null;
  isSuperAdmin?: boolean;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onPhotoChanged?: (nextUrl: string | null) => void;
  onOpenNotifications: () => void;
  onSignOut: () => void;
}) {
  const [tab, setTab] = useState<AdminTab>('business');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [doctorRequests, setDoctorRequests] = useState<DoctorSignupRequest[]>([]);
  const [docReqBusyId, setDocReqBusyId] = useState<string | null>(null);
  const [docReqError, setDocReqError] = useState('');
  const [docRejectReasons, setDocRejectReasons] = useState<Record<string, string>>({});
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [configs, setConfigs] = useState<PlatformConfig[]>(Object.values(BUNDLED_SAFETY_CONFIG));
  const [audits, setAudits] = useState<AuditLog[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<PatientSubscription[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [doctorLinks, setDoctorLinks] = useState<CareLink[]>([]);
  const [doctorCommissions, setDoctorCommissions] = useState<DoctorCommission[]>([]);
  const [doctorSettlements, setDoctorSettlements] = useState<DoctorSettlement[]>([]);
  const [adminMembers, setAdminMembers] = useState<AdminMember[]>([]);
  const [adminInvites, setAdminInvites] = useState<AdminInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyMsg, setBusyMsg] = useState('');

  // Business tab state
  const [newClinicName, setNewClinicName] = useState('');
  const [newClinicCountry, setNewClinicCountry] = useState<CountryCode>('EG');

  // Plan builder state
  const [editingPlanId, setEditingPlanId] = useState<string | undefined>(undefined);
  const [planNameAr, setPlanNameAr] = useState('');
  const [planNameEn, setPlanNameEn] = useState('');
  const [planDescAr, setPlanDescAr] = useState('');
  const [planDescEn, setPlanDescEn] = useState('');
  const [planMonths, setPlanMonths] = useState<number>(1);
  const [planAmount, setPlanAmount] = useState<number>(250);
  const [planCurrency, setPlanCurrency] = useState<CurrencyCode>('EGP');
  const [planCountry, setPlanCountry] = useState<PlanCountryScope>('EG');
  const [planActive, setPlanActive] = useState<boolean>(true);
  const [savingPlan, setSavingPlan] = useState(false);

  // Manual subscription assignment state
  const [assignPatientUid, setAssignPatientUid] = useState('');
  const [assignPatientName, setAssignPatientName] = useState('');
  const [assignSelectedPlanId, setAssignSelectedPlanId] = useState<string>('custom');
  const [assignMonths, setAssignMonths] = useState<number>(1);
  const [assignAmount, setAssignAmount] = useState<number>(250);
  const [assignCurrency, setAssignCurrency] = useState<CurrencyCode>('EGP');
  const [assignMethod, setAssignMethod] = useState<PaymentMethod>('admin_manual');
  const [assignNote, setAssignNote] = useState('');
  const [savingAssign, setSavingAssign] = useState(false);

  // Admin team creation form state
  const [adminCreateMode, setAdminCreateMode] = useState<'email' | 'phone' | 'uid'>('email');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminContact, setNewAdminContact] = useState('');
  const [newAdminRoleLabel, setNewAdminRoleLabel] = useState('');
  const [savingNewAdmin, setSavingNewAdmin] = useState(false);
  const [adminActionError, setAdminActionError] = useState('');

  // Payment review note
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Trial duration drafts per country
  const [trialDrafts, setTrialDrafts] = useState<Record<CountryCode, number>>({
    EG: DEFAULT_TRIAL_DAYS,
    AE: DEFAULT_TRIAL_DAYS,
    SA: DEFAULT_TRIAL_DAYS,
  });
  const [savingTrialCountry, setSavingTrialCountry] = useState<CountryCode | null>(null);

  // Audit log user-name lookup & search state
  const [resolvedAuditUsers, setResolvedAuditUsers] = useState<Record<string, DirectoryEntry | null>>({});
  const requestedAuditUidsRef = React.useRef<Set<string>>(new Set());
  const [auditSearch, setAuditSearch] = useState('');

  const loadAll = async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [allUsers, docs, dReqs, clns, cfgs, aud, plns, subs, pays, dLinks, aMembers, aInvites, dComms, dStls] = await Promise.all([
        listAllUsersForAdmin().catch(() => [] as UserProfile[]),
        listAllDoctorsForAdmin(),
        listDoctorSignupRequestsForAdmin().catch(() => [] as DoctorSignupRequest[]),
        listClinics(),
        listPlatformConfigs(),
        listAuditLogs(),
        listSubscriptionPlans(),
        listPatientSubscriptionsForAdmin(),
        listAllPaymentsForAdmin(),
        listAllDoctorLinksForAdmin(),
        listAllAdminMembersForAdmin().catch(() => [] as AdminMember[]),
        listAdminInvitesForAdmin().catch(() => [] as AdminInvite[]),
        listDoctorCommissionsForAdmin().catch(() => [] as DoctorCommission[]),
        listDoctorSettlementsForAdmin().catch(() => [] as DoctorSettlement[]),
      ]);
      setUsers(allUsers);
      setDoctors(docs);
      setDoctorRequests(dReqs);
      setClinics(clns);
      const mergedConfigs = (['EG', 'AE', 'SA'] as CountryCode[]).map((c) => {
        const found = cfgs.find((item) => item.country === c) || BUNDLED_SAFETY_CONFIG[c];
        return { ...found, trialDays: found.trialDays ?? DEFAULT_TRIAL_DAYS };
      });
      setConfigs(mergedConfigs);
      setTrialDrafts({
        EG: mergedConfigs.find((c) => c.country === 'EG')?.trialDays ?? DEFAULT_TRIAL_DAYS,
        AE: mergedConfigs.find((c) => c.country === 'AE')?.trialDays ?? DEFAULT_TRIAL_DAYS,
        SA: mergedConfigs.find((c) => c.country === 'SA')?.trialDays ?? DEFAULT_TRIAL_DAYS,
      });
      setAudits(aud);
      setPlans(plns);
      setSubscriptions(subs);
      setPayments(pays);
      setDoctorLinks(dLinks);
      setAdminMembers(aMembers);
      setAdminInvites(aInvites);
      setDoctorCommissions(dComms);
      setDoctorSettlements(dStls);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [isAdmin]);

  const userDirectory = useMemo(() => {
    const map = new Map<string, DirectoryEntry>();
    for (const m of adminMembers) {
      if (m.uid && m.displayName) {
        map.set(m.uid, { name: m.displayName, role: 'admin' });
      }
    }
    for (const d of doctors) {
      if (d.uid && d.displayName && !map.has(d.uid)) {
        map.set(d.uid, { name: d.displayName, role: 'doctor' });
      }
    }
    for (const lk of doctorLinks) {
      if (lk.memberUid && lk.memberName && !map.has(lk.memberUid)) {
        map.set(lk.memberUid, { name: lk.memberName, role: lk.type });
      }
      if (lk.subjectUid && lk.subjectName && !map.has(lk.subjectUid)) {
        map.set(lk.subjectUid, { name: lk.subjectName, role: 'patient' });
      }
    }
    for (const s of subscriptions) {
      if (s.subjectUid && s.patientName && !map.has(s.subjectUid)) {
        map.set(s.subjectUid, { name: s.patientName, role: 'patient' });
      }
    }
    for (const p of payments) {
      if (p.patientUid && p.patientName && !map.has(p.patientUid)) {
        map.set(p.patientUid, { name: p.patientName, role: 'patient' });
      }
    }
    for (const u of users) {
      if (u.uid && u.displayName && !map.has(u.uid)) {
        map.set(u.uid, { name: u.displayName, role: u.isDoctor ? 'doctor' : 'patient' });
      }
    }
    for (const [uid, entry] of Object.entries(resolvedAuditUsers)) {
      if (entry && !map.has(uid)) {
        map.set(uid, entry);
      }
    }
    return map;
  }, [adminMembers, doctors, doctorLinks, subscriptions, payments, users, resolvedAuditUsers]);

  // Fetch any remaining audit UIDs from users/{uid} (allowed for admins by firestore.rules).
  useEffect(() => {
    if (!isAdmin || loading || audits.length === 0) return;
    const missing = new Set<string>();
    for (const a of audits) {
      for (const uid of [a.actorUid, a.subjectUid]) {
        if (!uid) continue;
        if (uid.startsWith('demo_') || uid.startsWith('rel_demo_')) continue;
        if (userDirectory.has(uid)) continue;
        if (requestedAuditUidsRef.current.has(uid)) continue;
        missing.add(uid);
      }
    }
    if (missing.size === 0) return;
    missing.forEach((uid) => requestedAuditUidsRef.current.add(uid));

    let cancelled = false;
    Promise.allSettled(
      Array.from(missing).map(async (uid) => {
        const profile = await getUserProfile(uid);
        if (!profile) return { uid, entry: null as DirectoryEntry | null };
        const role: DirectoryRole = profile.isDoctor ? 'doctor' : 'patient';
        return { uid, entry: { name: profile.displayName, role } as DirectoryEntry };
      })
    ).then((results) => {
      if (cancelled) return;
      const updates: Record<string, DirectoryEntry | null> = {};
      for (const r of results) {
        if (r.status === 'fulfilled') {
          updates[r.value.uid] = r.value.entry;
        }
      }
      if (Object.keys(updates).length > 0) {
        setResolvedAuditUsers((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isAdmin, loading, audits, userDirectory]);

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return audits;
    return audits.filter((a) => {
      const actorEntry = userDirectory.get(a.actorUid);
      const subjectEntry = a.subjectUid ? userDirectory.get(a.subjectUid) : undefined;
      const haystack = [
        actorEntry?.name || '',
        subjectEntry?.name || '',
        formatAuditAction(a.action, 'ar'),
        formatAuditAction(a.action, 'en'),
        formatAuditReason(a.action, a.reason, locale),
        a.action,
        a.actorUid,
        a.subjectUid || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [audits, auditSearch, userDirectory, locale]);

  const doctorLinkCounts = useMemo(() => {
    const counts = new Map<string, { name: string; active: number; total: number }>();
    for (const d of doctors) {
      counts.set(d.uid, { name: d.displayName, active: 0, total: 0 });
    }
    for (const lk of doctorLinks) {
      const cur = counts.get(lk.memberUid) || { name: lk.memberName, active: 0, total: 0 };
      cur.total += 1;
      if (lk.status === 'active') cur.active += 1;
      counts.set(lk.memberUid, cur);
    }
    return counts;
  }, [doctors, doctorLinks]);

  const paidRevenueByCurrency = useMemo(() => {
    const sums: Record<string, number> = {};
    for (const p of payments) {
      if (p.status === 'paid') {
        sums[p.currency] = (sums[p.currency] || 0) + (Number(p.amount) || 0);
      }
    }
    return sums;
  }, [payments]);

  if (!isAdmin) {
    return (
      <Card className="max-w-lg mx-auto py-10 text-center space-y-2">
        <h2 className="text-xl font-bold">
          {locale === 'ar' ? 'صلاحية الإدارة مطلوبة' : 'Admin Access Required'}
        </h2>
        <p className="text-sm text-[var(--mute)]">
          {locale === 'ar'
            ? 'لوحة الإدارة والتشغيل متاحة فقط لحسابات فريق الإدارة المعتمدين، وبدون أي وصول لمحتوى المرضى الإكلينيكي.'
            : 'The Operations & Business Console is restricted to authorized admin accounts and displays aggregated non-clinical metrics only.'}
        </p>
      </Card>
    );
  }

  const totalMrr = clinics.reduce((sum, c) => sum + c.mrrUsd, 0);
  const totalUsers = clinics.reduce((sum, c) => sum + c.activeUsersCount, 0);
  const verifiedDoctorsCount = doctors.filter((d) => d.status === 'verified').length;

  const nowMs = Date.now();
  const activeSubscriptions = subscriptions.filter(
    (s) => s.status === 'active' && Date.parse(s.expiresAt) > nowMs
  );
  const pendingPayments = payments.filter((p) => p.status === 'pending');
  const pendingDoctorRequests = doctorRequests.filter((r) => r.status === 'pending');
  const pendingVerifyCount =
    pendingDoctorRequests.length + doctors.filter((d) => d.status === 'pending').length;
  const pendingAdmins = adminMembers.filter((m) => m.status === 'pending');
  const activeAdmins = adminMembers.filter((m) => m.status === 'active');
  const revokedAdmins = adminMembers.filter((m) => m.status === 'revoked');
  const openAdminInvites = adminInvites.filter((inv) => inv.status === 'open');

  const handleCreateAdminOrInvite = async () => {
    setAdminActionError('');
    const cleanName = newAdminName.trim();
    const cleanContact = newAdminContact.trim();
    if (!cleanName || !cleanContact) {
      setAdminActionError(
        locale === 'ar' ? 'أدخل الاسم وبيان التواصل المطلوب.' : 'Enter both name and contact identifier.'
      );
      return;
    }

    setSavingNewAdmin(true);
    try {
      if (adminCreateMode === 'email') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanContact)) {
          setAdminActionError(
            locale === 'ar' ? 'أدخل بريد إلكتروني صحيح (Google Email).' : 'Enter a valid Google email address.'
          );
          return;
        }
        await createAdminInviteApi({
          displayName: cleanName,
          contactType: 'email',
          email: cleanContact,
          roleLabel: newAdminRoleLabel.trim() || undefined,
        });
        setBusyMsg(
          locale === 'ar'
            ? `تم إنشاء اعتماد مسبق للبريد ${cleanContact} — يتفعّل تلقائيًا عند تسجيل الدخول الموحد.`
            : `Pre-approved admin invite created for ${cleanContact}.`
        );
      } else if (adminCreateMode === 'phone') {
        if (!/^\+[1-9]\d{7,14}$/.test(cleanContact)) {
          setAdminActionError(
            locale === 'ar'
              ? 'أدخل رقم الهاتف بصيغة دولية مثل +201012345678.'
              : 'Enter phone number in E.164 format, e.g. +201012345678.'
          );
          return;
        }
        await createAdminInviteApi({
          displayName: cleanName,
          contactType: 'phone',
          phone: cleanContact,
          roleLabel: newAdminRoleLabel.trim() || undefined,
        });
        setBusyMsg(
          locale === 'ar'
            ? `تم إنشاء اعتماد مسبق للرقم ${cleanContact} — يتفعّل تلقائيًا عند الدخول برقم الهاتف.`
            : `Pre-approved admin invite created for ${cleanContact}.`
        );
      } else {
        if (cleanContact.length < 6) {
          setAdminActionError(
            locale === 'ar' ? 'أدخل Firebase UID صحيح.' : 'Enter a valid Firebase UID.'
          );
          return;
        }
        await createAdminMemberDirectly({
          uid: cleanContact,
          displayName: cleanName,
          roleLabel: newAdminRoleLabel.trim() || undefined,
          adminUid,
        });
        setBusyMsg(
          locale === 'ar' ? `تم تفعيل صلاحية المسؤول للحساب ${cleanName}.` : `Activated admin access for ${cleanName}.`
        );
      }

      setNewAdminName('');
      setNewAdminContact('');
      setNewAdminRoleLabel('');
      await loadAll();
    } catch (e) {
      setAdminActionError(formatAuthApiError(e, locale));
    } finally {
      setSavingNewAdmin(false);
    }
  };

  const resetPlanForm = () => {
    setEditingPlanId(undefined);
    setPlanNameAr('');
    setPlanNameEn('');
    setPlanDescAr('');
    setPlanDescEn('');
    setPlanMonths(1);
    setPlanAmount(250);
    setPlanCurrency('EGP');
    setPlanCountry('EG');
    setPlanActive(true);
  };

  const loadPlanForEdit = (p: SubscriptionPlan) => {
    setEditingPlanId(p.id);
    setPlanNameAr(p.nameAr);
    setPlanNameEn(p.nameEn);
    setPlanDescAr(p.descriptionAr || '');
    setPlanDescEn(p.descriptionEn || '');
    setPlanMonths(p.durationMonths);
    setPlanAmount(p.amount);
    setPlanCurrency(p.currency);
    setPlanCountry(p.country);
    setPlanActive(p.isActive);
  };

  const revenueText =
    Object.keys(paidRevenueByCurrency).length === 0
      ? '0'
      : Object.entries(paidRevenueByCurrency)
          .map(([cur, amt]) => `${amt.toLocaleString()} ${cur}`)
          .join(' · ');

  const heldCommissionsCount = doctorCommissions.filter((c) => c.status === 'held').length;
  const financeActive = tab === 'payments' || tab === 'commissions';
  const teamActive = tab === 'accounts' || tab === 'verify' || tab === 'admins';
  const systemActive = tab === 'config' || tab === 'audit';

  const adminNavItems: BottomShortcutNavItem[] = [
    {
      id: 'business',
      label: locale === 'ar' ? 'الأعمال' : 'Overview',
      icon: Building2,
      active: tab === 'business',
      onClick: () => setTab('business'),
      activeColor: 'var(--primary)',
      activeSoft: 'var(--primary-soft)',
    },
    {
      id: 'finance',
      label: locale === 'ar' ? 'المالية' : 'Finance',
      icon: CreditCard,
      active: financeActive,
      onClick: () => {
        if (!financeActive) setTab(pendingPayments.length > 0 ? 'payments' : heldCommissionsCount > 0 ? 'commissions' : 'payments');
      },
      activeColor: 'var(--warm)',
      activeSoft: 'var(--warm-soft)',
      badgeCount: pendingPayments.length + heldCommissionsCount,
    },
    {
      id: 'team',
      label: locale === 'ar' ? 'الفريق' : 'Team',
      icon: UserCheck,
      active: teamActive,
      onClick: () => {
        if (!teamActive) setTab(pendingVerifyCount > 0 ? 'verify' : pendingAdmins.length > 0 ? 'admins' : 'accounts');
      },
      activeColor: 'var(--sky)',
      activeSoft: 'var(--sky-soft)',
      badgeCount: pendingVerifyCount + pendingAdmins.length,
    },
    {
      id: 'system',
      label: locale === 'ar' ? 'النظام' : 'System',
      icon: ShieldCheck,
      active: systemActive,
      onClick: () => {
        if (!systemActive) setTab('config');
      },
      activeColor: 'var(--sage)',
      activeSoft: 'var(--sage-soft)',
    },
    {
      id: 'profile',
      label: locale === 'ar' ? 'الإعدادات' : 'Settings',
      icon: Settings,
      active: tab === 'profile',
      onClick: () => setTab('profile'),
      activeColor: 'var(--lavender)',
      activeSoft: 'var(--lavender-soft)',
    },
  ];

  const sectionSubTabs: { id: AdminTab; label: string; badge?: number }[] = financeActive
    ? [
        { id: 'payments', label: locale === 'ar' ? 'المدفوعات' : 'Payments', badge: pendingPayments.length },
        { id: 'commissions', label: locale === 'ar' ? 'العمولات' : 'Commissions', badge: heldCommissionsCount },
      ]
    : teamActive
      ? [
          { id: 'accounts', label: locale === 'ar' ? 'الحسابات' : 'Accounts' },
          { id: 'verify', label: locale === 'ar' ? 'الاعتماد' : 'Verify', badge: pendingVerifyCount },
          { id: 'admins', label: locale === 'ar' ? 'المسؤولون' : 'Admins', badge: pendingAdmins.length },
        ]
      : systemActive
        ? [
            { id: 'config', label: locale === 'ar' ? 'الإعدادات' : 'Config' },
            { id: 'audit', label: locale === 'ar' ? 'السجل' : 'Audit' },
          ]
        : [];

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            {tab === 'profile'
              ? locale === 'ar'
                ? 'الحساب والإعدادات'
                : 'Profile & Settings'
              : financeActive
                ? locale === 'ar'
                  ? 'المالية والاشتراكات'
                  : 'Finance & Commissions'
                : teamActive
                  ? locale === 'ar'
                    ? 'الحسابات والفريق'
                    : 'Accounts & Team'
                  : systemActive
                    ? locale === 'ar'
                      ? 'إعدادات النظام والسجل'
                      : 'System & Audit'
                    : t(locale, 'A1_title')}
          </h1>
          <p className="text-xs text-[var(--mute)]">
            {locale === 'ar'
              ? 'أرقام مجمّعة بدون محتوى إكلينيكي للمرضى (امتثال الخصوصية)'
              : 'Aggregated non-clinical metrics only — zero clinical content visibility'}
          </p>
        </div>

        {sectionSubTabs.length > 0 && (
          <div className="flex flex-wrap max-w-full p-1 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] gap-1">
            {sectionSubTabs.map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => setTab(tb.id)}
                className={`px-3 py-2 rounded-[8px] text-xs sm:text-sm font-medium cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  tab === tb.id ? 'bg-[var(--primary)] text-[var(--on-primary)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <span>{tb.label}</span>
                {tb.badge ? (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-code tabular-nums ${
                      tab === tb.id ? 'bg-white/25 text-white' : 'bg-[var(--warm-soft)] text-[var(--warm)]'
                    }`}
                  >
                    {tb.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </div>

      {busyMsg && (
        <div className="px-4 py-2.5 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)] text-sm font-medium">
          {busyMsg}
        </div>
      )}

      {loading ? (
        <Card className="py-10 text-center text-[var(--mute)]">{t(locale, 'loading')}</Card>
      ) : (
        <>
          {/* A1 Business & Clinics */}
          {tab === 'business' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Card>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar' ? 'العيادات المسجلة' : 'Partner Clinics'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums mt-1">{clinics.length}</div>
                </Card>
                <Card>
                  <button
                    type="button"
                    onClick={() => setTab('accounts')}
                    className="w-full text-start cursor-pointer group"
                  >
                    <div className="text-xs text-[var(--mute)] group-hover:text-[var(--primary)] transition-colors">
                      {locale === 'ar' ? 'أطباء معتمدون ← إدارة الحسابات' : 'Verified Doctors → Manage Accounts'}
                    </div>
                    <div className="text-2xl font-bold tabular-nums mt-1">{verifiedDoctorsCount}</div>
                  </button>
                </Card>
                <Card>
                  <button
                    type="button"
                    onClick={() => setTab('accounts')}
                    className="w-full text-start cursor-pointer group"
                  >
                    <div className="text-xs text-[var(--mute)] group-hover:text-[var(--primary)] transition-colors">
                      {locale === 'ar' ? 'اشتراكات مرضى نشطة' : 'Active Patient Plans'}
                    </div>
                    <div className="text-2xl font-bold tabular-nums mt-1">{activeSubscriptions.length}</div>
                  </button>
                </Card>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  className="min-h-[40px] px-3.5 text-xs sm:text-sm"
                  onClick={() => setTab('accounts')}
                >
                  <Users className="w-4 h-4" strokeWidth={1.75} />
                  <span>{locale === 'ar' ? 'إدارة حسابات العملاء والأطباء' : 'Manage Client & Doctor Accounts'}</span>
                </Button>
                <Button
                  variant="secondary"
                  className="min-h-[40px] px-3.5 text-xs sm:text-sm"
                  onClick={() => setTab('admins')}
                >
                  <UserPlus className="w-4 h-4" strokeWidth={1.75} />
                  <span>{locale === 'ar' ? 'إضافة وإدارة المسؤولين' : 'Add & Manage Admins'}</span>
                </Button>
                <Button
                  variant="secondary"
                  className="min-h-[40px] px-3.5 text-xs sm:text-sm"
                  onClick={() => setTab('verify')}
                >
                  <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />
                  <span>
                    {locale === 'ar' ? 'اعتماد الأطباء' : 'Verify Doctors'}
                    {pendingVerifyCount > 0 ? ` (${pendingVerifyCount})` : ''}
                  </span>
                </Button>
              </div>

              <Card className="space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                    <span>{locale === 'ar' ? 'إضافة عيادة شريكة' : 'Add Partner Clinic'}</span>
                  </h3>
                  <div className="flex gap-2 flex-wrap">
                    <input
                      type="text"
                      value={newClinicName}
                      onChange={(e) => setNewClinicName(e.target.value)}
                      placeholder={locale === 'ar' ? 'اسم العيادة' : 'Clinic name'}
                      className="min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    />
                    <select
                      value={newClinicCountry}
                      onChange={(e) => setNewClinicCountry(e.target.value as CountryCode)}
                      className="min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    >
                      <option value="EG">EG</option>
                      <option value="AE">AE</option>
                      <option value="SA">SA</option>
                    </select>
                    <Button
                      variant="primary"
                      disabled={!newClinicName.trim()}
                      onClick={async () => {
                        await createClinic({
                          name: newClinicName.trim(),
                          country: newClinicCountry,
                          plan: 'clinic',
                          status: 'active',
                          doctorsCount: 1,
                          activeUsersCount: 12,
                          mrrUsd: newClinicCountry === 'EG' ? 36 : 180,
                        });
                        setNewClinicName('');
                        await loadAll();
                      }}
                    >
                      {locale === 'ar' ? 'إضافة' : 'Add'}
                    </Button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-start border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-xs text-[var(--mute)]">
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'العيادة' : 'Clinic'}</th>
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'البلد' : 'Country'}</th>
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'الباقة' : 'Plan'}</th>
                        <th className="py-2.5 px-3 text-start">{locale === 'ar' ? 'المرضى' : 'Active Users'}</th>
                        <th className="py-2.5 px-3 text-start">MRR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {clinics.map((c) => (
                        <tr key={c.id}>
                          <td className="py-3 px-3 font-medium">{c.name}</td>
                          <td className="py-3 px-3 font-code">{c.country}</td>
                          <td className="py-3 px-3">{c.plan}</td>
                          <td className="py-3 px-3 tabular-nums">{c.activeUsersCount}</td>
                          <td className="py-3 px-3 tabular-nums font-code">${c.mrrUsd}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)] flex items-center justify-between">
                  <span>{locale === 'ar' ? 'إجمالي مستخدمي العيادات' : 'Total clinic tracked users'}: {totalUsers}</span>
                  <span className="font-code">Clinic MRR: ${totalMrr}</span>
                </div>
              </Card>
            </div>
          )}

          {/* A3 Payments & Subscription Plans Management */}
          {tab === 'payments' && (
            <div className="space-y-6">
              {/* Billing Policy Summary Banner */}
              <Card className="border-[var(--primary)]/30 bg-[var(--primary-soft)]/35">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-bold text-sm flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.85} />
                      <span>
                        {locale === 'ar'
                          ? 'دورة الاشتراك: تسجيل الدخول ← فترة تجريبية مجانية ← اشتراك إلزامي للمريض'
                          : 'Payment Cycle: Login -> Admin Trial Period -> Mandated Patient Subscription'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--ink-2)]">
                      {locale === 'ar'
                        ? 'يحدد الأدمن مدة التجربة المجانية بالأيام لكل دولة قبل إلزام المريض بالاشتراك الشهري أو متعدد الشهور.'
                        : 'Admin controls both the free trial length (in days) from account creation and monthly/multi-month patient plans.'}
                    </p>
                  </div>
                </div>
              </Card>

              {/* Trial Duration Settings by Country */}
              <Card className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.85} />
                    <span>
                      {locale === 'ar'
                        ? 'مدة الفترة التجريبية المجانية قبل إلزام الاشتراك (٠ - ٩٠ يوم)'
                        : 'Free Trial Duration Before Subscription Mandate (0–90 Days)'}
                    </span>
                  </h3>
                  <span className="text-xs text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'تبدأ تلقائيًا من تاريخ تسجيل المريض لأول مرة'
                      : 'Starts automatically from patient first sign-in timestamp'}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {configs.map((cfg) => (
                    <div
                      key={cfg.country}
                      className="p-3.5 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-bold text-sm font-code">{cfg.country}</div>
                        <div className="text-[11px] text-[var(--mute)]">
                          {locale === 'ar' ? 'أيام التجربة المجانية' : 'Trial days'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={90}
                          value={trialDrafts[cfg.country] ?? DEFAULT_TRIAL_DAYS}
                          onChange={(e) =>
                            setTrialDrafts((prev) => ({
                              ...prev,
                              [cfg.country]: Math.min(90, Math.max(0, Number(e.target.value) || 0)),
                            }))
                          }
                          className="w-20 min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-sm font-code tabular-nums"
                        />
                        <Button
                          variant="secondary"
                          className="min-h-[38px] px-3 text-xs"
                          disabled={savingTrialCountry === cfg.country}
                          onClick={async () => {
                            setSavingTrialCountry(cfg.country);
                            try {
                              await upsertPlatformConfig(
                                { ...cfg, trialDays: trialDrafts[cfg.country] ?? DEFAULT_TRIAL_DAYS },
                                adminUid
                              );
                              setBusyMsg(
                                locale === 'ar'
                                  ? `تم تحديث مدة التجربة (${cfg.country}: ${trialDrafts[cfg.country]} يوم)`
                                  : `Updated ${cfg.country} trial to ${trialDrafts[cfg.country]} days`
                              );
                              await loadAll();
                            } finally {
                              setSavingTrialCountry(null);
                            }
                          }}
                        >
                          {t(locale, 'save')}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              {/* Billing KPI Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Card>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar' ? 'إيرادات المرضى المحصّلة' : 'Collected Revenue'}
                  </div>
                  <div className="text-lg font-bold tabular-nums mt-1 font-code">{revenueText}</div>
                </Card>
                <Card>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar' ? 'اشتراكات مرضى نشطة' : 'Active Patient Plans'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums mt-1">{activeSubscriptions.length}</div>
                </Card>
                <Card>
                  <div className="text-xs text-[var(--mute)]">
                    {locale === 'ar' ? 'طلبات دفع بانتظار الاعتماد' : 'Pending Approvals'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums mt-1 text-[var(--warm)]">
                    {pendingPayments.length}
                  </div>
                </Card>
              </div>

              {/* Section 1: Plan & Pricing Builder */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card className="lg:col-span-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold flex items-center gap-2">
                      <Plus className="w-4 h-4 text-[var(--primary)]" strokeWidth={2} />
                      <span>
                        {editingPlanId
                          ? locale === 'ar'
                            ? 'تعديل الباقة'
                            : 'Edit Plan'
                          : locale === 'ar'
                          ? 'إنشاء باقة اشتراك للمريض'
                          : 'Create Patient Plan'}
                      </span>
                    </h3>
                    {editingPlanId && (
                      <button
                        type="button"
                        onClick={resetPlanForm}
                        className="text-xs text-[var(--mute)] underline cursor-pointer"
                      >
                        {t(locale, 'cancel')}
                      </button>
                    )}
                  </div>

                  {/* Quick duration presets */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[var(--ink-2)]">
                      {locale === 'ar' ? 'المدة بالشهور (شهري أو عدة شهور)' : 'Duration in Months (Monthly or Multi-Month)'}
                    </label>
                    <div className="flex items-center gap-2 flex-wrap">
                      {[1, 3, 6, 12].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPlanMonths(m)}
                          className={`px-3 py-1.5 rounded-[10px] border text-xs font-semibold cursor-pointer tabular-nums ${
                            planMonths === m
                              ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                              : 'border-[var(--line)] bg-[var(--bg)] text-[var(--ink-2)]'
                          }`}
                        >
                          {m === 1
                            ? locale === 'ar'
                              ? 'شهري (١)'
                              : '1 mo'
                            : locale === 'ar'
                            ? `${m} شهور`
                            : `${m} mos`}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={planMonths}
                        onChange={(e) => setPlanMonths(Math.min(60, Math.max(1, Number(e.target.value) || 1)))}
                        className="w-20 min-h-[36px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm font-code tabular-nums"
                        aria-label="Custom duration in months"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[var(--mute)] mb-1">
                        {locale === 'ar' ? 'الاسم بالعربي' : 'Arabic Name'}
                      </label>
                      <input
                        type="text"
                        value={planNameAr}
                        onChange={(e) => setPlanNameAr(e.target.value)}
                        placeholder={planMonths === 1 ? 'الباقة الشهرية' : `باقة ${planMonths} شهور`}
                        className="w-full min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--mute)] mb-1">
                        {locale === 'ar' ? 'الاسم بالإنجليزية' : 'English Name'}
                      </label>
                      <input
                        type="text"
                        value={planNameEn}
                        onChange={(e) => setPlanNameEn(e.target.value)}
                        placeholder={planMonths === 1 ? 'Monthly Plan' : `${planMonths}-Month Plan`}
                        className="w-full min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs text-[var(--mute)] mb-1">
                        {locale === 'ar' ? 'مبلغ الاشتراك' : 'Amount'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        step="1"
                        value={planAmount}
                        onChange={(e) => setPlanAmount(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full min-h-[42px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm font-code tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--mute)] mb-1">
                        {locale === 'ar' ? 'العملة' : 'Currency'}
                      </label>
                      <select
                        value={planCurrency}
                        onChange={(e) => setPlanCurrency(e.target.value as CurrencyCode)}
                        className="w-full min-h-[42px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                      >
                        <option value="EGP">EGP</option>
                        <option value="AED">AED</option>
                        <option value="SAR">SAR</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--mute)] mb-1">
                        {locale === 'ar' ? 'الدولة' : 'Country'}
                      </label>
                      <select
                        value={planCountry}
                        onChange={(e) => setPlanCountry(e.target.value as PlanCountryScope)}
                        className="w-full min-h-[42px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                      >
                        <option value="EG">EG</option>
                        <option value="AE">AE</option>
                        <option value="SA">SA</option>
                        <option value="ALL">ALL</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={planDescAr}
                      onChange={(e) => setPlanDescAr(e.target.value)}
                      placeholder={locale === 'ar' ? 'وصف مختصر بالعربي (اختياري)' : 'Arabic note (optional)'}
                      className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs"
                    />
                    <input
                      type="text"
                      value={planDescEn}
                      onChange={(e) => setPlanDescEn(e.target.value)}
                      placeholder={locale === 'ar' ? 'وصف مختصر بالإنجليزية (اختياري)' : 'English note (optional)'}
                      className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-[var(--mute)] pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--ink-2)]">
                      <input
                        type="checkbox"
                        checked={planActive}
                        onChange={(e) => setPlanActive(e.target.checked)}
                      />
                      <span>{locale === 'ar' ? 'الباقة متاحة للمرضى' : 'Visible & active for patients'}</span>
                    </label>
                    <span className="font-code tabular-nums">
                      ≈ {(planAmount / Math.max(1, planMonths)).toFixed(1)} {planCurrency}/mo
                    </span>
                  </div>

                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={savingPlan}
                    onClick={async () => {
                      setSavingPlan(true);
                      try {
                        await upsertSubscriptionPlan(
                          {
                            id: editingPlanId,
                            nameAr:
                              planNameAr.trim() ||
                              (planMonths === 1 ? 'الباقة الشهرية' : `باقة ${planMonths} شهور`),
                            nameEn:
                              planNameEn.trim() ||
                              (planMonths === 1 ? 'Monthly Plan' : `${planMonths}-Month Plan`),
                            descriptionAr: planDescAr,
                            descriptionEn: planDescEn,
                            durationMonths: planMonths,
                            amount: planAmount,
                            currency: planCurrency,
                            country: planCountry,
                            isActive: planActive,
                          },
                          adminUid
                        );
                        resetPlanForm();
                        setBusyMsg(locale === 'ar' ? 'تم حفظ باقة الاشتراك' : 'Subscription plan saved');
                        await loadAll();
                      } finally {
                        setSavingPlan(false);
                      }
                    }}
                  >
                    {savingPlan
                      ? t(locale, 'loading')
                      : editingPlanId
                      ? locale === 'ar'
                        ? 'حفظ التعديلات'
                        : 'Update Plan'
                      : locale === 'ar'
                      ? 'إضافة الباقة'
                      : 'Publish Plan'}
                  </Button>
                </Card>

                {/* Active & Archived Plans List */}
                <Card className="lg:col-span-7 space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h3 className="font-semibold">
                      {locale === 'ar' ? 'باقات اشتراك المرضى المُعلنة' : 'Configured Patient Plans'}
                    </h3>
                    {plans.length === 0 && (
                      <Button
                        variant="secondary"
                        className="min-h-[38px] text-xs"
                        onClick={async () => {
                          await seedStarterSubscriptionPlans(adminUid);
                          setBusyMsg(locale === 'ar' ? 'تمت إضافة الباقات الافتراضية' : 'Starter plans seeded');
                          await loadAll();
                        }}
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[var(--primary)]" />
                        <span>{locale === 'ar' ? 'إضافة باقات مقترحة' : 'Seed Starter Plans'}</span>
                      </Button>
                    )}
                  </div>

                  {plans.length === 0 ? (
                    <p className="text-sm text-[var(--mute)] py-6 text-center">
                      {locale === 'ar'
                        ? 'لا توجد باقات بعد. أضف باقة شهرية أو لعدد شهور محدد من النموذج.'
                        : 'No plans configured yet. Add a monthly or multi-month plan using the builder.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--line)]">
                      {plans.map((p) => {
                        const perMonth = (p.amount / Math.max(1, p.durationMonths)).toFixed(1);
                        return (
                          <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-0.5">
                              <div className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                                <span>{locale === 'ar' ? p.nameAr : p.nameEn}</span>
                                <span className="text-xs font-normal text-[var(--mute)]">
                                  ({p.durationMonths}{' '}
                                  {locale === 'ar' ? (p.durationMonths === 1 ? 'شهر' : 'شهور') : 'mo'}) ·{' '}
                                  {p.country}
                                </span>
                              </div>
                              <div className="text-xs text-[var(--ink-2)] font-code tabular-nums">
                                {p.amount.toLocaleString()} {p.currency}{' '}
                                <span className="text-[var(--mute)]">
                                  (≈ {perMonth} {p.currency}/mo)
                                </span>
                                {p.isActive ? '' : locale === 'ar' ? ' · متوقفة' : ' · Paused'}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => loadPlanForEdit(p)}
                                className="px-2.5 py-1.5 rounded-[8px] border border-[var(--line)] text-xs cursor-pointer hover:bg-[var(--bg)]"
                              >
                                {locale === 'ar' ? 'تعديل' : 'Edit'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await toggleSubscriptionPlan(p.id, !p.isActive, adminUid);
                                  await loadAll();
                                }}
                                title={p.isActive ? 'Pause' : 'Activate'}
                                className="p-2 rounded-[8px] border border-[var(--line)] cursor-pointer hover:bg-[var(--bg)]"
                              >
                                {p.isActive ? (
                                  <Pause className="w-3.5 h-3.5 text-[var(--warm)]" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 text-[var(--safe)]" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteSubscriptionPlan(p.id, adminUid);
                                  await loadAll();
                                }}
                                title="Delete"
                                className="p-2 rounded-[8px] border border-[var(--line)] cursor-pointer hover:bg-[var(--danger)]/10 text-[var(--danger)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </div>

              {/* Section 2: Pending Patient Payment Approvals + Manual Grant */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card className="lg:col-span-7 space-y-3">
                  <h3 className="font-semibold">
                    {locale === 'ar'
                      ? `طلبات دفع المرضى المعلقة (${pendingPayments.length})`
                      : `Pending Patient Payment Requests (${pendingPayments.length})`}
                  </h3>
                  {pendingPayments.length === 0 ? (
                    <p className="text-sm text-[var(--mute)] py-4">
                      {locale === 'ar' ? 'لا توجد طلبات دفع بانتظار المراجعة.' : 'No pending patient payment requests.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--line)]">
                      {pendingPayments.map((pay) => {
                        const liveDocCount = doctorLinks.filter(
                          (l) => l.type === 'doctor' && l.status === 'active' && l.subjectUid === pay.patientUid
                        ).length;
                        return (
                        <div key={pay.id} className="py-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-sm">{pay.patientName}</div>
                              <div className="text-xs text-[var(--mute)]">
                                {pay.planName} · {pay.durationMonths}mo ·{' '}
                                <span className="font-code font-semibold text-[var(--ink)]">
                                  {pay.amount} {pay.currency}
                                </span>{' '}
                                · {pay.method}
                                {pay.referenceCode ? ` · ref: ${pay.referenceCode}` : ''}
                              </div>
                              {pay.paymentKind === 'upgrade_doctor_slot' ? (
                                <div className="text-[11px] text-[var(--sky)] font-semibold mt-0.5">
                                  {locale === 'ar'
                                    ? `ترقية مقاعد الأطباء: من ${pay.previousDoctorCount ?? 1} إلى ${pay.doctorCount ?? 2} (فرق السعر فقط · الباقة الأساسية ${pay.baseAmount ?? pay.amount} ${pay.currency})`
                                    : `Doctor Slot Upgrade: ${pay.previousDoctorCount ?? 1} → ${pay.doctorCount ?? 2} (difference only · base plan ${pay.baseAmount ?? pay.amount} ${pay.currency})`}
                                </div>
                              ) : (pay.doctorCount && pay.doctorCount > 1) || liveDocCount > 1 ? (
                                <div className="text-[11px] text-[var(--primary)] font-medium mt-0.5">
                                  {locale === 'ar'
                                    ? `فريق رعاية: ${pay.doctorCount || liveDocCount} أطباء (المرتبطون حالياً: ${liveDocCount})${pay.surchargeAmount ? ` · زيادة إضافية +${pay.surchargeAmount} ${pay.currency}` : ''}`
                                    : `Care team: ${pay.doctorCount || liveDocCount} doctors (currently active: ${liveDocCount})${pay.surchargeAmount ? ` · surcharge +${pay.surchargeAmount} ${pay.currency}` : ''}`}
                                </div>
                              ) : null}
                            </div>
                            <span className="font-code text-xs text-[var(--mute)]">{pay.patientUid.slice(0, 10)}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={reviewNotes[pay.id] || ''}
                              onChange={(e) => setReviewNotes((prev) => ({ ...prev, [pay.id]: e.target.value }))}
                              placeholder={locale === 'ar' ? 'ملاحظة الأدمن (اختياري)…' : 'Admin note (optional)…'}
                              className="flex-1 min-w-[160px] min-h-[38px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs"
                            />
                            <Button
                              variant="primary"
                              className="min-h-[38px] px-3 text-xs"
                              onClick={async () => {
                                await reviewPaymentAndActivateSubscription({
                                  payment: pay,
                                  decision: 'paid',
                                  adminUid,
                                  note: reviewNotes[pay.id],
                                });
                                setBusyMsg(
                                  locale === 'ar' ? 'تم تأكيد الدفع وتفعيل الاشتراك' : 'Payment approved & subscription active'
                                );
                                await loadAll();
                              }}
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{locale === 'ar' ? 'تأكيد وتفعيل' : 'Approve & Activate'}</span>
                            </Button>
                            <Button
                              variant="danger"
                              className="min-h-[38px] px-3 text-xs"
                              onClick={async () => {
                                await reviewPaymentAndActivateSubscription({
                                  payment: pay,
                                  decision: 'rejected',
                                  adminUid,
                                  note: reviewNotes[pay.id] || 'Rejected by admin',
                                });
                                setBusyMsg(locale === 'ar' ? 'تم رفض الطلب' : 'Payment request rejected');
                                await loadAll();
                              }}
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>{locale === 'ar' ? 'رفض' : 'Reject'}</span>
                            </Button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {/* Manual / Custom Subscription Grant */}
                <Card className="lg:col-span-5 space-y-3">
                  <h3 className="font-semibold">
                    {locale === 'ar' ? 'تفعيل / تحصيل يدوي لاشتراك مريض' : 'Record Patient Payment & Grant Plan'}
                  </h3>
                  <div className="space-y-2.5 text-sm">
                    <input
                      type="text"
                      value={assignPatientUid}
                      onChange={(e) => setAssignPatientUid(e.target.value)}
                      placeholder={locale === 'ar' ? 'معرّف المريض (Patient UID)' : 'Patient UID'}
                      className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-xs"
                    />
                    <input
                      type="text"
                      value={assignPatientName}
                      onChange={(e) => setAssignPatientName(e.target.value)}
                      placeholder={locale === 'ar' ? 'الاسم الأول للمريض' : 'Patient display name'}
                      className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    />
                    <select
                      value={assignSelectedPlanId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAssignSelectedPlanId(val);
                        const found = plans.find((p) => p.id === val);
                        if (found) {
                          setAssignMonths(found.durationMonths);
                          setAssignAmount(found.amount);
                          setAssignCurrency(found.currency);
                        }
                      }}
                      className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    >
                      <option value="custom">
                        {locale === 'ar' ? 'مبلغ وشهور مخصصة من الأدمن' : 'Custom Admin Months & Amount'}
                      </option>
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {locale === 'ar' ? p.nameAr : p.nameEn} ({p.durationMonths}mo · {p.amount} {p.currency})
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-[var(--mute)] mb-1">
                          {locale === 'ar' ? 'شهور' : 'Months'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={assignMonths}
                          onChange={(e) => setAssignMonths(Math.min(60, Math.max(1, Number(e.target.value) || 1)))}
                          className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--mute)] mb-1">
                          {locale === 'ar' ? 'المبلغ' : 'Amount'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={1000000}
                          value={assignAmount}
                          onChange={(e) => setAssignAmount(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--mute)] mb-1">
                          {locale === 'ar' ? 'العملة' : 'Currency'}
                        </label>
                        <select
                          value={assignCurrency}
                          onChange={(e) => setAssignCurrency(e.target.value as CurrencyCode)}
                          className="w-full min-h-[38px] px-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                        >
                          <option value="EGP">EGP</option>
                          <option value="AED">AED</option>
                          <option value="SAR">SAR</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={assignMethod}
                        onChange={(e) => setAssignMethod(e.target.value as PaymentMethod)}
                        className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs"
                      >
                        <option value="admin_manual">{locale === 'ar' ? 'تحصيل إداري' : 'Admin Manual'}</option>
                        <option value="instapay">InstaPay</option>
                        <option value="bank_transfer">{locale === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}</option>
                        <option value="cash">{locale === 'ar' ? 'نقدي بالعيادة' : 'Cash'}</option>
                        <option value="card">{locale === 'ar' ? 'بطاقة' : 'Card'}</option>
                      </select>
                      <input
                        type="text"
                        value={assignNote}
                        onChange={(e) => setAssignNote(e.target.value)}
                        placeholder={locale === 'ar' ? 'ملاحظة / مرجع' : 'Note / Receipt'}
                        className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs"
                      />
                    </div>
                    <Button
                      variant="primary"
                      className="w-full"
                      disabled={savingAssign || !assignPatientUid.trim()}
                      onClick={async () => {
                        setSavingAssign(true);
                        try {
                          const matchedPlan = plans.find((p) => p.id === assignSelectedPlanId);
                          await adminAssignPatientSubscription({
                            patientUid: assignPatientUid.trim(),
                            patientName: assignPatientName.trim() || assignPatientUid.trim().slice(0, 12),
                            planId: matchedPlan ? matchedPlan.id : `custom_${assignMonths}mo`,
                            planName: matchedPlan
                              ? `${matchedPlan.nameAr} / ${matchedPlan.nameEn}`
                              : `${assignMonths} Month Custom Plan`,
                            durationMonths: assignMonths,
                            amount: assignAmount,
                            currency: assignCurrency,
                            method: assignMethod,
                            status: 'active',
                            note: assignNote,
                            adminUid,
                          });
                          setAssignPatientUid('');
                          setAssignPatientName('');
                          setAssignNote('');
                          setBusyMsg(locale === 'ar' ? 'تم تسجيل الدفع وتفعيل اشتراك المريض' : 'Patient subscription activated');
                          await loadAll();
                        } finally {
                          setSavingAssign(false);
                        }
                      }}
                    >
                      {savingAssign
                        ? t(locale, 'loading')
                        : locale === 'ar'
                        ? 'تسجيل الدفع وتفعيل الاشتراك'
                        : 'Record Payment & Activate'}
                    </Button>
                  </div>
                </Card>
              </div>

              {/* Section 4: Active Subscriptions & Payment History Ledger */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="space-y-3">
                  <h3 className="font-semibold">
                    {locale === 'ar' ? 'اشتراكات المرضى' : 'Patient Subscriptions'}
                  </h3>
                  {subscriptions.length === 0 ? (
                    <p className="text-sm text-[var(--mute)]">
                      {locale === 'ar' ? 'لا توجد اشتراكات مسجلة بعد.' : 'No patient subscriptions yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--line)] text-sm">
                      {subscriptions.map((sub) => (
                        <div key={sub.subjectUid} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="font-semibold">{sub.patientName}</div>
                            <div className="text-xs text-[var(--mute)] font-code tabular-nums">
                              {sub.planName} · {sub.amountPaid} {sub.currency} · {sub.doctorSlots ?? 1}{' '}
                              {locale === 'ar' ? 'طبيب' : 'doc'} · exp{' '}
                              {new Date(sub.expiresAt).toLocaleDateString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-semibold ${
                                sub.status === 'active' ? 'text-[var(--safe)]' : 'text-[var(--mute)]'
                              }`}
                            >
                              {sub.status}
                            </span>
                            {sub.status === 'active' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminAssignPatientSubscription({
                                    patientUid: sub.subjectUid,
                                    patientName: sub.patientName,
                                    planId: sub.planId,
                                    planName: sub.planName,
                                    durationMonths: sub.durationMonths,
                                    amount: sub.amountPaid,
                                    currency: sub.currency,
                                    method: 'admin_manual',
                                    status: 'cancelled',
                                    adminUid,
                                  });
                                  await loadAll();
                                }}
                                className="px-2.5 py-1 rounded-[8px] border border-[var(--line)] text-xs text-[var(--danger)] cursor-pointer"
                              >
                                {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card className="space-y-3">
                  <h3 className="font-semibold">
                    {locale === 'ar' ? 'سجل المدفوعات' : 'Payment Ledger'}
                  </h3>
                  {payments.length === 0 ? (
                    <p className="text-sm text-[var(--mute)]">
                      {locale === 'ar' ? 'لا توجد معاملات دفع مسجلة.' : 'No payment records yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--line)] text-sm">
                      {payments.slice(0, 25).map((pay) => (
                        <div key={pay.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-medium">
                              {pay.patientName} ·{' '}
                              <span className="font-code font-semibold">
                                {pay.amount} {pay.currency}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--mute)]">
                              {pay.durationMonths}mo · {pay.method}
                              {pay.referenceCode ? ` · ${pay.referenceCode}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-code font-semibold ${
                                pay.status === 'paid'
                                  ? 'text-[var(--safe)]'
                                  : pay.status === 'pending'
                                  ? 'text-[var(--warm)]'
                                  : 'text-[var(--danger)]'
                              }`}
                            >
                              {pay.status}
                            </span>
                            {pay.status === 'paid' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await reviewPaymentAndActivateSubscription({
                                    payment: pay,
                                    decision: 'refunded',
                                    adminUid,
                                    note: 'Refunded by admin',
                                  });
                                  await loadAll();
                                }}
                                title={locale === 'ar' ? 'استرداد' : 'Refund'}
                                className="p-1.5 rounded-[8px] border border-[var(--line)] text-xs cursor-pointer hover:bg-[var(--bg)]"
                              >
                                <RotateCcw className="w-3.5 h-3.5 text-[var(--mute)]" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}

          {/* A2 Doctor Signup Requests & Registered Doctor Verification */}
          {/* Active Accounts Management (Clients & Doctors) */}
          {tab === 'accounts' && (
            <AdminAccountsPanel
              adminUid={adminUid}
              locale={locale}
              users={users}
              doctors={doctors}
              adminMembers={adminMembers}
              doctorLinks={doctorLinks}
              subscriptions={subscriptions}
              onReload={loadAll}
              onFlash={(msg) => setBusyMsg(msg)}
              onManageClientPlan={(clientUid, clientName) => {
                setAssignPatientUid(clientUid);
                setAssignPatientName(clientName);
                setTab('payments');
              }}
              onOpenAdmins={() => setTab('admins')}
            />
          )}

          {tab === 'verify' && (
            <div className="space-y-6">
              {/* Pre-Auth Doctor Signup Requests Queue */}
              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold flex items-center gap-2">
                      <UserPlus className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                      <span>
                        {locale === 'ar'
                          ? `طلبات تسجيل الأطباء الجديدة (${pendingDoctorRequests.length} معلّقة)`
                          : `New Doctor Signup Requests (${pendingDoctorRequests.length} pending)`}
                      </span>
                    </h3>
                    <p className="text-xs text-[var(--mute)] mt-0.5">
                      {locale === 'ar'
                        ? 'عند الموافقة يُضاف هذا البريد ورقم الموبايل كحساب طبيب (وليس عميلًا) عند تسجيل دخوله الأول.'
                        : 'Approving grants Doctor portal access (not Client) automatically when this email or mobile signs in.'}
                    </p>
                  </div>
                </div>

                {docReqError && (
                  <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)] font-medium">
                    {docReqError}
                  </div>
                )}

                {doctorRequests.length === 0 ? (
                  <p className="text-sm text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'لا توجد طلبات تسجيل أطباء جديدة حتى الآن.'
                      : 'No doctor signup requests submitted yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--line)]">
                    {doctorRequests.map((req) => (
                      <div key={req.id} className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="font-semibold flex items-center gap-2 flex-wrap">
                            <span>د. {req.displayName}</span>
                            <span
                              className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full ${
                                req.status === 'pending'
                                  ? 'bg-[var(--warm-soft)] text-[var(--warm)]'
                                  : req.status === 'approved'
                                  ? 'bg-[var(--sage-soft)] text-[var(--sage)]'
                                  : 'bg-[var(--danger)]/15 text-[var(--danger)]'
                              }`}
                            >
                              {req.status === 'pending'
                                ? locale === 'ar'
                                  ? 'قيد المراجعة'
                                  : 'Pending'
                                : req.status === 'approved'
                                ? locale === 'ar'
                                  ? 'معتمد'
                                  : 'Approved'
                                : locale === 'ar'
                                ? 'مرفوض'
                                : 'Rejected'}
                            </span>
                            {req.approvedUid && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                                {locale === 'ar' ? 'تم التفعيل' : 'Activated'}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--ink-2)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{req.clinicName}</span>
                            <span>·</span>
                            <span className="font-code">{req.licenseNo}</span>
                            <span>({req.authority})</span>
                            <span>·</span>
                            <span className="font-code">{req.country}</span>
                          </div>
                          <div className="text-xs text-[var(--mute)] font-code flex flex-wrap gap-x-3" dir="ltr">
                            <span>{req.email}</span>
                            <span>{req.phone}</span>
                          </div>
                          {req.rejectionReason && (
                            <div className="text-xs text-[var(--danger)]">{req.rejectionReason}</div>
                          )}
                        </div>

                        {req.status === 'pending' && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <input
                              type="text"
                              value={docRejectReasons[req.id] || ''}
                              onChange={(e) =>
                                setDocRejectReasons((prev) => ({ ...prev, [req.id]: e.target.value }))
                              }
                              placeholder={locale === 'ar' ? 'سبب الرفض (اختياري)' : 'Rejection reason (optional)'}
                              className="min-h-[38px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-xs w-44"
                            />
                            <Button
                              variant="primary"
                              className="min-h-[38px] px-3 text-xs"
                              disabled={docReqBusyId === req.id}
                              onClick={async () => {
                                setDocReqError('');
                                setDocReqBusyId(req.id);
                                try {
                                  await reviewDoctorSignupRequestApi({
                                    requestId: req.id,
                                    decision: 'approved',
                                  });
                                  setBusyMsg(
                                    locale === 'ar'
                                      ? `تمت الموافقة على تسجيل د. ${req.displayName} كطبيب معتمد.`
                                      : `Approved Dr. ${req.displayName} as a verified Doctor.`
                                  );
                                  await loadAll();
                                } catch (e) {
                                  setDocReqError(formatAuthApiError(e, locale));
                                } finally {
                                  setDocReqBusyId(null);
                                }
                              }}
                            >
                              <Check className="w-4 h-4" strokeWidth={1.75} />
                              <span>{locale === 'ar' ? 'موافقة واعتماد' : 'Approve Doctor'}</span>
                            </Button>
                            <Button
                              variant="danger"
                              className="min-h-[38px] px-3 text-xs"
                              disabled={docReqBusyId === req.id}
                              onClick={async () => {
                                setDocReqError('');
                                setDocReqBusyId(req.id);
                                try {
                                  await reviewDoctorSignupRequestApi({
                                    requestId: req.id,
                                    decision: 'rejected',
                                    reason: docRejectReasons[req.id]?.trim() || undefined,
                                  });
                                  setBusyMsg(
                                    locale === 'ar'
                                      ? `تم رفض طلب د. ${req.displayName}.`
                                      : `Rejected signup request for ${req.displayName}.`
                                  );
                                  await loadAll();
                                } catch (e) {
                                  setDocReqError(formatAuthApiError(e, locale));
                                } finally {
                                  setDocReqBusyId(null);
                                }
                              }}
                            >
                              <X className="w-4 h-4" strokeWidth={1.75} />
                              <span>{locale === 'ar' ? 'رفض' : 'Reject'}</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Existing Registered Doctor Profiles */}
              <Card className="space-y-4">
                <h3 className="font-semibold flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                  <span>{locale === 'ar' ? 'الأطباء المسجلون' : 'Registered Doctor Profiles'}</span>
                </h3>
                {doctors.length === 0 ? (
                  <p className="text-sm text-[var(--mute)]">
                    {locale === 'ar' ? 'لا يوجد أطباء مسجلون بعد.' : 'No registered doctors yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--line)]">
                    {doctors.map((d) => {
                      const activeCount = doctorLinkCounts.get(d.uid)?.active || 0;
                      return (
                        <div key={d.uid} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
                          <div>
                            <div className="font-semibold">د. {d.displayName}</div>
                            <div className="text-xs text-[var(--mute)]">
                              {d.clinicName} · <span className="font-code">{d.licenseNo}</span> ({d.authority}) · {d.country} ·{' '}
                              <span>
                                {activeCount} {locale === 'ar' ? 'مرضى مرتبطين' : 'linked patients'}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--bg)] border border-[var(--line)]">
                              {d.status}
                            </span>
                            {d.status !== 'verified' && (
                              <Button
                                variant="primary"
                                className="min-h-[40px] px-3 text-sm"
                                onClick={async () => {
                                  await verifyOrRejectDoctor(d.uid, adminUid, true);
                                  notifyEvent({ type: 'doctor_verification_result', doctorUid: d.uid });
                                  await loadAll();
                                }}
                              >
                                <Check className="w-4 h-4" strokeWidth={1.75} />
                                <span>{locale === 'ar' ? 'اعتماد' : 'Verify'}</span>
                              </Button>
                            )}
                            {d.status === 'pending' && (
                              <Button
                                variant="danger"
                                className="min-h-[40px] px-3 text-sm"
                                onClick={async () => {
                                  await verifyOrRejectDoctor(d.uid, adminUid, false, 'License mismatch');
                                  notifyEvent({ type: 'doctor_verification_result', doctorUid: d.uid });
                                  await loadAll();
                                }}
                              >
                                <X className="w-4 h-4" strokeWidth={1.75} />
                                <span>{locale === 'ar' ? 'رفض' : 'Reject'}</span>
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* A4 Admin Team Creation, Invites & Access Approvals */}
          {tab === 'admins' && (
            <div className="space-y-6">
              {/* Create / Pre-Approve New Admin (always front & center) */}
              <Card className="space-y-4">
                <div className="space-y-1">
                  <h3 className="font-semibold flex items-center gap-2">
                    <UserPlus className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                    <span>
                      {locale === 'ar'
                        ? 'إضافة أو اعتماد أدمن جديد'
                        : 'Create or Pre-Approve New Admin'}
                    </span>
                  </h3>
                  <p className="text-xs text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'أضف بريد Google أو رقم الهاتف (E.164) ليتفعّل حساب الأدمن تلقائيًا فور تسجيل دخوله، أو فعّل مباشرة باستخدام Firebase UID.'
                      : 'Pre-approve by Google email or phone number (activates automatically on sign-in), or activate directly by Firebase UID.'}
                  </p>
                </div>

                <div className="flex flex-wrap max-w-full p-1 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] gap-1">
                  {[
                    {
                      id: 'email' as const,
                      label: locale === 'ar' ? 'بريد Google' : 'Google Email',
                      icon: Mail,
                    },
                    {
                      id: 'phone' as const,
                      label: locale === 'ar' ? 'رقم موبايل OTP' : 'Phone (E.164)',
                      icon: Smartphone,
                    },
                    {
                      id: 'uid' as const,
                      label: locale === 'ar' ? 'UID مباشر' : 'Direct UID',
                      icon: KeyRound,
                    },
                  ].map((mode) => {
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          setAdminCreateMode(mode.id);
                          setNewAdminContact('');
                          setAdminActionError('');
                        }}
                        className={`px-3 py-1.5 rounded-[8px] text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                          adminCreateMode === mode.id
                            ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                            : 'text-[var(--ink-2)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    placeholder={locale === 'ar' ? 'اسم المسؤول' : 'Admin full name'}
                    className="min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                  />
                  <input
                    type={adminCreateMode === 'email' ? 'email' : 'text'}
                    dir="ltr"
                    value={newAdminContact}
                    onChange={(e) => setNewAdminContact(e.target.value)}
                    placeholder={
                      adminCreateMode === 'email'
                        ? 'admin@clinic.com'
                        : adminCreateMode === 'phone'
                        ? '+201012345678'
                        : 'Firebase User UID'
                    }
                    className="min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                  />
                  <input
                    type="text"
                    value={newAdminRoleLabel}
                    onChange={(e) => setNewAdminRoleLabel(e.target.value)}
                    placeholder={locale === 'ar' ? 'المسمى (اختياري، مثل: مدير تشغيل)' : 'Role label (optional)'}
                    className="min-h-[44px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                  />
                </div>

                {adminActionError && (
                  <p className="text-xs text-[var(--danger)] font-medium">{adminActionError}</p>
                )}

                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    disabled={savingNewAdmin || !newAdminName.trim() || !newAdminContact.trim()}
                    onClick={handleCreateAdminOrInvite}
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      {savingNewAdmin
                        ? t(locale, 'loading')
                        : adminCreateMode === 'uid'
                        ? locale === 'ar'
                          ? 'تفعيل أدمن فورًا'
                          : 'Activate Admin Now'
                        : locale === 'ar'
                        ? 'إنشاء اعتماد مسبق'
                        : 'Create Pre-Approved Invite'}
                    </span>
                  </Button>
                </div>
              </Card>

              {/* Pending Admin Access Requests */}
              <Card className="space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="font-semibold flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-[var(--warm)]" strokeWidth={1.75} />
                    <span>
                      {locale === 'ar'
                        ? `طلبات صلاحية الأدمن المعلّقة (${pendingAdmins.length})`
                        : `Pending Admin Access Requests (${pendingAdmins.length})`}
                    </span>
                  </h3>
                  <span className="text-xs text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'الحسابات المضافة مسبقًا تتعرّف تلقائيًا عند تسجيل الدخول الموحد دون أي زر خاص'
                      : 'Pre-approved admins are recognized automatically on unified sign-in'}
                  </span>
                </div>

                {pendingAdmins.length === 0 ? (
                  <p className="text-sm text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'لا توجد طلبات أدمن معلّقة حاليًا.'
                      : 'No pending admin requests at the moment.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--line)]">
                    {pendingAdmins.map((req) => (
                      <div key={req.uid} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="font-semibold flex items-center gap-2 flex-wrap">
                            <span>{req.displayName}</span>
                            {req.roleLabel && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                                {req.roleLabel}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--mute)] font-code" dir="ltr">
                            {req.email || req.phone || req.uid} · UID: {req.uid.slice(0, 12)}...
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            className="min-h-[40px] px-3.5 text-sm"
                            onClick={async () => {
                              await reviewAdminMember({
                                targetUid: req.uid,
                                status: 'active',
                                adminUid,
                              });
                              setBusyMsg(
                                locale === 'ar'
                                  ? `تم اعتماد ${req.displayName} كمسؤول للنظام.`
                                  : `Approved ${req.displayName} as Admin.`
                              );
                              await loadAll();
                            }}
                          >
                            <Check className="w-4 h-4" strokeWidth={1.75} />
                            <span>{locale === 'ar' ? 'اعتماد كـ Admin' : 'Approve Admin'}</span>
                          </Button>
                          <Button
                            variant="danger"
                            className="min-h-[40px] px-3.5 text-sm"
                            onClick={async () => {
                              await reviewAdminMember({
                                targetUid: req.uid,
                                status: 'revoked',
                                adminUid,
                              });
                              setBusyMsg(
                                locale === 'ar'
                                  ? `تم رفض طلب ${req.displayName}.`
                                  : `Rejected request from ${req.displayName}.`
                              );
                              await loadAll();
                            }}
                          >
                            <X className="w-4 h-4" strokeWidth={1.75} />
                            <span>{locale === 'ar' ? 'رفض' : 'Reject'}</span>
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Active & Revoked Admins */}
                <Card className="space-y-3">
                  <h3 className="font-semibold flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[var(--safe)]" strokeWidth={1.75} />
                    <span>
                      {locale === 'ar'
                        ? `فريق الإدارة المعتمد (${activeAdmins.length + 1})`
                        : `Active Admin Team (${activeAdmins.length + 1})`}
                    </span>
                  </h3>

                  <div className="divide-y divide-[var(--line)] text-sm">
                    {/* Primary Super Admin Always Protected */}
                    <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold flex items-center gap-2">
                          <span>{locale === 'ar' ? 'المشرف الرئيسي للنظام' : 'Primary Super Admin'}</span>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--safe-soft)] text-[var(--safe)] font-medium">
                            {locale === 'ar' ? 'رئيسي (محمي)' : 'Super Admin'}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--mute)] font-code" dir="ltr">
                          {SUPER_ADMIN_EMAIL}
                        </div>
                      </div>
                    </div>

                    {activeAdmins
                      .filter((m) => m.email?.toLowerCase() !== SUPER_ADMIN_EMAIL)
                      .map((m) => (
                        <div key={m.uid} className="py-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold flex items-center gap-2">
                              <span>{m.displayName}</span>
                              {m.roleLabel && (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                                  {m.roleLabel}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[var(--mute)] font-code" dir="ltr">
                              {m.email || m.phone || m.uid}
                            </div>
                          </div>
                          {m.uid !== adminUid && (
                            <Button
                              variant="secondary"
                              className="min-h-[36px] px-3 text-xs text-[var(--danger)]"
                              onClick={async () => {
                                await reviewAdminMember({
                                  targetUid: m.uid,
                                  status: 'revoked',
                                  adminUid,
                                });
                                setBusyMsg(
                                  locale === 'ar'
                                    ? `تم إيقاف صلاحية ${m.displayName}.`
                                    : `Revoked admin access for ${m.displayName}.`
                                );
                                await loadAll();
                              }}
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>{locale === 'ar' ? 'إيقاف الصلاحية' : 'Revoke'}</span>
                            </Button>
                          )}
                        </div>
                      ))}

                    {revokedAdmins.length > 0 && (
                      <div className="pt-3 space-y-2">
                        <div className="text-xs font-semibold text-[var(--mute)]">
                          {locale === 'ar' ? 'صلاحيات موقوفة' : 'Revoked / Rejected'}
                        </div>
                        {revokedAdmins.map((m) => (
                          <div key={m.uid} className="py-2 flex flex-wrap items-center justify-between gap-2 opacity-80">
                            <div>
                              <div className="font-medium text-xs">{m.displayName}</div>
                              <div className="text-[11px] text-[var(--mute)] font-code" dir="ltr">
                                {m.email || m.phone || m.uid}
                              </div>
                            </div>
                            <Button
                              variant="secondary"
                              className="min-h-[34px] px-3 text-xs"
                              onClick={async () => {
                                await reviewAdminMember({
                                  targetUid: m.uid,
                                  status: 'active',
                                  adminUid,
                                });
                                await loadAll();
                              }}
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{locale === 'ar' ? 'إعادة تفعيل' : 'Re-approve'}</span>
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Card>

                {/* Pre-Approved Admin Invites */}
                <Card className="space-y-3">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Users className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                    <span>
                      {locale === 'ar'
                        ? `دعوات الاعتماد المسبق (${openAdminInvites.length} نشطة)`
                        : `Pre-Approved Admin Invites (${openAdminInvites.length} open)`}
                    </span>
                  </h3>

                  {adminInvites.length === 0 ? (
                    <p className="text-sm text-[var(--mute)]">
                      {locale === 'ar'
                        ? 'لا توجد دعوات اعتماد مسبق مسجلة.'
                        : 'No pre-approved admin invites yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--line)] text-sm">
                      {adminInvites.map((inv) => (
                        <div key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold flex items-center gap-2">
                              <span>{inv.displayName}</span>
                              <span
                                className={`text-[11px] px-2 py-0.5 rounded-full font-code ${
                                  inv.status === 'open'
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                                    : inv.status === 'claimed'
                                    ? 'bg-[var(--safe-soft)] text-[var(--safe)]'
                                    : 'bg-[var(--bg)] text-[var(--mute)]'
                                }`}
                              >
                                {inv.status}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--mute)] font-code" dir="ltr">
                              {inv.email || inv.phone}
                            </div>
                          </div>
                          {inv.status === 'open' && (
                            <Button
                              variant="secondary"
                              className="min-h-[34px] px-3 text-xs text-[var(--danger)]"
                              onClick={async () => {
                                try {
                                  await revokeAdminInviteApi(inv.id);
                                  await loadAll();
                                } catch (e) {
                                  setAdminActionError(formatAuthApiError(e, locale));
                                }
                              }}
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>{locale === 'ar' ? 'إلغاء الدعوة' : 'Revoke'}</span>
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}

          {/* A2 Platform Country Safety Config */}
          {tab === 'config' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {configs.map((cfg) => (
                <Card key={cfg.country} className="space-y-3">
                  <div className="flex items-center gap-2 font-bold text-lg">
                    <Globe className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                    <span>{cfg.country}</span>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'إسعاف:' : 'Ambulance:'}</span>
                      <span className="font-code font-semibold">{cfg.emergencyAmbulance}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'شرطة:' : 'Police:'}</span>
                      <span className="font-code font-semibold">{cfg.emergencyPolice}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'دعم نفسي:' : 'Hotline:'}</span>
                      <span className="font-code font-semibold">{cfg.mentalHealthHotline}</span>
                    </div>
                    <div className="flex justify-between items-center pt-1 border-t border-[var(--line)]">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'فترة التجربة (يوم):' : 'Free trial (days):'}</span>
                      <input
                        type="number"
                        min={0}
                        max={90}
                        value={trialDrafts[cfg.country] ?? DEFAULT_TRIAL_DAYS}
                        onChange={(e) =>
                          setTrialDrafts((prev) => ({
                            ...prev,
                            [cfg.country]: Math.min(90, Math.max(0, Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-20 min-h-[34px] px-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg)] font-code text-xs tabular-nums text-end"
                      />
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    className="w-full min-h-[40px] text-sm"
                    onClick={async () => {
                      await upsertPlatformConfig(
                        { ...cfg, trialDays: trialDrafts[cfg.country] ?? DEFAULT_TRIAL_DAYS },
                        adminUid
                      );
                      await loadAll();
                    }}
                  >
                    {locale === 'ar' ? 'تأكيد وحفظ في Firestore' : 'Sync to Firestore'}
                  </Button>
                </Card>
              ))}
            </div>
          )}

          {/* Doctor Commissions & Settlements */}
          {tab === 'commissions' && (
            <AdminCommissionsPanel
              locale={locale}
              adminUid={adminUid}
              doctors={doctors}
              doctorLinks={doctorLinks}
              configs={configs}
              commissions={doctorCommissions}
              settlements={doctorSettlements}
              onReload={loadAll}
              onFlash={(msg) => setBusyMsg(msg)}
            />
          )}

          {/* A2 Audit Log */}
          {tab === 'audit' && (
            <Card className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold flex items-center gap-2">
                    <FileText className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
                    <span>{t(locale, 'A2_auditTab')}</span>
                  </h3>
                  <p className="text-xs text-[var(--mute)] mt-0.5">
                    {locale === 'ar'
                      ? `عرض ${filteredAudits.length} من أحدث ${audits.length} عملية`
                      : `Showing ${filteredAudits.length} of latest ${audits.length} events`}
                  </p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search
                    className="w-4 h-4 text-[var(--mute)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder={
                      locale === 'ar' ? 'ابحث بالاسم أو نوع العملية...' : 'Search by user name or action...'
                    }
                    className="w-full min-h-[38px] ps-9 pe-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>
              </div>

              {filteredAudits.length === 0 ? (
                <div className="py-8 text-center text-sm text-[var(--mute)]">
                  {locale === 'ar' ? 'لا توجد سجلات مطابقة.' : 'No matching audit entries.'}
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)] text-sm">
                  {filteredAudits.map((a) => {
                    const actorEntry = userDirectory.get(a.actorUid);
                    const actorName = formatDirectoryName(actorEntry, a.actorUid, locale);
                    const actorRole = actorEntry?.role ? ROLE_LABELS[actorEntry.role] : null;
                    const showSubject = Boolean(a.subjectUid && a.subjectUid !== a.actorUid);
                    const subjectEntry = showSubject && a.subjectUid ? userDirectory.get(a.subjectUid) : undefined;
                    const subjectName =
                      showSubject && a.subjectUid
                        ? formatDirectoryName(subjectEntry, a.subjectUid, locale)
                        : '';
                    const actionLabel = formatAuditAction(a.action, locale);
                    const reasonLabel = formatAuditReason(a.action, a.reason, locale);
                    const timeLabel = formatAuditTimestamp(a.at, locale);

                    return (
                      <div
                        key={a.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-semibold text-[var(--ink)]" title={a.actorUid}>
                              {actorName}
                            </span>
                            {actorRole && (
                              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--line)] text-[var(--mute)]">
                                {locale === 'ar' ? actorRole.ar : actorRole.en}
                              </span>
                            )}
                            <span className="text-[var(--mute)]">·</span>
                            <span className="font-medium text-[var(--primary)]">{actionLabel}</span>
                          </div>
                          {(showSubject || reasonLabel) && (
                            <div className="text-xs text-[var(--mute)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {showSubject && a.subjectUid && (
                                <span title={a.subjectUid}>
                                  {locale === 'ar' ? 'المتعلق بـ: ' : 'For: '}
                                  <span className="text-[var(--ink)] font-medium">{subjectName}</span>
                                </span>
                              )}
                              {showSubject && reasonLabel && <span>·</span>}
                              {reasonLabel && <span title={a.reason}>{reasonLabel}</span>}
                            </div>
                          )}
                        </div>
                        {timeLabel && (
                          <div className="text-xs text-[var(--mute)] tabular-nums shrink-0 whitespace-nowrap">
                            {timeLabel}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          {/* Profile & Settings */}
          {tab === 'profile' && (
            <AccountSettingsPanel
              role="admin"
              profile={profile}
              locale={locale}
              adminMember={adminMember}
              isSuperAdmin={isSuperAdmin}
              onUpdateProfile={onUpdateProfile}
              onPhotoChanged={onPhotoChanged}
              onOpenNotifications={onOpenNotifications}
              onSignOut={onSignOut}
            />
          )}
        </>
      )}
      <BottomShortcutNav
        items={adminNavItems}
        ariaLabel={locale === 'ar' ? 'تنقل لوحة الإدارة' : 'Admin portal navigation'}
      />
    </div>
  );
}
