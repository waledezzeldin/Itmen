import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTION_BANK, selectQuestions } from '../src/shared/questionBank';
import type { DailyCheckin } from '../src/shared/types';

function makeCheckin(sleepHours: number, mood = 6): DailyCheckin {
  return {
    date: '2026-12-11',
    answers: [],
    scores: { sleepHours, mood },
    riskLevel: 0,
    riskReasons: [],
    riskSource: 'rules',
    missed: false,
  };
}

describe('questionBank.selectQuestions', () => {
  it('never returns more than 5 questions and starts with mood & sleep', () => {
    const qs = selectQuestions(['mood', 'depression', 'anxiety', 'bipolar', 'risk'], []);
    assert.ok(qs.length <= 5);
    assert.equal(qs[0].id, 'mood_daily');
    assert.equal(qs[1].id, 'sleep_hours');
  });

  it('adds mania indicator after 2 consecutive nights of <=4h sleep', () => {
    const qs = selectQuestions(['mood', 'depression'], [makeCheckin(4), makeCheckin(3)]);
    assert.ok(qs.some((q) => q.id === 'asrm_elevated'));
  });

  it('uses same-day phrasing and options for daily enjoyment and anxiety indicators', () => {
    const phq = QUESTION_BANK.phq_interest;
    const gad = QUESTION_BANK.gad_nervous;
    assert.ok(phq.periodLabelAr?.includes('النهارده'));
    assert.ok(gad.periodLabelAr?.includes('النهارده'));
    assert.ok(phq.options?.every((o) => !o.labelAr.includes('عدة أيام')));
    assert.ok(gad.options?.every((o) => !o.labelAr.includes('عدة أيام')));
  });
});
