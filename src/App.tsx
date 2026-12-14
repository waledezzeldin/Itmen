import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { Clock, LogOut, RefreshCw, Shield, ShieldAlert } from 'lucide-react';
import {
  auth,
  ConfirmationResult,
  formatFirebaseAuthError,
  googleProvider,
  RecaptchaVerifier,
  setupPhoneAccountPassword,
  signInWithPhoneNumber,
  signInWithPhonePassword,
} from './lib/firebase';
import {
  acceptInviteCode,
  createOrUpdateUserProfile,
  ensureSubjectRecord,
  findAndClaimAdminInvite,
  getMyAdminMember,
  getUserProfile,
  listChatMessages,
  listCheckins,
  listMyLinksAsMember,
  listMyLinksAsSubject,
  listPlatformConfigs,
  listRelativeAlertNotices,
  logAudit,
  requestAdminAccess,
} from './lib/repository';
import { BUNDLED_SAFETY_CONFIG, CONSENT_VERSION } from './shared/safetyConfig';
import { setAddressForm, t } from './shared/i18n';
import {
  AdminMember,
  AlertDispatchResult,
  AppNotification,
  CareLink,
  ChatMessage,
  DailyCheckin,
  Locale,
  LoginRole,
  PlatformConfig,
  RelativeAlertNotice,
  SubjectRecord,
  UserProfile,
} from './shared/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotificationBellButton, NotificationsPage } from './components/NotificationCenter';
import { subscribeInbox, subscribeRelativeNotices } from './lib/notifications';
import { raiseAlert } from './lib/alerts';
import { Button, Card, HelpButton } from './components/ui';
import {
  DoctorQuickOnboarding,
  OnboardingWizard,
  SetPhonePasswordScreen,
  WelcomeScreen,
} from './views/OnboardingFlow';
import { PatientPortal } from './views/PatientPortal';
import { DoctorPortal } from './views/DoctorPortal';
import { AdminPortal } from './views/AdminPortal';
import { HelpSheet, SafetyScreen } from './views/SafetyAndHelp';

const SUPER_ADMIN_EMAIL = 'waled.ezzeldin@gmail.com';
const LOGIN_ROLE_STORAGE_KEY = 'itmen_login_role';

function readStoredLoginRole(): LoginRole {
  try {
    const raw = localStorage.getItem(LOGIN_ROLE_STORAGE_KEY);
    if (raw === 'client' || raw === 'doctor' || raw === 'admin') return raw;
  } catch {
    // Ignore storage access errors
  }
  return 'client';
}

function isUserSuperAdmin(u: User | null): boolean {
  return Boolean(u?.emailVerified) && u?.email?.toLowerCase() === SUPER_ADMIN_EMAIL;
}

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [locale, setLocale] = useState<Locale>('ar');
  const [loginRole, setLoginRole] = useState<LoginRole>(readStoredLoginRole);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState('');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [subject, setSubject] = useState<SubjectRecord | null>(null);
  const [adminMember, setAdminMember] = useState<AdminMember | null>(null);
  const [checkins, setCheckins] = useState<DailyCheckin[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [linksAsSubject, setLinksAsSubject] = useState<CareLink[]>([]);
  const [linksAsMember, setLinksAsMember] = useState<CareLink[]>([]);
  const [relativeAlerts, setRelativeAlerts] = useState<RelativeAlertNotice[]>([]);
  const [platformConfigs, setPlatformConfigs] = useState<PlatformConfig[]>(
    Object.values(BUNDLED_SAFETY_CONFIG)
  );

  // Admin request form state (for unauthorized Admin login role)
  const [adminReqName, setAdminReqName] = useState('');
  const [adminReqLabel, setAdminReqLabel] = useState('');
  const [submittingAdminReq, setSubmittingAdminReq] = useState(false);
  const [adminReqError, setAdminReqError] = useState('');

  // Deep link invite code (?invite=CODE)
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').toUpperCase();
  });
  const [showInviteJoinSheet, setShowInviteJoinSheet] = useState(false);
  const [inviteJoinError, setInviteJoinError] = useState('');
  const [supportingSignal, setSupportingSignal] = useState(0);

  // Phone password setup / reset state (OTP is first-time only)
  const [pendingPasswordReset, setPendingPasswordReset] = useState(false);
  const [passwordLinkedTick, setPasswordLinkedTick] = useState(0);

  // Safety, Help & dedicated Notifications page
  const [helpOpen, setHelpOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const openNotifications = useCallback(() => {
    setNotificationsOpen(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);
  /** What the server actually delivered for the alert behind the open safety screen. */
  const [safetyDispatch, setSafetyDispatch] = useState<AlertDispatchResult | 'pending' | null>(null);
  const openSafety = useCallback((dispatch?: Promise<AlertDispatchResult>) => {
    setSafetyOpen(true);
    setSafetyDispatch(dispatch ? 'pending' : null);
    dispatch?.then(setSafetyDispatch).catch(() => setSafetyDispatch(null));
  }, []);

  const updateLoginRole = useCallback((nextRole: LoginRole) => {
    setLoginRole(nextRole);
    try {
      localStorage.setItem(LOGIN_ROLE_STORAGE_KEY, nextRole);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const hasPhone = Boolean(user?.phoneNumber);
  const hasPasswordProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password')
  );
  const requiresPasswordSetup = Boolean(
    user && hasPhone && (!hasPasswordProvider || pendingPasswordReset)
  );

  const isSuperAdmin = isUserSuperAdmin(user);
  const isAdmin = isSuperAdmin || adminMember?.status === 'active';

  // Online/offline listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Sync HTML dir/lang & dark mode
  const activeLocale = profile?.locale || locale;
  // Arabic wording follows the client's chosen address form (doctor/admin screens use the default).
  setAddressForm(loginRole === 'client' ? profile?.addressForm : undefined);
  const activeTheme = profile?.theme || 'light';

  useEffect(() => {
    document.documentElement.dir = activeLocale === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = activeLocale;
  }, [activeLocale]);

  useEffect(() => {
    if (activeTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', activeTheme === 'dark' ? '#0D181C' : '#1B7A7E');
    }
  }, [activeTheme]);

  const loadSeqRef = useRef(0);
  const lastUidRef = useRef<string | null>(null);

  const clearUserSessionData = useCallback(() => {
    loadSeqRef.current += 1;
    setProfile(null);
    setSubject(null);
    setAdminMember(null);
    setCheckins([]);
    setMessages([]);
    setLinksAsSubject([]);
    setLinksAsMember([]);
    setRelativeAlerts([]);
    setDataError('');
    setPendingPasswordReset(false);
    setShowInviteJoinSheet(false);
    setInviteJoinError('');
    setAdminReqName('');
    setAdminReqLabel('');
    setAdminReqError('');
    setHelpOpen(false);
    setSafetyOpen(false);
    setNotifications([]);
    setNotificationsOpen(false);
  }, []);

  // Live relative safety notices, so a red alert shows without reloading.
  useEffect(() => {
    if (!user || loginRole !== 'client') return;
    return subscribeRelativeNotices(user.uid, setRelativeAlerts);
  }, [user, loginRole]);

  // Single shared live inbox listener for both the header bell badge and Notifications page.
  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }
    return subscribeInbox(user.uid, setNotifications);
  }, [user]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      const nextUid = u?.uid ?? null;
      if (lastUidRef.current !== nextUid) {
        clearUserSessionData();
        lastUidRef.current = nextUid;
      }
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, [clearUserSessionData]);

  const loadAllUserData = useCallback(
    async (u: User, roleOverride?: LoginRole) => {
      const seq = ++loadSeqRef.current;
      const targetRole = roleOverride || loginRole;
      setLoadingData(true);
      setDataError('');
      try {
        const [profRaw, initialAdminDoc, cfgs] = await Promise.all([
          getUserProfile(u.uid),
          getMyAdminMember(u.uid).catch(() => null),
          listPlatformConfigs(),
        ]);
        if (seq !== loadSeqRef.current || auth.currentUser?.uid !== u.uid) return;

        let prof = profRaw;
        let currentAdminDoc = initialAdminDoc;
        setPlatformConfigs(cfgs);

        if (prof) {
          setLocale(prof.locale);
        }

        // If user signed in intending Admin role and isn't already an active admin or super admin,
        // try claiming any matching pre-approved Admin Invite by verified email or phone number.
        const superAdmin = isUserSuperAdmin(u);
        if (
          targetRole === 'admin' &&
          !superAdmin &&
          (!currentAdminDoc || currentAdminDoc.status !== 'active')
        ) {
          const claimed = await findAndClaimAdminInvite({
            uid: u.uid,
            displayName: prof?.displayName || u.displayName || 'Admin',
            email: u.email,
            emailVerified: u.emailVerified,
            phone: u.phoneNumber,
          }).catch(() => null);
          if (seq !== loadSeqRef.current || auth.currentUser?.uid !== u.uid) return;
          if (claimed) {
            currentAdminDoc = claimed;
          }
        }

        setAdminMember(currentAdminDoc);
        const effectiveIsAdmin = superAdmin || currentAdminDoc?.status === 'active';

        // Admin role does not need patient mood onboarding or a SubjectRecord.
        // Auto-create a minimal UserProfile if they are already verified Admin.
        if (targetRole === 'admin') {
          if (effectiveIsAdmin && !prof) {
            const fallbackName =
              currentAdminDoc?.displayName || u.displayName || (locale === 'ar' ? 'مسؤول النظام' : 'Admin');
            await createOrUpdateUserProfile(
              u.uid,
              {
                displayName: fallbackName,
                locale,
                dialect: locale === 'ar' ? 'egyptian' : 'english',
                country: 'EG',
                checkinTime: '21:00',
                reminderEnabled: false,
                consentVersion: CONSENT_VERSION,
                consentSignedAt: new Date().toISOString(),
                isDoctor: false,
                doctorStatus: 'none',
                theme: 'light',
              },
              true,
              u.email,
              u.phoneNumber || undefined
            );
            prof = await getUserProfile(u.uid);
            if (seq !== loadSeqRef.current || auth.currentUser?.uid !== u.uid) return;
          }
          setSubject(null);
          setCheckins([]);
          setMessages([]);
          setLinksAsSubject([]);
          setLinksAsMember([]);
          setRelativeAlerts([]);
          setProfile(prof);
          setAdminReqName((prev) => prev || prof?.displayName || u.displayName || '');
          return;
        }

        // Doctor role needs UserProfile (or DoctorQuickOnboarding), not SubjectRecord.
        if (targetRole === 'doctor') {
          if (!prof) {
            setSubject(null);
            setCheckins([]);
            setMessages([]);
            setLinksAsSubject([]);
            setLinksAsMember([]);
            setRelativeAlerts([]);
            setProfile(null);
            return;
          }
          const [lSubj, lMem] = await Promise.all([
            listMyLinksAsSubject(u.uid),
            listMyLinksAsMember(u.uid),
          ]);
          if (seq !== loadSeqRef.current || auth.currentUser?.uid !== u.uid) return;
          setSubject(null);
          setCheckins([]);
          setMessages([]);
          setRelativeAlerts([]);
          setLinksAsSubject(lSubj);
          setLinksAsMember(lMem);
          setProfile(prof);
          return;
        }

        // Client role requires full UserProfile + SubjectRecord.
        if (!prof) {
          setSubject(null);
          setCheckins([]);
          setMessages([]);
          setLinksAsSubject([]);
          setLinksAsMember([]);
          setRelativeAlerts([]);
          setProfile(null);
          return;
        }
        const [subj, chk, msgs, lSubj, lMem, relAl] = await Promise.all([
          ensureSubjectRecord(u.uid, prof),
          listCheckins(u.uid, 90),
          listChatMessages(u.uid, 50),
          listMyLinksAsSubject(u.uid),
          listMyLinksAsMember(u.uid),
          listRelativeAlertNotices(u.uid),
        ]);
        if (seq !== loadSeqRef.current || auth.currentUser?.uid !== u.uid) return;
        setCheckins(chk);
        setMessages(msgs);
        setLinksAsSubject(lSubj);
        setLinksAsMember(lMem);
        setRelativeAlerts(relAl);
        setSubject(subj);
        setProfile(prof);
      } catch (e) {
        if (seq !== loadSeqRef.current) return;
        const raw = e instanceof Error ? e.message : String(e || '');
        let parsedMsg = raw;
        try {
          const j = JSON.parse(raw);
          if (j?.error) parsedMsg = String(j.error);
        } catch {
          // Ignore non-JSON error
        }
        setDataError(
          parsedMsg ||
            (u.phoneNumber
              ? 'تعذر تحميل بيانات الحساب من قاعدة البيانات. تأكد من صلاحيات Firestore وأعد المحاولة.'
              : 'Failed to load account data from Firestore.')
        );
      } finally {
        if (seq === loadSeqRef.current) {
          setLoadingData(false);
        }
      }
    },
    [loginRole, locale]
  );

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      clearUserSessionData();
      return;
    }
    if (requiresPasswordSetup) {
      return;
    }
    loadAllUserData(user);
  }, [authReady, user, requiresPasswordSetup, passwordLinkedTick, loadAllUserData, clearUserSessionData]);

  // Handle ?invite=CODE once authenticated & onboarded (Client or Doctor)
  useEffect(() => {
    if (
      user &&
      profile &&
      pendingInviteCode &&
      ((loginRole === 'client' && subject) || loginRole === 'doctor')
    ) {
      setShowInviteJoinSheet(true);
    }
  }, [user, profile, subject, pendingInviteCode, loginRole]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (e) {
      setAuthError(formatFirebaseAuthError(e, activeLocale, 'google'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignInPhonePassword = async (e164Phone: string, password: string) => {
    setSigningIn(true);
    setAuthError('');
    setPendingPasswordReset(false);
    try {
      await signInWithPhonePassword(e164Phone, password);
    } catch (e) {
      setAuthError(formatFirebaseAuthError(e, activeLocale, 'password'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleSendPhoneOtp = async (
    e164Phone: string,
    verifier: RecaptchaVerifier
  ): Promise<ConfirmationResult> => {
    setAuthError('');
    try {
      return await signInWithPhoneNumber(auth, e164Phone, verifier);
    } catch (e) {
      setAuthError(formatFirebaseAuthError(e, activeLocale, 'phone'));
      throw e;
    }
  };

  const handleVerifyPhoneOtp = async (
    confirmation: ConfirmationResult,
    otpCode: string,
    isResetPassword?: boolean
  ): Promise<void> => {
    setSigningIn(true);
    setAuthError('');
    setPendingPasswordReset(Boolean(isResetPassword));
    try {
      await confirmation.confirm(otpCode);
    } catch (e) {
      setPendingPasswordReset(false);
      setAuthError(formatFirebaseAuthError(e, activeLocale, 'phone'));
    } finally {
      setSigningIn(false);
    }
  };

  const roleBadgeLabel =
    loginRole === 'admin'
      ? activeLocale === 'ar'
        ? 'مسؤول النظام'
        : 'Admin'
      : loginRole === 'doctor'
      ? activeLocale === 'ar'
        ? 'طبيب'
        : 'Doctor'
      : activeLocale === 'ar'
      ? 'عميل'
      : 'Client';

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--mute)]">
        {t(activeLocale, 'loading')}
      </div>
    );
  }

  // Unauthenticated Welcome (S01) with Client / Doctor / Admin role selector
  if (!user) {
    return (
      <WelcomeScreen
        locale={locale}
        selectedRole={loginRole}
        onSelectRole={updateLoginRole}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onSignInGoogle={handleGoogleSignIn}
        onSignInPhonePassword={handleSignInPhonePassword}
        onSendPhoneOtp={handleSendPhoneOtp}
        onVerifyPhoneOtp={handleVerifyPhoneOtp}
        signingIn={signingIn}
        authError={authError}
        onClearAuthError={() => setAuthError('')}
      />
    );
  }

  // Mandatory Password Creation / Reset right after OTP verification
  if (requiresPasswordSetup && user.phoneNumber) {
    return (
      <SetPhonePasswordScreen
        locale={activeLocale}
        phoneNumber={user.phoneNumber}
        isReset={hasPasswordProvider && pendingPasswordReset}
        onSavePassword={async (pwd) => {
          await setupPhoneAccountPassword(user, pwd);
          setPendingPasswordReset(false);
          setPasswordLinkedTick((n) => n + 1);
        }}
        onSignOut={() => {
          setPendingPasswordReset(false);
          signOut(auth);
        }}
      />
    );
  }

  if (loadingData && !profile && loginRole !== 'admin') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--mute)]">
        {t(activeLocale, 'loading')}
      </div>
    );
  }

  if (loadingData && loginRole === 'admin' && !isAdmin && !adminMember) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--mute)]">
        {t(activeLocale, 'loading')}
      </div>
    );
  }

  if (dataError && (loginRole === 'client' ? !profile || !subject : loginRole === 'doctor' ? !profile : !isAdmin)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] p-6">
        <Card className="max-w-md w-full space-y-4 text-center">
          <h2 className="text-xl font-bold text-[var(--danger)]">
            {activeLocale === 'ar' ? 'تعذر تحميل بيانات حسابك' : 'Could not load your account'}
          </h2>
          <p className="text-sm text-[var(--ink-2)] leading-relaxed break-words">{dataError}</p>
          <div className="flex flex-wrap gap-3 justify-center pt-2">
            <Button variant="primary" onClick={() => loadAllUserData(user)}>
              {t(activeLocale, 'retry')}
            </Button>
            <Button variant="secondary" onClick={() => signOut(auth)}>
              {activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // ── Role 3 Gate: Admin Request / Pending Approval (when signed in as Admin without active access) ──
  if (loginRole === 'admin' && !isAdmin) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
        <header className="bg-[var(--surface)] border-b border-[var(--line)]">
          <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <img
                src="/app-icon-mark.png"
                alt={t(activeLocale, 'appName')}
                className="w-8 h-8 rounded-full bg-white p-0.5 ring-1 ring-[var(--line)] object-contain shrink-0"
              />
              <span className="text-lg font-bold text-[var(--primary)]">{t(activeLocale, 'appName')}</span>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="text-xs px-3 py-1.5 rounded-full border border-[var(--line)] text-[var(--danger)] cursor-pointer"
            >
              {activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-5 sm:p-6">
          {adminMember?.status === 'pending' ? (
            <Card className="max-w-lg w-full space-y-4 text-center py-8">
              <div className="w-12 h-12 rounded-[16px] bg-[var(--warm-soft)] text-[var(--warm)] flex items-center justify-center mx-auto">
                <Clock className="w-6 h-6" strokeWidth={1.85} />
              </div>
              <h1 className="text-xl font-bold">
                {activeLocale === 'ar'
                  ? 'طلب صلاحية المسؤول قيد المراجعة'
                  : 'Admin Access Request Pending Approval'}
              </h1>
              <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                {activeLocale === 'ar'
                  ? 'تم استلام طلبك. يجب أن يعتمدك أحد مسؤولي النظام الحاليين من تبويب "المسؤولون" قبل فتح لوحة الإدارة.'
                  : 'Your request has been submitted. An existing active Admin must approve your account from the Admins console before you can access operations.'}
              </p>
              <div className="text-xs font-code text-[var(--mute)] bg-[var(--bg)] px-3 py-2 rounded-[10px] border border-[var(--line)]" dir="ltr">
                {user.email || user.phoneNumber || user.uid}
              </div>
              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <Button variant="primary" onClick={() => loadAllUserData(user, 'admin')}>
                  <RefreshCw className="w-4 h-4" />
                  <span>{activeLocale === 'ar' ? 'تحديث الحالة' : 'Check Approval Status'}</span>
                </Button>
                <Button variant="secondary" onClick={() => signOut(auth)}>
                  <LogOut className="w-4 h-4" />
                  <span>{activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}</span>
                </Button>
              </div>
            </Card>
          ) : (
            <Card className="max-w-lg w-full space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-[14px] bg-[var(--lavender-soft)] text-[var(--lavender)] flex items-center justify-center shrink-0">
                  {adminMember?.status === 'revoked' ? (
                    <ShieldAlert className="w-5 h-5 text-[var(--danger)]" />
                  ) : (
                    <Shield className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h1 className="text-lg font-bold">
                    {adminMember?.status === 'revoked'
                      ? activeLocale === 'ar'
                        ? 'صلاحية المسؤول موقوفة'
                        : 'Admin Access Revoked'
                      : activeLocale === 'ar'
                      ? 'طلب تفعيل حساب مسؤول (Admin)'
                      : 'Request Admin Portal Access'}
                  </h1>
                  <p className="text-xs text-[var(--mute)]">
                    {activeLocale === 'ar'
                      ? 'هذا الحساب غير مفعّل كأدمن حاليًا. أرسل طلب اعتماد لمسؤول النظام.'
                      : 'This account is not an active Admin yet. Submit a request to an active Admin for approval.'}
                  </p>
                </div>
              </div>

              <div className="text-xs font-code text-[var(--mute)] bg-[var(--bg)] px-3 py-2 rounded-[10px] border border-[var(--line)]" dir="ltr">
                UID: {user.uid} {user.email ? `· ${user.email}` : user.phoneNumber ? `· ${user.phoneNumber}` : ''}
              </div>

              {adminMember?.status !== 'revoked' && (
                <>
                  <div className="space-y-2">
                    <label className="block text-sm font-medium">
                      {activeLocale === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                    </label>
                    <input
                      type="text"
                      value={adminReqName}
                      onChange={(e) => setAdminReqName(e.target.value)}
                      placeholder={activeLocale === 'ar' ? 'مثال: أحمد علي' : 'e.g. Ahmed Ali'}
                      className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-medium">
                      {activeLocale === 'ar' ? 'الدور الوظيفي (اختياري)' : 'Role / Title (optional)'}
                    </label>
                    <input
                      type="text"
                      value={adminReqLabel}
                      onChange={(e) => setAdminReqLabel(e.target.value)}
                      placeholder={activeLocale === 'ar' ? 'مثال: مدير تشغيل العيادات' : 'e.g. Clinic Operations Lead'}
                      className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] text-sm"
                    />
                  </div>

                  {adminReqError && (
                    <p className="text-xs text-[var(--danger)] font-medium">{adminReqError}</p>
                  )}

                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={submittingAdminReq || !adminReqName.trim()}
                    onClick={async () => {
                      setSubmittingAdminReq(true);
                      setAdminReqError('');
                      try {
                        const req = await requestAdminAccess({
                          uid: user.uid,
                          displayName: adminReqName.trim(),
                          email: user.email,
                          phone: user.phoneNumber,
                          roleLabel: adminReqLabel.trim() || undefined,
                        });
                        setAdminMember(req);
                      } catch (e) {
                        setAdminReqError(
                          e instanceof Error
                            ? e.message
                            : activeLocale === 'ar'
                            ? 'تعذر إرسال الطلب.'
                            : 'Failed to submit request.'
                        );
                      } finally {
                        setSubmittingAdminReq(false);
                      }
                    }}
                  >
                    {submittingAdminReq
                      ? t(activeLocale, 'loading')
                      : activeLocale === 'ar'
                      ? 'إرسال طلب اعتماد الأدمن'
                      : 'Submit Admin Access Request'}
                  </Button>
                </>
              )}

              <div className="flex justify-end pt-2 border-t border-[var(--line)] text-xs">
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="text-[var(--danger)] font-medium cursor-pointer"
                >
                  {activeLocale === 'ar' ? 'تسجيل الخروج والدخول بحساب آخر' : 'Sign out and login with another account'}
                </button>
              </div>
            </Card>
          )}
        </main>
      </div>
    );
  }

  // ── Role 2 Gate: Doctor Quick Setup (skip mood/patient onboarding) ──────────
  if (loginRole === 'doctor' && !profile) {
    return (
      <DoctorQuickOnboarding
        initialName={user.displayName || ''}
        initialLocale={locale}
        onComplete={async (data) => {
          await createOrUpdateUserProfile(
            user.uid,
            {
              displayName: data.displayName,
              locale: data.locale,
              dialect: data.dialect,
              country: data.country,
              checkinTime: '21:00',
              reminderEnabled: false,
              consentVersion: CONSENT_VERSION,
              consentSignedAt: new Date().toISOString(),
              isDoctor: true,
              doctorStatus: 'none',
              theme: 'light',
            },
            true,
            user.email,
            user.phoneNumber || undefined
          );
          await loadAllUserData(user, 'doctor');
        }}
        onSignOut={() => signOut(auth)}
      />
    );
  }

  // ── Role 1 Gate: Client Onboarding (S04-S07) for new clients ───────────────
  if (loginRole === 'client' && (!profile || !subject)) {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <div className="max-w-lg mx-auto px-5 pt-4 flex items-center justify-end text-xs text-[var(--mute)]">
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="hover:text-[var(--danger)] cursor-pointer"
          >
            {locale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
          </button>
        </div>
        <OnboardingWizard
          initialName={user.displayName || ''}
          initialLocale={locale}
          onComplete={async (data) => {
            await createOrUpdateUserProfile(
              user.uid,
              {
                displayName: data.displayName,
                locale: data.locale,
                dialect: data.dialect,
                country: data.country,
                checkinTime: data.checkinTime,
                reminderEnabled: data.reminderEnabled,
                consentVersion: data.consentVersion,
                consentSignedAt: new Date().toISOString(),
                ageConfirmed18: data.ageConfirmed18,
                addressForm: data.addressForm,
                isDoctor: false,
                doctorStatus: 'none',
                theme: 'light',
              },
              true,
              user.email,
              user.phoneNumber || undefined
            );
            await loadAllUserData(user, 'client');
          }}
        />
      </div>
    );
  }

  const countryCfg =
    platformConfigs.find((c) => c.country === (profile?.country || 'EG')) ||
    BUNDLED_SAFETY_CONFIG[profile?.country || 'EG'];

  const activeRelatives = linksAsSubject.filter(
    (l) => l.type === 'relative' && l.status === 'active'
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      {!isOnline && (
        <div className="bg-[var(--warm)]/20 border-b border-[var(--warm)]/40 text-center py-2 px-4 text-xs font-medium">
          {t(activeLocale, 'offlineBanner')} ·{' '}
          <span className="font-code" dir="ltr">
            {countryCfg.emergencyAmbulance}
          </span>
        </div>
      )}

      {/* Clean 3-Zone Top Bar (Role-Dedicated Interface) */}
      <header className="sticky top-0 z-30 pt-safe bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--line)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Zone 1: Brand Icon + Wordmark + Active Role Badge */}
          <button
            type="button"
            onClick={() => setNotificationsOpen(false)}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer text-start"
          >
            <img
              src="/app-icon-mark.png"
              alt={t(activeLocale, 'appName')}
              className="w-8 h-8 rounded-full bg-white p-0.5 ring-1 ring-[var(--line)] object-contain shrink-0"
            />
            <span className="text-xl font-bold tracking-tight text-[var(--primary)] whitespace-nowrap">
              {t(activeLocale, 'appName')}
            </span>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] whitespace-nowrap">
              {roleBadgeLabel}
            </span>
          </button>

          {/* Zone 2 & 3: Sign Out & C03 HelpButton (no in-app role switching) */}
          <div className="flex items-center gap-2 shrink-0">
            {user && (
              <NotificationBellButton
                items={notifications}
                locale={activeLocale}
                active={notificationsOpen}
                onOpen={() => {
                  if (notificationsOpen) setNotificationsOpen(false);
                  else openNotifications();
                }}
              />
            )}
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full border border-[var(--line)] bg-[var(--bg)] text-xs font-medium text-[var(--danger)] hover:border-[var(--danger)]/50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
              </span>
            </button>

            {loginRole !== 'admin' && profile && (
              <HelpButton
                locale={activeLocale}
                onClick={() => {
                  setHelpOpen(true);
                  logAudit({ actorUid: profile.uid, action: 'safety_screen_opened' }).catch(() => {});
                }}
              />
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {/* Deep-link invite banner (Client or Doctor flow) */}
        {(loginRole === 'client' || loginRole === 'doctor') &&
          profile &&
          showInviteJoinSheet &&
          pendingInviteCode && (
            <Card className="mb-6 border-[var(--primary)]/40 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="font-semibold">
                  {activeLocale === 'ar'
                    ? `عندك دعوة انضمام بالكود ${pendingInviteCode}`
                    : `You have a care-circle invite (${pendingInviteCode})`}
                </div>
                <p className="text-xs text-[var(--mute)]">
                  {loginRole === 'doctor'
                    ? activeLocale === 'ar'
                      ? 'اقبل الدعوة لإرسال طلب ربط المريض بحسابك الطبي.'
                      : 'Accept the invite to link this patient to your doctor portal.'
                    : activeLocale === 'ar'
                    ? 'اقبل الدعوة علشان ترتبط بدايرة الرعاية.'
                    : 'Accept the invite to join this care circle.'}
                </p>
                {inviteJoinError && (
                  <p className="text-xs text-[var(--danger)] mt-1 font-medium">{inviteJoinError}</p>
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="primary"
                  onClick={async () => {
                    setInviteJoinError('');
                    try {
                      const inv = await acceptInviteCode({
                        code: pendingInviteCode,
                        acceptorUid: profile.uid,
                        acceptorName: profile.displayName,
                        asDoctor: loginRole === 'doctor',
                      });
                      setPendingInviteCode('');
                      setShowInviteJoinSheet(false);
                      window.history.replaceState({}, '', window.location.pathname);
                      await loadAllUserData(user, loginRole);
                      if (loginRole === 'client' && inv.creatorRole === 'subject' && inv.targetType === 'relative') {
                        setSupportingSignal((n) => n + 1);
                      }
                    } catch (e) {
                      const raw = e instanceof Error ? e.message : '';
                      if (raw.includes('SELF_INVITE_FORBIDDEN')) {
                        setInviteJoinError(
                          activeLocale === 'ar'
                            ? 'مرفوض: لا يمكنك إضافة نفسك بكود دعوتك.'
                            : 'Rejected: You cannot add yourself using your own invite.'
                        );
                      } else if (raw.includes('ALREADY_LINKED')) {
                        setInviteJoinError(
                          activeLocale === 'ar'
                            ? 'أنت مرتبط بالفعل بهذه الدائرة.'
                            : 'You are already linked to this care circle.'
                        );
                      } else if (raw.includes('LINK_ALREADY_PENDING')) {
                        setInviteJoinError(
                          activeLocale === 'ar'
                            ? 'يوجد طلب ربط معلّق بالفعل بانتظار التأكيد.'
                            : 'A link request is already pending confirmation.'
                        );
                      } else if (raw.includes('NOT_DOCTOR_PATIENT_INVITE')) {
                        setInviteJoinError(
                          activeLocale === 'ar'
                            ? 'هذا الكود غير مخصص لدعوة طبيب. اطلب من المريض كود «دعوة طبيب».'
                            : 'This code is not a patient-to-doctor invite.'
                        );
                      } else {
                        setInviteJoinError(
                          raw || (activeLocale === 'ar' ? 'تعذر قبول الدعوة' : 'Failed to accept invite')
                        );
                      }
                    }
                  }}
                >
                  {activeLocale === 'ar' ? 'اقبل الدعوة' : 'Accept Invite'}
                </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setInviteJoinError('');
                  setPendingInviteCode('');
                  setShowInviteJoinSheet(false);
                }}
              >
                {t(activeLocale, 'cancel')}
              </Button>
            </div>
          </Card>
        )}

        {notificationsOpen && user ? (
          <NotificationsPage
            uid={user.uid}
            locale={activeLocale}
            loginRole={loginRole}
            isAdmin={isAdmin}
            profile={profile}
            items={notifications}
            onClose={() => setNotificationsOpen(false)}
            onProfilePatch={(patch) => {
              setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
            }}
          />
        ) : (
          <>
            {loginRole === 'client' && profile && subject && profile.uid === user.uid && subject.uid === user.uid && (
              <PatientPortal
                key={user.uid}
                profile={profile}
                subject={subject}
                checkins={checkins}
                messages={messages}
                linksAsSubject={linksAsSubject.filter((l) => l.subjectUid === user.uid)}
                linksAsMember={linksAsMember.filter((l) => l.memberUid === user.uid)}
                relativeAlerts={relativeAlerts}
                platformConfig={countryCfg}
                isAdmin={isAdmin}
                doctorActivePatientsCount={
                  linksAsMember.filter(
                    (l) => l.memberUid === user.uid && l.type === 'doctor' && l.status === 'active'
                  ).length
                }
                supportingSignal={supportingSignal}
                onTriggerSafety={openSafety}
                onReload={() => loadAllUserData(user, 'client')}
                onUpdateProfile={async (patch) => {
                  const merged = { ...profile, ...patch };
                  await createOrUpdateUserProfile(user.uid, merged, false);
                  setProfile(merged);
                  if (patch.locale) setLocale(patch.locale);
                }}
                onSignOut={() => signOut(auth)}
              />
            )}

            {loginRole === 'doctor' && profile && profile.uid === user.uid && (
              <DoctorPortal
                key={user.uid}
                profile={profile}
                linksAsDoctor={linksAsMember.filter((l) => l.memberUid === user.uid)}
                isAdmin={isAdmin}
                onReload={() => loadAllUserData(user, 'doctor')}
              />
            )}

            {loginRole === 'admin' && isAdmin && (
              <AdminPortal
                key={user.uid}
                adminUid={profile?.uid || user.uid}
                locale={activeLocale}
                isAdmin={isAdmin}
              />
            )}
          </>
        )}
      </main>

      {/* Global Help Sheet (S12) */}
      {profile && (
        <HelpSheet
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          locale={activeLocale}
          country={profile.country}
          platformConfig={countryCfg}
          relatives={activeRelatives}
          onTriggerDanger={() => {
            // "I'm in danger" is a red trigger: alert the circle, not only show the screen.
            if (loginRole === 'client' && subject && user && subject.uid === user.uid) {
              openSafety(
                raiseAlert({
                  subject,
                  subjectName: profile.displayName,
                  country: profile.country,
                  level: 3,
                  reasons: ['User pressed "I am in danger" in Help'],
                  source: 'rules',
                  safetyScreenShown: true,
                  links: linksAsSubject,
                })
              );
            } else {
              openSafety();
            }
          }}
          onOpenChat={() => setHelpOpen(false)}
        />
      )}

      {/* Global Offline-Capable Safety Screen (S20) */}
      {profile && (
        <SafetyScreen
          open={safetyOpen}
          locale={activeLocale}
          country={profile.country}
          platformConfig={countryCfg}
          relatives={activeRelatives}
          dispatch={safetyDispatch}
          onAfterSafety={() => setSafetyOpen(false)}
          onOpenChat={() => setSafetyOpen(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
