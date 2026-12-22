import React, { useMemo, useState } from 'react';
import {
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Globe,
  Mail,
  Pause,
  Play,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AdminMember,
  CareLink,
  CountryCode,
  DoctorProfile,
  Locale,
  PatientSubscription,
  UserProfile,
} from '../shared/types';
import {
  getUserPrivateInfo,
  setUserAccountStatusByAdmin,
  updateUserAccountByAdmin,
  verifyOrRejectDoctor,
} from '../lib/repository';
import { notifyEvent } from '../lib/notifications';
import { Button, Card } from './ui';

type RoleFilter = 'all' | 'client' | 'doctor';
type StatusFilter = 'all' | 'active' | 'suspended';

interface ManagedAccount {
  uid: string;
  role: 'client' | 'doctor';
  displayName: string;
  country: CountryCode;
  accountStatus: 'active' | 'suspended';
  suspendedReason?: string;
  suspendedAt?: string;
  userProfile: UserProfile | null;
  doctorProfile: DoctorProfile | null;
  subscription: PatientSubscription | null;
  activePatientsCount: number;
  activeDoctorsCount: number;
  activeRelativesCount: number;
}

const COUNTRY_LABELS: Record<CountryCode, { ar: string; en: string }> = {
  EG: { ar: 'مصر', en: 'Egypt' },
  AE: { ar: 'الإمارات', en: 'UAE' },
  SA: { ar: 'السعودية', en: 'Saudi Arabia' },
};

function formatShortDate(value: string | undefined, locale: Locale): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 10);
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
    dateStyle: 'medium',
  }).format(d);
}

export function AdminAccountsPanel({
  adminUid,
  locale,
  users,
  doctors,
  adminMembers,
  doctorLinks,
  subscriptions,
  onReload,
  onFlash,
  onManageClientPlan,
  onOpenAdmins,
}: {
  adminUid: string;
  locale: Locale;
  users: UserProfile[];
  doctors: DoctorProfile[];
  adminMembers: AdminMember[];
  doctorLinks: CareLink[];
  subscriptions: PatientSubscription[];
  onReload: () => Promise<void>;
  onFlash: (msg: string) => void;
  onManageClientPlan: (clientUid: string, clientName: string) => void;
  onOpenAdmins?: () => void;
}) {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [privateInfoByUid, setPrivateInfoByUid] = useState<
    Record<string, { email?: string; phone?: string; loading?: boolean; loaded?: boolean }>
  >({});

  // Inline edit state for expanded row
  const [editName, setEditName] = useState('');
  const [editCountry, setEditCountry] = useState<CountryCode>('EG');
  const [suspendReason, setSuspendReason] = useState('');
  const [confirmSuspendUid, setConfirmSuspendUid] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const activeAdminUids = useMemo(() => {
    const s = new Set<string>([adminUid]);
    for (const m of adminMembers) {
      if (m.status === 'active') s.add(m.uid);
    }
    return s;
  }, [adminUid, adminMembers]);

  const accounts = useMemo<ManagedAccount[]>(() => {
    const doctorMap = new Map<string, DoctorProfile>();
    for (const d of doctors) doctorMap.set(d.uid, d);

    const userMap = new Map<string, UserProfile>();
    for (const u of users) userMap.set(u.uid, u);

    const subMap = new Map<string, PatientSubscription>();
    for (const s of subscriptions) subMap.set(s.subjectUid, s);

    const activePatientsByDoc = new Map<string, number>();
    const activeDoctorsByPat = new Map<string, number>();
    const activeRelativesByPat = new Map<string, number>();
    for (const lk of doctorLinks) {
      if (lk.status !== 'active') continue;
      if (lk.type === 'doctor') {
        activePatientsByDoc.set(lk.memberUid, (activePatientsByDoc.get(lk.memberUid) || 0) + 1);
        activeDoctorsByPat.set(lk.subjectUid, (activeDoctorsByPat.get(lk.subjectUid) || 0) + 1);
      } else if (lk.type === 'relative') {
        activeRelativesByPat.set(lk.subjectUid, (activeRelativesByPat.get(lk.subjectUid) || 0) + 1);
      }
    }

    const allUids = new Set<string>();
    for (const u of users) allUids.add(u.uid);
    for (const d of doctors) allUids.add(d.uid);

    const list: ManagedAccount[] = [];
    for (const uid of allUids) {
      if (activeAdminUids.has(uid)) continue;
      const u = userMap.get(uid) || null;
      const d = doctorMap.get(uid) || null;
      const isDoc = Boolean(d || u?.isDoctor);
      const role: 'client' | 'doctor' = isDoc ? 'doctor' : 'client';
      list.push({
        uid,
        role,
        displayName: u?.displayName || d?.displayName || (locale === 'ar' ? 'مستخدم' : 'User'),
        country: u?.country || d?.country || 'EG',
        accountStatus: u?.accountStatus === 'suspended' ? 'suspended' : 'active',
        suspendedReason: u?.suspendedReason,
        suspendedAt: u?.suspendedAt,
        userProfile: u,
        doctorProfile: d,
        subscription: subMap.get(uid) || null,
        activePatientsCount: activePatientsByDoc.get(uid) || 0,
        activeDoctorsCount: activeDoctorsByPat.get(uid) || 0,
        activeRelativesCount: activeRelativesByPat.get(uid) || 0,
      });
    }

    return list.sort((a, b) => {
      if (a.accountStatus !== b.accountStatus) {
        return a.accountStatus === 'active' ? -1 : 1;
      }
      if (a.role !== b.role) {
        return a.role === 'doctor' ? -1 : 1;
      }
      return a.displayName.localeCompare(b.displayName, locale === 'ar' ? 'ar' : 'en');
    });
  }, [users, doctors, doctorLinks, subscriptions, activeAdminUids, locale]);

  const counts = useMemo(() => {
    let activeClients = 0;
    let activeDoctors = 0;
    let suspended = 0;
    for (const a of accounts) {
      if (a.accountStatus === 'suspended') {
        suspended += 1;
      } else if (a.role === 'doctor') {
        activeDoctors += 1;
      } else {
        activeClients += 1;
      }
    }
    return { activeClients, activeDoctors, suspended, total: accounts.length };
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (roleFilter !== 'all' && a.role !== roleFilter) return false;
      if (statusFilter !== 'all' && a.accountStatus !== statusFilter) return false;
      if (!q) return true;
      const pii = privateInfoByUid[a.uid];
      const hay = [
        a.displayName,
        a.country,
        a.doctorProfile?.clinicName,
        a.doctorProfile?.licenseNo,
        a.doctorProfile?.authority,
        pii?.email,
        pii?.phone,
        a.uid,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [accounts, roleFilter, statusFilter, search, privateInfoByUid]);

  const toggleExpand = async (acc: ManagedAccount) => {
    setErrorMsg('');
    setConfirmSuspendUid(null);
    setSuspendReason('');
    if (expandedUid === acc.uid) {
      setExpandedUid(null);
      return;
    }
    setExpandedUid(acc.uid);
    setEditName(acc.displayName);
    setEditCountry(acc.country);

    if (!privateInfoByUid[acc.uid]?.loaded && !privateInfoByUid[acc.uid]?.loading) {
      setPrivateInfoByUid((prev) => ({
        ...prev,
        [acc.uid]: { ...prev[acc.uid], loading: true },
      }));
      try {
        const info = await getUserPrivateInfo(acc.uid);
        setPrivateInfoByUid((prev) => ({
          ...prev,
          [acc.uid]: {
            email: info?.email,
            phone: info?.phone,
            loading: false,
            loaded: true,
          },
        }));
      } catch {
        setPrivateInfoByUid((prev) => ({
          ...prev,
          [acc.uid]: { loading: false, loaded: true },
        }));
      }
    }
  };

  const handleSaveDetails = async (acc: ManagedAccount) => {
    if (!acc.userProfile) {
      setErrorMsg(
        locale === 'ar'
          ? 'لا يوجد ملف مستخدم قابل للتعديل لهذا الحساب بعد.'
          : 'This account does not have an editable user profile yet.'
      );
      return;
    }
    const trimmed = editName.trim();
    if (!trimmed) {
      setErrorMsg(locale === 'ar' ? 'أدخل الاسم أولًا.' : 'Please enter a display name.');
      return;
    }
    setErrorMsg('');
    setBusyUid(acc.uid);
    try {
      await updateUserAccountByAdmin({
        targetUid: acc.uid,
        adminUid,
        displayName: trimmed,
        country: editCountry,
        syncDoctorProfile: Boolean(acc.doctorProfile),
      });
      onFlash(
        locale === 'ar'
          ? `تم تحديث بيانات حساب ${trimmed}.`
          : `Updated account details for ${trimmed}.`
      );
      await onReload();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : locale === 'ar'
            ? 'تعذر حفظ التعديلات.'
            : 'Could not save changes.'
      );
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleAccountStatus = async (acc: ManagedAccount, nextStatus: 'active' | 'suspended') => {
    if (!acc.userProfile) {
      setErrorMsg(
        locale === 'ar'
          ? 'لا يوجد ملف مستخدم مرتبط لتغيير حالته.'
          : 'No user profile document found to update status.'
      );
      return;
    }
    setErrorMsg('');
    setBusyUid(acc.uid);
    try {
      await setUserAccountStatusByAdmin({
        targetUid: acc.uid,
        adminUid,
        status: nextStatus,
        reason: nextStatus === 'suspended' ? suspendReason : undefined,
      });
      setConfirmSuspendUid(null);
      setSuspendReason('');
      onFlash(
        nextStatus === 'suspended'
          ? locale === 'ar'
            ? `تم إيقاف حساب ${acc.displayName}.`
            : `Suspended ${acc.displayName}'s account.`
          : locale === 'ar'
            ? `تم إعادة تفعيل حساب ${acc.displayName}.`
            : `Reactivated ${acc.displayName}'s account.`
      );
      await onReload();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : locale === 'ar'
            ? 'تعذر تحديث حالة الحساب.'
            : 'Could not update account status.'
      );
    } finally {
      setBusyUid(null);
    }
  };

  const handleDoctorVerify = async (acc: ManagedAccount, approve: boolean) => {
    if (!acc.doctorProfile) return;
    setErrorMsg('');
    setBusyUid(acc.uid);
    try {
      await verifyOrRejectDoctor(
        acc.uid,
        adminUid,
        approve,
        approve ? undefined : suspendReason.trim() || 'Verification revoked by admin'
      );
      notifyEvent({ type: 'doctor_verification_result', doctorUid: acc.uid });
      onFlash(
        approve
          ? locale === 'ar'
            ? `تم اعتماد حساب د. ${acc.displayName}.`
            : `Verified Dr. ${acc.displayName}.`
          : locale === 'ar'
            ? `تم إلغاء اعتماد د. ${acc.displayName}.`
            : `Revoked verification for Dr. ${acc.displayName}.`
      );
      await onReload();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : locale === 'ar'
            ? 'تعذر تحديث حالة اعتماد الطبيب.'
            : 'Could not update doctor verification.'
      );
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--mute)]">
              {locale === 'ar' ? 'حسابات العملاء النشطة' : 'Active Clients'}
            </div>
            <div className="text-2xl font-bold tabular-nums mt-1">{counts.activeClients}</div>
          </div>
          <span className="w-10 h-10 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] inline-flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" strokeWidth={1.75} />
          </span>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--mute)]">
              {locale === 'ar' ? 'حسابات الأطباء النشطة' : 'Active Doctors'}
            </div>
            <div className="text-2xl font-bold tabular-nums mt-1">{counts.activeDoctors}</div>
          </div>
          <span className="w-10 h-10 rounded-full bg-[var(--sky-soft)] text-[var(--sky)] inline-flex items-center justify-center shrink-0">
            <Stethoscope className="w-5 h-5" strokeWidth={1.75} />
          </span>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--mute)]">
              {locale === 'ar' ? 'الحسابات الموقوفة' : 'Suspended Accounts'}
            </div>
            <div className="text-2xl font-bold tabular-nums mt-1 text-[var(--danger)]">
              {counts.suspended}
            </div>
          </div>
          <span className="w-10 h-10 rounded-full bg-[var(--danger)]/10 text-[var(--danger)] inline-flex items-center justify-center shrink-0">
            <Ban className="w-5 h-5" strokeWidth={1.75} />
          </span>
        </Card>
      </div>

      {/* Filters & List */}
      <Card className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold flex items-center gap-2">
              <Users className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
              <span>
                {locale === 'ar' ? 'إدارة الحسابات النشطة (العملاء والأطباء)' : 'Active Clients & Doctors'}
              </span>
            </h3>
            <p className="text-xs text-[var(--mute)] mt-0.5">
              {locale === 'ar'
                ? 'عرض وإدارة حالة الحسابات دون الاطلاع على أي محتوى طبي أو جلسات خاصة.'
                : 'Manage account access and status with zero visibility into private clinical records.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <div className="relative flex-1 min-w-[200px] lg:w-72">
              <Search
                className="w-4 h-4 text-[var(--mute)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  locale === 'ar'
                    ? 'ابحث بالاسم أو العيادة أو الدولة...'
                    : 'Search by name, clinic, license, or country...'
                }
                className="w-full min-h-[40px] ps-9 pe-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] text-sm focus:outline-none focus:border-[var(--primary)]"
              />
            </div>
            {onOpenAdmins && (
              <Button
                variant="secondary"
                className="min-h-[40px] px-3 text-xs shrink-0"
                onClick={onOpenAdmins}
              >
                <UserPlus className="w-4 h-4" strokeWidth={1.75} />
                <span>{locale === 'ar' ? 'إضافة مسؤول' : 'Add Admin'}</span>
              </Button>
            )}
          </div>
        </div>

        {/* Role & Status Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] gap-0.5">
            {(
              [
                { id: 'all', label: locale === 'ar' ? 'الكل' : 'All' },
                { id: 'client', label: locale === 'ar' ? 'العملاء' : 'Clients' },
                { id: 'doctor', label: locale === 'ar' ? 'الأطباء' : 'Doctors' },
              ] as { id: RoleFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRoleFilter(opt.id)}
                className={`px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                  roleFilter === opt.id
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex p-1 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] gap-0.5">
            {(
              [
                { id: 'all', label: locale === 'ar' ? 'كل الحالات' : 'All statuses' },
                { id: 'active', label: locale === 'ar' ? 'نشط' : 'Active' },
                { id: 'suspended', label: locale === 'ar' ? 'موقوف' : 'Suspended' },
              ] as { id: StatusFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] font-semibold'
                    : 'text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)] font-medium">
            {errorMsg}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--mute)]">
            {locale === 'ar' ? 'لا توجد حسابات مطابقة للفلاتر الحالية.' : 'No accounts match the current filters.'}
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {filtered.map((acc) => {
              const isExpanded = expandedUid === acc.uid;
              const isSuspended = acc.accountStatus === 'suspended';
              const pii = privateInfoByUid[acc.uid];
              const subActive =
                acc.subscription?.status === 'active' &&
                new Date(acc.subscription.expiresAt).getTime() > Date.now();
              const isBusy = busyUid === acc.uid;

              return (
                <div key={acc.uid} className="py-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0 ${
                          isSuspended
                            ? 'bg-[var(--danger)]/10 text-[var(--danger)]'
                            : acc.role === 'doctor'
                              ? 'bg-[var(--sky-soft)] text-[var(--sky)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary)]'
                        }`}
                      >
                        {acc.role === 'doctor' ? (
                          <Stethoscope className="w-5 h-5" strokeWidth={1.75} />
                        ) : (
                          <User className="w-5 h-5" strokeWidth={1.75} />
                        )}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--ink)] truncate">
                            {acc.role === 'doctor' && !/^د\.\s|^Dr\.\s/i.test(acc.displayName)
                              ? locale === 'ar'
                                ? `د. ${acc.displayName}`
                                : `Dr. ${acc.displayName}`
                              : acc.displayName}
                          </span>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                              acc.role === 'doctor'
                                ? 'bg-[var(--sky-soft)] text-[var(--sky)]'
                                : 'bg-[var(--primary-soft)] text-[var(--primary)]'
                            }`}
                          >
                            {acc.role === 'doctor'
                              ? locale === 'ar'
                                ? 'طبيب'
                                : 'Doctor'
                              : locale === 'ar'
                                ? 'عميل'
                                : 'Client'}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              isSuspended
                                ? 'bg-[var(--danger)]/15 text-[var(--danger)]'
                                : 'bg-[var(--safe-soft)] text-[var(--safe)]'
                            }`}
                          >
                            {isSuspended
                              ? locale === 'ar'
                                ? 'موقوف'
                                : 'Suspended'
                              : locale === 'ar'
                                ? 'نشط'
                                : 'Active'}
                          </span>
                          {acc.role === 'doctor' && acc.doctorProfile && (
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-full border border-[var(--line)] ${
                                acc.doctorProfile.status === 'verified'
                                  ? 'text-[var(--safe)] bg-[var(--bg)]'
                                  : acc.doctorProfile.status === 'pending'
                                    ? 'text-[var(--warm)] bg-[var(--warm-soft)]'
                                    : 'text-[var(--danger)] bg-[var(--danger)]/10'
                              }`}
                            >
                              {acc.doctorProfile.status === 'verified'
                                ? locale === 'ar'
                                  ? 'معتمد'
                                  : 'Verified'
                                : acc.doctorProfile.status === 'pending'
                                  ? locale === 'ar'
                                    ? 'بانتظار الاعتماد'
                                    : 'Pending'
                                  : locale === 'ar'
                                    ? 'مرفوض'
                                    : 'Rejected'}
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-[var(--mute)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Globe className="w-3.5 h-3.5" strokeWidth={1.75} />
                            {locale === 'ar' ? COUNTRY_LABELS[acc.country].ar : COUNTRY_LABELS[acc.country].en}
                          </span>
                          {acc.role === 'doctor' ? (
                            <>
                              {acc.doctorProfile?.clinicName && (
                                <>
                                  <span>·</span>
                                  <span>{acc.doctorProfile.clinicName}</span>
                                </>
                              )}
                              {acc.doctorProfile?.licenseNo && (
                                <>
                                  <span>·</span>
                                  <span className="font-code">{acc.doctorProfile.licenseNo}</span>
                                </>
                              )}
                              <span>·</span>
                              <span className="tabular-nums">
                                {acc.activePatientsCount}{' '}
                                {locale === 'ar' ? 'مرضى مرتبطين' : 'active patients'}
                              </span>
                            </>
                          ) : (
                            <>
                              <span>·</span>
                              <span className="tabular-nums">
                                {acc.activeDoctorsCount}{' '}
                                {locale === 'ar' ? 'أطباء' : 'doctors'} · {acc.activeRelativesCount}{' '}
                                {locale === 'ar' ? 'أقارب' : 'relatives'}
                              </span>
                              <span>·</span>
                              <span className={subActive ? 'text-[var(--safe)] font-medium' : ''}>
                                {subActive
                                  ? locale === 'ar'
                                    ? `اشتراك نشط حتى ${formatShortDate(acc.subscription?.expiresAt, locale)}`
                                    : `Plan active until ${formatShortDate(acc.subscription?.expiresAt, locale)}`
                                  : acc.subscription
                                    ? locale === 'ar'
                                      ? 'اشتراك منتهي'
                                      : 'Plan expired'
                                    : locale === 'ar'
                                      ? 'بدون اشتراك مدفوع'
                                      : 'No paid plan'}
                              </span>
                            </>
                          )}
                        </div>

                        {isSuspended && acc.suspendedReason && (
                          <div className="text-xs text-[var(--danger)]">
                            {locale === 'ar' ? 'سبب الإيقاف: ' : 'Reason: '}
                            {acc.suspendedReason}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        className="min-h-[38px] px-3 text-xs"
                        onClick={() => toggleExpand(acc)}
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" strokeWidth={1.75} />
                        ) : (
                          <ChevronDown className="w-4 h-4" strokeWidth={1.75} />
                        )}
                        <span>{isExpanded ? (locale === 'ar' ? 'إغلاق' : 'Close') : locale === 'ar' ? 'إدارة' : 'Manage'}</span>
                      </Button>
                    </div>
                  </div>

                  {/* Expanded Management Drawer */}
                  {isExpanded && (
                    <div className="rounded-[14px] bg-[var(--bg)] border border-[var(--line)] p-4 space-y-4">
                      {/* Contact info (lazy loaded from admin-only private doc) */}
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                        <span className="font-semibold text-[var(--ink-2)]">
                          {locale === 'ar' ? 'بيانات التواصل:' : 'Contact info:'}
                        </span>
                        {pii?.loading ? (
                          <span className="text-[var(--mute)]">
                            {locale === 'ar' ? 'جارٍ التحميل...' : 'Loading...'}
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1.5 font-code text-[var(--ink)]" dir="ltr">
                              <Mail className="w-3.5 h-3.5 text-[var(--mute)]" strokeWidth={1.75} />
                              {pii?.email || '—'}
                            </span>
                            <span className="inline-flex items-center gap-1.5 font-code text-[var(--ink)]" dir="ltr">
                              <Smartphone className="w-3.5 h-3.5 text-[var(--mute)]" strokeWidth={1.75} />
                              {pii?.phone || '—'}
                            </span>
                          </>
                        )}
                        {acc.role === 'doctor' && acc.doctorProfile?.authority && (
                          <span className="text-[var(--mute)]">
                            {locale === 'ar' ? 'جهة الترخيص: ' : 'Authority: '}
                            <span className="text-[var(--ink)]">{acc.doctorProfile.authority}</span>
                          </span>
                        )}
                      </div>

                      {/* Editable profile basics */}
                      {acc.userProfile && (
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px_auto] gap-3 items-end">
                          <label className="block space-y-1">
                            <span className="text-xs font-medium text-[var(--ink-2)]">
                              {locale === 'ar' ? 'الاسم المعروض' : 'Display name'}
                            </span>
                            <input
                              type="text"
                              value={editName}
                              maxLength={80}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-sm focus:outline-none focus:border-[var(--primary)]"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-xs font-medium text-[var(--ink-2)]">
                              {locale === 'ar' ? 'الدولة' : 'Country'}
                            </span>
                            <select
                              value={editCountry}
                              onChange={(e) => setEditCountry(e.target.value as CountryCode)}
                              className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-sm"
                            >
                              <option value="EG">{locale === 'ar' ? 'مصر (EG)' : 'Egypt (EG)'}</option>
                              <option value="AE">{locale === 'ar' ? 'الإمارات (AE)' : 'UAE (AE)'}</option>
                              <option value="SA">{locale === 'ar' ? 'السعودية (SA)' : 'Saudi Arabia (SA)'}</option>
                            </select>
                          </label>
                          <Button
                            variant="secondary"
                            className="min-h-[40px] px-4 text-xs"
                            disabled={
                              isBusy ||
                              !editName.trim() ||
                              (editName.trim() === acc.displayName && editCountry === acc.country)
                            }
                            onClick={() => handleSaveDetails(acc)}
                          >
                            <Save className="w-4 h-4" strokeWidth={1.75} />
                            <span>{locale === 'ar' ? 'حفظ' : 'Save'}</span>
                          </Button>
                        </div>
                      )}

                      {/* Role-specific quick actions + Account Suspend/Reactivate */}
                      <div className="pt-2 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {acc.role === 'client' && (
                            <Button
                              variant="secondary"
                              className="min-h-[38px] px-3 text-xs"
                              onClick={() => onManageClientPlan(acc.uid, acc.displayName)}
                            >
                              <CreditCard className="w-4 h-4" strokeWidth={1.75} />
                              <span>{locale === 'ar' ? 'إدارة الاشتراك' : 'Manage Plan'}</span>
                            </Button>
                          )}

                          {acc.role === 'doctor' && acc.doctorProfile && (
                            <>
                              {acc.doctorProfile.status !== 'verified' ? (
                                <Button
                                  variant="primary"
                                  className="min-h-[38px] px-3 text-xs"
                                  disabled={isBusy}
                                  onClick={() => handleDoctorVerify(acc, true)}
                                >
                                  <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />
                                  <span>{locale === 'ar' ? 'اعتماد الطبيب' : 'Verify Doctor'}</span>
                                </Button>
                              ) : (
                                <Button
                                  variant="secondary"
                                  className="min-h-[38px] px-3 text-xs text-[var(--danger)]"
                                  disabled={isBusy}
                                  onClick={() => handleDoctorVerify(acc, false)}
                                >
                                  <X className="w-4 h-4" strokeWidth={1.75} />
                                  <span>{locale === 'ar' ? 'إلغاء الاعتماد' : 'Revoke Verification'}</span>
                                </Button>
                              )}
                            </>
                          )}
                        </div>

                        {acc.userProfile && (
                          <div className="flex flex-wrap items-center gap-2">
                            {isSuspended ? (
                              <Button
                                variant="primary"
                                className="min-h-[38px] px-3.5 text-xs"
                                disabled={isBusy}
                                onClick={() => handleToggleAccountStatus(acc, 'active')}
                              >
                                <Play className="w-4 h-4" strokeWidth={1.75} />
                                <span>{locale === 'ar' ? 'إعادة تفعيل الحساب' : 'Reactivate Account'}</span>
                              </Button>
                            ) : confirmSuspendUid === acc.uid ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={suspendReason}
                                  maxLength={300}
                                  onChange={(e) => setSuspendReason(e.target.value)}
                                  placeholder={
                                    locale === 'ar' ? 'سبب الإيقاف (اختياري)' : 'Reason (optional)'
                                  }
                                  className="min-h-[38px] px-3 rounded-[10px] border border-[var(--danger)]/40 bg-[var(--surface)] text-xs w-52"
                                />
                                <Button
                                  variant="danger"
                                  className="min-h-[38px] px-3 text-xs"
                                  disabled={isBusy}
                                  onClick={() => handleToggleAccountStatus(acc, 'suspended')}
                                >
                                  <Check className="w-4 h-4" strokeWidth={1.75} />
                                  <span>{locale === 'ar' ? 'تأكيد الإيقاف' : 'Confirm Suspend'}</span>
                                </Button>
                                <Button
                                  variant="ghost"
                                  className="min-h-[38px] px-2.5 text-xs"
                                  onClick={() => {
                                    setConfirmSuspendUid(null);
                                    setSuspendReason('');
                                  }}
                                >
                                  {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                                </Button>
                              </div>
                            ) : (
                              <Button
                                variant="danger"
                                className="min-h-[38px] px-3.5 text-xs"
                                disabled={isBusy}
                                onClick={() => {
                                  setConfirmSuspendUid(acc.uid);
                                  setSuspendReason('');
                                }}
                              >
                                <Pause className="w-4 h-4" strokeWidth={1.75} />
                                <span>{locale === 'ar' ? 'إيقاف الحساب' : 'Suspend Account'}</span>
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
