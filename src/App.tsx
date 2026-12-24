import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { Clock, Globe, LogOut, RefreshCw, ShieldAlert, Stethoscope } from 'lucide-react';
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
  AuthApiError,
  formatAuthApiError,
  resolveAuthenticatedRoleApi,
  ResolveRoleResult,
} from './lib/authApi';
import {
  acceptInviteCode,
  createOrUpdateUserProfile,
  ensureSubjectRecord,
  getMyAdminMember,
  getUserProfile,
  listChatMessages,
  listCheckins,
  listMyLinksAsMember,
  listMyLinksAsSubject,
  listPlatformConfigs,
  listRelativeAlertNotices,
  logAudit,
} from './lib/repository';
import { SUPER_ADMIN_EMAIL } from './shared/identity';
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
import { SplashScreen } from './components/SplashScreen';
import { NotificationBellButton, NotificationsPage } from './components/NotificationCenter';
import { filterNotificationsForRole } from './shared/notificationPrefs';
import { subscribeInbox, subscribeRelativeNotices } from './lib/notifications';
import { raiseAlert } from './lib/alerts';
import { Button, Card, HelpButton } from './components/ui';
import {
  DoctorQuickOnboarding,
  LinkPhoneOtpScreen,
  OnboardingWizard,
  SetPhonePasswordScreen,
  WelcomeScreen,
} from './views/OnboardingFlow';
import { PatientPortal } from './views/PatientPortal';
import { DoctorPortal } from './views/DoctorPortal';
import { AdminPortal } from './views/AdminPortal';
import { HelpSheet, SafetyScreen } from './views/SafetyAndHelp';

function isUserSuperAdmin(u: User | null): boolean {
  return Boolean(u?.emailVerified) && u?.email?.toLowerCase() === SUPER_ADMIN_EMAIL;
}

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [locale, setLocale] = useState<Locale>('ar');
  const [resolvedRole, setResolvedRole] = useState<LoginRole | null>(null);
  const [pendingDoctorReq, setPendingDoctorReq] = useState<ResolveRoleResult['pendingRequest'] | null>(null);
  const [rejectedDoctorReq, setRejectedDoctorReq] = useState<ResolveRoleResult['rejectedRequest'] | null>(null);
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
  const [needsGooglePhoneVerification, setNeedsGooglePhoneVerification] = useState(false);

  // Safety, Help, Splash & dedicated Notifications page
  const [showSplash, setShowSplash] = useState(true);
  const [splashMinElapsed, setSplashMinElapsed] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const [splashAutoExiting, setSplashAutoExiting] = useState(false);
  const [splashAutoExited, setSplashAutoExited] = useState(false);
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

  // Remove any legacy role-selector preference from older builds
  useEffect(() => {
    try {
      localStorage.removeItem('itmen_login_role');
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Ensure the animated splash stays calmly visible on initial open (~3.5s)
  useEffect(() => {
    if (splashMinElapsed) return;
    const timer = window.setTimeout(() => setSplashMinElapsed(true), 3500);
    return () => window.clearTimeout(timer);
  }, [splashMinElapsed]);

  const hasPhone = Boolean(user?.phoneNumber);
  const hasGoogleProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === 'google.com')
  );
  const hasPasswordProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password')
  );
  const requiresPasswordSetup = Boolean(
    user &&
      hasPhone &&
      ((!hasGoogleProvider && !hasPasswordProvider) || pendingPasswordReset)
  );

  const isSuperAdmin = isUserSuperAdmin(user);
  const isAdmin = isSuperAdmin || adminMember?.status === 'active' || resolvedRole === 'admin';
  const roleNotifications = useMemo(
    () => filterNotificationsForRole(notifications, resolvedRole, isAdmin),
    [notifications, resolvedRole, isAdmin]
  );

  const handleUpdateProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (!user) return;
      const nextLocale = patch.locale || profile?.locale || locale;
      const nextDialect =
        patch.dialect || profile?.dialect || (nextLocale === 'ar' ? 'egyptian' : 'english');
      if (profile) {
        const merged: UserProfile = {
          ...profile,
          ...patch,
          locale: nextLocale,
          dialect: nextDialect,
        };
        await createOrUpdateUserProfile(user.uid, merged, false);
        setProfile(merged);
      } else {
        const created: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'> = {
          displayName:
            patch.displayName ||
            adminMember?.displayName ||
            user.displayName ||
            (nextLocale === 'ar' ? 'مسؤول النظام' : 'Admin'),
          locale: nextLocale,
          dialect: nextDialect,
          country: patch.country || 'EG',
          checkinTime: '21:00',
          reminderEnabled: false,
          consentVersion: CONSENT_VERSION,
          consentSignedAt: new Date().toISOString(),
          isDoctor: false,
          doctorStatus: 'none',
          theme: patch.theme || 'light',
        };
        await createOrUpdateUserProfile(user.uid, created, true, user.email, user.phoneNumber || undefined);
        const loaded = await getUserProfile(user.uid);
        if (loaded) setProfile(loaded);
      }
      if (patch.locale) setLocale(patch.locale);
    },
    [user, profile, locale, adminMember?.displayName]
  );

  const handlePhotoChanged = useCallback((nextUrl: string | null) => {
    setProfile((prev) => {
      if (!prev) return prev;
      if (nextUrl === null) {
        const { photoUrl: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, photoUrl: nextUrl };
    });
    setSubject((prev) => {
      if (!prev) return prev;
      if (nextUrl === null) {
        const { photoUrl: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, photoUrl: nextUrl };
    });
  }, []);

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
  setAddressForm(resolvedRole === 'client' ? profile?.addressForm : undefined);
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
      metaTheme.setAttribute('content', activeTheme === 'dark' ? '#14130E' : '#003441');
    }
  }, [activeTheme]);

  const loadSeqRef = useRef(0);
  const lastUidRef = useRef<string | null>(null);

  const clearUserSessionData = useCallback(() => {
    loadSeqRef.current += 1;
    setResolvedRole(null);
    setPendingDoctorReq(null);
    setRejectedDoctorReq(null);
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
    setNeedsGooglePhoneVerification(false);
    setShowInviteJoinSheet(false);
    setInviteJoinError('');
    setHelpOpen(false);
    setSafetyOpen(false);
    setNotifications([]);
    setNotificationsOpen(false);
  }, []);

  // Live relative safety notices, so a red alert shows without reloading.
  useEffect(() => {
    if (!user || resolvedRole !== 'client') return;
    return subscribeRelativeNotices(user.uid, setRelativeAlerts);
  }, [user, resolvedRole]);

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
    async (u: User, tokenOverride?: string) => {
      const seq = ++loadSeqRef.current;
      setLoadingData(true);
      setDataError('');
      try {
        // Authoritative server-side role resolution (email/phone -> admin / doctor / pending doctor / client)
        const token = tokenOverride || (await u.getIdToken());
        const roleInfo = await resolveAuthenticatedRoleApi(token);
        if (seq !== loadSeqRef.current || auth.currentUser?.uid !== u.uid) return;

        if (roleInfo.role === 'doctor_pending') {
          setNeedsGooglePhoneVerification(false);
          setResolvedRole(null);
          setRejectedDoctorReq(null);
          setPendingDoctorReq(roleInfo.pendingRequest || null);
          setProfile(null);
          setSubject(null);
          setAdminMember(null);
          setCheckins([]);
          setMessages([]);
          setLinksAsSubject([]);
          setLinksAsMember([]);
          setRelativeAlerts([]);
          return;
        }

        if (roleInfo.role === 'doctor_rejected') {
          setNeedsGooglePhoneVerification(false);
          setResolvedRole(null);
          setPendingDoctorReq(null);
          setRejectedDoctorReq(roleInfo.rejectedRequest || null);
          setProfile(null);
          setSubject(null);
          setAdminMember(null);
          setCheckins([]);
          setMessages([]);
          setLinksAsSubject([]);
          setLinksAsMember([]);
          setRelativeAlerts([]);
          return;
        }

        const isGoogleSignIn = Boolean(
          u.providerData?.some((p) => p.providerId === 'google.com')
        );
        if (
          isGoogleSignIn &&
          !u.phoneNumber &&
          roleInfo.isNewAccount &&
          !roleInfo.hasPhone &&
          !roleInfo.isSuperAdmin
        ) {
          setResolvedRole(null);
          setPendingDoctorReq(null);
          setRejectedDoctorReq(null);
          setProfile(null);
          setSubject(null);
          setAdminMember(null);
          setCheckins([]);
          setMessages([]);
          setLinksAsSubject([]);
          setLinksAsMember([]);
          setRelativeAlerts([]);
          setNeedsGooglePhoneVerification(true);
          return;
        }

        setNeedsGooglePhoneVerification(false);
        setPendingDoctorReq(null);
        setRejectedDoctorReq(null);
        const targetRole: LoginRole = roleInfo.role;
        setResolvedRole(targetRole);

        const [profRaw, currentAdminDoc, cfgs] = await Promise.all([
          getUserProfile(u.uid),
          getMyAdminMember(u.uid).catch(() => null),
          listPlatformConfigs(),
        ]);
        if (seq !== loadSeqRef.current || auth.currentUser?.uid !== u.uid) return;

        let prof = profRaw;
        setPlatformConfigs(cfgs);

        if (prof) {
          setLocale(prof.locale);
        }

        setAdminMember(currentAdminDoc);
        const superAdmin = isUserSuperAdmin(u) || roleInfo.isSuperAdmin;
        const effectiveIsAdmin =
          targetRole === 'admin' && (superAdmin || roleInfo.isAdmin || currentAdminDoc?.status === 'active');

        // Admin role does not need patient mood onboarding or a SubjectRecord.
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
        if (e instanceof AuthApiError) {
          if (e.status >= 500) {
            setDataError(formatAuthApiError(e, locale));
            return;
          }
          setAuthError(formatAuthApiError(e, locale));
          await signOut(auth).catch(() => {});
          return;
        }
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
    [locale]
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
      ((resolvedRole === 'client' && subject) || resolvedRole === 'doctor')
    ) {
      setShowInviteJoinSheet(true);
    }
  }, [user, profile, subject, pendingInviteCode, resolvedRole]);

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
    resolvedRole === 'admin'
      ? activeLocale === 'ar'
        ? 'مسؤول النظام'
        : 'Admin'
      : resolvedRole === 'doctor'
      ? activeLocale === 'ar'
        ? 'طبيب'
        : 'Doctor'
      : activeLocale === 'ar'
      ? 'عميل'
      : 'Client';

  const isInitialLoading =
    Boolean(user) &&
    !requiresPasswordSetup &&
    loadingData &&
    !needsGooglePhoneVerification &&
    !pendingDoctorReq &&
    !rejectedDoctorReq &&
    (!resolvedRole || (resolvedRole !== 'admin' && !profile));

  const holdingSignedInSplash =
    showSplash && Boolean(user) && !requiresPasswordSetup && !splashAutoExited;

  useEffect(() => {
    if (!authReady || !holdingSignedInSplash || isInitialLoading || !splashMinElapsed) return;
    if (splashAutoExiting) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setSplashAutoExited(true);
      setShowSplash(false);
      return;
    }
    setSplashAutoExiting(true);
  }, [authReady, holdingSignedInSplash, isInitialLoading, splashMinElapsed, splashAutoExiting]);

  useEffect(() => {
    if (!splashAutoExiting || splashAutoExited) return;
    const timer = window.setTimeout(() => {
      setSplashAutoExited(true);
      setShowSplash(false);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [splashAutoExiting, splashAutoExited]);

  if (!authReady || isInitialLoading || holdingSignedInSplash) {
    return (
      <SplashScreen
        locale={activeLocale}
        loading
        exiting={splashAutoExiting}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onStart={() => {
          setSplashAutoExited(true);
          setShowSplash(false);
        }}
      />
    );
  }

  // Unauthenticated Welcome: animated splash first, then unified sign-in (S01)
  if (!user) {
    if (showSplash) {
      return (
        <SplashScreen
          locale={locale}
          onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
          onStart={() => setShowSplash(false)}
        />
      );
    }
    return (
      <WelcomeScreen
        locale={locale}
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


  if (
    dataError &&
    !needsGooglePhoneVerification &&
    !resolvedRole &&
    !pendingDoctorReq &&
    !rejectedDoctorReq
  ) {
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

  // Gate: Pending Pre-Auth Doctor Signup Request (never fall back to Client onboarding)
  if (pendingDoctorReq) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
        <header className="bg-[var(--surface)] border-b border-[var(--line)]">
          <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <img
                src="/app-icon-mark.png?v=3"
                alt={t(activeLocale, 'appName')}
                className="w-8 h-8 rounded-xl bg-[var(--sand-card)] ring-1 ring-[var(--line)] object-cover shrink-0"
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
          <Card className="max-w-lg w-full space-y-4 text-center py-8">
            <div className="w-12 h-12 rounded-[16px] bg-[var(--warm-soft)] text-[var(--warm)] flex items-center justify-center mx-auto">
              <Clock className="w-6 h-6" strokeWidth={1.85} />
            </div>
            <h1 className="text-xl font-bold">
              {activeLocale === 'ar'
                ? 'طلب تسجيل الطبيب قيد المراجعة'
                : 'Doctor Signup Request Pending Approval'}
            </h1>
            <p className="text-sm text-[var(--ink-2)] leading-relaxed">
              {activeLocale === 'ar'
                ? 'تم ربط هذا الحساب بطلب تسجيل طبيب بانتظار موافقة مسؤول النظام. فور الاعتماد، سيتم فتح بوابة الطبيب تلقائيًا عند التحديث أو الدخول.'
                : 'This email/phone has a Doctor Signup Request awaiting Administrator approval. Once approved, refreshing or signing in again will open the Doctor Portal automatically.'}
            </p>
            <div className="text-xs bg-[var(--bg)] px-3.5 py-2.5 rounded-[12px] border border-[var(--line)] space-y-1 text-start">
              <div className="font-semibold flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-[var(--sage)]" />
                <span>{pendingDoctorReq.displayName}</span>
              </div>
              <div className="text-[var(--mute)]">
                {pendingDoctorReq.clinicName} · <span className="font-code">{pendingDoctorReq.licenseNo}</span> (
                {pendingDoctorReq.authority})
              </div>
            </div>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button variant="primary" onClick={() => loadAllUserData(user)}>
                <RefreshCw className="w-4 h-4" />
                <span>{activeLocale === 'ar' ? 'تحديث الحالة' : 'Check Approval Status'}</span>
              </Button>
              <Button variant="secondary" onClick={() => signOut(auth)}>
                <LogOut className="w-4 h-4" />
                <span>{activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}</span>
              </Button>
            </div>
          </Card>
        </main>
      </div>
    );
  }

  // Gate: Rejected Pre-Auth Doctor Signup Request
  if (rejectedDoctorReq) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-5 sm:p-6">
        <Card className="max-w-lg w-full space-y-4 text-center py-8">
          <div className="w-12 h-12 rounded-[16px] bg-[var(--danger)]/15 text-[var(--danger)] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" strokeWidth={1.85} />
          </div>
          <h1 className="text-xl font-bold">
            {activeLocale === 'ar' ? 'تم رفض طلب تسجيل الطبيب' : 'Doctor Signup Request Declined'}
          </h1>
          <p className="text-sm text-[var(--ink-2)] leading-relaxed">
            {rejectedDoctorReq.rejectionReason ||
              (activeLocale === 'ar'
                ? 'تم رفض طلب الانضمام كطبيب لهذا البريد أو الرقم. تواصل مع إدارة المنصة للمراجعة.'
                : 'The Doctor Signup Request for this email/phone was declined by Administration.')}
          </p>
          <div className="flex justify-center pt-2">
            <Button variant="secondary" onClick={() => signOut(auth)}>
              <LogOut className="w-4 h-4" />
              <span>{activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (
    dataError &&
    (resolvedRole === 'client' ? !profile || !subject : resolvedRole === 'doctor' ? !profile : !isAdmin)
  ) {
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

  // Gate: New Google sign-in without a phone number -> confirm phone + OTP first
  if (needsGooglePhoneVerification) {
    return (
      <LinkPhoneOtpScreen
        user={user}
        locale={activeLocale}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onPhoneVerified={async () => {
          const current = auth.currentUser || user;
          await current.reload();
          const freshToken = await current.getIdToken(true);
          setNeedsGooglePhoneVerification(false);
          await loadAllUserData(current, freshToken);
        }}
        onSignOut={() => signOut(auth)}
      />
    );
  }

  // Fallback Quick Setup if a legacy Doctor signed in before full UserProfile existed
  if (resolvedRole === 'doctor' && !profile) {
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
              doctorStatus: 'verified',
              theme: 'light',
            },
            true,
            user.email,
            user.phoneNumber || undefined
          );
          await loadAllUserData(user);
        }}
        onSignOut={() => signOut(auth)}
      />
    );
  }

  // Client Onboarding (S04-S07) for new Clients
  if (resolvedRole === 'client' && (!profile || !subject)) {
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
            await loadAllUserData(user);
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
        <div className="max-w-7xl mx-auto px-3 sm:px-6 min-h-14 py-1.5 flex items-center justify-between gap-2 sm:gap-3">
          {/* Zone 1: Brand Icon + Wordmark + Active Role Badge */}
          <button
            type="button"
            onClick={() => setNotificationsOpen(false)}
            className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink overflow-hidden cursor-pointer text-start"
          >
            <img
              src="/app-icon-mark.png?v=3"
              alt={t(activeLocale, 'appName')}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[var(--sand-card)] ring-1 ring-[var(--line)] object-cover shrink-0"
            />
            <span className="text-base sm:text-xl font-bold tracking-tight text-[var(--primary)] whitespace-nowrap shrink-0">
              {t(activeLocale, 'appName')}
            </span>
            <span className="text-[10px] sm:text-[11px] font-semibold px-2 sm:px-2.5 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] whitespace-nowrap truncate max-w-[96px] sm:max-w-none">
              {roleBadgeLabel}
            </span>
          </button>

          {/* Zone 2 & 3: Language, Notifications, Sign Out & C03 HelpButton */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {user && (
              <button
                type="button"
                onClick={() => {
                  const nextLocale: Locale = activeLocale === 'ar' ? 'en' : 'ar';
                  const nextDialect =
                    nextLocale === 'en'
                      ? 'english'
                      : profile?.dialect === 'english' || !profile?.dialect
                        ? 'egyptian'
                        : profile.dialect;
                  handleUpdateProfile({ locale: nextLocale, dialect: nextDialect }).catch(() => {});
                }}
                aria-label={activeLocale === 'ar' ? 'Switch to English' : 'التحويل إلى العربية'}
                title={activeLocale === 'ar' ? 'Switch to English' : 'التحويل إلى العربية'}
                className={`${
                  resolvedRole === 'admin' ? 'inline-flex' : 'hidden sm:inline-flex'
                } items-center justify-center gap-1 min-h-[36px] px-2.5 rounded-full border border-[var(--line)] bg-[var(--bg)] text-xs font-semibold text-[var(--ink-2)] hover:border-[var(--primary)]/50 hover:text-[var(--primary)] cursor-pointer shrink-0`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>{activeLocale === 'ar' ? 'EN' : 'ع'}</span>
              </button>
            )}
            {user && (
              <NotificationBellButton
                items={roleNotifications}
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
              aria-label={activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
              title={activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] min-w-[36px] px-2 sm:px-3 rounded-full border border-[var(--line)] bg-[var(--bg)] text-xs font-medium text-[var(--danger)] hover:border-[var(--danger)]/50 cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="hidden sm:inline">
                {activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
              </span>
            </button>

            {resolvedRole !== 'admin' && profile && (
              <HelpButton
                locale={activeLocale}
                compactMobile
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
        {(resolvedRole === 'client' || resolvedRole === 'doctor') &&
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
                  {resolvedRole === 'doctor'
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
                        asDoctor: resolvedRole === 'doctor',
                      });
                      setPendingInviteCode('');
                      setShowInviteJoinSheet(false);
                      window.history.replaceState({}, '', window.location.pathname);
                      await loadAllUserData(user);
                      if (resolvedRole === 'client' && inv.creatorRole === 'subject' && inv.targetType === 'relative') {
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

        {notificationsOpen && user && resolvedRole ? (
          <NotificationsPage
            uid={user.uid}
            locale={activeLocale}
            loginRole={resolvedRole}
            isAdmin={isAdmin}
            profile={profile}
            items={roleNotifications}
            onClose={() => setNotificationsOpen(false)}
            onProfilePatch={(patch) => {
              setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
            }}
          />
        ) : (
          <>
            {(resolvedRole === 'client' || resolvedRole === 'doctor') &&
              profile &&
              profile.uid === user.uid &&
              profile.accountStatus === 'suspended' && (
                <div className="max-w-lg mx-auto py-12">
                  <Card className="space-y-4 text-center">
                    <div className="text-xl font-bold text-[var(--danger)]">
                      {activeLocale === 'ar' ? 'تم إيقاف حسابك مؤقتاً' : 'Your account is suspended'}
                    </div>
                    <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                      {activeLocale === 'ar'
                        ? 'قام مسؤول النظام بإيقاف الوصول إلى هذا الحساب مؤقتاً. تواصل مع إدارة المنصة لإعادة التفعيل.'
                        : 'An administrator has temporarily suspended access to this account. Please contact platform support to request reactivation.'}
                    </p>
                    {profile.suspendedReason && (
                      <div className="rounded-[12px] bg-[var(--danger)]/10 border border-[var(--danger)]/30 px-4 py-2.5 text-sm text-[var(--danger)]">
                        {activeLocale === 'ar' ? 'السبب: ' : 'Reason: '}
                        {profile.suspendedReason}
                      </div>
                    )}
                    {resolvedRole === 'client' && (
                      <div className="rounded-[12px] bg-[var(--bg)] border border-[var(--line)] px-4 py-3 text-xs text-[var(--mute)] leading-relaxed">
                        {activeLocale === 'ar'
                          ? `لو في حالة طوارئ أو محتاج مساعدة فورية، اتصل بالإسعاف (${countryCfg.emergencyAmbulance}) أو خط الدعم النفسي (${countryCfg.mentalHealthHotline}).`
                          : `In an emergency, please call local emergency services (${countryCfg.emergencyAmbulance}) or the mental health hotline (${countryCfg.mentalHealthHotline}).`}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                      <Button variant="secondary" onClick={() => loadAllUserData(user)}>
                        {t(activeLocale, 'retry')}
                      </Button>
                      <Button variant="danger" onClick={() => signOut(auth)}>
                        {activeLocale === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
                      </Button>
                    </div>
                  </Card>
                </div>
              )}

            {resolvedRole === 'client' &&
              profile &&
              subject &&
              profile.uid === user.uid &&
              subject.uid === user.uid &&
              profile.accountStatus !== 'suspended' && (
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
                onReload={() => loadAllUserData(user)}
                onUpdateProfile={handleUpdateProfile}
                onPhotoChanged={handlePhotoChanged}
                onSignOut={() => signOut(auth)}
              />
            )}

            {resolvedRole === 'doctor' &&
              profile &&
              profile.uid === user.uid &&
              profile.accountStatus !== 'suspended' && (
              <DoctorPortal
                key={user.uid}
                profile={profile}
                linksAsDoctor={linksAsMember.filter((l) => l.memberUid === user.uid)}
                isAdmin={isAdmin}
                onReload={() => loadAllUserData(user)}
                onUpdateProfile={handleUpdateProfile}
                onPhotoChanged={handlePhotoChanged}
                onOpenNotifications={openNotifications}
                onSignOut={() => signOut(auth)}
              />
            )}

            {resolvedRole === 'admin' && isAdmin && (
              <AdminPortal
                key={user.uid}
                adminUid={profile?.uid || user.uid}
                locale={activeLocale}
                isAdmin={isAdmin}
                profile={profile}
                adminMember={adminMember}
                isSuperAdmin={isSuperAdmin}
                onUpdateProfile={handleUpdateProfile}
                onPhotoChanged={handlePhotoChanged}
                onOpenNotifications={openNotifications}
                onSignOut={() => signOut(auth)}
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
            if (resolvedRole === 'client' && subject && user && subject.uid === user.uid) {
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
