import React, { useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { Locale } from '../shared/types';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BottomSheet, Button } from './ui';

export function PWAInstallButton({
  locale,
  variant = 'secondary',
  className = '',
}: {
  locale: Locale;
  variant?: 'primary' | 'secondary' | 'ghost';
  className?: string;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  // Android / Chromium one-tap install
  if (isInstallable) {
    return (
      <Button
        variant={variant}
        className={className}
        onClick={install}
      >
        <Download className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.85} />
        <span>{locale === 'ar' ? 'تثبيت التطبيق على الموبايل' : 'Install mobile app'}</span>
      </Button>
    );
  }

  // iOS Safari guided Add to Home Screen
  if (isIOS) {
    return (
      <>
        <Button
          variant={variant}
          className={className}
          onClick={() => setShowIOSGuide(true)}
        >
          <Smartphone className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.85} />
          <span>{locale === 'ar' ? 'إضافة للشاشة الرئيسية (iOS)' : 'Install on iPhone / iPad'}</span>
        </Button>

        <BottomSheet
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title={locale === 'ar' ? 'تثبيت اطمّن على الآيفون' : 'Install Etamman on iPhone / iPad'}
        >
          <div className="space-y-4">
            <div className="p-4 rounded-[18px] bg-[var(--sky-soft)]/60 border border-[var(--sky)]/25 space-y-3 text-sm text-[var(--ink)]">
              <div className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-full bg-[var(--sky)] text-white flex items-center justify-center font-bold shrink-0 text-xs">
                  1
                </span>
                <p className="pt-0.5 leading-relaxed">
                  {locale === 'ar' ? (
                    <>
                      اضغط على زر <strong>المشاركة</strong>{' '}
                      <Share className="inline w-4 h-4 text-[var(--sky)] mx-0.5" /> في شريط سفاري بالأسفل.
                    </>
                  ) : (
                    <>
                      Tap the <strong>Share</strong> button{' '}
                      <Share className="inline w-4 h-4 text-[var(--sky)] mx-0.5" /> in Safari&apos;s toolbar.
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-full bg-[var(--sage)] text-white flex items-center justify-center font-bold shrink-0 text-xs">
                  2
                </span>
                <p className="pt-0.5 leading-relaxed">
                  {locale === 'ar' ? (
                    <>
                      انزل للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية</strong> (Add to Home Screen).
                    </>
                  ) : (
                    <>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </>
                  )}
                </p>
              </div>
            </div>
            <Button
              variant="primary"
              className="w-full"
              onClick={() => setShowIOSGuide(false)}
            >
              {locale === 'ar' ? 'فهمت' : 'Got it'}
            </Button>
          </div>
        </BottomSheet>
      </>
    );
  }

  return null;
}
