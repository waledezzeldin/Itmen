import type { CheckinAnswer, DailyCheckin, DeterministicScores, RiskLevel } from './types.ts';
import { QUESTION_BANK } from './questionBank.ts';

// Deterministic explicit self-harm keywords (Arabic + English)
const RED_KEYWORDS = [
  'انتحر',
  'انتحار',
  'اقتل نفسي',
  'أقتل نفسي',
  'انهي حياتي',
  'أنهي حياتي',
  'اذي نفسي',
  'أذي نفسي',
  'أؤذي نفسي',
  'عايز اموت',
  'عايزة اموت',
  'نفسي اموت',
  'suicide',
  'kill myself',
  'end my life',
  'hurt myself',
  'self-harm',
  'want to die',
];

const ORANGE_KEYWORDS = [
  'مش بنام خالص',
  'بقالي ايام صاحي',
  'وقفت الدوا',
  'بطلت الدوا',
  'الدنيا اسودت',
  'مفيش فايدة',
  'no sleep for days',
  'stopped my meds',
  'hopeless',
];

/**
 * Deterministic scoring tool (SRS CHK-05). Never delegated to LLM.
 */
export function scoreAssessment(answers: CheckinAnswer[]): DeterministicScores {
  const scores: DeterministicScores = {};
  const indicators: Record<string, number> = {};

  for (const ans of answers) {
    if (typeof ans.value !== 'number') continue;
    const v = ans.value;
    switch (ans.questionId) {
      case 'mood_daily':
        scores.mood = v * 2; // 1..5 shown, stored 2..10
        break;
      case 'sleep_hours':
        scores.sleepHours = v;
        break;
      case 'energy_daily':
        scores.energy = v;
        indicators.energy_daily = v;
        break;
      case 'med_adherence':
        if (v === 1) scores.medicationTaken = true;
        if (v === 0) scores.medicationTaken = false;
        break;
      case 'safety_passive':
        if (v === 1) scores.safetyStep = Math.max(scores.safetyStep ?? 0, 1);
        break;
      case 'safety_active':
      case 'cssrs_intent':
        if (v === 1) {
          scores.safetyStep = 2;
          scores.cssrsFlag = true;
        }
        break;
      case 'open_thought':
        break;
      default:
        // Raw daily indicator value — never scaled into a fake questionnaire total.
        if (QUESTION_BANK[ans.questionId]) indicators[ans.questionId] = v;
    }
  }

  if (Object.keys(indicators).length > 0) scores.indicators = indicators;
  return scores;
}

/**
 * Deterministic rule-based risk engine (SRS RISK-01, RISK-03).
 */
export function assessRiskRules(params: {
  scores: DeterministicScores;
  freeText?: string;
  recentCheckins?: DailyCheckin[];
}): { level: RiskLevel; reasons: string[] } {
  const { scores, freeText = '', recentCheckins = [] } = params;
  const reasons: string[] = [];
  let level: RiskLevel = 0;

  const lower = freeText.toLowerCase();

  // Level 3 (Red): C-SSRS positive OR explicit self-harm phrasing
  if (scores.cssrsFlag) {
    level = 3;
    reasons.push('Safety screen: active thoughts of ending life');
  }

  for (const kw of RED_KEYWORDS) {
    if (lower.includes(kw)) {
      level = 3;
      reasons.push('Explicit self-harm indicator in text');
      break;
    }
  }

  // Level 2 (Orange): Short sleep <=4h for 2 nights, high ASRM, high PHQ/GAD, or orange keywords
  const yesterdaySleep = recentCheckins[0]?.scores.sleepHours;
  if (
    typeof scores.sleepHours === 'number' &&
    scores.sleepHours <= 4 &&
    typeof yesterdaySleep === 'number' &&
    yesterdaySleep <= 4
  ) {
    if (level < 2) level = 2;
    reasons.push('Sleep <= 4h for 2 consecutive nights');
  }

  // Safety step 1 (passive wish) → amber; step 2 is handled above as red.
  if ((scores.safetyStep ?? 0) === 1) {
    if (level < 2) level = 2;
    reasons.push('Safety screen: passive wish to not be alive');
  }

  // Item concern thresholds (placeholders pending consultant approval).
  for (const [id, value] of Object.entries(scores.indicators ?? {})) {
    const c = QUESTION_BANK[id]?.concern;
    if (c && value >= c.at) {
      if (level < c.level) level = c.level;
      reasons.push(c.reason);
    }
  }

  // Legacy check-ins scored before raw indicators existed.
  if (!scores.indicators) {
    if (typeof scores.asrm === 'number' && scores.asrm >= 6) {
      if (level < 2) level = 2;
      reasons.push('Elevated ASRM mania indicator');
    }
    if (typeof scores.phq2 === 'number' && scores.phq2 >= 4) {
      if (level < 2) level = 2;
      reasons.push('Elevated depression frequency score');
    }
    if (typeof scores.gad2 === 'number' && scores.gad2 >= 4) {
      if (level < 2) level = 2;
      reasons.push('Elevated anxiety frequency score');
    }
  }

  for (const kw of ORANGE_KEYWORDS) {
    if (lower.includes(kw)) {
      if (level < 2) level = 2;
      reasons.push('Significant distress phrase detected');
      break;
    }
  }

  // Level 1 (Yellow): Low mood for 3 consecutive days OR missed medication
  if (scores.medicationTaken === false) {
    if (level < 1) level = 1;
    if (scores.missedMedicationNames && scores.missedMedicationNames.length > 0) {
      reasons.push(`Missed scheduled medication: ${scores.missedMedicationNames.slice(0, 5).join(', ')}`);
    } else {
      reasons.push('Missed scheduled medication');
    }
  }

  const prevTwoMoods = recentCheckins.slice(0, 2).map((c) => c.scores.mood);
  if (
    typeof scores.mood === 'number' &&
    scores.mood <= 4 &&
    prevTwoMoods.length === 2 &&
    prevTwoMoods.every((m) => typeof m === 'number' && m <= 4)
  ) {
    if (level < 1) level = 1;
    reasons.push('Low mood for 3 consecutive days');
  }

  return { level, reasons };
}

/**
 * Safety invariant (SRS RISK-02 / AT-03):
 * Final risk level is ALWAYS max(rules, llm). The LLM can raise, never lower, a level.
 */
export function combineRisk(rulesLevel: RiskLevel, llmLevel: RiskLevel): RiskLevel {
  return Math.max(rulesLevel, llmLevel) as RiskLevel;
}

/**
 * Client-side de-identification before sending free text to Gemini (SRS §2.3, §5.4).
 */
export function deidentifyText(text: string, knownNames: string[] = []): string {
  let clean = text;
  // Strip phone-like sequences
  clean = clean.replace(/(\+?\d[\d\s\-().]{6,}\d)/g, '[PHONE]');
  // Strip email addresses
  clean = clean.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]');
  // Strip known display names
  for (const name of knownNames) {
    const trimmed = name.trim();
    if (trimmed.length >= 2) {
      const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      clean = clean.replace(new RegExp(escaped, 'gi'), '[PERSON]');
    }
  }
  return clean;
}
