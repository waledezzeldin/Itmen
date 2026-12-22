import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTION_BANK, nextSafetyStep, safetyTrigger, selectQuestions } from '../src/shared/questionBank';
import { scoreAssessment } from '../src/shared/riskEngine';
import type { CheckinAnswer } from '../src/shared/types';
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
  it('asks at most 5 tap questions, starts with mood & sleep, ends with the optional free text', () => {
    const qs = selectQuestions(['mood', 'depression', 'anxiety', 'bipolar', 'risk'], [], { hasMedicationPlan: true });
    const taps = qs.filter((q) => q.kind !== 'text_answer');
    assert.ok(taps.length <= 5);
    assert.equal(qs[0].id, 'mood_daily');
    assert.equal(qs[1].id, 'sleep_hours');
    assert.equal(qs[qs.length - 1].id, 'open_thought');
  });

  it('adds the reduced-sleep-need item after 2 nights of <=4h sleep only when the bipolar module is on', () => {
    const shortSleep = [makeCheckin(4), makeCheckin(3)];
    const withBipolar = selectQuestions(['mood', 'bipolar'], shortSleep);
    assert.ok(withBipolar.some((q) => q.id === 'bip_sleep_need'));
    const withoutBipolar = selectQuestions(['mood', 'depression'], shortSleep);
    assert.ok(!withoutBipolar.some((q) => q.module === 'bipolar'));
  });

  it('rotates fairly between the doctor\'s modules and keeps medication adherence daily', () => {
    let hist: DailyCheckin[] = [];
    const seen: string[] = [];
    for (let d = 1; d <= 6; d++) {
      const qs = selectQuestions(['mood', 'depression', 'anxiety'], hist, { hasMedicationPlan: true });
      assert.ok(qs.some((q) => q.id === 'med_adherence'));
      seen.push(qs[2].module);
      const answers: CheckinAnswer[] = qs
        .filter((q) => q.kind !== 'text_answer')
        .map((q) => ({ questionId: q.id, module: q.module, value: q.id === 'mood_daily' ? 4 : q.id === 'sleep_hours' ? 7 : 0 }));
      hist = [{ ...makeCheckin(7), date: `2026-12-0${d}`, answers, scores: scoreAssessment(answers) }, ...hist];
    }
    const dep = seen.filter((m) => m === 'depression' || m === 'mood').length;
    const anx = seen.filter((m) => m === 'anxiety').length;
    assert.ok(dep >= 2 && anx >= 2, `rotation was ${seen.join(',')}`);
  });

  it('always includes the graded safety check in daily check-ins and triggers step 2 for any passive level >= 1', () => {
    const calm = [makeCheckin(7, 8)];
    assert.ok(selectQuestions(['mood'], calm).some((q) => q.id === 'safety_passive'));
    const low = [makeCheckin(7, 2), makeCheckin(7, 4)];
    assert.equal(safetyTrigger(['mood'], low), 'low_mood_2_days');
    assert.ok(selectQuestions(['mood'], low).some((q) => q.id === 'safety_passive'));
    assert.equal(nextSafetyStep('safety_passive', 1)?.id, 'safety_active');
    assert.equal(nextSafetyStep('safety_passive', 2)?.id, 'safety_active');
    assert.equal(nextSafetyStep('safety_passive', 3)?.id, 'safety_active');
    assert.equal(nextSafetyStep('safety_passive', 0), null);
    assert.equal(safetyTrigger(['mood'], calm), null);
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
