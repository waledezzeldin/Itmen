import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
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
    assert.equal(scores.phq2, 4);
    assert.equal(scores.gad2, 2);
    assert.equal(scores.asrm, 6);
    assert.equal(scores.cssrsFlag, true);
  });
});

describe('riskEngine.assessRiskRules', () => {
  it('returns Level 0 for calm check-in with good sleep and adherence', () => {
    const res = assessRiskRules({
      scores: { mood: 8, sleepHours: 7, medicationTaken: true, phq2: 0, gad2: 0 },
      freeText: 'يوم هادي وكويس الحمد لله',
      recentCheckins: [],
    });
    assert.equal(res.level, 0);
    assert.equal(res.reasons.length, 0);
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
