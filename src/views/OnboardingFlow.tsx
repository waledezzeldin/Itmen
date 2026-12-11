import React, { useState } from 'react';
import { ShieldCheck, Clock, HeartHandshake, Phone, LifeBuoy, Globe } from 'lucide-react';
import { BUNDLED_SAFETY_CONFIG, CONSENT_VERSION, COUNTRY_META } from '../shared/safetyConfig';
import { t } from '../shared/i18n';
import { CountryCode, Dialect, Locale } from '../shared/types';
import { Button, Card } from '../components/ui';

export function WelcomeScreen({
  locale,
  onToggleLocale,
  onSignInGoogle,
  onOpenRelativeInvite,
  signingIn,
  authError,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  onSignInGoogle: () => void;
  onOpenRelativeInvite: () => void;
  signingIn: boolean;
  authError?: string;
}) {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--bg)] text-[var(--ink)] p-6">
      <div className="max-w-3xl w-full mx-auto flex items-center justify-between">
        <span className="text-xl font-bold tracking-tight text-[var(--primary)]">
          {t(locale, 'appName')}
        </span>
        <button
          type="button"
          onClick={onToggleLocale}
          className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-full border border-[var(--line)] bg-[var(--surface)] text-sm font-medium cursor-pointer"
        >
          <Globe className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
          <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
        </button>
      </div>

      <main className="max-w-xl w-full mx-auto py-12 space-y-8">
        <div className="space-y-4">
          <h1 className="text-[36px] md:text-[44px] font-bold leading-[1.2] text-balance text-[var(--ink)]">
            {t(locale, 'appName')} —{' '}
            {locale === 'ar' ? 'دايرة رعاية يومية' : 'Your daily care circle'}
          </h1>
          <p className="text-[19px] text-[var(--ink-2)] leading-relaxed">{t(locale, 'S01_tagline')}</p>
        </div>

        <Card className="space-y-4">
          <div className="flex items-start gap-3.5">
            <Clock className="w-5 h-5 text-[var(--primary)] shrink-0 mt-1" strokeWidth={1.75} />
            <p className="text-[16px] text-[var(--ink)]">{t(locale, 'S01_b1')}</p>
          </div>
          <div className="flex items-start gap-3.5">
            <ShieldCheck className="w-5 h-5 text-[var(--primary)] shrink-0 mt-1" strokeWidth={1.75} />
            <p className="text-[16px] text-[var(--ink)]">{t(locale, 'S01_b2')}</p>
          </div>
          <div className="flex items-start gap-3.5">
            <HeartHandshake className="w-5 h-5 text-[var(--warm)] shrink-0 mt-1" strokeWidth={1.75} />
            <p className="text-[16px] text-[var(--ink)]">{t(locale, 'S01_b3')}</p>
          </div>
        </Card>

        <div className="space-y-3">
          <Button
            variant="primary"
            className="w-full min-h-[54px] text-[17px]"
            disabled={signingIn}
            onClick={onSignInGoogle}
          >
            {signingIn ? t(locale, 'loading') : t(locale, 'S01_ctaStart')}
          </Button>
          {authError && (
            <p className="text-sm text-[var(--danger)] text-center">{authError}</p>
          )}
          <Button variant="ghost" className="w-full" onClick={onOpenRelativeInvite}>
            {t(locale, 'S01_ctaRelativeLink')}
          </Button>
        </div>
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
  }) => Promise<void>;
}) {
  const [step, setStep] = useState<'dialect' | 'consent' | 'safety' | 'time'>('dialect');
  const [dialect, setDialect] = useState<Dialect>(initialLocale === 'ar' ? 'egyptian' : 'english');
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [displayName, setDisplayName] = useState(initialName.split(' ')[0] || '');
  const [country, setCountry] = useState<CountryCode>('EG');
  const [agreed, setAgreed] = useState(false);
  const [checkinTime, setCheckinTime] = useState('21:00');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const dialects: { id: Dialect; label: string; sample: string; targetLocale: Locale }[] = [
    { id: 'egyptian', label: 'مصري', sample: 'أهلًا، عامل إيه النهارده؟', targetLocale: 'ar' },
    { id: 'gulf', label: 'خليجي', sample: 'هلا والله، شلونك اليوم؟', targetLocale: 'ar' },
    { id: 'msa', label: 'عربي فصحى', sample: 'مرحبًا، كيف حالك اليوم؟', targetLocale: 'ar' },
    { id: 'english', label: 'English', sample: 'Hi there, how are you feeling today?', targetLocale: 'en' },
  ];

  const cfg = BUNDLED_SAFETY_CONFIG[country];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-6">
      <div className="max-w-lg w-full space-y-6">
        {step === 'dialect' && (
          <div className="space-y-6">
            <h1 className="text-[26px] font-bold">{t(locale, 'S04_title')}</h1>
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
                    className={`p-4 rounded-[16px] border text-start cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--primary-soft)] border-[var(--primary)]'
                        : 'bg-[var(--surface)] border-[var(--line)]'
                    }`}
                  >
                    <div className="font-semibold text-[16px]">{d.label}</div>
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
                    className={`min-h-[48px] rounded-[14px] border text-sm font-medium cursor-pointer ${
                      country === c
                        ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)]'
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
              onClick={() => setStep('consent')}
            >
              {t(locale, 'S04_continue')}
            </Button>
          </div>
        )}

        {step === 'consent' && (
          <div className="space-y-6">
            <h1 className="text-[26px] font-bold">{t(locale, 'S05_title')}</h1>
            <Card className="space-y-4">
              <p className="text-[16px] leading-relaxed">{t(locale, 'S05_summary')}</p>
              <div className="pt-3 border-t border-[var(--line)] space-y-1">
                <div className="font-semibold text-[15px]">{t(locale, 'S05_aiTitle')}</div>
                <p className="text-sm text-[var(--ink-2)] leading-relaxed">{t(locale, 'S05_aiBody')}</p>
              </div>
              <p className="text-xs text-[var(--mute)]">{t(locale, 'S05_note')}</p>
            </Card>

            <label className="flex items-start gap-3 p-4 rounded-[16px] bg-[var(--surface)] border border-[var(--line)] cursor-pointer">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-[var(--primary)]"
              />
              <span className="text-sm text-[var(--ink)] leading-relaxed">{t(locale, 'S05_checkbox')}</span>
            </label>

            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => setStep('dialect')}>
                {t(locale, 'back')}
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                disabled={!agreed}
                onClick={() => setStep('safety')}
              >
                {t(locale, 'S05_agree')}
              </Button>
            </div>
          </div>
        )}

        {step === 'safety' && (
          <div className="space-y-6">
            <div className="w-12 h-12 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center">
              <LifeBuoy className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <h1 className="text-[26px] font-bold">{t(locale, 'S06_title')}</h1>
            <p className="text-[17px] text-[var(--ink-2)] leading-relaxed">{t(locale, 'S06_body')}</p>

            <Card className="space-y-3">
              <div className="text-sm text-[var(--mute)]">
                {locale === 'ar' ? COUNTRY_META[country].nameAr : COUNTRY_META[country].nameEn}
              </div>
              <a
                href={`tel:${cfg.emergencyAmbulance}`}
                className="w-full min-h-[56px] rounded-[14px] bg-[var(--danger)] text-white font-semibold px-4 flex items-center justify-between"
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
            <h1 className="text-[26px] font-bold">{t(locale, 'S07_title')}</h1>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { val: '09:00', label: t(locale, 'S07_morning') },
                { val: '14:00', label: t(locale, 'S07_noon') },
                { val: '21:00', label: t(locale, 'S07_night') },
              ].map((chip) => (
                <button
                  key={chip.val}
                  type="button"
                  onClick={() => setCheckinTime(chip.val)}
                  className={`min-h-[48px] rounded-[14px] border text-sm font-medium cursor-pointer ${
                    checkinTime === chip.val
                      ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)]'
                      : 'bg-[var(--surface)] border-[var(--line)]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <input
                type="time"
                value={checkinTime}
                onChange={(e) => setCheckinTime(e.target.value)}
                className="w-full min-h-[48px] px-4 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] font-code"
              />
            </div>

            <label className="flex items-center justify-between gap-4 p-4 rounded-[16px] bg-[var(--surface)] border border-[var(--line)] cursor-pointer">
              <span className="text-sm font-medium">{t(locale, 'S07_reminder')}</span>
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
                className="w-5 h-5 accent-[var(--primary)]"
              />
            </label>

            <Button
              variant="primary"
              className="w-full"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onComplete({
                    displayName: displayName.trim(),
                    locale,
                    dialect,
                    country,
                    checkinTime,
                    reminderEnabled,
                    consentVersion: CONSENT_VERSION,
                  });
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
