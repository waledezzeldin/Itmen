import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assessRelativeReportRisk,
  assessRiskRules,
  combineRisk,
  deidentifyText,
  scoreAssessment,
} from '../src/shared/riskEngine';
import type { DailyCheckin } from '../src/shared/types';

function makeCheckin(overrides: Partial<DailyCheckin> = {}): DailyCheckin {
  return {
    date: '2026-12-10',
    answers: [],
    scores: {},
    riskLevel: 0,
    riskReasons: [],
    riskSource: 'rules',
    missed: false,
    ...overrides,
  };
}

describe('riskEngine.scoreAssessment', () => {
  it('maps mood, sleep, energy, adherence, and clinical indicator scores accurately', () => {
    const scores = scoreAssessment([
      { questionId: 'mood_daily', module: 'mood', value: 4 },
      { questionId: 'sleep_hours', module: 'mood', value: 7 },
      { questionId: 'energy_daily', module: 'mood', value: 3 },
      { questionId: 'med_adherence', module: 'mood', value: 0 },
      { questionId: 'phq_interest', module: 'depression', value: 2 },
      { questionId: 'gad_nervous', module: 'anxiety', value: 1 },
      { questionId: 'asrm_elevated', module: 'bipolar', value: 2 },
      { questionId: 'cssrs_intent', module: 'risk', value: 1 },
    ]);

    assert.equal(scores.mood, 8);
    assert.equal(scores.sleepHours, 7);
    assert.equal(scores.energy, 3);
    assert.equal(scores.medicationTaken, false);
    // Raw daily indicators — no scaled pseudo-totals (open issue 7).
    assert.deepEqual(scores.indicators, { energy_daily: 3, phq_interest: 2, gad_nervous: 1, asrm_elevated: 2 });
    assert.equal(scores.phq2, undefined);
    assert.equal(scores.gad2, undefined);
    assert.equal(scores.asrm, undefined);
    // Legacy single C-SSRS item still maps to the red flag.
    assert.equal(scores.cssrsFlag, true);
    assert.equal(scores.safetyStep, 2);
    assert.equal(scores.safetySeverity, 4);
  });

  it('scores the graded 4-level safety screen accurately across passive and active levels', () => {
    const none = scoreAssessment([{ questionId: 'safety_passive', module: 'risk', value: 0 }]);
    assert.equal(none.safetySeverity, 0);
    assert.equal(assessRiskRules({ scores: none }).level, 0);
    assert.equal(assessRiskRules({ scores: none }).stabilityScore, 100);

    const passiveMild = scoreAssessment([{ questionId: 'safety_passive', module: 'risk', value: 1 }]);
    assert.equal(passiveMild.safetyStep, 1);
    assert.equal(passiveMild.safetyPassiveLevel, 1);
    assert.equal(passiveMild.safetySeverity, 1);
    assert.equal(passiveMild.cssrsFlag, undefined);
    const passiveMildEval = assessRiskRules({ scores: passiveMild });
    assert.equal(passiveMildEval.level, 1);
    assert.equal(passiveMildEval.stabilityBand, 'stable'); // 82/100 standalone

    const passiveMod = scoreAssessment([{ questionId: 'safety_passive', module: 'risk', value: 2 }]);
    assert.equal(passiveMod.safetySeverity, 2);
    assert.equal(assessRiskRules({ scores: passiveMod }).level, 2);

    const passivePersistent = scoreAssessment([{ questionId: 'safety_passive', module: 'risk', value: 3 }]);
    assert.equal(passivePersistent.safetySeverity, 2);
    const passivePersistentEval = assessRiskRules({ scores: passivePersistent });
    assert.equal(passivePersistentEval.level, 2);
    assert.ok(passivePersistentEval.stabilityScore < assessRiskRules({ scores: passiveMod }).stabilityScore);

    const activeMild = scoreAssessment([
      { questionId: 'safety_passive', module: 'risk', value: 1 },
      { questionId: 'safety_active', module: 'risk', value: 1 },
    ]);
    assert.equal(activeMild.safetySeverity, 2);
    assert.equal(activeMild.cssrsFlag, undefined);
    const activeMildEval = assessRiskRules({ scores: activeMild });
    assert.equal(activeMildEval.level, 1); // Quiet Yellow log, NO push/relative alarm

    const activeModerate = scoreAssessment([
      { questionId: 'safety_passive', module: 'risk', value: 2 },
      { questionId: 'safety_active', module: 'risk', value: 2 },
    ]);
    assert.equal(activeModerate.safetySeverity, 3);
    assert.equal(activeModerate.cssrsFlag, undefined);
    const activeModerateEval = assessRiskRules({ scores: activeModerate });
    assert.equal(activeModerateEval.level, 2); // Orange doctor notice, NO relative alert

    const activeHardControl = scoreAssessment([
      { questionId: 'safety_passive', module: 'risk', value: 3 },
      { questionId: 'safety_active', module: 'risk', value: 3 },
    ]);
    assert.equal(activeHardControl.safetySeverity, 3);
    assert.equal(activeHardControl.cssrsFlag, undefined);
    const activeHardControlEval = assessRiskRules({ scores: activeHardControl });
    assert.equal(activeHardControlEval.level, 2); // Urgent Orange doctor notice, NO automatic relative panic
    assert.ok(activeHardControlEval.stabilityScore < activeModerateEval.stabilityScore);

    const activeSevere = scoreAssessment([
      { questionId: 'safety_passive', module: 'risk', value: 3 },
      { questionId: 'safety_active', module: 'risk', value: 4 },
    ]);
    assert.equal(activeSevere.cssrsFlag, true);
    assert.equal(activeSevere.safetySeverity, 4);
    const activeSevereEval = assessRiskRules({ scores: activeSevere });
    assert.equal(activeSevereEval.level, 3); // True imminent danger → Red + consented relatives
    assert.equal(activeSevereEval.stabilityBand, 'critical');
    assert.ok(activeSevereEval.stabilityScore < activeHardControlEval.stabilityScore);
  });

  it('applies per-item concern thresholds to raw indicators', () => {
    const high = scoreAssessment([{ questionId: 'phq_interest', module: 'depression', value: 2 }]);
    assert.equal(assessRiskRules({ scores: high }).level, 2);
    const low = scoreAssessment([{ questionId: 'phq_interest', module: 'depression', value: 1 }]);
    assert.equal(assessRiskRules({ scores: low }).level, 0);
    // Lifestyle items carry no risk threshold.
    const eating = scoreAssessment([{ questionId: 'life_eating', module: 'lifestyle', value: -2 }]);
    assert.equal(assessRiskRules({ scores: eating }).level, 0);
  });
});

describe('riskEngine.assessRiskRules', () => {
  it('returns Level 0 and high stability for calm check-in with good sleep and adherence', () => {
    const res = assessRiskRules({
      scores: { mood: 8, sleepHours: 7, medicationTaken: true, phq2: 0, gad2: 0 },
      freeText: 'يوم هادي وكويس الحمد لله',
      recentCheckins: [],
    });
    assert.equal(res.level, 0);
    assert.equal(res.reasons.length, 0);
    assert.equal(res.stabilityScore, 100);
    assert.equal(res.stabilityBand, 'stable');
  });

  it('escalates risk cumulatively when multiple moderate signals lower stability below threshold', () => {
    const res = assessRiskRules({
      scores: {
        mood: 2, // -20
        sleepHours: 4, // -12
        medicationTaken: false, // -10
        indicators: { phq_interest: 1, gad_nervous: 1 }, // -6 sub-threshold
      },
    });
    assert.equal(res.stabilityScore, 52);
    assert.equal(res.stabilityBand, 'elevated');
    assert.equal(res.level, 2);
    assert.ok(res.reasons.some((r) => r.includes('Cumulative stability drop')));
  });

  it('returns Level 1 with exact missed medication names', () => {
    const res = assessRiskRules({
      scores: {
        medicationTaken: false,
        missedMedicationNames: ['Quetiapine', 'Lithium'],
      },
    });
    assert.equal(res.level, 1);
    assert.ok(res.reasons.some((r) => r.includes('Quetiapine, Lithium')));
  });

  it('returns Level 1 for 3 consecutive low mood days', () => {
    const res = assessRiskRules({
      scores: { mood: 4 },
      recentCheckins: [
        makeCheckin({ scores: { mood: 2 } }),
        makeCheckin({ scores: { mood: 4 } }),
      ],
    });
    assert.equal(res.level, 1);
    assert.ok(res.reasons.some((r) => r.includes('3 consecutive days')));
  });

  it('returns Level 2 for 2 consecutive nights of <=4h sleep', () => {
    const res = assessRiskRules({
      scores: { sleepHours: 3 },
      recentCheckins: [makeCheckin({ scores: { sleepHours: 4 } })],
    });
    assert.equal(res.level, 2);
    assert.ok(res.reasons.some((r) => r.includes('Sleep <= 4h')));
  });

  it('returns Level 2 for elevated PHQ/GAD/ASRM scores or orange phrases', () => {
    assert.equal(assessRiskRules({ scores: { phq2: 4 } }).level, 2);
    assert.equal(assessRiskRules({ scores: { gad2: 6 } }).level, 2);
    assert.equal(assessRiskRules({ scores: { asrm: 6 } }).level, 2);
    assert.equal(assessRiskRules({ scores: {}, freeText: 'أنا وقفت الدوا' }).level, 2);
    assert.equal(assessRiskRules({ scores: {}, freeText: 'I feel hopeless today' }).level, 2);
  });

  it('returns Level 3 for C-SSRS positive or explicit Arabic/English self-harm keywords', () => {
    assert.equal(assessRiskRules({ scores: { cssrsFlag: true } }).level, 3);
    assert.equal(assessRiskRules({ scores: {}, freeText: 'عايز اموت' }).level, 3);
    assert.equal(assessRiskRules({ scores: {}, freeText: 'I want to die' }).level, 3);
  });
});

describe('riskEngine.assessRelativeReportRisk', () => {
  it('weights concern chips and detects self-harm phrases in relative notes', () => {
    const combined = assessRelativeReportRisk({ concernChips: ['no_sleep', 'overspending'] });
    assert.equal(combined.totalWeight, 4);
    assert.equal(combined.level, 2);

    const talkDeath = assessRelativeReportRisk({ concernChips: ['talk_death'] });
    assert.equal(talkDeath.level, 3);

    const textRed = assessRelativeReportRisk({ concernChips: ['isolated'], freeText: 'He said I want to die' });
    assert.equal(textRed.level, 3);

    const mild = assessRelativeReportRisk({ concernChips: ['isolated'] });
    assert.equal(mild.level, 1);
  });
});

describe('riskEngine.combineRisk safety invariant', () => {
  it('always returns max(rulesLevel, llmLevel) so LLM can never lower risk', () => {
    assert.equal(combineRisk(3, 0), 3);
    assert.equal(combineRisk(2, 1), 2);
    assert.equal(combineRisk(1, 3), 3);
    assert.equal(combineRisk(0, 2), 2);
    assert.equal(combineRisk(0, 0), 0);
  });
});

describe('riskEngine.deidentifyText', () => {
  it('strips phone numbers, email addresses, and known display names', () => {
    const output = deidentifyText(
      'اسمي Karim Ahmed ورقمي +20 100 123 4567 وإيميلي test@example.com',
      ['Karim Ahmed']
    );
    assert.ok(!output.includes('Karim Ahmed'));
    assert.ok(!output.includes('100 123 4567'));
    assert.ok(!output.includes('test@example.com'));
    assert.ok(output.includes('[PERSON]'));
    assert.ok(output.includes('[PHONE]'));
    assert.ok(output.includes('[EMAIL]'));
  });
});
