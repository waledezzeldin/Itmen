import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Globe } from 'lucide-react';
import { t } from '../shared/i18n';
import type { Locale } from '../shared/types';

interface SplashScreenProps {
  locale: Locale;
  onToggleLocale: () => void;
  onStart: () => void;
  /** True while checking auth session or loading user data on startup. */
  loading?: boolean;
  /** External fade-out trigger when transitioning automatically to a signed-in portal. */
  exiting?: boolean;
}

/**
 * Full-viewport animated opening splash screen for Etamman (اطمّن).
 * Features the moving brand logo framed inside concentric breathing care-circle
 * orbits (representing the patient, doctor, and trusted relative), the exact
 * login screen slogan (S01_tagline), and a prominent Start CTA straight to login.
 */
export function SplashScreen({
  locale,
  onToggleLocale,
  onStart,
  loading = false,
  exiting: externalExiting = false,
}: SplashScreenProps) {
  const [localExiting, setLocalExiting] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const exiting = localExiting || externalExiting;
  const ar = locale === 'ar';
  const ForwardArrow = ar ? ArrowLeft : ArrowRight;

  const handleStart = () => {
    if (exiting || loading) return;
    setLocalExiting(true);
    window.setTimeout(() => {
      onStart();
    }, 600);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={exiting ? { opacity: 0, scale: 1.025 } : { opacity: 1, scale: 1 }}
      transition={{ duration: exiting ? 0.6 : 0.9, ease: [0.16, 1, 0.3, 1] }}
      dir={ar ? 'rtl' : 'ltr'}
      className="relative min-h-[100dvh] w-full flex flex-col justify-between overflow-x-clip bg-[var(--bg)] text-[var(--ink)] pt-safe pb-safe select-none"
    >
      {/* Soft atmospheric breathing background washes */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="splash-aura absolute -top-24 -start-24 w-[420px] h-[420px] sm:w-[560px] sm:h-[560px] rounded-full blur-3xl opacity-70"
          style={{
            background:
              'radial-gradient(circle, color-mix(in srgb, var(--primary-soft) 90%, transparent) 0%, transparent 70%)',
          }}
        />
        <div
          className="splash-aura absolute top-1/3 -end-28 w-[360px] h-[360px] sm:w-[500px] sm:h-[500px] rounded-full blur-3xl opacity-65"
          style={{
            animationDelay: '-5s',
            background:
              'radial-gradient(circle, color-mix(in srgb, var(--warm-soft) 85%, transparent) 0%, transparent 72%)',
          }}
        />
        <div
          className="splash-aura absolute -bottom-28 start-1/3 w-[380px] h-[380px] sm:w-[520px] sm:h-[520px] rounded-full blur-3xl opacity-60"
          style={{
            animationDelay: '-8s',
            background:
              'radial-gradient(circle, color-mix(in srgb, var(--sage-soft) 85%, transparent) 0%, transparent 70%)',
          }}
        />
      </div>

      {/* Minimal Top Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <span className="text-base sm:text-lg font-bold tracking-tight text-[var(--primary)] whitespace-nowrap shrink-0">
          {ar ? 'اطمّن' : 'Etamman'}
        </span>

        <button
          type="button"
          onClick={onToggleLocale}
          aria-label={ar ? 'Switch language to English' : 'تغيير اللغة إلى العربية'}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-[var(--line)] bg-[var(--surface)]/85 backdrop-blur-md text-sm font-medium text-[var(--ink)] hover:border-[var(--primary)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Globe className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
          <span>{ar ? 'EN' : 'عربي'}</span>
        </button>
      </header>

      {/* Center Stage: Moving Brand Logo + Care-Circle Orbits + Exact Login Slogan */}
      <main className="relative z-10 flex-1 w-full max-w-4xl mx-auto px-6 sm:px-8 py-6 sm:py-10 flex flex-col items-center justify-center text-center">
        {/* Moving Logo Stage */}
        <motion.div
          initial={{ opacity: 0, scale: 0.86, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 1.3, ease: [0.16, 1, 0.3, 1] }}
          className="relative flex items-center justify-center w-[248px] h-[248px] sm:w-[304px] sm:h-[304px] mb-6 sm:mb-8"
        >
          {/* Breathing soft aura rings */}
          <div
            aria-hidden="true"
            className="splash-ripple absolute inset-6 rounded-full border border-[var(--primary)]/35"
          />
          <div
            aria-hidden="true"
            className="splash-ripple-delay absolute inset-6 rounded-full border border-[var(--warm)]/35"
          />
          <div
            aria-hidden="true"
            className="splash-halo absolute inset-10 rounded-full"
            style={{
              background:
                'radial-gradient(circle, color-mix(in srgb, var(--primary-soft) 80%, transparent) 0%, transparent 72%)',
            }}
          />

          {/* Outer slowly orbiting care-circle ring (3 pillars arc) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 300 300"
            className="splash-orbit-cw absolute inset-0 w-full h-full pointer-events-none"
          >
            <circle
              cx="150"
              cy="150"
              r="138"
              fill="none"
              stroke="var(--line)"
              strokeWidth="1"
              strokeDasharray="4 8"
              opacity="0.9"
            />
            <circle
              cx="150"
              cy="150"
              r="138"
              fill="none"
              stroke="var(--primary)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="96 771"
              strokeDashoffset="0"
              opacity="0.72"
            />
            <circle
              cx="150"
              cy="150"
              r="138"
              fill="none"
              stroke="var(--warm)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="68 799"
              strokeDashoffset="-290"
              opacity="0.78"
            />
            <circle
              cx="150"
              cy="150"
              r="138"
              fill="none"
              stroke="var(--sage)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="76 791"
              strokeDashoffset="-575"
              opacity="0.72"
            />
            {/* Three calm care-circle orbital beads: patient, doctor, loved one */}
            <circle cx="150" cy="12" r="5" fill="var(--primary)" />
            <circle cx="270" cy="219" r="4.5" fill="var(--coral)" />
            <circle cx="30" cy="219" r="4.5" fill="var(--sage)" />
          </svg>

          {/* Inner counter-rotating subtle arc */}
          <svg
            aria-hidden="true"
            viewBox="0 0 240 240"
            className="splash-orbit-ccw absolute inset-7 w-[calc(100%-3.5rem)] h-[calc(100%-3.5rem)] pointer-events-none"
          >
            <circle
              cx="120"
              cy="120"
              r="112"
              fill="none"
              stroke="var(--primary)"
              strokeWidth="1.25"
              strokeLinecap="round"
              strokeDasharray="42 190"
              opacity="0.32"
            />
          </svg>

          {/* Floating Brand Logo Emblem */}
          <div className="splash-float relative z-10 w-[132px] h-[132px] sm:w-[164px] sm:h-[164px] rounded-[34px] sm:rounded-[40px] bg-[var(--sand-card)] ring-1 ring-black/8 dark:ring-white/15 shadow-[0_24px_60px_-14px_rgba(0,52,65,0.26)] overflow-hidden flex items-center justify-center">
            {!imgFailed ? (
              <img
                src="/app-icon-mark.png?v=3"
                alt={t(locale, 'appName')}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-3xl font-bold text-[var(--primary)]">
                {ar ? 'اطمّن' : 'E'}
              </span>
            )}
            {/* Subtle diagonal glass sheen sweeping calmly over the tile */}
            <div
              aria-hidden="true"
              className="splash-sheen pointer-events-none absolute inset-y-0 -start-1/3 w-1/2 -skew-x-12"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.42) 50%, transparent 100%)',
              }}
            />
          </div>
        </motion.div>

        {/* Brand Display Headline */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.1, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-3 sm:space-y-4 max-w-2xl"
        >
          <p className="text-xs sm:text-sm font-medium text-[var(--mute)] tracking-normal">
            {ar ? 'اطمّن · Etamman' : 'Etamman · اطمّن'}
          </p>

          <h1
            className="font-bold text-[var(--ink)] leading-[1.18] text-balance"
            style={{ fontSize: 'clamp(1.95rem, 4.8vw, 3.25rem)' }}
          >
            {ar ? 'دايرة رعاية يومية هادئة' : 'Your daily care circle'}
          </h1>

          {/* Exact slogan from the login screen (S01_tagline) */}
          <p className="text-[17px] sm:text-[20px] text-[var(--ink-2)] leading-relaxed text-balance max-w-xl mx-auto">
            {t(locale, 'S01_tagline')}
          </p>
        </motion.div>

        {/* Unboxed care pillars separator line (zero pills) */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.0, delay: 0.95, ease: [0.16, 1, 0.3, 1] }}
          className="mt-6 sm:mt-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm text-[var(--mute)]"
        >
          <span>{ar ? 'متابعة يومية' : 'Daily check-ins'}</span>
          <span aria-hidden="true">·</span>
          <span>{ar ? 'طبيبك متابع' : 'Doctor oversight'}</span>
          <span aria-hidden="true">·</span>
          <span>{ar ? 'أهلك مطمّنين' : 'Trusted circle'}</span>
        </motion.div>
      </main>

      {/* Bottom Thumb-Zone Action Area */}
      <footer className="relative z-10 w-full max-w-md mx-auto px-6 pb-8 sm:pb-12 pt-4 flex flex-col items-center gap-3">
        {loading ? (
          <div className="w-48 space-y-2.5 text-center" role="status" aria-live="polite">
            <div className="h-1 w-full rounded-full bg-[var(--line)] overflow-hidden">
              <div
                className="h-full w-1/2 rounded-full bg-[var(--primary)]"
                style={{ animation: 'etamman-sheen 3s ease-in-out infinite' }}
              />
            </div>
            <p className="text-xs text-[var(--mute)]">{t(locale, 'loading')}</p>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.95, delay: 1.35, ease: [0.16, 1, 0.3, 1] }}
            className="w-full flex flex-col items-center gap-3"
          >
            <button
              type="button"
              onClick={handleStart}
              className="group relative inline-flex items-center justify-center gap-3 w-full sm:w-auto sm:min-w-[240px] min-h-[56px] px-10 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-base sm:text-[17px] font-semibold shadow-[0_14px_34px_-10px_rgba(0,52,65,0.42)] hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] transition-all duration-150 cursor-pointer whitespace-nowrap"
            >
              <span>{ar ? 'ابدأ' : 'Start'}</span>
              <ForwardArrow
                className={`w-5 h-5 transition-transform duration-150 ${
                  ar ? 'group-hover:-translate-x-1' : 'group-hover:translate-x-1'
                }`}
                strokeWidth={2.2}
              />
            </button>

            <p className="text-xs text-[var(--mute)]">
              {ar ? 'تسجيل الدخول الآمن في الخطوة التالية' : 'Continues straight to sign in'}
            </p>
          </motion.div>
        )}
      </footer>
    </motion.div>
  );
}
