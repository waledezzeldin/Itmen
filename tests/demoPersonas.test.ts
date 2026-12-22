import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoPersonas } from '../src/shared/demoPersonas';
import { hasSelfHarmItem, QUESTIONNAIRES } from '../src/shared/questionnaires';
import { isModuleSelectable, QUESTION_BANK } from '../src/shared/questionBank';

describe('demoPersonas.buildDemoPersonas', () => {
  const fixedToday = new Date(2026, 11, 13, 12, 0, 0);
  const personas = buildDemoPersonas({
    doctorUid: 'doc123456789',
    doctorName: 'Dr. Ahmed Sami',
    today: fixedToday,
  });

  it('produces 5 distinct synthetic personas covering every risk level (0, 1, 2, 3)', () => {
    assert.equal(personas.length, 5);
    const ids = new Set(personas.map((p) => p.uid));
    assert.equal(ids.size, 5);
    const levels = new Set(personas.map((p) => p.currentRiskLevel));
    assert.deepEqual([...levels].sort(), [0, 1, 2, 3]);
  });

  it('only assigns selectable protocol modules (never specialist_required)', () => {
    for (const p of personas) {
      for (const mod of p.protocolIds) {
        if (mod === 'mood') continue;
        assert.equal(isModuleSelectable(mod), true, `${p.uid} has non-selectable module ${mod}`);
      }
    }
  });

  it('satisfies firestore.rules field limits and valid question/questionnaire structures', () => {
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    for (const p of personas) {
      assert.ok(p.displayName.length >= 1 && p.displayName.length <= 80);
      assert.ok(p.protocolIds.length >= 1 && p.protocolIds.length <= 10);
      assert.ok(p.checkins.length >= 10 && p.checkins.length <= 30);

      for (const c of p.checkins) {
        assert.match(c.date, dateRe);
        assert.ok(c.answers.length <= 10);
        assert.ok(c.riskReasons.length <= 10);
        assert.ok(c.riskLevel >= 0 && c.riskLevel <= 3);
        for (const a of c.answers) {
          assert.ok(QUESTION_BANK[a.questionId], `Unknown questionId ${a.questionId}`);
        }
        // Raw indicators only — no legacy fake totals
        assert.equal(c.scores.phq2, undefined);
        assert.equal(c.scores.gad2, undefined);
        assert.equal(c.scores.asrm, undefined);
      }

      for (const q of p.questionnaires) {
        const def = QUESTIONNAIRES[q.instrument];
        assert.equal(q.items.length, def.itemsEn.length);
        assert.equal(q.total, q.items.reduce((s, n) => s + n, 0));
        assert.ok(q.total >= 0 && q.total <= 27);
        assert.match(q.date, dateRe);
        assert.ok(q.items.every((n) => Number.isInteger(n) && n >= 0 && n <= 3));
      }

      for (const m of p.medications) {
        assert.match(m.startDate, dateRe);
        if (m.stopDate) assert.match(m.stopDate, dateRe);
        assert.ok(m.taperSteps.length <= 12);
        assert.ok(m.timesOfDay.length >= 1 && m.timesOfDay.length <= 4);
      }

      for (const l of p.medicationLogs) {
        assert.match(l.date, dateRe);
        assert.equal(l.takenCount, l.entries.filter((e) => e.status === 'taken').length);
        assert.equal(l.missedCount, l.entries.filter((e) => e.status === 'missed').length);
        assert.equal(l.skippedCount, l.entries.filter((e) => e.status === 'skipped').length);
      }
    }
  });

  it('covers all doctor-visible analytics states and edge cases', () => {
    const mariam = personas.find((p) => p.uid.startsWith('demo_mariam_'))!;
    const karim = personas.find((p) => p.uid.startsWith('demo_karim_'))!;
    const sara = personas.find((p) => p.uid.startsWith('demo_sara_'))!;
    const nour = personas.find((p) => p.uid.startsWith('demo_nour_'))!;
    const youssef = personas.find((p) => p.uid.startsWith('demo_youssef_'))!;

    // Flagship safety & clinical coverage (Mariam)
    const latestMariam = mariam.checkins[mariam.checkins.length - 1];
    assert.equal(latestMariam.riskLevel, 3);
    assert.equal(latestMariam.scores.cssrsFlag, true);
    assert.equal(latestMariam.scores.safetyStep, 2);
    assert.ok(mariam.questionnaires.some((q) => hasSelfHarmItem(q)));
    assert.ok(mariam.questionnaires.some((q) => q.instrument === 'gad7'));
    assert.ok(mariam.checkins.some((c) => c.answers.some((a) => a.questionId === 'panic_attacks')));
    assert.ok(mariam.checkins.some((c) => c.scores.indicators?.se_any === 3));
    assert.ok(mariam.medications.some((m) => m.status === 'stopped'));
    assert.ok(mariam.summaries.length >= 1 && mariam.summaries[0].discrepancies.length >= 2);
    assert.ok(mariam.relativeReports.some((r) => r.type === 'concern'));
    assert.ok(mariam.relativeReports.some((r) => r.type === 'pre_session'));
    assert.ok(mariam.messages.length >= 4);

    // All 4 alert sources across demo personas + both acked & open
    const allAlerts = personas.flatMap((p) => p.alerts);
    const sources = new Set(allAlerts.map((a) => a.source));
    assert.deepEqual([...sources].sort(), ['combined', 'llm', 'relative_concern', 'rules']);
    assert.ok(allAlerts.some((a) => !a.ackAt));
    assert.ok(allAlerts.some((a) => !!a.ackAt && !!a.doctorNote));

    // All 3 adherence log colors (green, orange, red)
    const allLogs = personas.flatMap((p) => p.medicationLogs);
    assert.ok(allLogs.some((l) => l.missedCount === 0 && l.takenCount > 0)); // green
    assert.ok(allLogs.some((l) => l.missedCount > 0 && l.takenCount > 0)); // orange
    assert.ok(allLogs.some((l) => l.missedCount > 0 && l.takenCount === 0)); // red

    // Bipolar passive safety step 1 history & no questionnaires
    assert.ok(karim.checkins.some((c) => c.scores.safetyStep === 1 && !c.scores.cssrsFlag));
    assert.equal(karim.questionnaires.length, 0);
    assert.equal(karim.consent.shareChatWithDoctor, false);

    // Active multi-step taper (Sara)
    assert.ok(sara.medications.some((m) => m.status === 'tapering' && m.taperSteps.length === 2));
    assert.equal(sara.relativeReports.length, 0);

    // Improving GAD-7 & stopped PRN med (Nour)
    assert.equal(nour.currentRiskLevel, 0);
    const nourGads = nour.questionnaires.filter((q) => q.instrument === 'gad7').sort((a, b) => a.date.localeCompare(b.date));
    assert.ok(nourGads[0].total > nourGads[nourGads.length - 1].total);

    // Non-pharmacological OCD draft module empty-states & missed streak (Youssef)
    assert.equal(youssef.medications.length, 0);
    assert.equal(youssef.medicationLogs.length, 0);
    assert.equal(youssef.questionnaires.length, 0);
    assert.equal(youssef.consent.shareChatWithDoctor, false);
    assert.ok(youssef.missedStreak >= 3);
  });
});
