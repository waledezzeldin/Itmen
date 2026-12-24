import React, { useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  Clock,
  HeartHandshake,
  Phone,
  LifeBuoy,
  Globe,
  Sun,
  CloudSun,
  Moon,
  Smartphone,
  KeyRound,
  AlertCircle,
  RefreshCw,
  Stethoscope,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  Info,
  ArrowLeft,
  ArrowRight,
  Building2,
  Mail,
  FileBadge,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  auth,
  ConfirmationResult,
  formatFirebaseAuthError,
  linkWithPhoneNumber,
  RecaptchaVerifier,
} from '../lib/firebase';
import {
  AuthApiError,
  checkPhoneBeforeOtpApi,
  formatAuthApiError,
  submitDoctorSignupRequestApi,
} from '../lib/authApi';
import {
  isSyntheticPhoneEmail,
  isValidE164Phone,
  isValidEmail,
  normalizeEmail,
  normalizePhoneE164Input,
} from '../shared/identity';
import { BUNDLED_SAFETY_CONFIG, CONSENT_VERSION, COUNTRY_META } from '../shared/safetyConfig';
import { setAddressForm, t } from '../shared/i18n';
import {
  AddressForm,
  CountryCode,
  Dialect,
  DoctorSignupRequest,
  Locale,
} from '../shared/types';
import { Button, Card, CheckinProgress } from '../components/ui';
import { PWAInstallButton } from '../components/PWAInstallButton';

const DIAL_PRESETS = [
  { code: '+20', labelAr: 'مصر (+20)', labelEn: 'Egypt (+20)' },
  { code: '+971', labelAr: 'الإمارات (+971)', labelEn: 'UAE (+971)' },
  { code: '+966', labelAr: 'السعودية (+966)', labelEn: 'KSA (+966)' },
  { code: '+', labelAr: 'دولة أخرى (+)', labelEn: 'Other (+)' },
] as const;

const DEFAULT_AUTHORITY_BY_COUNTRY: Record<CountryCode, { ar: string; en: string }> = {
  EG: { ar: 'نقابة أطباء مصر', en: 'Egyptian Medical Syndicate' },
  AE: { ar: 'هيئة الصحة (DHA / DOH)', en: 'UAE Health Authority (DHA / DOH)' },
  SA: { ar: 'الهيئة السعودية للتخصصات الصحية (SCFHS)', en: 'Saudi Commission for Health Specialties (SCFHS)' },
};

export function WelcomeScreen({
  locale,
  onToggleLocale,
  onSignInGoogle,
  onSignInPhonePassword,
  onSendPhoneOtp,
  onVerifyPhoneOtp,
  signingIn,
  authError,
  onClearAuthError,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  onSignInGoogle: () => void;
  onSignInPhonePassword: (e164Phone: string, password: string) => Promise<void>;
  onSendPhoneOtp: (e164Phone: string, verifier: RecaptchaVerifier) => Promise<ConfirmationResult>;
  onVerifyPhoneOtp: (
    confirmation: ConfirmationResult,
    otpCode: string,
    isResetPassword?: boolean
  ) => Promise<void>;
  signingIn: boolean;
  authError?: string;
  onClearAuthError?: () => void;
}) {
  const [viewMode, setViewMode] = useState<'login' | 'doctor_request'>('login');
  const [phoneAuthMode, setPhoneAuthMode] = useState<'password' | 'otp'>('password');
  const [isResetPasswordFlow, setIsResetPasswordFlow] = useState(false);
  const [dialCode, setDialCode] = useState<string>('+20');
  const [phoneInput, setPhoneInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [sentToPhone, setSentToPhone] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [localError, setLocalError] = useState('');
  const [switchedNotice, setSwitchedNotice] = useState('');
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaHostRef = useRef<HTMLDivElement | null>(null);

  // Doctor Signup Request Form State
  const [docName, setDocName] = useState('');
  const [docEmail, setDocEmail] = useState('');
  const [docCountry, setDocCountry] = useState<CountryCode>('EG');
  const [docDialCode, setDocDialCode] = useState<string>('+20');
  const [docPhoneInput, setDocPhoneInput] = useState('');
  const [docLicenseNo, setDocLicenseNo] = useState('');
  const [docAuthority, setDocAuthority] = useState(
    locale === 'ar' ? DEFAULT_AUTHORITY_BY_COUNTRY.EG.ar : DEFAULT_AUTHORITY_BY_COUNTRY.EG.en
  );
  const [docAuthorityEdited, setDocAuthorityEdited] = useState(false);
  const [docClinicName, setDocClinicName] = useState('');
  const [docSubmitting, setDocSubmitting] = useState(false);
  const [docError, setDocError] = useState('');
  const [submittedDoctorRequest, setSubmittedDoctorRequest] = useState<DoctorSignupRequest | null>(null);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  useEffect(() => {
    return () => {
      try {
        recaptchaRef.current?.clear();
      } catch {
        // Ignore cleanup errors on unmount
      }
      recaptchaRef.current = null;
      if (recaptchaHostRef.current) {
        recaptchaHostRef.current.innerHTML = '';
      }
    };
  }, []);

  const clearRecaptcha = () => {
    try {
      recaptchaRef.current?.clear();
    } catch {
      // Ignore clear error
    }
    recaptchaRef.current = null;
    if (recaptchaHostRef.current) {
      recaptchaHostRef.current.innerHTML = '';
    }
  };

  const handleRequestOtp = async () => {
    setLocalError('');
    setSwitchedNotice('');
    onClearAuthError?.();
    const e164 = normalizePhoneE164Input(dialCode, phoneInput);
    if (!isValidE164Phone(e164)) {
      setLocalError(
        locale === 'ar'
          ? 'اكتب رقم موبايل صحيح (مثال: 01012345678 لمصر أو الرقم كامل بكود الدولة).'
          : 'Enter a valid mobile number (e.g. 01012345678 for Egypt or full digits).'
      );
      return;
    }

    setSendingOtp(true);
    let sentViaFirebase = false;
    try {
      // CRITICAL: Check registration status BEFORE invoking Firebase Phone OTP
      const intent: 'signup' | 'reset' = isResetPasswordFlow ? 'reset' : 'signup';
      const preCheck = await checkPhoneBeforeOtpApi(e164, intent);

      if (!preCheck.canSendOtp) {
        if (preCheck.blockedReason === 'already_registered') {
          clearRecaptcha();
          setConfirmation(null);
          setOtpCode('');
          setPhoneAuthMode('password');
          setIsResetPasswordFlow(false);
          setSwitchedNotice(
            locale === 'ar'
              ? 'هذا الرقم مسجل بالفعل في النظام. تم تحويلك تلقائيًا لتسجيل الدخول بكلمة المرور بدون إرسال OTP — أدخل كلمة المرور أو اضغط «نسيت كلمة المرور؟».'
              : 'This phone number is already registered. You were routed straight to Password Sign-In without sending an OTP — enter your password or tap "Forgot password?".'
          );
          return;
        }
        if (preCheck.blockedReason === 'pending_doctor_request') {
          clearRecaptcha();
          setLocalError(
            locale === 'ar'
              ? 'يوجد طلب تسجيل طبيب قيد المراجعة من الإدارة لهذا الرقم. انتظر موافقة المسؤول أولًا قبل تفعيل الحساب.'
              : 'A Doctor Signup Request for this phone number is currently awaiting Admin approval. Please wait for approval before signing in.'
          );
          return;
        }
        if (preCheck.blockedReason === 'not_registered') {
          clearRecaptcha();
          setLocalError(
            locale === 'ar'
              ? 'هذا الرقم غير مسجل بعد في النظام. اختر «أول مرة (OTP)» لإنشاء حساب جديد.'
              : 'This phone number is not registered yet. Switch to "First Time (OTP)" to create a new account.'
          );
          return;
        }
      }

      clearRecaptcha();
      const host = recaptchaHostRef.current;
      if (!host) {
        throw new Error('reCAPTCHA container not ready');
      }
      const mountEl = document.createElement('div');
      host.appendChild(mountEl);
      const verifier = new RecaptchaVerifier(auth, mountEl, {
        size: 'invisible',
      });
      recaptchaRef.current = verifier;
      sentViaFirebase = true;
      const res = await onSendPhoneOtp(e164, verifier);
      setConfirmation(res);
      setSentToPhone(e164);
      setOtpCode('');
      setResendSeconds(60);
    } catch (e) {
      clearRecaptcha();
      if (e instanceof AuthApiError) {
        setLocalError(formatAuthApiError(e, locale));
      } else if (!sentViaFirebase) {
        setLocalError(formatFirebaseAuthError(e, locale, 'phone'));
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handlePasswordSignIn = async () => {
    setLocalError('');
    setSwitchedNotice('');
    onClearAuthError?.();
    const e164 = normalizePhoneE164Input(dialCode, phoneInput);
    if (!isValidE164Phone(e164)) {
      setLocalError(
        locale === 'ar'
          ? 'اكتب رقم موبايل صحيح (مثال: 01012345678 لمصر أو الرقم كامل بكود الدولة).'
          : 'Enter a valid mobile number (e.g. 01012345678 for Egypt or full digits).'
      );
      return;
    }
    if (passwordInput.length < 6) {
      setLocalError(
        locale === 'ar'
          ? 'أدخل كلمة المرور (6 أحرف أو أرقام على الأقل).'
          : 'Enter your password (at least 6 characters).'
      );
      return;
    }
    await onSignInPhonePassword(e164, passwordInput);
  };

  const handleConfirmOtp = async () => {
    if (!confirmation) return;
    setLocalError('');
    onClearAuthError?.();
    const cleanOtp = otpCode.replace(/[^\d]/g, '');
    if (cleanOtp.length !== 6) {
      setLocalError(
        locale === 'ar'
          ? 'أدخل رمز التحقق المكوّن من 6 أرقام.'
          : 'Please enter the 6-digit verification code.'
      );
      return;
    }
    await onVerifyPhoneOtp(confirmation, cleanOtp, isResetPasswordFlow);
  };

  const handleDoctorCountrySelect = (c: CountryCode) => {
    setDocCountry(c);
    setDocDialCode(COUNTRY_META[c].dialCode);
    if (!docAuthorityEdited) {
      setDocAuthority(
        locale === 'ar' ? DEFAULT_AUTHORITY_BY_COUNTRY[c].ar : DEFAULT_AUTHORITY_BY_COUNTRY[c].en
      );
    }
  };

  const handleSubmitDoctorRequest = async () => {
    setDocError('');
    const cleanName = docName.trim();
    const cleanEmail = normalizeEmail(docEmail);
    const e164Phone = normalizePhoneE164Input(docDialCode, docPhoneInput);
    const cleanLicense = docLicenseNo.trim();
    const cleanAuthority = docAuthority.trim();
    const cleanClinic = docClinicName.trim();

    if (cleanName.length < 2) {
      setDocError(locale === 'ar' ? 'أدخل الاسم الكامل للطبيب.' : 'Please enter your full name.');
      return;
    }
    if (!isValidEmail(cleanEmail) || isSyntheticPhoneEmail(cleanEmail)) {
      setDocError(
        locale === 'ar'
          ? 'أدخل بريد إلكتروني صحيح (يُستخدم لاحقًا عند تسجيل الدخول كطبيب).'
          : 'Enter a valid email address (used later for Doctor sign-in).'
      );
      return;
    }
    if (!isValidE164Phone(e164Phone)) {
      setDocError(
        locale === 'ar'
          ? 'أدخل رقم موبايل صحيح بكود الدولة.'
          : 'Enter a valid mobile phone number with country code.'
      );
      return;
    }
    if (cleanLicense.length < 2) {
      setDocError(
        locale === 'ar' ? 'أدخل رقم الترخيص الطبي.' : 'Medical license number is required.'
      );
      return;
    }
    if (cleanAuthority.length < 2) {
      setDocError(
        locale === 'ar' ? 'أدخل الجهة المانحة للترخيص.' : 'Issuing authority is required.'
      );
      return;
    }
    if (cleanClinic.length < 2) {
      setDocError(
        locale === 'ar' ? 'أدخل اسم العيادة أو المستشفى.' : 'Clinic or hospital name is required.'
      );
      return;
    }

    setDocSubmitting(true);
    try {
      const res = await submitDoctorSignupRequestApi({
        displayName: cleanName,
        email: cleanEmail,
        phone: e164Phone,
        country: docCountry,
        licenseNo: cleanLicense,
        authority: cleanAuthority,
        clinicName: cleanClinic,
      });
      setSubmittedDoctorRequest(res.request);
    } catch (e) {
      setDocError(formatAuthApiError(e, locale));
    } finally {
      setDocSubmitting(false);
    }
  };

  const visibleError = localError || authError;
  const BackChevron = locale === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--bg)] text-[var(--ink)] p-5 sm:p-6">
      <div className="max-w-3xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src="/app-icon-mark.png?v=3"
            alt={t(locale, 'appName')}
            className="w-9 h-9 rounded-xl bg-[var(--sand-card)] ring-1 ring-[var(--line)] object-cover shrink-0"
          />
          <span className="text-xl font-bold tracking-tight text-[var(--primary)]">
            {t(locale, 'appName')}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleLocale}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-[var(--line)] bg-[var(--surface)] text-sm font-medium cursor-pointer hover:border-[var(--primary)]/50 transition-colors"
        >
          <Globe className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
          <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
        </button>
      </div>

      <main className="max-w-xl w-full mx-auto py-8 sm:py-10 space-y-6">
        <div
          className="rounded-[28px] border border-[var(--line)] p-6 sm:p-8 space-y-4"
          style={{
            background:
              'linear-gradient(145deg, var(--primary-soft) 0%, var(--surface) 52%, var(--warm-soft) 100%)',
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-[32px] sm:text-[40px] font-bold leading-[1.2] text-balance text-[var(--ink)]">
              {t(locale, 'appName')} —{' '}
              {locale === 'ar' ? 'دايرة رعاية يومية' : 'Your daily care circle'}
            </h1>
            <img
              src="/app-icon-mark.png?v=3"
              alt={t(locale, 'appName')}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[var(--sand-card)] shadow-sm ring-1 ring-[var(--line)] object-cover shrink-0"
            />
          </div>
          <p className="text-[18px] text-[var(--ink-2)] leading-relaxed">{t(locale, 'S01_tagline')}</p>
        </div>

        {viewMode === 'doctor_request' ? (
          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-[12px] bg-[var(--sage-soft)] text-[var(--sage)] flex items-center justify-center shrink-0">
                  <Stethoscope className="w-5 h-5" strokeWidth={1.85} />
                </div>
                <div>
                  <h2 className="text-base font-bold">
                    {locale === 'ar' ? 'طلب تسجيل طبيب جديد' : 'Doctor Signup Request'}
                  </h2>
                  <p className="text-xs text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'يتم مراجعة الطلب من الإدارة لإضافة بريدك ورقمك كحساب طبيب معتمد'
                      : 'Reviewed by Admin to provision your verified Doctor email & mobile number'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setViewMode('login');
                  setDocError('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)] px-3 py-1.5 rounded-full border border-[var(--line)] bg-[var(--bg)] hover:border-[var(--primary)]/50 cursor-pointer shrink-0"
              >
                <BackChevron className="w-3.5 h-3.5" />
                <span>{locale === 'ar' ? 'العودة للدخول' : 'Back to Login'}</span>
              </button>
            </div>

            {submittedDoctorRequest ? (
              <div className="space-y-4 pt-1">
                <div className="p-4 rounded-[16px] bg-[var(--safe-soft)]/60 border border-[var(--safe)]/35 space-y-2.5">
                  <div className="flex items-center gap-2 font-bold text-[var(--safe)]">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>
                      {locale === 'ar'
                        ? 'تم إرسال طلب تسجيل الطبيب بنجاح!'
                        : 'Doctor Signup Request Submitted!'}
                    </span>
                  </div>
                  <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                    {locale === 'ar'
                      ? 'تم تسجيل طلبك بانتظار موافقة مسؤول النظام. فور الاعتماد، سجّل الدخول مباشرة من الشاشة الرئيسية باستخدام هذا البريد الإلكتروني أو رقم الموبايل وسيتم توجيهك فورًا لبوابة الطبيب.'
                      : 'Your application is awaiting Admin review. Once approved, sign in from the main login screen with this email or mobile number and you will be routed directly into the Doctor Portal.'}
                  </p>
                  <div className="text-xs bg-[var(--surface)] rounded-[12px] border border-[var(--line)] p-3 space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'رقم الطلب:' : 'Reference:'}</span>
                      <span className="font-code font-semibold" dir="ltr">{submittedDoctorRequest.id}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'البريد:' : 'Email:'}</span>
                      <span className="font-code" dir="ltr">{submittedDoctorRequest.email}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'الموبايل:' : 'Phone:'}</span>
                      <span className="font-code" dir="ltr">{submittedDoctorRequest.phone}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--mute)]">{locale === 'ar' ? 'الترخيص:' : 'License:'}</span>
                      <span className="font-code" dir="ltr">{submittedDoctorRequest.licenseNo}</span>
                    </div>
                  </div>
                </div>

                <Button
                  variant="primary"
                  className="w-full min-h-[48px]"
                  onClick={() => {
                    setSubmittedDoctorRequest(null);
                    setDocName('');
                    setDocEmail('');
                    setDocPhoneInput('');
                    setDocLicenseNo('');
                    setDocClinicName('');
                    setViewMode('login');
                  }}
                >
                  {locale === 'ar' ? 'العودة إلى شاشة تسجيل الدخول' : 'Return to Sign In'}
                </Button>
              </div>
            ) : (
              <div className="space-y-3.5 pt-1">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--ink-2)]">
                    {locale === 'ar' ? 'الاسم الكامل للطبيب / المعالج' : 'Doctor / Therapist Full Name'}
                  </label>
                  <input
                    type="text"
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    maxLength={80}
                    placeholder={locale === 'ar' ? 'مثال: د. أحمد محمود' : 'e.g. Dr. Ahmed Mahmoud'}
                    className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--ink-2)] flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[var(--mute)]" />
                    <span>{locale === 'ar' ? 'البريد الإلكتروني المهني / Google' : 'Email Address (used for Doctor sign-in)'}</span>
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={docEmail}
                    onChange={(e) => setDocEmail(e.target.value)}
                    maxLength={120}
                    placeholder="doctor@clinic.com"
                    className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--ink-2)]">
                    {locale === 'ar' ? 'الدولة' : 'Country'}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['EG', 'AE', 'SA'] as CountryCode[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => handleDoctorCountrySelect(c)}
                        className={`min-h-[42px] rounded-[12px] border text-xs font-semibold cursor-pointer transition-colors ${
                          docCountry === c
                            ? 'bg-[var(--sage-soft)] border-[var(--sage)] text-[var(--ink)]'
                            : 'bg-[var(--bg)] border-[var(--line)] text-[var(--ink-2)]'
                        }`}
                      >
                        {locale === 'ar' ? COUNTRY_META[c].nameAr : COUNTRY_META[c].nameEn}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--ink-2)]">
                    {locale === 'ar' ? 'رقم الموبايل الفريد' : 'Unique Mobile Phone Number'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                      value={docDialCode}
                      onChange={(e) => setDocDialCode(e.target.value)}
                      className="sm:col-span-5 min-h-[46px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-xs font-medium"
                    >
                      {DIAL_PRESETS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {locale === 'ar' ? p.labelAr : p.labelEn}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      value={docPhoneInput}
                      onChange={(e) => setDocPhoneInput(e.target.value)}
                      placeholder={docDialCode === '+20' ? '01012345678' : '501234567'}
                      className="sm:col-span-7 min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                    />
                  </div>
                  <p className="text-[11px] text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'لا يمكن استخدام نفس رقم الموبايل أو البريد لحساب عميل أو مسؤول آخر.'
                      : 'Phone and email must be dedicated and not registered to any Client or Admin account.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[var(--ink-2)] flex items-center gap-1.5">
                      <FileBadge className="w-3.5 h-3.5 text-[var(--mute)]" />
                      <span>{locale === 'ar' ? 'رقم الترخيص الطبي' : 'License Number'}</span>
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={docLicenseNo}
                      onChange={(e) => setDocLicenseNo(e.target.value)}
                      maxLength={40}
                      placeholder="EG-PSY-48219"
                      className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] font-code text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[var(--ink-2)]">
                      {locale === 'ar' ? 'الجهة المانحة للترخيص' : 'Issuing Authority'}
                    </label>
                    <input
                      type="text"
                      value={docAuthority}
                      onChange={(e) => {
                        setDocAuthorityEdited(true);
                        setDocAuthority(e.target.value);
                      }}
                      maxLength={80}
                      className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--ink-2)] flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[var(--mute)]" />
                    <span>{locale === 'ar' ? 'اسم العيادة أو المستشفى' : 'Clinic / Hospital Name'}</span>
                  </label>
                  <input
                    type="text"
                    value={docClinicName}
                    onChange={(e) => setDocClinicName(e.target.value)}
                    maxLength={100}
                    placeholder={locale === 'ar' ? 'عيادة السلام للصحة النفسية' : 'Al-Salam Mental Health Clinic'}
                    className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                  />
                </div>

                {docError && (
                  <div className="flex items-start gap-2.5 p-3 rounded-[14px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)] leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.85} />
                    <span>{docError}</span>
                  </div>
                )}

                <Button
                  variant="primary"
                  className="w-full min-h-[50px]"
                  disabled={docSubmitting}
                  onClick={handleSubmitDoctorRequest}
                >
                  {docSubmitting
                    ? t(locale, 'loading')
                    : locale === 'ar'
                    ? 'إرسال طلب التسجيل للاعتماد'
                    : 'Submit Doctor Signup Request'}
                </Button>
              </div>
            )}
          </Card>
        ) : (
          <>
            {/* Unified Single Login Card: Phone Password / Pre-checked OTP + Google Sign-In */}
            <Card className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  {phoneAuthMode === 'password' ? (
                    <Lock className="w-4 h-4" strokeWidth={1.9} />
                  ) : (
                    <Smartphone className="w-4 h-4" strokeWidth={1.9} />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-bold">
                    {phoneAuthMode === 'password'
                      ? locale === 'ar'
                        ? 'تسجيل الدخول الموحد'
                        : 'Sign In'
                      : isResetPasswordFlow
                      ? locale === 'ar'
                        ? 'استعادة كلمة المرور عبر OTP'
                        : 'Reset Password via One-Time OTP'
                      : locale === 'ar'
                      ? 'إنشاء حساب أو تفعيل الرقم (OTP)'
                      : 'New Account Verification (OTP)'}
                  </h2>
                  <p className="text-xs text-[var(--mute)]">
                    {locale === 'ar'
                      ? 'يتعرّف النظام تلقائيًا على نوع حسابك (عميل / طبيب / مسؤول) من بريدك أو رقم موبايلك'
                      : 'Your role is detected automatically from your verified email or phone number'}
                  </p>
                </div>
              </div>

              {/* Toggle between Password Login & First-Time OTP */}
              <div className="grid grid-cols-2 p-1 rounded-[12px] bg-[var(--bg)] border border-[var(--line)] gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setPhoneAuthMode('password');
                    setIsResetPasswordFlow(false);
                    setConfirmation(null);
                    setLocalError('');
                    setSwitchedNotice('');
                    onClearAuthError?.();
                    clearRecaptcha();
                  }}
                  className={`py-2 px-3 rounded-[9px] text-xs font-semibold cursor-pointer transition-colors ${
                    phoneAuthMode === 'password'
                      ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                      : 'text-[var(--ink-2)]'
                  }`}
                >
                  {locale === 'ar' ? 'دخول بكلمة المرور' : 'Password Login'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhoneAuthMode('otp');
                    setIsResetPasswordFlow(false);
                    setConfirmation(null);
                    setLocalError('');
                    setSwitchedNotice('');
                    onClearAuthError?.();
                  }}
                  className={`py-2 px-3 rounded-[9px] text-xs font-semibold cursor-pointer transition-colors ${
                    phoneAuthMode === 'otp'
                      ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                      : 'text-[var(--ink-2)]'
                  }`}
                >
                  {locale === 'ar' ? 'أول مرة (OTP)' : 'First Time (OTP)'}
                </button>
              </div>

              {switchedNotice && (
                <div className="flex items-start gap-2.5 p-3 rounded-[14px] bg-[var(--primary-soft)]/70 border border-[var(--primary)]/35 text-xs text-[var(--ink)] leading-relaxed">
                  <Info className="w-4 h-4 text-[var(--primary)] shrink-0 mt-0.5" strokeWidth={1.85} />
                  <span>{switchedNotice}</span>
                </div>
              )}

              {phoneAuthMode === 'password' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <select
                      value={dialCode}
                      onChange={(e) => setDialCode(e.target.value)}
                      aria-label={locale === 'ar' ? 'كود الدولة' : 'Country dial code'}
                      className="sm:col-span-5 min-h-[48px] px-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] text-sm font-medium"
                    >
                      {DIAL_PRESETS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {locale === 'ar' ? p.labelAr : p.labelEn}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      value={phoneInput}
                      onChange={(e) => {
                        setPhoneInput(e.target.value);
                        if (switchedNotice) setSwitchedNotice('');
                      }}
                      placeholder={dialCode === '+20' ? '01012345678' : dialCode === '+' ? '201012345678' : '501234567'}
                      className="sm:col-span-7 min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] font-code text-base"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--mute)] absolute top-1/2 -translate-y-1/2 start-3.5" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !signingIn) {
                          handlePasswordSignIn();
                        }
                      }}
                      placeholder={locale === 'ar' ? 'كلمة المرور' : 'Password'}
                      className="w-full min-h-[48px] ps-10 pe-11 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] text-base"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 -translate-y-1/2 end-3 text-[var(--mute)] hover:text-[var(--ink)] cursor-pointer p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <Button
                    variant="primary"
                    className="w-full min-h-[50px] text-[16px]"
                    disabled={signingIn}
                    onClick={handlePasswordSignIn}
                  >
                    {signingIn
                      ? t(locale, 'loading')
                      : locale === 'ar'
                      ? 'تسجيل الدخول'
                      : 'Sign In'}
                  </Button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneAuthMode('otp');
                        setIsResetPasswordFlow(false);
                        setLocalError('');
                        setSwitchedNotice('');
                        onClearAuthError?.();
                      }}
                      className="text-[var(--primary)] font-medium cursor-pointer"
                    >
                      {locale === 'ar' ? 'مستخدم جديد؟ تفعيل الرقم عبر OTP' : 'New number? Verify once with OTP'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneAuthMode('otp');
                        setIsResetPasswordFlow(true);
                        setLocalError('');
                        setSwitchedNotice('');
                        onClearAuthError?.();
                      }}
                      className="text-[var(--mute)] hover:text-[var(--primary)] cursor-pointer"
                    >
                      {locale === 'ar' ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                    </button>
                  </div>
                </div>
              ) : !confirmation ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <select
                      value={dialCode}
                      onChange={(e) => setDialCode(e.target.value)}
                      aria-label={locale === 'ar' ? 'كود الدولة' : 'Country dial code'}
                      className="sm:col-span-5 min-h-[48px] px-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] text-sm font-medium"
                    >
                      {DIAL_PRESETS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {locale === 'ar' ? p.labelAr : p.labelEn}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !sendingOtp && !signingIn) {
                          handleRequestOtp();
                        }
                      }}
                      placeholder={dialCode === '+20' ? '01012345678' : dialCode === '+' ? '201012345678' : '501234567'}
                      className="sm:col-span-7 min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] font-code text-base"
                    />
                  </div>
                  <p className="text-[11px] text-[var(--mute)]">
                    {isResetPasswordFlow
                      ? locale === 'ar'
                        ? 'سيتم التحقق من وجود حسابك أولًا ثم إرسال رمز OTP لإعادة تعيين كلمة المرور.'
                        : 'We will verify your registered number before sending an OTP to reset your password.'
                      : locale === 'ar'
                      ? 'يتم التحقق تلقائيًا قبل إرسال OTP: إذا كان الرقم مسجلًا بالفعل فستُحوّل فورًا لتسجيل الدخول بكلمة المرور.'
                      : 'Checked automatically before sending SMS: existing numbers route straight to Password Sign-In without sending OTP.'}
                  </p>
                  <Button
                    variant="primary"
                    className="w-full min-h-[50px] text-[16px]"
                    disabled={sendingOtp || signingIn}
                    onClick={handleRequestOtp}
                  >
                    {sendingOtp
                      ? t(locale, 'loading')
                      : locale === 'ar'
                      ? 'إرسال رمز التحقق (OTP)'
                      : 'Send OTP Code'}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-2)] bg-[var(--bg)] px-3.5 py-2.5 rounded-[12px] border border-[var(--line)]">
                    <span>
                      {locale === 'ar' ? 'تم إرسال الرمز إلى:' : 'Code sent to:'}{' '}
                      <strong className="font-code" dir="ltr">
                        {sentToPhone}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmation(null);
                        setOtpCode('');
                        setLocalError('');
                        onClearAuthError?.();
                        clearRecaptcha();
                      }}
                      className="text-[var(--primary)] font-semibold cursor-pointer"
                    >
                      {locale === 'ar' ? 'تغيير الرقم' : 'Change'}
                    </button>
                  </div>

                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[var(--mute)] absolute top-1/2 -translate-y-1/2 start-3.5" />
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      dir="ltr"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !signingIn) {
                          handleConfirmOtp();
                        }
                      }}
                      placeholder="••••••"
                      className="w-full min-h-[52px] ps-10 pe-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] font-code text-xl tracking-[0.35em] text-center"
                    />
                  </div>

                  <Button
                    variant="primary"
                    className="w-full min-h-[50px] text-[16px]"
                    disabled={signingIn || sendingOtp}
                    onClick={handleConfirmOtp}
                  >
                    {signingIn
                      ? t(locale, 'loading')
                      : locale === 'ar'
                      ? 'تأكيد الرمز والمتابعة'
                      : 'Verify OTP & Continue'}
                  </Button>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={resendSeconds > 0 || sendingOtp}
                      onClick={handleRequestOtp}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--primary)] disabled:text-[var(--mute)] cursor-pointer disabled:cursor-default"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        {resendSeconds > 0
                          ? locale === 'ar'
                            ? `إعادة الإرسال بعد ${resendSeconds} ثانية`
                            : `Resend code in ${resendSeconds}s`
                          : locale === 'ar'
                          ? 'إعادة إرسال الرمز'
                          : 'Resend OTP code'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div ref={recaptchaHostRef} />

              {visibleError && (
                <div className="flex items-start gap-2.5 p-3 rounded-[14px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)] leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.85} />
                  <span>{visibleError}</span>
                </div>
              )}

              <div className="relative py-1 flex items-center gap-3">
                <div className="h-px flex-1 bg-[var(--line)]" />
                <span className="text-xs text-[var(--mute)]">{locale === 'ar' ? 'أو' : 'or'}</span>
                <div className="h-px flex-1 bg-[var(--line)]" />
              </div>

              <Button
                variant="secondary"
                className="w-full min-h-[48px]"
                disabled={signingIn || sendingOtp}
                onClick={onSignInGoogle}
              >
                {signingIn ? t(locale, 'loading') : t(locale, 'S01_ctaStart')}
              </Button>
              <PWAInstallButton locale={locale} variant="ghost" className="w-full" />
            </Card>

            {/* Separate CTA for Healthcare Clinicians (Admin-Approved Doctor Signup Request) */}
            <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-[var(--sage)]/35 bg-[var(--sage-soft)]/30">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-[12px] bg-[var(--sage-soft)] text-[var(--sage)] flex items-center justify-center shrink-0 mt-0.5">
                  <Stethoscope className="w-5 h-5" strokeWidth={1.85} />
                </div>
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-[var(--ink)]">
                    {locale === 'ar' ? 'هل أنت طبيب نفسي أو معالج؟' : 'Are you a Psychiatrist or Therapist?'}
                  </div>
                  <p className="text-xs text-[var(--ink-2)] leading-relaxed">
                    {locale === 'ar'
                      ? 'قدّم طلب تسجيل طبيب لاعتماد بريدك ورقمك من الإدارة بدل التسجيل كعميل.'
                      : 'Submit a Doctor Signup Request for Admin approval to register your email & mobile as a Doctor.'}
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                className="shrink-0 min-h-[44px] border-[var(--sage)]/45 text-[var(--ink)]"
                onClick={() => {
                  setLocalError('');
                  setSwitchedNotice('');
                  onClearAuthError?.();
                  setViewMode('doctor_request');
                }}
              >
                <Stethoscope className="w-4 h-4 text-[var(--sage)]" strokeWidth={1.85} />
                <span>{locale === 'ar' ? 'طلب تسجيل طبيب' : 'Doctor Signup Request'}</span>
              </Button>
            </Card>
          </>
        )}

        <Card className="space-y-3.5">
          <div className="flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" strokeWidth={1.85} />
            </div>
            <p className="text-sm text-[var(--ink)] pt-1.5">{t(locale, 'S01_b1')}</p>
          </div>
          <div className="flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-[12px] bg-[var(--lavender-soft)] text-[var(--lavender)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" strokeWidth={1.85} />
            </div>
            <p className="text-sm text-[var(--ink)] pt-1.5">{t(locale, 'S01_b2')}</p>
          </div>
          <div className="flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-[12px] bg-[var(--warm-soft)] text-[var(--warm)] flex items-center justify-center shrink-0">
              <HeartHandshake className="w-4 h-4" strokeWidth={1.85} />
            </div>
            <p className="text-sm text-[var(--ink)] pt-1.5">{t(locale, 'S01_b3')}</p>
          </div>
        </Card>
      </main>

      <footer className="max-w-3xl w-full mx-auto text-center text-xs text-[var(--mute)] pb-4">
        {t(locale, 'notEmergencyFooter')}
      </footer>
    </div>
  );
}

export function OnboardingWizard({
  initialName,
  initialLocale,
  onComplete,
}: {
  initialName: string;
  initialLocale: Locale;
  onComplete: (data: {
    displayName: string;
    locale: Locale;
    dialect: Dialect;
    country: CountryCode;
    checkinTime: string;
    reminderEnabled: boolean;
    consentVersion: number;
    ageConfirmed18: true;
    addressForm: AddressForm;
  }) => Promise<void>;
}) {
  const [step, setStep] = useState<'dialect' | 'address' | 'consent' | 'safety' | 'time'>('dialect');
  const [addressForm, setAddressFormChoice] = useState<AddressForm | null>(null);
  // Later steps already speak to the user in the form they picked.
  setAddressForm(addressForm ?? 'unspecified');
  const [dialect, setDialect] = useState<Dialect>(initialLocale === 'ar' ? 'egyptian' : 'english');
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [displayName, setDisplayName] = useState(initialName.split(' ')[0] || '');
  const [country, setCountry] = useState<CountryCode>('EG');
  const [agreed, setAgreed] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [checkinTime, setCheckinTime] = useState('21:00');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const STEP_ORDER = ['dialect', 'address', 'consent', 'safety', 'time'] as const;
  const stepIndex = STEP_ORDER.indexOf(step);

  const dialects: {
    id: Dialect;
    label: string;
    sample: string;
    targetLocale: Locale;
    softVar: string;
    accentVar: string;
  }[] = [
    {
      id: 'egyptian',
      label: 'مصري',
      sample: 'أهلًا، عامل إيه النهارده؟',
      targetLocale: 'ar',
      softVar: 'var(--primary-soft)',
      accentVar: 'var(--primary)',
    },
    {
      id: 'gulf',
      label: 'خليجي',
      sample: 'هلا والله، شلونك اليوم؟',
      targetLocale: 'ar',
      softVar: 'var(--warm-soft)',
      accentVar: 'var(--warm)',
    },
    {
      id: 'msa',
      label: 'عربي فصحى',
      sample: 'مرحبًا، كيف حالك اليوم؟',
      targetLocale: 'ar',
      softVar: 'var(--sage-soft)',
      accentVar: 'var(--sage)',
    },
    {
      id: 'english',
      label: 'English',
      sample: 'Hi there, how are you feeling today?',
      targetLocale: 'en',
      softVar: 'var(--lavender-soft)',
      accentVar: 'var(--lavender)',
    },
  ];

  const cfg = BUNDLED_SAFETY_CONFIG[country];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-5 sm:p-6">
      <div className="max-w-lg w-full space-y-6">
        <div className="flex items-center justify-between">
          <CheckinProgress current={stepIndex} total={STEP_ORDER.length} locale={locale} />
          <span className="text-xs font-medium text-[var(--mute)] tabular-nums">
            {stepIndex + 1}/{STEP_ORDER.length}
          </span>
        </div>

        {step === 'dialect' && (
          <div className="space-y-6">
            <h1 className="text-[26px] font-bold text-balance">{t(locale, 'S04_title')}</h1>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {dialects.map((d) => {
                const selected = dialect === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setDialect(d.id);
                      setLocale(d.targetLocale);
                    }}
                    style={
                      selected
                        ? { backgroundColor: d.softVar, borderColor: d.accentVar }
                        : undefined
                    }
                    className={`p-4 rounded-[18px] border text-start cursor-pointer active:scale-[0.98] transition-all duration-150 ${
                      selected
                        ? 'font-medium'
                        : 'bg-[var(--surface)] border-[var(--line)] hover:border-[var(--primary)]/50'
                    }`}
                  >
                    <div
                      className="font-semibold text-[16px]"
                      style={selected ? { color: d.accentVar } : undefined}
                    >
                      {d.label}
                    </div>
                    <div className="text-sm text-[var(--ink-2)] mt-1">{d.sample}</div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[var(--ink)]">
                {t(locale, 'S04_nameLabel')}
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={60}
                className="w-full min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
              />
              <p className="text-xs text-[var(--mute)]">{t(locale, 'S04_nameHint')}</p>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[var(--ink)]">
                {t(locale, 'S04_countryLabel')}
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {(['EG', 'AE', 'SA'] as CountryCode[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCountry(c)}
                    className={`min-h-[48px] rounded-[14px] border text-sm font-medium cursor-pointer active:scale-[0.98] transition-all ${
                      country === c
                        ? 'bg-[var(--sky-soft)] border-[var(--sky)] text-[var(--ink)] font-semibold'
                        : 'bg-[var(--surface)] border-[var(--line)]'
                    }`}
                  >
                    {locale === 'ar' ? COUNTRY_META[c].nameAr : COUNTRY_META[c].nameEn}
                  </button>
                ))}
              </div>
            </div>

            <Button
              variant="primary"
              className="w-full"
              disabled={!displayName.trim()}
              onClick={() => setStep('address')}
            >
              {t(locale, 'S04_continue', 'unspecified')}
            </Button>
          </div>
        )}

        {step === 'address' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <h1 className="text-[26px] font-bold text-balance">{t(locale, 'S04b_title', 'unspecified')}</h1>
              <p className="text-sm text-[var(--ink-2)] leading-relaxed">{t(locale, 'S04b_sub')}</p>
            </div>
            <div className="grid gap-3" role="radiogroup" aria-label={t(locale, 'S04b_title', 'unspecified')}>
              {(
                [
                  { id: 'female', key: 'S04b_female', soft: 'var(--lavender-soft)', accent: 'var(--lavender)' },
                  { id: 'male', key: 'S04b_male', soft: 'var(--sky-soft)', accent: 'var(--sky)' },
                  { id: 'unspecified', key: 'S04b_unspecified', soft: 'var(--sage-soft)', accent: 'var(--sage)' },
                ] as const
              ).map((opt) => {
                const selected = addressForm === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setAddressFormChoice(opt.id)}
                    style={selected ? { backgroundColor: opt.soft, borderColor: opt.accent } : undefined}
                    className={`min-h-[56px] px-4 rounded-[18px] border text-start text-[16px] cursor-pointer active:scale-[0.98] transition-all ${
                      selected ? 'font-semibold' : 'bg-[var(--surface)] border-[var(--line)] hover:border-[var(--primary)]/50'
                    }`}
                  >
                    {t(locale, opt.key, 'unspecified')}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[var(--mute)] leading-relaxed">{t(locale, 'S04b_note')}</p>
            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => setStep('dialect')}>
                {t(locale, 'back')}
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                disabled={!addressForm}
                onClick={() => setStep('consent')}
              >
                {t(locale, 'S04_continue')}
              </Button>
            </div>
          </div>
        )}

        {step === 'consent' && (
          <div className="space-y-6">
            <h1 className="text-[26px] font-bold text-balance">{t(locale, 'S05_title')}</h1>
            <Card
              className="space-y-4"
              style={{
                background:
                  'linear-gradient(155deg, var(--lavender-soft) 0%, var(--surface) 60%)',
              }}
            >
              <p className="text-[16px] leading-relaxed">{t(locale, 'S05_summary')}</p>
              <div className="pt-3 border-t border-[var(--line)] space-y-1">
                <div className="font-semibold text-[15px] text-[var(--lavender)]">
                  {t(locale, 'S05_aiTitle')}
                </div>
                <p className="text-sm text-[var(--ink-2)] leading-relaxed">{t(locale, 'S05_aiBody')}</p>
              </div>
              <p className="text-xs text-[var(--mute)]">{t(locale, 'S05_note')}</p>
            </Card>

            <label
              className={`flex items-start gap-3 p-4 rounded-[18px] border cursor-pointer transition-colors ${
                agreed
                  ? 'bg-[var(--sage-soft)] border-[var(--sage)]'
                  : 'bg-[var(--surface)] border-[var(--line)]'
              }`}
            >
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-[var(--sage)]"
              />
              <span className="text-sm text-[var(--ink)] leading-relaxed">{t(locale, 'S05_checkbox')}</span>
            </label>

            {/* 18+ confirmation (open issue 1: AI provider terms exclude under-18 users) */}
            <div className="space-y-2">
              <label
                className={`flex items-start gap-3 p-4 rounded-[18px] border cursor-pointer transition-colors ${
                  ageConfirmed
                    ? 'bg-[var(--sage-soft)] border-[var(--sage)]'
                    : 'bg-[var(--surface)] border-[var(--line)]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={(e) => setAgeConfirmed(e.target.checked)}
                  className="w-5 h-5 mt-0.5 accent-[var(--sage)]"
                />
                <span className="text-sm text-[var(--ink)] leading-relaxed">{t(locale, 'S05_age')}</span>
              </label>
              <p className="text-xs text-[var(--mute)] leading-relaxed px-1">{t(locale, 'S05_ageNote')}</p>
            </div>

            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => setStep('address')}>
                {t(locale, 'back')}
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                disabled={!agreed || !ageConfirmed}
                onClick={() => setStep('safety')}
              >
                {t(locale, 'S05_agree')}
              </Button>
            </div>
          </div>
        )}

        {step === 'safety' && (
          <div className="space-y-6">
            <div className="w-12 h-12 rounded-[16px] bg-[var(--warm-soft)] text-[var(--warm)] flex items-center justify-center">
              <LifeBuoy className="w-6 h-6" strokeWidth={1.85} />
            </div>
            <h1 className="text-[26px] font-bold text-balance">{t(locale, 'S06_title')}</h1>
            <p className="text-[17px] text-[var(--ink-2)] leading-relaxed">{t(locale, 'S06_body')}</p>

            <Card className="space-y-3">
              <div className="text-sm text-[var(--mute)]">
                {locale === 'ar' ? COUNTRY_META[country].nameAr : COUNTRY_META[country].nameEn}
              </div>
              <a
                href={`tel:${cfg.emergencyAmbulance}`}
                className="w-full min-h-[56px] rounded-[16px] bg-[var(--danger)] text-white font-semibold px-4 flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  <Phone className="w-5 h-5" strokeWidth={1.75} />
                  <span>{t(locale, 'S20_callEmergency')}</span>
                </span>
                <span className="font-code text-lg" dir="ltr">
                  {cfg.emergencyAmbulance}
                </span>
              </a>
              <p className="text-xs text-[var(--mute)] pt-1">{t(locale, 'S06_helpNote')}</p>
            </Card>

            <Button variant="primary" className="w-full" onClick={() => setStep('time')}>
              {t(locale, 'S06_understood')}
            </Button>
          </div>
        )}

        {step === 'time' && (
          <div className="space-y-6">
            <h1 className="text-[26px] font-bold text-balance">{t(locale, 'S07_title')}</h1>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                {
                  val: '09:00',
                  label: t(locale, 'S07_morning'),
                  icon: Sun,
                  soft: 'var(--warm-soft)',
                  accent: 'var(--warm)',
                },
                {
                  val: '14:00',
                  label: t(locale, 'S07_noon'),
                  icon: CloudSun,
                  soft: 'var(--sky-soft)',
                  accent: 'var(--sky)',
                },
                {
                  val: '21:00',
                  label: t(locale, 'S07_night'),
                  icon: Moon,
                  soft: 'var(--lavender-soft)',
                  accent: 'var(--lavender)',
                },
              ].map((chip) => {
                const Icon = chip.icon;
                const selected = checkinTime === chip.val;
                return (
                  <button
                    key={chip.val}
                    type="button"
                    onClick={() => setCheckinTime(chip.val)}
                    style={
                      selected
                        ? { backgroundColor: chip.soft, borderColor: chip.accent }
                        : undefined
                    }
                    className={`min-h-[76px] p-3 rounded-[16px] border text-sm font-medium flex flex-col items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all ${
                      selected ? 'font-semibold text-[var(--ink)]' : 'bg-[var(--surface)] border-[var(--line)]'
                    }`}
                  >
                    <Icon
                      className="w-5 h-5"
                      style={{ color: selected ? chip.accent : 'var(--mute)' }}
                      strokeWidth={1.85}
                    />
                    <span>{chip.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <input
                type="time"
                value={checkinTime}
                onChange={(e) => setCheckinTime(e.target.value)}
                className="w-full min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] font-code"
              />
            </div>

            <label className="flex items-center justify-between gap-4 p-4 rounded-[18px] bg-[var(--surface)] border border-[var(--line)] cursor-pointer">
              <span className="text-sm font-medium">{t(locale, 'S07_reminder')}</span>
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
                className="w-5 h-5 accent-[var(--sage)]"
              />
            </label>

            {saveError && (
              <div className="flex items-start gap-2.5 p-3 rounded-[14px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)] leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.85} />
                <span>{saveError}</span>
              </div>
            )}

            <Button
              variant="primary"
              className="w-full"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                setSaveError('');
                try {
                  await onComplete({
                    displayName: displayName.trim(),
                    locale,
                    dialect,
                    country,
                    checkinTime,
                    reminderEnabled,
                    consentVersion: CONSENT_VERSION,
                    ageConfirmed18: true,
                    addressForm: addressForm ?? 'unspecified',
                  });
                } catch (e) {
                  setSaveError(
                    e instanceof Error
                      ? e.message
                      : locale === 'ar'
                      ? 'تعذر حفظ بيانات الحساب، حاول مرة أخرى.'
                      : 'Failed to save your profile, please try again.'
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? t(locale, 'loading') : t(locale, 'done')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function DoctorQuickOnboarding({
  initialName,
  initialLocale,
  onComplete,
  onSignOut,
}: {
  initialName: string;
  initialLocale: Locale;
  onComplete: (data: {
    displayName: string;
    locale: Locale;
    dialect: Dialect;
    country: CountryCode;
  }) => Promise<void>;
  onSignOut: () => void;
}) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [displayName, setDisplayName] = useState(initialName || '');
  const [country, setCountry] = useState<CountryCode>('EG');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-5 sm:p-6">
      <Card className="max-w-lg w-full space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[14px] bg-[var(--sage-soft)] text-[var(--sage)] flex items-center justify-center shrink-0">
              <Stethoscope className="w-5 h-5" strokeWidth={1.85} />
            </div>
            <div>
              <h1 className="text-xl font-bold">
                {locale === 'ar' ? 'إعداد حساب الطبيب' : 'Doctor Account Setup'}
              </h1>
              <p className="text-xs text-[var(--mute)]">
                {locale === 'ar'
                  ? 'خطوة سريعة قبل تسجيل الترخيص المهني'
                  : 'Quick step before submitting your clinical license'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
            className="text-xs px-3 py-1.5 rounded-full border border-[var(--line)] bg-[var(--bg)] font-medium cursor-pointer"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-medium">
            {locale === 'ar' ? 'الاسم الكامل للطبيب' : 'Doctor Full Name'}
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={60}
            placeholder={locale === 'ar' ? 'مثال: د. أحمد محمود' : 'e.g. Dr. Ahmed Mahmoud'}
            className="w-full min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg)]"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-medium">
            {t(locale, 'S04_countryLabel')}
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            {(['EG', 'AE', 'SA'] as CountryCode[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCountry(c)}
                className={`min-h-[46px] rounded-[14px] border text-sm font-medium cursor-pointer ${
                  country === c
                    ? 'bg-[var(--sky-soft)] border-[var(--sky)] font-semibold'
                    : 'bg-[var(--bg)] border-[var(--line)]'
                }`}
              >
                {locale === 'ar' ? COUNTRY_META[c].nameAr : COUNTRY_META[c].nameEn}
              </button>
            ))}
          </div>
        </div>

        {saveError && (
          <div className="flex items-start gap-2.5 p-3 rounded-[14px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}

        <Button
          variant="primary"
          className="w-full"
          disabled={saving || !displayName.trim()}
          onClick={async () => {
            setSaving(true);
            setSaveError('');
            try {
              await onComplete({
                displayName: displayName.trim(),
                locale,
                dialect: locale === 'ar' ? (country === 'EG' ? 'egyptian' : 'gulf') : 'english',
                country,
              });
            } catch (e) {
              setSaveError(
                e instanceof Error
                  ? e.message
                  : locale === 'ar'
                  ? 'تعذر حفظ الحساب، حاول مرة أخرى.'
                  : 'Failed to save doctor profile.'
              );
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving
            ? t(locale, 'loading')
            : locale === 'ar'
            ? 'المتابعة لبوابة الطبيب'
            : 'Continue to Doctor Portal'}
        </Button>

        <div className="flex items-center justify-end pt-2 border-t border-[var(--line)] text-xs">
          <button
            type="button"
            onClick={onSignOut}
            className="text-[var(--mute)] hover:text-[var(--danger)] cursor-pointer"
          >
            {locale === 'ar' ? 'تسجيل الخروج لتغيير الحساب' : 'Sign out to use another account'}
          </button>
        </div>
      </Card>
    </div>
  );
}

export function SetPhonePasswordScreen({
  locale,
  phoneNumber,
  isReset,
  onSavePassword,
  onSignOut,
}: {
  locale: Locale;
  phoneNumber: string;
  isReset: boolean;
  onSavePassword: (password: string) => Promise<void>;
  onSignOut: () => void;
}) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    setError('');
    if (password.length < 6) {
      setError(
        locale === 'ar'
          ? 'يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل.'
          : 'Password must be at least 6 characters long.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setError(
        locale === 'ar'
          ? 'كلمتا المرور غير متطابقتين.'
          : 'Passwords do not match.'
      );
      return;
    }
    setSaving(true);
    try {
      await onSavePassword(password);
    } catch (e) {
      setError(formatFirebaseAuthError(e, locale, 'password'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-5 sm:p-6">
      <Card className="max-w-md w-full space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-[14px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" strokeWidth={1.85} />
          </div>
          <div>
            <h1 className="text-xl font-bold">
              {isReset
                ? locale === 'ar'
                  ? 'تعيين كلمة مرور جديدة'
                  : 'Set a New Password'
                : locale === 'ar'
                ? 'أنشئ كلمة مرور لحسابك'
                : 'Create Your Account Password'}
            </h1>
            <p className="text-xs text-[var(--mute)]">
              {isReset
                ? locale === 'ar'
                  ? 'ستستخدم كلمة المرور الجديدة لتسجيل الدخول بدون OTP'
                  : 'Use your new password to sign in next time without OTP'
                : locale === 'ar'
                ? 'التحقق عبر OTP يتم مرة واحدة فقط — ستستخدم هذه الكلمة في المرات القادمة'
                : 'OTP verification is first-time only — use this password for future logins'}
            </p>
          </div>
        </div>

        <div className="text-xs bg-[var(--bg)] px-3.5 py-2.5 rounded-[12px] border border-[var(--line)] flex items-center justify-between">
          <span className="text-[var(--mute)]">
            {locale === 'ar' ? 'الرقم المؤكد:' : 'Verified phone:'}
          </span>
          <strong className="font-code" dir="ltr">
            {phoneNumber}
          </strong>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium">
              {locale === 'ar' ? 'كلمة المرور' : 'Password'}
            </label>
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={locale === 'ar' ? '6 أحرف أو أرقام على الأقل' : 'At least 6 characters'}
                className="w-full min-h-[48px] px-4 pe-11 rounded-[14px] border border-[var(--line)] bg-[var(--bg)]"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute top-1/2 -translate-y-1/2 end-3 text-[var(--mute)] hover:text-[var(--ink)] cursor-pointer p-1"
              >
                {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium">
              {locale === 'ar' ? 'تأكيد كلمة المرور' : 'Confirm Password'}
            </label>
            <input
              type={showPwd ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !saving) {
                  handleSubmit();
                }
              }}
              placeholder={locale === 'ar' ? 'أعد كتابة كلمة المرور' : 'Re-enter password'}
              className="w-full min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg)]"
            />
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-[14px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)] leading-relaxed">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.85} />
            <span>{error}</span>
          </div>
        )}

        <Button
          variant="primary"
          className="w-full min-h-[50px]"
          disabled={saving || password.length < 6 || !confirmPassword}
          onClick={handleSubmit}
        >
          {saving
            ? t(locale, 'loading')
            : locale === 'ar'
            ? 'حفظ كلمة المرور والمتابعة'
            : 'Save Password & Continue'}
        </Button>

        <div className="flex justify-end pt-2 border-t border-[var(--line)] text-xs">
          <button
            type="button"
            onClick={onSignOut}
            className="text-[var(--mute)] hover:text-[var(--danger)] cursor-pointer"
          >
            {locale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
          </button>
        </div>
      </Card>
    </div>
  );
}

export function LinkPhoneOtpScreen({
  user,
  locale,
  onToggleLocale,
  onPhoneVerified,
  onSignOut,
}: {
  user: User;
  locale: Locale;
  onToggleLocale: () => void;
  onPhoneVerified: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [dialCode, setDialCode] = useState<string>('+20');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [sentToPhone, setSentToPhone] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [error, setError] = useState('');
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const clearRecaptcha = () => {
    try {
      recaptchaRef.current?.clear();
    } catch {
      // Ignore cleanup errors
    }
    recaptchaRef.current = null;
    if (recaptchaHostRef.current) {
      recaptchaHostRef.current.innerHTML = '';
    }
  };

  useEffect(() => clearRecaptcha, []);

  const handleRequestOtp = async () => {
    setError('');
    const e164 = normalizePhoneE164Input(dialCode, phoneInput);
    if (!isValidE164Phone(e164)) {
      setError(
        locale === 'ar'
          ? 'اكتب رقم موبايل صحيح (مثال: 01012345678 لمصر أو الرقم كامل بكود الدولة).'
          : 'Enter a valid mobile number (e.g. 01012345678 for Egypt or full digits).'
      );
      return;
    }

    setSendingOtp(true);
    try {
      const preCheck = await checkPhoneBeforeOtpApi(e164, 'link');
      if (!preCheck.canSendOtp) {
        clearRecaptcha();
        if (preCheck.blockedReason === 'pending_doctor_request') {
          setError(
            locale === 'ar'
              ? 'هذا الرقم مرتبط بطلب تسجيل طبيب قيد المراجعة. استخدم رقمًا آخر.'
              : 'This phone number belongs to a pending Doctor Signup Request. Please use another number.'
          );
        } else {
          setError(
            locale === 'ar'
              ? 'رقم الموبايل هذا مسجل بالفعل لحساب آخر ولا يمكن ربطه بحساب Google هذا. أدخل رقمًا آخر أو سجّل الخروج للدخول برقم الموبايل.'
              : 'This phone number is already registered to another account and cannot be linked here. Enter a different number or sign out to log in with that phone.'
          );
        }
        return;
      }

      clearRecaptcha();
      const host = recaptchaHostRef.current;
      if (!host) throw new Error('reCAPTCHA container not ready');
      const mountEl = document.createElement('div');
      host.appendChild(mountEl);
      const verifier = new RecaptchaVerifier(auth, mountEl, { size: 'invisible' });
      recaptchaRef.current = verifier;

      const conf = await linkWithPhoneNumber(user, e164, verifier);
      setConfirmation(conf);
      setSentToPhone(e164);
      setOtpCode('');
      setResendSeconds(60);
    } catch (e) {
      clearRecaptcha();
      if (e instanceof AuthApiError) {
        setError(formatAuthApiError(e, locale));
      } else {
        setError(formatFirebaseAuthError(e, locale, 'phone'));
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleConfirmOtp = async () => {
    if (!confirmation) return;
    setError('');
    const cleanOtp = otpCode.replace(/[^\d]/g, '');
    if (cleanOtp.length !== 6) {
      setError(
        locale === 'ar'
          ? 'أدخل رمز التحقق المكوّن من 6 أرقام.'
          : 'Please enter the 6-digit verification code.'
      );
      return;
    }

    setVerifying(true);
    try {
      await confirmation.confirm(cleanOtp);
      await user.reload();
      await onPhoneVerified();
    } catch (e) {
      if (e instanceof AuthApiError) {
        setError(formatAuthApiError(e, locale));
      } else {
        setError(formatFirebaseAuthError(e, locale, 'phone'));
      }
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col p-5 sm:p-6">
      <div className="max-w-lg w-full mx-auto flex items-center justify-between mb-6">
        <div className="flex items-center gap-2.5">
          <img
            src="/app-icon-mark.png?v=3"
            alt={t(locale, 'appName')}
            className="w-8 h-8 rounded-xl bg-[var(--sand-card)] ring-1 ring-[var(--line)] object-cover shrink-0"
          />
          <span className="text-lg font-bold text-[var(--primary)]">{t(locale, 'appName')}</span>
        </div>
        <button
          type="button"
          onClick={onToggleLocale}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs font-medium cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5 text-[var(--primary)]" />
          <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center">
        <Card className="max-w-lg w-full space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-[14px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" strokeWidth={1.85} />
            </div>
            <div>
              <h1 className="text-xl font-bold">
                {locale === 'ar' ? 'تأكيد رقم الموبايل (OTP)' : 'Confirm Mobile Number (OTP)'}
              </h1>
              <p className="text-xs text-[var(--mute)] leading-relaxed">
                {locale === 'ar'
                  ? 'لإتمام تسجيلك الجديد بحساب Google، أدخل رقم موبايلك وأكده برمز التحقق.'
                  : 'To complete your new Google sign-in, enter your mobile number and verify via OTP.'}
              </p>
            </div>
          </div>

          {user.email && (
            <div className="text-xs bg-[var(--bg)] px-3.5 py-2.5 rounded-[12px] border border-[var(--line)] flex items-center justify-between gap-2">
              <span className="text-[var(--mute)]">
                {locale === 'ar' ? 'حساب Google:' : 'Google account:'}
              </span>
              <span className="font-code truncate" dir="ltr">
                {user.email}
              </span>
            </div>
          )}

          {!confirmation ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <select
                  value={dialCode}
                  onChange={(e) => setDialCode(e.target.value)}
                  aria-label={locale === 'ar' ? 'كود الدولة' : 'Country dial code'}
                  className="sm:col-span-5 min-h-[48px] px-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] text-sm font-medium"
                >
                  {DIAL_PRESETS.map((p) => (
                    <option key={p.code} value={p.code}>
                      {locale === 'ar' ? p.labelAr : p.labelEn}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !sendingOtp && !verifying) {
                      handleRequestOtp();
                    }
                  }}
                  placeholder={
                    dialCode === '+20' ? '01012345678' : dialCode === '+' ? '201012345678' : '501234567'
                  }
                  className="sm:col-span-7 min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] font-code text-base"
                />
              </div>

              <p className="text-[11px] text-[var(--mute)] leading-relaxed">
                {locale === 'ar'
                  ? 'يتم التحقق قبل إرسال OTP من أن الرقم غير مسجل لحساب آخر في النظام.'
                  : 'We verify your number is unique across all accounts before sending an OTP.'}
              </p>

              <Button
                variant="primary"
                className="w-full min-h-[50px]"
                disabled={sendingOtp || verifying}
                onClick={handleRequestOtp}
              >
                {sendingOtp
                  ? t(locale, 'loading')
                  : locale === 'ar'
                  ? 'إرسال رمز التحقق (OTP)'
                  : 'Send OTP Code'}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-2)] bg-[var(--bg)] px-3.5 py-2.5 rounded-[12px] border border-[var(--line)]">
                <span>
                  {locale === 'ar' ? 'تم إرسال الرمز إلى:' : 'Code sent to:'}{' '}
                  <strong className="font-code" dir="ltr">
                    {sentToPhone}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmation(null);
                    setOtpCode('');
                    setError('');
                    clearRecaptcha();
                  }}
                  className="text-[var(--primary)] font-semibold cursor-pointer"
                >
                  {locale === 'ar' ? 'تغيير الرقم' : 'Change'}
                </button>
              </div>

              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--mute)] absolute top-1/2 -translate-y-1/2 start-3.5" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  dir="ltr"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !verifying) {
                      handleConfirmOtp();
                    }
                  }}
                  placeholder="••••••"
                  className="w-full min-h-[52px] ps-10 pe-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] font-code text-xl tracking-[0.35em] text-center"
                />
              </div>

              <Button
                variant="primary"
                className="w-full min-h-[50px]"
                disabled={verifying || sendingOtp}
                onClick={handleConfirmOtp}
              >
                {verifying
                  ? t(locale, 'loading')
                  : locale === 'ar'
                  ? 'تأكيد الرمز والمتابعة'
                  : 'Verify OTP & Continue'}
              </Button>

              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={resendSeconds > 0 || sendingOtp}
                  onClick={handleRequestOtp}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--primary)] disabled:text-[var(--mute)] cursor-pointer disabled:cursor-default"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {resendSeconds > 0
                      ? locale === 'ar'
                        ? `إعادة الإرسال بعد ${resendSeconds} ثانية`
                        : `Resend code in ${resendSeconds}s`
                      : locale === 'ar'
                      ? 'إعادة إرسال الرمز'
                      : 'Resend OTP code'}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div ref={recaptchaHostRef} />

          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-[14px] bg-[var(--danger)]/10 border border-[var(--danger)]/35 text-xs text-[var(--danger)] leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.85} />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-[var(--line)] text-xs">
            <button
              type="button"
              onClick={onSignOut}
              className="text-[var(--mute)] hover:text-[var(--danger)] cursor-pointer"
            >
              {locale === 'ar' ? 'تسجيل الخروج لتغيير الحساب' : 'Sign out to use another account'}
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}


