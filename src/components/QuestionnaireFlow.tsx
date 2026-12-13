import React, { useState } from 'react';
import { Locale, QuestionnaireId } from '../shared/types';
import { FREQUENCY_OPTIONS, QUESTIONNAIRES } from '../shared/questionnaires';
import { byForm } from '../shared/i18n';
import { BackIcon, Button, CheckinProgress, ChoiceList } from './ui';

/**
 * Periodic questionnaire (PHQ-9 / GAD-7), one item per screen, taps only.
 * The total is never shown to the patient.
 */
export function QuestionnaireFlow({
  instrument,
  locale,
  submitting,
  onCancel,
  onSubmit,
}: {
  instrument: QuestionnaireId;
  locale: Locale;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (items: number[]) => void;
}) {
  const def = QUESTIONNAIRES[instrument];
  const items = locale === 'ar' ? def.itemsAr : def.itemsEn;
  const [idx, setIdx] = useState(0);
  const [values, setValues] = useState<(number | undefined)[]>(() => items.map(() => undefined));
  const complete = values.every((v) => typeof v === 'number');

  const choose = (v: number) => {
    const next = [...values];
    next[idx] = v;
    setValues(next);
    if (idx + 1 < items.length) setTimeout(() => setIdx((i) => i + 1), 300);
  };

  return (
    <div className="max-w-lg mx-auto py-4 space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => (idx > 0 ? setIdx(idx - 1) : onCancel())}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[var(--primary-soft)]/50 cursor-pointer"
          aria-label={locale === 'ar' ? 'رجوع' : 'Back'}
        >
          <BackIcon locale={locale} />
        </button>
        <CheckinProgress current={idx} total={items.length} locale={locale} />
        <span className="text-xs text-[var(--mute)] tabular-nums">
          {idx + 1}/{items.length}
        </span>
      </div>

      <div className="space-y-5">
        <p className="text-sm text-[var(--mute)]">{locale === 'ar' ? def.stemAr : def.stemEn}</p>
        <h2 className="text-[22px] font-semibold leading-snug">{items[idx]}</h2>
        <ChoiceList
          options={FREQUENCY_OPTIONS}
          value={values[idx]}
          locale={locale}
          onSelect={(opt) => choose(opt.value)}
        />
        {idx === items.length - 1 && (
          <Button
            variant="primary"
            className="w-full"
            disabled={!complete || submitting}
            onClick={() => onSubmit(values as number[])}
          >
            {submitting ? (locale === 'ar' ? 'جاري الحفظ…' : 'Saving…') : locale === 'ar' ? 'خلّصت' : 'Finish'}
          </Button>
        )}
        {idx === items.length - 1 && !complete && (
          <p className="text-xs text-[var(--mute)] text-center">
            {locale === 'ar' ? byForm('في سؤال لسه من غير إجابة — ارجع له بزرار الرجوع.', 'في سؤال لسه من غير إجابة — ارجعيله بزرار الرجوع.') : 'A question is still unanswered — go back to answer it.'}
          </p>
        )}
      </div>
    </div>
  );
}
