import React, { useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  CheckCircle2,
  Globe,
  LogOut,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Stethoscope,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { getUserPrivateInfo } from '../lib/repository';
import { isSyntheticPhoneEmail } from '../shared/identity';
import type {
  AdminMember,
  CountryCode,
  Dialect,
  DoctorProfile,
  Locale,
  UserProfile,
} from '../shared/types';
import { Button, Card } from './ui';
import { ProfilePhotoUploader } from './ProfilePhotoUploader';

const COUNTRY_OPTIONS: { code: CountryCode; ar: string; en: string }[] = [
  { code: 'EG', ar: 'مصر', en: 'Egypt' },
  { code: 'SA', ar: 'السعودية', en: 'Saudi Arabia' },
  { code: 'AE', ar: 'الإمارات', en: 'United Arab Emirates' },
];

const DIALECT_OPTIONS: { id: Dialect; ar: string; en: string }[] = [
  { id: 'egyptian', ar: 'مصري', en: 'Egyptian Arabic' },
  { id: 'gulf', ar: 'خليجي', en: 'Gulf Arabic' },
  { id: 'msa', ar: 'فصحى بسيطة', en: 'Modern Standard Arabic' },
  { id: 'english', ar: 'إنجليزي', en: 'English' },
];

export function AccountSettingsPanel({
  role,
  profile,
  locale,
  doctorDoc,
  adminMember,
  isSuperAdmin = false,
  onUpdateProfile,
  onPhotoChanged,
  onOpenNotifications,
  onSignOut,
}: {
  role: 'doctor' | 'admin';
  profile: UserProfile | null;
  locale: Locale;
  doctorDoc?: DoctorProfile | null;
  adminMember?: AdminMember | null;
  isSuperAdmin?: boolean;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onPhotoChanged?: (nextUrl: string | null) => void;
  onOpenNotifications: () => void;
  onSignOut: () => void;
}) {
  const ar = locale === 'ar';
  const currentUser = auth.currentUser;
  const uid = profile?.uid || currentUser?.uid || '';

  const [displayName, setDisplayName] = useState(
    profile?.displayName || doctorDoc?.displayName || adminMember?.displayName || ''
  );
  const [country, setCountry] = useState<CountryCode>(
    profile?.country || doctorDoc?.country || 'EG'
  );
  const [dialect, setDialect] = useState<Dialect>(
    profile?.dialect || (locale === 'ar' ? 'egyptian' : 'english')
  );
  const [privateInfo, setPrivateInfo] = useState<{ email?: string; phone?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setDisplayName(
      profile?.displayName || doctorDoc?.displayName || adminMember?.displayName || ''
    );
    setCountry(profile?.country || doctorDoc?.country || 'EG');
    setDialect(profile?.dialect || (locale === 'ar' ? 'egyptian' : 'english'));
  }, [profile?.displayName, profile?.country, profile?.dialect, doctorDoc?.displayName, doctorDoc?.country, adminMember?.displayName, locale]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getUserPrivateInfo(uid).then((info) => {
      if (!cancelled) setPrivateInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const rawEmail = privateInfo?.email || currentUser?.email || adminMember?.email || '';
  const visibleEmail = rawEmail && !isSyntheticPhoneEmail(rawEmail) ? rawEmail : '';
  const visiblePhone = privateInfo?.phone || currentUser?.phoneNumber || adminMember?.phone || '';

  const providers = currentUser?.providerData?.map((p) => p.providerId) || [];
  const signInMethodLabel = providers.includes('google.com')
    ? ar
      ? 'حساب Google'
      : 'Google Account'
    : providers.includes('password') && visiblePhone
      ? ar
        ? 'رقم الموبايل وكلمة المرور'
        : 'Phone & Password'
      : providers.includes('phone')
        ? ar
          ? 'تحقق الهاتف (OTP)'
          : 'Phone OTP'
        : ar
          ? 'حساب موثّق'
          : 'Verified Account';

  const currentTheme = profile?.theme || 'light';
  const activeLocale = profile?.locale || locale;

  const countryLabel = (code: CountryCode) => {
    const match = COUNTRY_OPTIONS.find((c) => c.code === code);
    return match ? (ar ? match.ar : match.en) : code;
  };

  const applyImmediatePatch = async (patch: Partial<UserProfile>, feedbackText: string) => {
    setErrorMsg('');
    setSavedMsg('');
    setSaving(true);
    try {
      await onUpdateProfile(patch);
      setSavedMsg(feedbackText);
    } catch (e) {
      setErrorMsg(
        e instanceof Error
          ? e.message
          : ar
            ? 'تعذر حفظ التعديلات. حاول مرة أخرى.'
            : 'Could not save changes. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim().slice(0, 80);
    if (cleanName.length < 2) {
      setErrorMsg(
        ar ? 'اكتب اسمًا صحيحًا (حرفين على الأقل).' : 'Please enter a valid display name (at least 2 characters).'
      );
      return;
    }
    await applyImmediatePatch(
      { displayName: cleanName, country, dialect },
      ar ? 'تم حفظ بيانات الحساب بنجاح.' : 'Profile settings saved.'
    );
  };

  const initial = (
    displayName ||
    profile?.displayName ||
    (role === 'doctor' ? 'D' : 'A')
  )
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <div className="max-w-3xl space-y-5">
      {/* Account Summary Header Card */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold truncate">
                {role === 'doctor' && displayName && !/^د\.\s|^Dr\.\s/i.test(displayName)
                  ? ar
                    ? `د. ${displayName}`
                    : `Dr. ${displayName}`
                  : displayName || (role === 'doctor' ? (ar ? 'طبيب' : 'Doctor') : ar ? 'مسؤول النظام' : 'Admin')}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--primary-soft)] text-[var(--primary)] whitespace-nowrap">
                {role === 'doctor' ? (
                  <Stethoscope className="w-3 h-3" />
                ) : (
                  <ShieldCheck className="w-3 h-3" />
                )}
                <span>
                  {role === 'doctor'
                    ? ar
                      ? 'طبيب معتمد'
                      : 'Verified Doctor'
                    : isSuperAdmin
                      ? ar
                        ? 'المشرف الرئيسي'
                        : 'Super Admin'
                      : ar
                        ? 'مسؤول النظام'
                        : 'Administrator'}
                </span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--mute)] mt-1">
              {visibleEmail && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5" />
                  <span dir="ltr">{visibleEmail}</span>
                </span>
              )}
              {visiblePhone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" />
                  <span dir="ltr">{visiblePhone}</span>
                </span>
              )}
            </div>
          </div>

          <Button variant="secondary" onClick={onOpenNotifications} className="text-xs min-h-[38px] px-3.5 py-2">
            <Bell className="w-3.5 h-3.5 text-[var(--primary)]" />
            <span>{ar ? 'إعدادات الإشعارات' : 'Notification Preferences'}</span>
          </Button>
        </div>
        <div className="pt-4 border-t border-[var(--line)]">
          <ProfilePhotoUploader
            uid={uid}
            role={role}
            name={displayName || profile?.displayName || (role === 'doctor' ? 'Doctor' : 'Admin')}
            photoUrl={doctorDoc?.photoUrl || profile?.photoUrl || null}
            locale={locale}
            onPhotoChanged={(nextUrl) => onPhotoChanged?.(nextUrl)}
          />
        </div>
      </Card>

      {savedMsg && (
        <div className="px-4 py-2.5 rounded-[12px] bg-[var(--safe-soft)] text-[var(--safe)] text-sm font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-2.5 rounded-[12px] bg-[var(--danger)]/10 text-[var(--danger)] text-sm font-medium">
          {errorMsg}
        </div>
      )}

      {/* Language & Appearance */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Globe className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
          <h3 className="font-semibold text-base">
            {ar ? 'اللغة والمظهر' : 'Language & Appearance'}
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-xs font-medium text-[var(--ink-2)] block">
              {ar ? 'لغة الواجهة' : 'Interface Language'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'ar' as const, label: 'العربية' },
                  { id: 'en' as const, label: 'English' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    if (activeLocale === opt.id) return;
                    const nextDialect: Dialect =
                      opt.id === 'en' ? 'english' : dialect === 'english' ? 'egyptian' : dialect;
                    setDialect(nextDialect);
                    applyImmediatePatch(
                      { locale: opt.id, dialect: nextDialect },
                      opt.id === 'ar' ? 'تم التحويل إلى العربية.' : 'Language switched to English.'
                    );
                  }}
                  className={`min-h-[42px] px-3 rounded-[12px] border text-sm font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                    activeLocale === opt.id
                      ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]'
                      : 'bg-[var(--bg)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-[var(--ink-2)] block">
              {ar ? 'نمط العرض' : 'Theme'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (currentTheme === 'light') return;
                  applyImmediatePatch(
                    { theme: 'light' },
                    ar ? 'تم تفعيل الوضع الفاتح.' : 'Light theme enabled.'
                  );
                }}
                className={`min-h-[42px] px-3 rounded-[12px] border text-sm font-medium cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                  currentTheme === 'light'
                    ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]'
                    : 'bg-[var(--bg)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50'
                }`}
              >
                <Sun className="w-4 h-4" />
                <span>{ar ? 'فاتح' : 'Light'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (currentTheme === 'dark') return;
                  applyImmediatePatch(
                    { theme: 'dark' },
                    ar ? 'تم تفعيل الوضع الداكن.' : 'Dark theme enabled.'
                  );
                }}
                className={`min-h-[42px] px-3 rounded-[12px] border text-sm font-medium cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                  currentTheme === 'dark'
                    ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]'
                    : 'bg-[var(--bg)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span>{ar ? 'داكن' : 'Dark'}</span>
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Personal Information */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <UserIcon className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
          <h3 className="font-semibold text-base">
            {ar ? 'المعلومات الشخصية' : 'Personal Information'}
          </h3>
        </div>

        <form onSubmit={handleSaveDetails} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--ink-2)] block">
              {ar ? 'الاسم المعروض' : 'Display Name'}
            </label>
            <input
              type="text"
              value={displayName}
              maxLength={80}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--ink-2)] block">
                {ar ? 'الدولة' : 'Country'}
              </label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value as CountryCode)}
                className="w-full min-h-[44px] px-3.5 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--primary)]"
              >
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {ar ? c.ar : c.en}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--ink-2)] block">
                {ar ? 'اللهجة المفضلة للملخصات والإشعارات' : 'Preferred Dialect'}
              </label>
              <select
                value={dialect}
                onChange={(e) => setDialect(e.target.value as Dialect)}
                className="w-full min-h-[44px] px-3.5 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--primary)]"
              >
                {DIALECT_OPTIONS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {ar ? d.ar : d.en}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? (ar ? 'جاري الحفظ...' : 'Saving...') : ar ? 'حفظ التعديلات' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Role-Specific Read-Only Details */}
      {role === 'doctor' && doctorDoc && (
        <Card className="space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
            <h3 className="font-semibold text-base">
              {ar ? 'البيانات المهنية والاعتماد' : 'Professional Credentials'}
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--mute)]">{ar ? 'العيادة / المركز' : 'Clinic / Practice'}</div>
              <div className="font-medium mt-0.5">{doctorDoc.clinicName || '—'}</div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--mute)]">{ar ? 'رقم الترخيص' : 'License Number'}</div>
              <div className="font-code font-medium mt-0.5" dir="ltr">
                {doctorDoc.licenseNo || '—'}
              </div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--mute)]">{ar ? 'جهة الترخيص' : 'Licensing Authority'}</div>
              <div className="font-medium mt-0.5">{doctorDoc.authority || '—'}</div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--mute)]">{ar ? 'حالة الاعتماد' : 'Verification Status'}</div>
              <div className="font-medium mt-0.5 flex items-center gap-1.5">
                <span className={doctorDoc.status === 'verified' ? 'text-[var(--safe)]' : 'text-[var(--warm)]'}>
                  {doctorDoc.status === 'verified'
                    ? ar
                      ? 'موثّق ومعتمد'
                      : 'Verified'
                    : doctorDoc.status === 'pending'
                      ? ar
                        ? 'بانتظار الاعتماد'
                        : 'Pending verification'
                      : ar
                        ? 'مرفوض'
                        : 'Rejected'}
                </span>
                <span className="text-[var(--mute)]">· {countryLabel(doctorDoc.country)}</span>
              </div>
            </div>
          </div>
          <p className="text-xs text-[var(--mute)]">
            {ar
              ? 'لتحديث بيانات الترخيص أو اسم العيادة بعد الاعتماد، تواصل مع إدارة المنصة.'
              : 'To update verified license or clinic details, contact platform administration.'}
          </p>
        </Card>
      )}

      {role === 'admin' && (
        <Card className="space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
            <h3 className="font-semibold text-base">
              {ar ? 'صلاحيات الإدارة' : 'Administrator Access'}
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--mute)]">{ar ? 'المسمى الإداري' : 'Role Label'}</div>
              <div className="font-medium mt-0.5">
                {adminMember?.roleLabel ||
                  (isSuperAdmin
                    ? ar
                      ? 'المشرف الرئيسي للنظام'
                      : 'Primary Super Admin'
                    : ar
                      ? 'مسؤول تشغيل'
                      : 'Operations Admin')}
              </div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--mute)]">{ar ? 'حالة الحساب' : 'Status'}</div>
              <div className="font-medium text-[var(--safe)] mt-0.5">
                {adminMember?.status === 'revoked'
                  ? ar
                    ? 'موقوف'
                    : 'Revoked'
                  : ar
                    ? 'نشط'
                    : 'Active'}
              </div>
            </div>
          </div>
          <p className="text-xs text-[var(--mute)]">
            {ar
              ? 'حسابات الإدارة لا تعرض أي محتوى طبي خاص بالمرضى التزامًا بمعايير الخصوصية.'
              : 'Administrator accounts never display private clinical patient content.'}
          </p>
        </Card>
      )}

      {/* Account Security & Sign Out */}
      <Card className="space-y-3">
        <h3 className="font-semibold text-base">{ar ? 'الأمان والحساب' : 'Account & Security'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
            <div className="text-[11px] text-[var(--mute)]">{ar ? 'طريقة تسجيل الدخول' : 'Sign-in Method'}</div>
            <div className="font-medium mt-0.5">{signInMethodLabel}</div>
          </div>
          <div className="p-3 rounded-[12px] bg-[var(--bg)] border border-[var(--line)]">
            <div className="text-[11px] text-[var(--mute)]">{ar ? 'معرّف الحساب' : 'Account ID'}</div>
            <div className="font-code text-xs mt-1 truncate" dir="ltr" title={uid}>
              {uid || '—'}
            </div>
          </div>
        </div>
        <div className="pt-1 flex justify-end">
          <Button variant="secondary" onClick={onSignOut} className="text-[var(--danger)] hover:border-[var(--danger)]/50">
            <LogOut className="w-4 h-4" />
            <span>{ar ? 'تسجيل الخروج' : 'Sign out'}</span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
