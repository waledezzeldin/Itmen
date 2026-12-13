import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToDateId,
  buildLogEntry,
  buildTaperPreset,
  computeMedicationAdherence,
  daysBetweenDateIds,
  isValidDateId,
  resolveEffectiveMedicationForDate,
  summarizeAllMedicationsAdherence,
  validateTaperSchedule,
} from '../src/shared/medications';
import type { DailyMedicationLog, Medication } from '../src/shared/types';

function makeMed(overrides: Partial<Medication> = {}): Medication {
  return {
    id: 'med_1',
    name: 'Sertraline',
    form: 'tablet',
    doseAmount: 50,
    doseUnit: 'mg',
    frequency: 'once_daily',
    timesOfDay: ['morning'],
    status: 'active',
    startDate: '2026-12-01',
    taperSteps: [],
    prescribedByUid: 'doc_1',
    prescribedByName: 'Dr. Sara',
    ...overrides,
  };
}

describe('medications date helpers', () => {
  it('validates YYYY-MM-DD dates and computes UTC-safe day arithmetic', () => {
    assert.equal(isValidDateId('2026-12-12'), true);
    assert.equal(isValidDateId('2026-13-01'), false);
    assert.equal(isValidDateId('12-12-2026'), false);
    assert.equal(addDaysToDateId('2026-12-28', 7), '2027-01-04');
    assert.equal(daysBetweenDateIds('2026-12-01', '2026-12-08'), 7);
  });
});

describe('medications.buildTaperPreset & validateTaperSchedule', () => {
  it('builds half dose for 7 days then stops on day 8', () => {
    const preset = buildTaperPreset('half_7d', 50, 'mg', '2026-12-10', 'en');
    assert.equal(preset.steps.length, 1);
    assert.equal(preset.steps[0].doseAmount, 25);
    assert.equal(preset.steps[0].startDate, '2026-12-10');
    assert.equal(preset.steps[0].endDate, '2026-12-16');
    assert.equal(preset.stopDate, '2026-12-17');

    const validation = validateTaperSchedule(preset.steps, 50, 'en');
    assert.equal(validation.valid, true);
    assert.equal(validation.errors.length, 0);
    assert.equal(validation.computedStopDate, '2026-12-17');
  });

  it('builds 3-step gentle taper cleanly', () => {
    const preset = buildTaperPreset('gentle_3_step', 100, 'mg', '2026-12-01', 'en');
    assert.deepEqual(
      preset.steps.map((s) => s.doseAmount),
      [75, 50, 25]
    );
    assert.equal(preset.stopDate, '2026-12-22');
  });

  it('rejects empty schedules and overlapping dates', () => {
    assert.equal(validateTaperSchedule([], 50, 'en').valid, false);
    const overlapping = validateTaperSchedule(
      [
        {
          stepOrder: 1,
          doseAmount: 25,
          doseUnit: 'mg',
          startDate: '2026-12-10',
          endDate: '2026-12-16',
        },
        {
          stepOrder: 2,
          doseAmount: 12.5,
          doseUnit: 'mg',
          startDate: '2026-12-16',
          endDate: '2026-12-22',
        },
      ],
      50,
      'en'
    );
    assert.equal(overlapping.valid, false);
    assert.ok(overlapping.errors.some((e) => e.toLowerCase().includes('overlap')));
  });
});

describe('medications.resolveEffectiveMedicationForDate', () => {
  it('transitions automatically from active to taper step to taper_completed', () => {
    const med = makeMed({
      status: 'tapering',
      taperSteps: [
        {
          stepOrder: 1,
          doseAmount: 25,
          doseUnit: 'mg',
          startDate: '2026-12-10',
          endDate: '2026-12-16',
        },
      ],
      stopDate: '2026-12-17',
    });

    assert.equal(resolveEffectiveMedicationForDate(med, '2026-11-30').state, 'not_started');
    const beforeTaper = resolveEffectiveMedicationForDate(med, '2026-12-05');
    assert.equal(beforeTaper.state, 'active');
    assert.equal(beforeTaper.effectiveDoseAmount, 50);

    const duringTaper = resolveEffectiveMedicationForDate(med, '2026-12-12');
    assert.equal(duringTaper.state, 'tapering');
    assert.equal(duringTaper.effectiveDoseAmount, 25);
    assert.equal(duringTaper.doseRatioPercent, 50);
    assert.equal(duringTaper.daysRemainingInStep, 5);
    assert.equal(duringTaper.daysUntilStop, 5);

    const afterStop = resolveEffectiveMedicationForDate(med, '2026-12-17');
    assert.equal(afterStop.state, 'taper_completed');
    assert.equal(afterStop.shouldTakeOnDate, false);
    assert.equal(afterStop.effectiveDoseAmount, 0);
  });

  it('always returns stopped when medication status is stopped', () => {
    const med = makeMed({ status: 'stopped', stopDate: '2026-12-05' });
    const eff = resolveEffectiveMedicationForDate(med, '2026-12-10');
    assert.equal(eff.state, 'stopped');
    assert.equal(eff.shouldTakeOnDate, false);
  });
});

describe('medications adherence & log entry builders', () => {
  it('computes per-medication adherence, streak, and overall summary', () => {
    const med = makeMed();
    const missedEntry = buildLogEntry({
      med,
      dateId: '2026-12-12',
      status: 'missed',
      missedReason: 'side_effects',
      note: 'Dizziness',
    });
    assert.equal(missedEntry.missedReason, 'side_effects');
    assert.equal(missedEntry.note, 'Dizziness');

    const logs: DailyMedicationLog[] = [
      {
        date: '2026-12-12',
        entries: [missedEntry],
        takenCount: 0,
        missedCount: 1,
        skippedCount: 0,
        source: 'home',
      },
      {
        date: '2026-12-11',
        entries: [buildLogEntry({ med, dateId: '2026-12-11', status: 'missed', missedReason: 'forgot' })],
        takenCount: 0,
        missedCount: 1,
        skippedCount: 0,
        source: 'home',
      },
      {
        date: '2026-12-10',
        entries: [buildLogEntry({ med, dateId: '2026-12-10', status: 'taken' })],
        takenCount: 1,
        missedCount: 0,
        skippedCount: 0,
        source: 'home',
      },
      {
        date: '2026-12-09',
        entries: [buildLogEntry({ med, dateId: '2026-12-09', status: 'taken' })],
        takenCount: 1,
        missedCount: 0,
        skippedCount: 0,
        source: 'home',
      },
    ];

    const medSummary = computeMedicationAdherence(med.id, logs);
    assert.equal(medSummary.adherencePct, 50);
    assert.equal(medSummary.consecutiveMissedDays, 2);
    assert.equal(medSummary.lastMissedReason, 'side_effects');
    assert.equal(medSummary.lastMissedNote, 'Dizziness');

    const all = summarizeAllMedicationsAdherence(logs);
    assert.equal(all.overallPct, 50);
    assert.equal(all.mostMissedMed?.medName, 'Sertraline');
    assert.equal(all.mostMissedMed?.count, 2);
  });
});
