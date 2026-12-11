import React from 'react';
import { LifeBuoy, Minus, Plus, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { Locale, RiskLevel } from '../shared/types';
import { ScaleOption } from '../shared/questionBank';
import { t } from '../shared/i18n';

// C04 Button
export function Button({
  variant = 'primary',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-[14px] px-5 py-3 min-h-[48px] font-medium text-[16px] transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';
  const styles: Record<string, string> = {
    primary: 'bg-[var(--primary)] text-white hover:opacity-95 active:scale-[0.99]',
    secondary:
      'bg-transparent border border-[var(--line)] text-[var(--ink)] hover:bg-[var(--primary-soft)]/50',
    ghost: 'bg-transparent text-[var(--primary)] hover:bg-[var(--primary-soft)]/50',
    danger: 'bg-[var(--danger)] text-white hover:opacity-95 active:scale-[0.99]',
  };
  return (
    <button className={`${base} ${styles[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

// C03 HelpButton
export function HelpButton({ locale, onClick }: { locale: Locale; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] rounded-full bg-[var(--primary-soft)] text-[var(--primary)] text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
    >
      <LifeBuoy className="w-4 h-4 shrink-0" strokeWidth={1.75} />
      <span>{t(locale, 'needHelp')}</span>
    </button>
  );
}

// C10 Card (single-elevation hairline border, zero nesting clutter)
export function Card({
  className = '',
  children,
  onClick,
}: {
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`w-full text-start bg-[var(--surface)] border border-[var(--line)] rounded-[20px] p-5 hover:border-[var(--primary)]/50 transition-colors cursor-pointer ${className}`}
      >
        {children}
      </button>
    );
  }
  return (
    <div className={`bg-[var(--surface)] border border-[var(--line)] rounded-[20px] p-5 ${className}`}>
      {children}
    </div>
  );
}

// C09 Progress dots
export function CheckinProgress({
  current,
  total,
  locale,
}: {
  current: number;
  total: number;
  locale: Locale;
}) {
  const srText =
    locale === 'ar' ? `سؤال ${current + 1} من ${total}` : `Question ${current + 1} of ${total}`;
  return (
    <div className="flex items-center gap-2" aria-label={srText}>
      {Array.from({ length: total }).map((_, idx) => {
        const isCurrent = idx === current;
        const isDone = idx < current;
        return (
          <span
            key={idx}
            className={`h-2.5 rounded-full transition-all duration-200 ${
              isCurrent
                ? 'w-6 bg-[var(--primary)]'
                : isDone
                ? 'w-2.5 bg-[var(--primary)]/40'
                : 'w-2.5 bg-[var(--line)]'
            }`}
          />
        );
      })}
    </div>
  );
}

// Minimal neutral SVG line indicators for C05 AnswerScale (never distressed faces, never red/green)
function NeutralLevelIcon({ level }: { level: number }) {
  // Concentric / horizon bars indicating subjective intensity neutrally
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
      {level === 1 && <path d="M8 15.5C9.5 14 14.5 14 16 15.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />}
      {level === 2 && <path d="M8.5 14.5H15.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />}
      {level === 3 && <path d="M8 12.5H16" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />}
      {level === 4 && <path d="M8.5 13C10 14.5 14 14.5 15.5 13" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />}
      {level === 5 && <path d="M8 12.5C9.5 15.5 14.5 15.5 16 12.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />}
    </svg>
  );
}

// C05 AnswerScale
export function AnswerScale({
  options,
  value,
  locale,
  onSelect,
}: {
  options: ScaleOption[];
  value?: number;
  locale: Locale;
  onSelect: (opt: ScaleOption) => void;
}) {
  return (
    <div className="space-y-3" role="radiogroup">
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(opt)}
            className={`w-full min-h-[56px] px-4 py-3 rounded-[14px] border flex items-center gap-3.5 text-start transition-colors cursor-pointer ${
              selected
                ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50'
            }`}
          >
            <span className={selected ? 'text-[var(--primary)]' : 'text-[var(--mute)]'}>
              <NeutralLevelIcon level={opt.value} />
            </span>
            <span className="text-[17px]">{locale === 'ar' ? opt.labelAr : opt.labelEn}</span>
          </button>
        );
      })}
    </div>
  );
}

// C06 NumberStepper (Sleep hours 0-16, step 0.5)
export function NumberStepper({
  value,
  onChange,
  locale,
}: {
  value: number;
  onChange: (v: number) => void;
  locale: Locale;
}) {
  const quickValues = [4, 6, 8, 10];
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-center gap-6 py-4">
        <button
          type="button"
          onClick={() => onChange(Math.max(0, Number((value - 0.5).toFixed(1))))}
          aria-label={locale === 'ar' ? 'نقص نص ساعة' : 'Decrease by 0.5 hours'}
          className="w-14 h-14 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--primary)] cursor-pointer"
        >
          <Minus className="w-6 h-6" strokeWidth={1.75} />
        </button>

        <div className="min-w-[120px] text-center">
          <div className="text-[40px] font-bold tabular-nums leading-none text-[var(--ink)]">
            {value}
          </div>
          <div className="text-sm text-[var(--mute)] mt-1">
            {locale === 'ar' ? 'ساعة' : 'hours'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onChange(Math.min(16, Number((value + 0.5).toFixed(1))))}
          aria-label={locale === 'ar' ? 'زود نص ساعة' : 'Increase by 0.5 hours'}
          className="w-14 h-14 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--primary)] cursor-pointer"
        >
          <Plus className="w-6 h-6" strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex items-center justify-center gap-2.5 flex-wrap">
        {quickValues.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onChange(q)}
            className={`min-h-[44px] px-4 rounded-full border text-sm font-medium tabular-nums cursor-pointer transition-colors ${
              value === q
                ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)]'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink-2)] hover:border-[var(--primary)]/50'
            }`}
          >
            {q} {locale === 'ar' ? 'ساعات' : 'h'}
          </button>
        ))}
      </div>
    </div>
  );
}

// C07 ChoiceList
export function ChoiceList({
  options,
  value,
  locale,
  onSelect,
}: {
  options: ScaleOption[];
  value?: number;
  locale: Locale;
  onSelect: (opt: ScaleOption) => void;
}) {
  return (
    <div className="space-y-3" role="radiogroup">
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(opt)}
            className={`w-full min-h-[56px] px-4 py-3.5 rounded-[14px] border flex items-center justify-between gap-3 text-start transition-colors cursor-pointer ${
              selected
                ? 'bg-[var(--primary-soft)] border-[var(--primary)] text-[var(--primary)] font-semibold'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50'
            }`}
          >
            <span className="text-[17px] leading-snug">
              {locale === 'ar' ? opt.labelAr : opt.labelEn}
            </span>
            <span
              className={`w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center ${
                selected ? 'border-[var(--primary)]' : 'border-[var(--line)]'
              }`}
            >
              {selected && <span className="w-2.5 h-2.5 rounded-full bg-[var(--primary)]" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// C13 Sheet / Modal
export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full md:max-w-lg bg-[var(--surface)] border border-[var(--line)] rounded-t-[24px] md:rounded-[24px] p-6 max-h-[90vh] overflow-y-auto space-y-5">
        <div className="w-10 h-1 rounded-full bg-[var(--line)] mx-auto md:hidden" />
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-xl font-semibold text-[var(--ink)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[var(--mute)] hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// C15 ConsentToggle
export function ConsentToggle({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-[var(--line)] last:border-b-0">
      <div className="space-y-1">
        <div className="text-[16px] font-medium text-[var(--ink)]">{label}</div>
        {description && <p className="text-sm text-[var(--mute)] leading-relaxed">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative w-12 h-7 rounded-full transition-colors shrink-0 mt-0.5 cursor-pointer disabled:opacity-40 ${
          checked ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
        }`}
      >
        <span
          className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-transform ${
            checked ? 'start-6' : 'start-1'
          }`}
        />
      </button>
    </div>
  );
}

// C19 RiskBadge (Strictly for Doctor & Admin views — dot size + color + explicit word)
export function RiskBadge({ level, locale }: { level: RiskLevel; locale: Locale }) {
  const meta: Record<
    RiskLevel,
    { labelAr: string; labelEn: string; dotClass: string; textClass: string; bgClass: string }
  > = {
    0: {
      labelAr: 'مستقر',
      labelEn: 'Stable',
      dotClass: 'w-1.5 h-1.5 bg-[var(--mute)]',
      textClass: 'text-[var(--ink-2)]',
      bgClass: 'bg-[var(--bg)] border-[var(--line)]',
    },
    1: {
      labelAr: 'أصفر',
      labelEn: 'Yellow',
      dotClass: 'w-2 h-2 bg-[var(--risk-yellow)]',
      textClass: 'text-[var(--risk-yellow)]',
      bgClass: 'bg-[var(--risk-yellow)]/10 border-[var(--risk-yellow)]/30',
    },
    2: {
      labelAr: 'برتقالي',
      labelEn: 'Orange',
      dotClass: 'w-2.5 h-2.5 bg-[var(--risk-orange)]',
      textClass: 'text-[var(--risk-orange)]',
      bgClass: 'bg-[var(--risk-orange)]/10 border-[var(--risk-orange)]/30',
    },
    3: {
      labelAr: 'أحمر',
      labelEn: 'Red',
      dotClass: 'w-3 h-3 bg-[var(--danger)]',
      textClass: 'text-[var(--danger)]',
      bgClass: 'bg-[var(--danger)]/10 border-[var(--danger)]/30',
    },
  };
  const cfg = meta[level];
  return (
    <span
      className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-xs font-semibold whitespace-nowrap ${cfg.bgClass} ${cfg.textClass}`}
    >
      <span className={`rounded-full shrink-0 ${cfg.dotClass}`} aria-hidden="true" />
      <span>{locale === 'ar' ? cfg.labelAr : cfg.labelEn}</span>
    </span>
  );
}

export function BackIcon({ locale }: { locale: Locale }) {
  return locale === 'ar' ? (
    <ChevronRight className="w-5 h-5" strokeWidth={1.75} />
  ) : (
    <ChevronLeft className="w-5 h-5" strokeWidth={1.75} />
  );
}
