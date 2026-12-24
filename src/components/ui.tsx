import React from 'react';
import { LifeBuoy, Minus, Plus, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { Locale, RiskLevel } from '../shared/types';
import { labelArFor, ScaleOption } from '../shared/questionBank';
import { t } from '../shared/i18n';

// C04 Button
export function Button({
  variant = 'primary',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'warm' | 'lavender';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-[16px] px-5 py-3 min-h-[48px] font-medium text-[16px] transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';
  const styles: Record<string, string> = {
    primary: 'bg-[var(--primary)] text-[var(--on-primary)] shadow-sm shadow-[var(--primary)]/15 hover:opacity-95',
    secondary:
      'bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50 hover:bg-[var(--primary-soft)]/35',
    ghost: 'bg-transparent text-[var(--primary)] hover:bg-[var(--primary-soft)]/50',
    danger: 'bg-[var(--danger)] text-white dark:text-[#690005] shadow-sm shadow-[var(--danger)]/20 hover:opacity-95',
    warm: 'bg-[var(--warm)] text-white dark:text-[#5E1B02] shadow-sm shadow-[var(--warm)]/20 hover:opacity-95',
    lavender: 'bg-[var(--lavender)] text-white dark:text-[#231F3A] shadow-sm shadow-[var(--lavender)]/20 hover:opacity-95',
  };
  return (
    <button className={`${base} ${styles[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

// C03 HelpButton
export function HelpButton({
  locale,
  onClick,
  compactMobile = false,
}: {
  locale: Locale;
  onClick: () => void;
  compactMobile?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t(locale, 'needHelp')}
      className={`inline-flex items-center justify-center rounded-full bg-[var(--warm-soft)] border border-[var(--warm)]/30 text-[var(--ink)] font-medium whitespace-nowrap shrink-0 cursor-pointer hover:border-[var(--warm)]/60 active:scale-[0.98] transition-all duration-150 focus-visible:outline-2 focus-visible:outline-[var(--primary)] ${
        compactMobile
          ? 'gap-1.5 px-2.5 sm:px-3.5 min-h-[36px] sm:min-h-[40px] text-xs sm:text-sm'
          : 'gap-2 px-3.5 py-2 min-h-[44px] text-sm'
      }`}
    >
      <LifeBuoy className="w-4 h-4 text-[var(--warm)] shrink-0" strokeWidth={2} />
      {compactMobile ? (
        <>
          <span className="sm:hidden">{locale === 'ar' ? 'مساعدة' : 'Help'}</span>
          <span className="hidden sm:inline">{t(locale, 'needHelp')}</span>
        </>
      ) : (
        <span>{t(locale, 'needHelp')}</span>
      )}
    </button>
  );
}

// C10 Card (single-elevation hairline border, calm playful surface support)
export function Card({
  className = '',
  children,
  onClick,
  style,
}: {
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  style?: React.CSSProperties;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        style={style}
        className={`w-full text-start bg-[var(--surface)] border border-[var(--line)] rounded-[22px] p-5 hover:border-[var(--primary)]/50 active:scale-[0.99] transition-all duration-150 cursor-pointer ${className}`}
      >
        {children}
      </button>
    );
  }
  return (
    <div
      style={style}
      className={`bg-[var(--surface)] border border-[var(--line)] rounded-[22px] p-5 ${className}`}
    >
      {children}
    </div>
  );
}

// C09 Progress dots (calm botanical gradient across steps)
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
  const activeColors = [
    'bg-[var(--lavender)]',
    'bg-[var(--sky)]',
    'bg-[var(--primary)]',
    'bg-[var(--sage)]',
    'bg-[var(--warm)]',
  ];
  return (
    <div className="flex items-center gap-2" aria-label={srText}>
      {Array.from({ length: total }).map((_, idx) => {
        const isCurrent = idx === current;
        const isDone = idx < current;
        const colorCls = activeColors[idx % activeColors.length];
        return (
          <span
            key={idx}
            className={`h-2.5 rounded-full transition-all duration-200 ${
              isCurrent
                ? `w-7 ${colorCls}`
                : isDone
                ? `w-2.5 ${colorCls} opacity-55`
                : 'w-2.5 bg-[var(--line)]'
            }`}
          />
        );
      })}
    </div>
  );
}

// Neutral SVG horizon/wave indicators with calm non-judgmental pastel accents
function NeutralLevelIcon({ level }: { level: number }) {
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

// Calm non-judgmental palette per subjective scale option (never red/green)
const SCALE_TINTS: Record<number, { soft: string; accent: string }> = {
  1: { soft: 'var(--lavender-soft)', accent: 'var(--lavender)' },
  2: { soft: 'var(--sky-soft)', accent: 'var(--sky)' },
  3: { soft: 'var(--primary-soft)', accent: 'var(--primary)' },
  4: { soft: 'var(--sage-soft)', accent: 'var(--sage)' },
  5: { soft: 'var(--warm-soft)', accent: 'var(--warm)' },
};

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
        const tint = SCALE_TINTS[opt.value] || SCALE_TINTS[3];
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(opt)}
            style={
              selected
                ? {
                    backgroundColor: tint.soft,
                    borderColor: tint.accent,
                  }
                : undefined
            }
            className={`w-full min-h-[58px] px-4 py-3 rounded-[18px] border flex items-center gap-3.5 text-start transition-all duration-150 active:scale-[0.99] cursor-pointer ${
              selected
                ? 'text-[var(--ink)] font-semibold'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50'
            }`}
          >
            <span
              className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 transition-colors"
              style={{
                backgroundColor: tint.soft,
                color: tint.accent,
              }}
            >
              <NeutralLevelIcon level={opt.value} />
            </span>
            <span className="text-[17px]">{locale === 'ar' ? labelArFor(opt) : opt.labelEn}</span>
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
      <div
        className="rounded-[24px] border border-[var(--line)] p-6 flex items-center justify-center gap-6"
        style={{
          background: 'linear-gradient(135deg, var(--lavender-soft) 0%, var(--surface) 55%, var(--warm-soft) 100%)',
        }}
      >
        <button
          type="button"
          onClick={() => onChange(Math.max(0, Number((value - 0.5).toFixed(1))))}
          aria-label={locale === 'ar' ? 'نقص نص ساعة' : 'Decrease by 0.5 hours'}
          className="w-14 h-14 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--lavender)] active:scale-[0.96] transition-transform cursor-pointer"
        >
          <Minus className="w-6 h-6" strokeWidth={1.75} />
        </button>

        <div className="min-w-[120px] text-center">
          <div className="text-[44px] font-bold tabular-nums leading-none text-[var(--ink)]">
            {value}
          </div>
          <div className="text-sm font-medium text-[var(--lavender)] mt-1.5">
            {locale === 'ar' ? 'ساعة نوم' : 'hours slept'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onChange(Math.min(16, Number((value + 0.5).toFixed(1))))}
          aria-label={locale === 'ar' ? 'زود نص ساعة' : 'Increase by 0.5 hours'}
          className="w-14 h-14 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center text-[var(--ink)] hover:border-[var(--warm)] active:scale-[0.96] transition-transform cursor-pointer"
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
            className={`min-h-[44px] px-4 rounded-full border text-sm font-medium tabular-nums cursor-pointer active:scale-[0.97] transition-all duration-150 ${
              value === q
                ? 'bg-[var(--lavender-soft)] border-[var(--lavender)] text-[var(--ink)] font-semibold'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink-2)] hover:border-[var(--lavender)]/50'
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
  const palette = [
    { soft: 'var(--sage-soft)', accent: 'var(--sage)' },
    { soft: 'var(--sky-soft)', accent: 'var(--sky)' },
    { soft: 'var(--lavender-soft)', accent: 'var(--lavender)' },
    { soft: 'var(--warm-soft)', accent: 'var(--warm)' },
  ];
  return (
    <div className="space-y-3" role="radiogroup">
      {options.map((opt, idx) => {
        const selected = value === opt.value;
        const tone = palette[idx % palette.length];
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(opt)}
            style={
              selected
                ? { backgroundColor: tone.soft, borderColor: tone.accent }
                : undefined
            }
            className={`w-full min-h-[58px] px-4 py-3.5 rounded-[18px] border flex items-center justify-between gap-3 text-start transition-all duration-150 active:scale-[0.99] cursor-pointer ${
              selected
                ? 'text-[var(--ink)] font-semibold'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--primary)]/50'
            }`}
          >
            <span className="text-[17px] leading-snug">
              {locale === 'ar' ? labelArFor(opt) : opt.labelEn}
            </span>
            <span
              className="w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center transition-colors"
              style={{ borderColor: selected ? tone.accent : 'var(--line)' }}
            >
              {selected && (
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: tone.accent }}
                />
              )}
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
      <div className="w-full md:max-w-lg bg-[var(--surface)] border border-[var(--line)] rounded-t-[28px] md:rounded-[24px] p-6 max-h-[90vh] overflow-y-auto space-y-5">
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
          checked ? 'bg-[var(--sage)]' : 'bg-[var(--line)]'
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
      dotClass: 'w-1.5 h-1.5 bg-[var(--sage)]',
      textClass: 'text-[var(--sage)]',
      bgClass: 'bg-[var(--sage-soft)] border-[var(--sage)]/30',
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

// StabilityBadge (Strictly for Doctor & Admin views — deterministic 0–100 stability score)
export function StabilityBadge({
  score,
  band,
  locale,
}: {
  score: number;
  band: 'stable' | 'watch' | 'elevated' | 'critical';
  locale: Locale;
}) {
  const styles: Record<typeof band, { labelAr: string; labelEn: string; cls: string }> = {
    stable: {
      labelAr: 'استقرار',
      labelEn: 'Stability',
      cls: 'bg-[var(--sage-soft)] border-[var(--sage)]/30 text-[var(--sage)]',
    },
    watch: {
      labelAr: 'متابعة',
      labelEn: 'Stability',
      cls: 'bg-[var(--risk-yellow)]/10 border-[var(--risk-yellow)]/30 text-[var(--risk-yellow)]',
    },
    elevated: {
      labelAr: 'تذبذب',
      labelEn: 'Stability',
      cls: 'bg-[var(--risk-orange)]/10 border-[var(--risk-orange)]/30 text-[var(--risk-orange)]',
    },
    critical: {
      labelAr: 'حرج',
      labelEn: 'Stability',
      cls: 'bg-[var(--danger)]/10 border-[var(--danger)]/30 text-[var(--danger)]',
    },
  };
  const cfg = styles[band];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold tabular-nums whitespace-nowrap ${cfg.cls}`}
    >
      <span>{locale === 'ar' ? cfg.labelAr : cfg.labelEn}</span>
      <span>{Math.round(score)}/100</span>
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

export interface BottomShortcutNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  active: boolean;
  onClick: () => void;
  activeColor?: string;
  activeSoft?: string;
  badgeCount?: number;
  badgeDot?: boolean;
}

// Shared fixed bottom shortcut bar (matches Client C02 BottomNav styling)
export function BottomShortcutNav({
  items,
  ariaLabel,
}: {
  items: BottomShortcutNavItem[];
  ariaLabel: string;
}) {
  const gridColsClass =
    items.length === 3
      ? 'grid-cols-3'
      : items.length === 5
        ? 'grid-cols-5'
        : 'grid-cols-4';

  return (
    <nav
      className="fixed bottom-0 inset-x-0 z-30 pb-safe bg-[var(--surface)]/92 backdrop-blur-md border-t border-[var(--line)]"
      aria-label={ariaLabel}
    >
      <div className={`max-w-2xl mx-auto grid ${gridColsClass} h-16`}>
        {items.map((item) => {
          const Icon = item.icon;
          const activeColor = item.activeColor ?? 'var(--primary)';
          const activeSoft = item.activeSoft ?? 'var(--primary-soft)';
          const count = item.badgeCount ?? 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={item.active ? 'page' : undefined}
              style={item.active ? { color: activeColor } : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-w-0 px-1 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--primary)] ${
                item.active ? 'font-semibold' : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              <span
                className="relative inline-flex items-center justify-center px-3 sm:px-3.5 py-1 rounded-full transition-colors"
                style={item.active ? { backgroundColor: activeSoft } : undefined}
              >
                <Icon className="w-5 h-5" strokeWidth={item.active ? 2.2 : 1.75} />
                {count > 0 && (
                  <span
                    className="absolute -top-0.5 end-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold leading-4 text-center tabular-nums"
                    aria-hidden="true"
                  >
                    {count > 9 ? '9+' : count}
                  </span>
                )}
                {count <= 0 && item.badgeDot && (
                  <span
                    className="absolute top-0.5 end-1.5 w-2 h-2 rounded-full bg-[var(--warm)]"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span className="text-[11px] leading-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

