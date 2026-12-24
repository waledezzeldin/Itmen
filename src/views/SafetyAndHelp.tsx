import React, { useEffect, useState } from 'react';
import { Phone, MessageCircle, ShieldAlert, HeartHandshake, Users } from 'lucide-react';
import { BUNDLED_SAFETY_CONFIG } from '../shared/safetyConfig';
import { byForm, t } from '../shared/i18n';
import { AlertDispatchResult, CareLink, CountryCode, Locale, PlatformConfig } from '../shared/types';
import { BottomSheet, Button, Card } from '../components/ui';

export function HelpSheet({
  open,
  onClose,
  locale,
  country,
  platformConfig,
  relatives,
  onTriggerDanger,
  onOpenChat,
}: {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  country: CountryCode;
  platformConfig?: PlatformConfig;
  relatives: CareLink[];
  onTriggerDanger: () => void;
  onOpenChat: () => void;
}) {
  const cfg = platformConfig || BUNDLED_SAFETY_CONFIG[country];
  const activeRelatives = relatives.filter((r) => r.type === 'relative' && r.status === 'active');

  return (
    <BottomSheet open={open} onClose={onClose} title={t(locale, 'S12_title')}>
      <div className="space-y-3">
        <Button
          variant="danger"
          className="w-full justify-between"
          onClick={() => {
            onClose();
            onTriggerDanger();
          }}
        >
          <span className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5" strokeWidth={1.75} />
            <span>{t(locale, 'S12_optDanger')}</span>
          </span>
          <span className="font-code text-sm opacity-90">{cfg.emergencyAmbulance}</span>
        </Button>

        {activeRelatives.length > 0 && (
          <div className="bg-[var(--sky-soft)]/55 border border-[var(--sky)]/25 rounded-[18px] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
              <Users className="w-4 h-4 text-[var(--sky)]" strokeWidth={1.75} />
              <span>{t(locale, 'S12_optCircle')}</span>
            </div>
            <div className="space-y-2">
              {activeRelatives.map((rel) => (
                <a
                  key={rel.id}
                  href={`tel:${cfg.emergencyAmbulance}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onTriggerDanger();
                  }}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-sm font-medium text-[var(--ink)] hover:border-[var(--sky)]"
                >
                  <span>{rel.memberName}</span>
                  <span className="text-[var(--sky)] flex items-center gap-1.5">
                    <Phone className="w-4 h-4" strokeWidth={1.75} />
                    <span>{locale === 'ar' ? 'تواصل' : 'Reach out'}</span>
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}

        <Button
          variant="secondary"
          className="w-full justify-start bg-[var(--lavender-soft)]/45 border-[var(--lavender)]/25 hover:border-[var(--lavender)]"
          onClick={() => {
            onClose();
            onOpenChat();
          }}
        >
          <MessageCircle className="w-5 h-5 text-[var(--lavender)]" strokeWidth={1.75} />
          <span>{t(locale, 'S12_optTalk')}</span>
        </Button>

        <a
          href={`tel:${cfg.mentalHealthHotline}`}
          className="w-full inline-flex items-center justify-between gap-2 rounded-[16px] px-5 py-3 min-h-[48px] bg-[var(--sage-soft)]/45 border border-[var(--sage)]/25 text-[var(--ink)] font-medium hover:border-[var(--sage)] transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <HeartHandshake className="w-5 h-5 text-[var(--sage)]" strokeWidth={1.75} />
            <span>{t(locale, 'S12_optHotline')}</span>
          </span>
          <span className="font-code text-sm text-[var(--sage)] font-semibold" dir="ltr">
            {cfg.mentalHealthHotline}
          </span>
        </a>

        <p className="text-center text-xs text-[var(--mute)] pt-2">
          {t(locale, 'notEmergencyFooter')} ·{' '}
          <span className="font-code" dir="ltr">
            {cfg.emergencyAmbulance} / {cfg.emergencyPolice}
          </span>
        </p>
      </div>
    </BottomSheet>
  );
}

export function SafetyScreen({
  open,
  locale,
  country,
  platformConfig,
  relatives,
  dispatch,
  onAfterSafety,
  onOpenChat,
}: {
  open: boolean;
  locale: Locale;
  country: CountryCode;
  platformConfig?: PlatformConfig;
  relatives: CareLink[];
  /** Real delivery result from the server; 'pending' while it is being sent. */
  dispatch: AlertDispatchResult | 'pending' | null;
  onAfterSafety: () => void;
  onOpenChat: () => void;
}) {
  const [step, setStep] = useState<'safety' | 'after'>('safety');
  const [lockSeconds, setLockSeconds] = useState(10);
  const [confirmSafeOpen, setConfirmSafeOpen] = useState(false);

  const cfg = platformConfig || BUNDLED_SAFETY_CONFIG[country];
  const activeRelatives = relatives.filter((r) => r.type === 'relative' && r.status === 'active');

  useEffect(() => {
    if (!open) {
      setStep('safety');
      setLockSeconds(10);
      setConfirmSafeOpen(false);
      return;
    }
    const timer = setInterval(() => {
      setLockSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [open]);

  if (!open) return null;

  if (step === 'after') {
    return (
      <div className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-6 text-center">
          <div className="w-16 h-16 rounded-full bg-[var(--sage-soft)] text-[var(--sage)] flex items-center justify-center mx-auto">
            <HeartHandshake className="w-8 h-8" strokeWidth={1.75} />
          </div>
          <h1 className="text-[28px] font-bold">
            {locale === 'ar' ? 'مبسوطين إنك هنا' : 'We are glad you are here'}
          </h1>
          <p className="text-[17px] text-[var(--ink-2)] leading-relaxed">
            {locale === 'ar'
              ? 'هنطمّن عليك تاني بعد شوية. لو حسيت بأي تعب في أي لحظة، أرقام الطوارئ قدامك دايمًا.'
              : 'We will check in with you again shortly. Emergency contacts stay right here whenever you need them.'}
          </p>
          <Card className="text-start space-y-2">
            <div className="text-sm text-[var(--mute)]">
              {locale === 'ar' ? 'رقم الطوارئ المحلي' : 'Local emergency number'}
            </div>
            <div className="text-xl font-bold font-code text-[var(--danger)]" dir="ltr">
              {cfg.emergencyAmbulance} · {cfg.mentalHealthHotline}
            </div>
          </Card>
          <div className="space-y-3 pt-2">
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                onAfterSafety();
                onOpenChat();
              }}
            >
              {locale === 'ar' ? 'عايز أتكلم شوية' : 'I want to talk a little'}
            </Button>
            <Button variant="secondary" className="w-full" onClick={onAfterSafety}>
              {locale === 'ar' ? 'رجّعني للرئيسية' : 'Back to home'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-6"
      style={{ backgroundColor: 'color-mix(in srgb, var(--danger) 8%, var(--bg))' }}
      role="alertdialog"
      aria-modal="true"
      aria-label={t(locale, 'S20_title')}
    >
      <div className="max-w-md w-full space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-[32px] font-bold text-[var(--ink)]">{t(locale, 'S20_title')}</h1>
          <p className="text-[18px] text-[var(--ink-2)]">{t(locale, 'S20_line')}</p>
        </div>

        <div className="space-y-3">
          <a
            href={`tel:${cfg.emergencyAmbulance}`}
            className="w-full min-h-[64px] rounded-[18px] bg-[var(--danger)] text-white font-bold text-[18px] px-5 flex items-center justify-between hover:opacity-95 transition-opacity"
          >
            <span className="flex items-center gap-3">
              <Phone className="w-6 h-6" strokeWidth={2} />
              <span>{t(locale, 'S20_callEmergency')}</span>
            </span>
            <span className="font-code text-xl" dir="ltr">
              {cfg.emergencyAmbulance}
            </span>
          </a>

          {activeRelatives.map((rel) => (
            <a
              key={rel.id}
              href={`tel:${cfg.emergencyAmbulance}`}
              className="w-full min-h-[54px] rounded-[16px] bg-[var(--primary)] text-[var(--on-primary)] font-semibold text-[16px] px-5 flex items-center justify-between hover:opacity-95"
            >
              <span className="flex items-center gap-2.5">
                <Phone className="w-5 h-5" strokeWidth={1.75} />
                <span>
                  {t(locale, 'S20_callRelative')} {rel.memberName}
                </span>
              </span>
              <span className="text-xs opacity-90">{rel.relation}</span>
            </a>
          ))}

          <a
            href={`tel:${cfg.mentalHealthHotline}`}
            className="w-full min-h-[52px] rounded-[16px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] font-medium px-5 flex items-center justify-between hover:border-[var(--primary)]"
          >
            <span>{t(locale, 'S20_hotline')}</span>
            <span className="font-code text-[var(--primary)] font-semibold" dir="ltr">
              {cfg.mentalHealthHotline}
            </span>
          </a>
        </div>

        {(() => {
          // Only claim what actually happened (open issue 2).
          const ar = locale === 'ar';
          let msg = '';
          if (dispatch === 'pending') {
            msg = ar ? 'بنبعت تنبيه لدايرتك دلوقتي…' : 'Sending an alert to your circle…';
          } else if (dispatch && dispatch.deliveredCount > 0) {
            msg = ar
              ? `وصل تنبيه لـ ${dispatch.deliveredCount} من دايرتك (دكتورك أو الناس اللي ${byForm('اخترتهم', 'اخترتيهم')}).`
              : `An alert reached ${dispatch.deliveredCount} ${dispatch.deliveredCount === 1 ? 'person' : 'people'} in your circle.`;
          } else if (dispatch && dispatch.inAppOnlyCount > 0) {
            msg = ar
              ? byForm(
                  'اتبعت تنبيه لدايرتك جوه التطبيق، وهيشوفوه أول ما يفتحوه. لو تقدر، كلّم حد منهم بنفسك دلوقتي.',
                  'اتبعت تنبيه لدايرتك جوه التطبيق، وهيشوفوه أول ما يفتحوه. لو تقدري، كلّمي حد منهم بنفسك دلوقتي.'
                )
              : 'Your circle got an in-app alert and will see it when they open the app. If you can, call one of them yourself now.';
          }
          return msg ? (
            <p className="text-center text-sm text-[var(--ink-2)] bg-[var(--surface)]/80 border border-[var(--line)] rounded-[14px] py-2.5 px-4" aria-live="polite">
              {msg}
            </p>
          ) : null;
        })()}

        <p className="text-center text-xs text-[var(--mute)]">{t(locale, 'notEmergencyFooter')}</p>

        <div className="pt-2 text-center">
          {!confirmSafeOpen ? (
            <Button
              variant="ghost"
              disabled={lockSeconds > 0}
              onClick={() => setConfirmSafeOpen(true)}
              className="w-full text-[var(--ink-2)]"
            >
              {lockSeconds > 0
                ? `${t(locale, 'S20_imOk')} (${lockSeconds}s)`
                : t(locale, 'S20_imOk')}
            </Button>
          ) : (
            <Card className="space-y-3 text-start">
              <p className="text-sm font-medium text-[var(--ink)]">
                {locale === 'ar'
                  ? 'هل إنت متأكد إنك في أمان دلوقتي؟'
                  : 'Are you sure you are in a safe place right now?'}
              </p>
              <div className="flex gap-2">
                <Button variant="primary" className="flex-1" onClick={() => setStep('after')}>
                  {locale === 'ar' ? 'أيوه، أنا بخير' : 'Yes, I am safe'}
                </Button>
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => setConfirmSafeOpen(false)}
                >
                  {t(locale, 'cancel')}
                </Button>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
