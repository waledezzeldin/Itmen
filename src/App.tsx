import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider } from './lib/firebase';
import {
  acceptInviteCode,
  createOrUpdateUserProfile,
  ensureSubjectRecord,
  getUserProfile,
  listChatMessages,
  listCheckins,
  listMyLinksAsMember,
  listMyLinksAsSubject,
  listPlatformConfigs,
  listRelativeAlertNotices,
  logAudit,
} from './lib/repository';
import { BUNDLED_SAFETY_CONFIG } from './shared/safetyConfig';
import { t } from './shared/i18n';
import {
  CareLink,
  ChatMessage,
  DailyCheckin,
  Locale,
  PlatformConfig,
  RelativeAlertNotice,
  SubjectRecord,
  UserProfile,
} from './shared/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Button, Card, HelpButton } from './components/ui';
import { OnboardingWizard, WelcomeScreen } from './views/OnboardingFlow';
import { PatientPortal } from './views/PatientPortal';
import { RelativePortal } from './views/RelativeViews';
import { DoctorPortal } from './views/DoctorPortal';
import { AdminPortal } from './views/AdminPortal';
import { HelpSheet, SafetyScreen } from './views/SafetyAndHelp';

type PortalView = 'user' | 'relative' | 'doctor' | 'admin';

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [locale, setLocale] = useState<Locale>('ar');
  const [portal, setPortal] = useState<PortalView>('user');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [loadingData, setLoadingData] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [subject, setSubject] = useState<SubjectRecord | null>(null);
  const [checkins, setCheckins] = useState<DailyCheckin[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [linksAsSubject, setLinksAsSubject] = useState<CareLink[]>([]);
  const [linksAsMember, setLinksAsMember] = useState<CareLink[]>([]);
  const [relativeAlerts, setRelativeAlerts] = useState<RelativeAlertNotice[]>([]);
  const [platformConfigs, setPlatformConfigs] = useState<PlatformConfig[]>([]);

  // Deep link invite code (?invite=CODE)
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').toUpperCase();
  });
  const [showInviteJoinSheet, setShowInviteJoinSheet] = useState(false);

  // Safety & Help overlays
  const [helpOpen, setHelpOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [safetyNotifiedCount, setSafetyNotifiedCount] = useState(0);

  const isAdmin =
    Boolean(user?.emailVerified) && user?.email === 'waled.ezzeldin@gmail.com';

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
  }, [activeTheme]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadAllUserData = useCallback(async (u: User) => {
    setLoadingData(true);
    try {
      const prof = await getUserProfile(u.uid);
      setProfile(prof);
      if (!prof) {
        setSubject(null);
        return;
      }
      setLocale(prof.locale);
      const [subj, chk, msgs, lSubj, lMem, relAl, cfgs] = await Promise.all([
        ensureSubjectRecord(u.uid, prof),
        listCheckins(u.uid, 90),
        listChatMessages(u.uid, 50),
        listMyLinksAsSubject(u.uid),
        listMyLinksAsMember(u.uid),
        listRelativeAlertNotices(u.uid),
        listPlatformConfigs(),
      ]);
      setSubject(subj);
      setCheckins(chk);
      setMessages(msgs);
      setLinksAsSubject(lSubj);
      setLinksAsMember(lMem);
      setRelativeAlerts(relAl);
      setPlatformConfigs(cfgs);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setProfile(null);
      setSubject(null);
      return;
    }
    loadAllUserData(user);
  }, [authReady, user, loadAllUserData]);

  // Handle ?invite=CODE once authenticated & onboarded
  useEffect(() => {
    if (user && profile && pendingInviteCode) {
      setShowInviteJoinSheet(true);
    }
  }, [user, profile, pendingInviteCode]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (e) {
      setAuthError(
        e instanceof Error
          ? e.message
          : activeLocale === 'ar'
          ? 'تعذر تسجيل الدخول'
          : 'Sign-in cancelled or failed'
      );
    } finally {
      setSigningIn(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--mute)]">
        {t(activeLocale, 'loading')}
      </div>
    );
  }

  // Unauthenticated Welcome (S01)
  if (!user) {
    return (
      <WelcomeScreen
        locale={locale}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onSignInGoogle={handleGoogleSignIn}
        onOpenRelativeInvite={() => {
          setShowInviteJoinSheet(true);
          handleGoogleSignIn();
        }}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  if (loadingData && !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--mute)]">
        {t(activeLocale, 'loading')}
      </div>
    );
  }

  // Onboarding (S04-S07) for new users
  if (!profile || !subject) {
    return (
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
              isDoctor: false,
              doctorStatus: 'none',
              theme: 'light',
            },
            true,
            user.email
          );
          await loadAllUserData(user);
        }}
      />
    );
  }

  const countryCfg =
    platformConfigs.find((c) => c.country === profile.country) ||
    BUNDLED_SAFETY_CONFIG[profile.country];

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

      {/* Clean 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--line)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setPortal('user')}
            className="text-xl font-bold tracking-tight text-[var(--primary)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(activeLocale, 'appName')}
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="flex items-center gap-5 overflow-x-auto text-sm font-medium">
            {[
              { id: 'user' as PortalView, label: t(activeLocale, 'portalUser') },
              { id: 'relative' as PortalView, label: t(activeLocale, 'portalRelative') },
              { id: 'doctor' as PortalView, label: t(activeLocale, 'portalDoctor') },
              ...(isAdmin
                ? [{ id: 'admin' as PortalView, label: t(activeLocale, 'portalAdmin') }]
                : []),
            ].map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setPortal(nav.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  portal === nav.id
                    ? 'border-[var(--primary)] text-[var(--primary)] font-semibold'
                    : 'border-transparent text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single primary contextual action (C03 HelpButton) */}
          <div className="shrink-0">
            <HelpButton
              locale={activeLocale}
              onClick={() => {
                setHelpOpen(true);
                logAudit({ actorUid: profile.uid, action: 'safety_screen_opened' }).catch(() => {});
              }}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {/* Deep-link invite banner */}
        {showInviteJoinSheet && pendingInviteCode && (
          <Card className="mb-6 border-[var(--primary)]/40 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-semibold">
                {activeLocale === 'ar'
                  ? `عندك دعوة انضمام بالكود ${pendingInviteCode}`
                  : `You have a care-circle invite (${pendingInviteCode})`}
              </div>
              <p className="text-xs text-[var(--mute)]">
                {activeLocale === 'ar'
                  ? 'اقبل الدعوة علشان ترتبط بدايرة الرعاية.'
                  : 'Accept the invite to join this care circle.'}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="primary"
                onClick={async () => {
                  await acceptInviteCode({
                    code: pendingInviteCode,
                    acceptorUid: profile.uid,
                    acceptorName: profile.displayName,
                  });
                  setPendingInviteCode('');
                  setShowInviteJoinSheet(false);
                  window.history.replaceState({}, '', window.location.pathname);
                  await loadAllUserData(user);
                  setPortal('relative');
                }}
              >
                {activeLocale === 'ar' ? 'اقبل الدعوة' : 'Accept Invite'}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setPendingInviteCode('');
                  setShowInviteJoinSheet(false);
                }}
              >
                {t(activeLocale, 'cancel')}
              </Button>
            </div>
          </Card>
        )}

        {portal === 'user' && (
          <PatientPortal
            profile={profile}
            subject={subject}
            checkins={checkins}
            messages={messages}
            linksAsSubject={linksAsSubject}
            linksAsMember={linksAsMember}
            relativeAlerts={relativeAlerts}
            platformConfig={countryCfg}
            onTriggerSafety={(notifiedCount) => {
              setSafetyNotifiedCount(notifiedCount);
              setSafetyOpen(true);
            }}
            onReload={() => loadAllUserData(user)}
            onUpdateProfile={async (patch) => {
              const merged = { ...profile, ...patch };
              await createOrUpdateUserProfile(user.uid, merged, false);
              setProfile(merged);
              if (patch.locale) setLocale(patch.locale);
            }}
            onSignOut={() => signOut(auth)}
          />
        )}

        {portal === 'relative' && (
          <RelativePortal
            uid={profile.uid}
            displayName={profile.displayName}
            locale={activeLocale}
            dialect={profile.dialect}
            country={profile.country}
            platformConfig={countryCfg}
            supportingLinks={linksAsMember}
            relativeAlerts={relativeAlerts}
            onReload={() => loadAllUserData(user)}
          />
        )}

        {portal === 'doctor' && (
          <DoctorPortal
            profile={profile}
            linksAsDoctor={linksAsMember}
            isAdmin={isAdmin}
            onReload={() => loadAllUserData(user)}
          />
        )}

        {portal === 'admin' && (
          <AdminPortal
            adminUid={profile.uid}
            locale={activeLocale}
            isAdmin={isAdmin}
          />
        )}
      </main>

      {/* Global Help Sheet (S12) */}
      <HelpSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        locale={activeLocale}
        country={profile.country}
        platformConfig={countryCfg}
        relatives={activeRelatives}
        onTriggerDanger={() => {
          setSafetyNotifiedCount(0);
          setSafetyOpen(true);
        }}
        onOpenChat={() => setPortal('user')}
      />

      {/* Global Offline-Capable Safety Screen (S20) */}
      <SafetyScreen
        open={safetyOpen}
        locale={activeLocale}
        country={profile.country}
        platformConfig={countryCfg}
        relatives={activeRelatives}
        notifiedCount={safetyNotifiedCount}
        onAfterSafety={() => setSafetyOpen(false)}
        onOpenChat={() => setPortal('user')}
      />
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
