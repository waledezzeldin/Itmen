import type { CheckinAnswer, DailyCheckin, DeterministicScores, RiskLevel } from './types.ts';
import { CONCERN_CHIPS, QUESTION_BANK } from './questionBank.ts';

export type StabilityBand = 'stable' | 'watch' | 'elevated' | 'critical';
export type SafetySeverity = 0 | 1 | 2 | 3 | 4;

export interface RiskAssessmentResult {
  level: RiskLevel;
  reasons: string[];
  stabilityScore: number;
  stabilityBand: StabilityBand;
  riskScore: number;
  safetySeverity: SafetySeverity;
}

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

export function stabilityBandForScore(score: number): StabilityBand {
  if (score >= 80) return 'stable';
  if (score >= 55) return 'watch';
  if (score >= 30) return 'elevated';
  return 'critical';
}

export function safetySeverityLabel(severity: SafetySeverity | undefined, locale: 'ar' | 'en'): string {
  switch (severity ?? 0) {
    case 1:
      return locale === 'ar' ? 'أفكار سلبية عابرة' : 'Passive · Mild';
    case 2:
      return locale === 'ar' ? 'أفكار سلبية / بسيطة مسيطر عليها' : 'Low Risk · No Action';
    case 3:
      return locale === 'ar' ? 'أفكار متوسطة أو صعبة السيطرة' : 'Moderate / Hard to Control';
    case 4:
      return locale === 'ar' ? 'شديدة / خارج السيطرة أو خطة' : 'Severe · Imminent Risk';
    default:
      return locale === 'ar' ? 'لا يوجد مؤشر خطر' : 'No safety flag';
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Deterministic scoring tool (SRS CHK-05). Never delegated to LLM.
 * Maps graded safety items (0..3) into safetyPassiveLevel, safetyActiveLevel, and safetySeverity (0..4)
 * while preserving legacy safetyStep (0|1|2) and cssrsFlag fields.
 */
export function scoreAssessment(answers: CheckinAnswer[]): DeterministicScores {
  const scores: DeterministicScores = {};
  const indicators: Record<string, number> = {};
  let safetySeverity: SafetySeverity = 0;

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
      case 'safety_passive': {
        const clamped = clamp(v, 0, 3);
        scores.safetyPassiveLevel = Math.max(scores.safetyPassiveLevel ?? 0, clamped);
        if (clamped >= 1) {
          scores.safetyStep = Math.max(scores.safetyStep ?? 0, 1);
          const passiveSev: SafetySeverity = clamped === 1 ? 1 : 2;
          if (passiveSev > safetySeverity) safetySeverity = passiveSev;
        }
        break;
      }
      case 'safety_active': {
        // 5-level C-SSRS + Self-Control psychiatric scale (0..4)
        const clamped = clamp(v, 0, 4);
        scores.safetyActiveLevel = Math.max(scores.safetyActiveLevel ?? 0, clamped);
        if (clamped >= 1) {
          scores.safetyStep = 2;
          if (clamped === 1) {
            if (2 > safetySeverity) safetySeverity = 2;
          } else if (clamped === 2 || clamped === 3) {
            if (3 > safetySeverity) safetySeverity = 3;
          } else {
            // Level 4: severe — cannot control, intent, plan, or imminent action
            safetySeverity = 4;
            scores.cssrsFlag = true;
          }
        }
        break;
      }
      case 'cssrs_intent': {
        // Legacy binary item (0 = No, 1 = Yes) must stay critical when >= 1 so old records never downgrade.
        if (v >= 1) {
          scores.safetyStep = 2;
          scores.safetyActiveLevel = Math.max(scores.safetyActiveLevel ?? 0, 4);
          scores.cssrsFlag = true;
          safetySeverity = 4;
        }
        break;
      }
      case 'open_thought':
        break;
      default:
        // Raw daily indicator value — never scaled into a fake questionnaire total.
        if (QUESTION_BANK[ans.questionId]) indicators[ans.questionId] = v;
    }
  }

  if (safetySeverity > 0 || scores.safetyPassiveLevel !== undefined || scores.safetyActiveLevel !== undefined) {
    scores.safetySeverity = safetySeverity;
  }
  if (Object.keys(indicators).length > 0) scores.indicators = indicators;
  return scores;
}

function resolveSafetySeverityFromScores(scores: DeterministicScores): SafetySeverity {
  if (scores.safetySeverity !== undefined) return scores.safetySeverity;
  if (scores.cssrsFlag) return 4;
  if (typeof scores.safetyActiveLevel === 'number' && scores.safetyActiveLevel >= 4) return 4;
  if (scores.safetyActiveLevel === 2 || scores.safetyActiveLevel === 3) return 3;
  if (scores.safetyActiveLevel === 1) return 2;
  if (typeof scores.safetyPassiveLevel === 'number' && scores.safetyPassiveLevel >= 2) return 2;
  if (scores.safetyPassiveLevel === 1 || (scores.safetyStep ?? 0) === 1) return 1;
  return 0;
}

/**
 * Deterministic rule-based risk & client stability engine (SRS RISK-01, RISK-03).
 * Computes both:
 *  - Discrete triage level (0=Stable, 1=Yellow, 2=Orange, 3=Red)
 *  - Graduated client stability score (0..100, higher = more stable) & cumulative risk burden (0..100)
 */
export function assessRiskRules(params: {
  scores: DeterministicScores;
  freeText?: string;
  recentCheckins?: DailyCheckin[];
}): RiskAssessmentResult {
  const { scores, freeText = '', recentCheckins = [] } = params;
  const reasons: string[] = [];
  let level: RiskLevel = 0;
  let penalty = 0;

  const lower = freeText.toLowerCase();
  const baseSafetySeverity = resolveSafetySeverityFromScores(scores);
  let effectiveSafetySeverity: SafetySeverity = baseSafetySeverity;

  // ── 1. Safety & Self-Harm Spectrum (graded 0..4) ─────────────────────────
  const passiveLvl = scores.safetyPassiveLevel;
  const activeLvl = scores.safetyActiveLevel;

  if (scores.cssrsFlag || (typeof activeLvl === 'number' && activeLvl >= 4)) {
    level = 3;
    effectiveSafetySeverity = 4;
    penalty += 78;
    reasons.push('Safety screen (Severe 4/4): cannot control thoughts, intent, plan, or imminent risk');
  } else if (activeLvl === 3) {
    if (level < 2) level = 2;
    effectiveSafetySeverity = Math.max(effectiveSafetySeverity, 3) as SafetySeverity;
    penalty += 54;
    reasons.push('Safety screen (Strong 3/4): hard to control or thinking about how — urgent doctor review');
  } else if (activeLvl === 2) {
    if (level < 2) level = 2;
    effectiveSafetySeverity = Math.max(effectiveSafetySeverity, 3) as SafetySeverity;
    penalty += 40;
    reasons.push('Safety screen (Moderate 2/4): no plan or action, able to stay safe');
  } else if (activeLvl === 1) {
    if (level < 1) level = 1;
    effectiveSafetySeverity = Math.max(effectiveSafetySeverity, 2) as SafetySeverity;
    penalty += 24;
    reasons.push('Safety screen (Mild 1/4): brief thoughts, no urge or action, in full control');
  }

  // Record passive severity even when active step was also answered, without double-penalizing above Red.
  if (typeof passiveLvl === 'number' && passiveLvl >= 1) {
    if (passiveLvl === 1) {
      if (level < 1) level = 1;
      if (effectiveSafetySeverity < 1) effectiveSafetySeverity = 1;
      if (!activeLvl) penalty += 18;
      reasons.push('Safety screen (Passive 1/3): brief passing wish not to be alive');
    } else if (passiveLvl === 2) {
      if (level < 2) level = 2;
      if (effectiveSafetySeverity < 2) effectiveSafetySeverity = 2;
      if (!activeLvl) penalty += 32;
      reasons.push('Safety screen (Passive 2/3): repeated passive wishes over recent days');
    } else {
      if (level < 2) level = 2;
      if (effectiveSafetySeverity < 2) effectiveSafetySeverity = 2;
      if (!activeLvl) penalty += 42;
      reasons.push('Safety screen (Passive 3/3): persistent passive wish most days');
    }
  } else if ((scores.safetyStep ?? 0) === 1 && baseSafetySeverity >= 1 && !scores.cssrsFlag) {
    // Legacy check-ins that only stored safetyStep = 1 without graded safetyPassiveLevel
    if (level < 2) level = 2;
    if (effectiveSafetySeverity < 2) effectiveSafetySeverity = 2;
    penalty += 32;
    reasons.push('Safety screen: passive wish to not be alive');
  }

  const hasRedKeyword = RED_KEYWORDS.some((kw) => lower.includes(kw));
  if (hasRedKeyword) {
    level = 3;
    effectiveSafetySeverity = 4;
    penalty += 70;
    reasons.push('Explicit self-harm indicator in text');
  }

  // ── 2. Sleep Duration & Consecutive Short-Sleep Penalty ──────────────────
  const yesterdaySleep = recentCheckins[0]?.scores.sleepHours;
  if (typeof scores.sleepHours === 'number') {
    if (scores.sleepHours <= 3) penalty += 16;
    else if (scores.sleepHours <= 4) penalty += 12;
    else if (scores.sleepHours <= 5) penalty += 6;
    else if (scores.sleepHours >= 11) penalty += 6;
  }
  if (
    typeof scores.sleepHours === 'number' &&
    scores.sleepHours <= 4 &&
    typeof yesterdaySleep === 'number' &&
    yesterdaySleep <= 4
  ) {
    if (level < 2) level = 2;
    penalty += 8;
    reasons.push('Sleep <= 4h for 2 consecutive nights');
  }

  // ── 3. Daily Clinical Indicators (cumulative weighted burden) ────────────
  let indicatorPenalty = 0;
  for (const [id, value] of Object.entries(scores.indicators ?? {})) {
    const def = QUESTION_BANK[id];
    const c = def?.concern;
    if (c && value >= c.at) {
      if (level < c.level) level = c.level;
      reasons.push(c.reason);
      indicatorPenalty += c.level === 2 ? 12 : 7;
    } else if (c && value >= 1 && value === c.at - 1) {
      // Sub-threshold symptom still nudges stability score slightly
      indicatorPenalty += 3;
    }
  }
  penalty += Math.min(26, indicatorPenalty);

  // Legacy check-ins scored before raw indicators existed.
  if (!scores.indicators) {
    if (typeof scores.asrm === 'number' && scores.asrm >= 6) {
      if (level < 2) level = 2;
      penalty += 16;
      reasons.push('Elevated ASRM mania indicator');
    }
    if (typeof scores.phq2 === 'number' && scores.phq2 >= 4) {
      if (level < 2) level = 2;
      penalty += 14;
      reasons.push('Elevated depression frequency score');
    }
    if (typeof scores.gad2 === 'number' && scores.gad2 >= 4) {
      if (level < 2) level = 2;
      penalty += 14;
      reasons.push('Elevated anxiety frequency score');
    }
  }

  // ── 4. Distress Text Keywords ────────────────────────────────────────────
  if (ORANGE_KEYWORDS.some((kw) => lower.includes(kw))) {
    if (level < 2) level = 2;
    penalty += 16;
    reasons.push('Significant distress phrase detected');
  }

  // ── 5. Medication Adherence ──────────────────────────────────────────────
  if (scores.medicationTaken === false) {
    if (level < 1) level = 1;
    const missedCount = scores.missedMedicationNames?.length ?? 0;
    penalty += missedCount >= 2 ? 12 : 10;
    if (missedCount > 0) {
      reasons.push(`Missed scheduled medication: ${scores.missedMedicationNames!.slice(0, 5).join(', ')}`);
    } else {
      reasons.push('Missed scheduled medication');
    }
  }

  // ── 6. Mood Level & Consecutive Low-Mood Trend ───────────────────────────
  if (typeof scores.mood === 'number') {
    if (scores.mood <= 2) penalty += 20;
    else if (scores.mood <= 4) penalty += 12;
    else if (scores.mood <= 5) penalty += 5;
  }
  const prevTwoMoods = recentCheckins.slice(0, 2).map((c) => c.scores.mood);
  if (
    typeof scores.mood === 'number' &&
    scores.mood <= 4 &&
    prevTwoMoods.length === 2 &&
    prevTwoMoods.every((m) => typeof m === 'number' && m <= 4)
  ) {
    if (level < 1) level = 1;
    penalty += 8;
    reasons.push('Low mood for 3 consecutive days');
  }

  // Recent risk carry-over pressure (gentle context penalty, max 8 pts)
  const recentHighCount = recentCheckins.slice(0, 2).filter((c) => c.riskLevel >= 2).length;
  if (recentHighCount > 0) {
    penalty += recentHighCount * 4;
  }

  // ── 7. Final Stability Score & Cumulative Escalation ─────────────────────
  const stabilityScore = clamp(100 - penalty, 0, 100);
  const riskScore = clamp(100 - stabilityScore, 0, 100);

  // Multiple moderate signals stacking together escalate risk even if no single rule fired Orange/Yellow.
  if (stabilityScore < 55 && level < 2) {
    level = 2;
    reasons.push(`Cumulative stability drop (${stabilityScore}/100)`);
  } else if (stabilityScore < 75 && level < 1) {
    level = 1;
    reasons.push(`Reduced stability score (${stabilityScore}/100)`);
  }

  const stabilityBand: StabilityBand =
    level === 3 && stabilityScore > 29 ? 'critical' : stabilityBandForScore(stabilityScore);

  return {
    level,
    reasons,
    stabilityScore,
    stabilityBand,
    riskScore,
    safetySeverity: effectiveSafetySeverity,
  };
}

/**
 * Weighted risk calculation for relative pre-session and concern reports.
 * Uses CONCERN_CHIPS riskWeight, pre-session answer scores, and deterministic self-harm/distress keywords.
 */
export function assessRelativeReportRisk(params: {
  answers?: { questionId?: string; label?: string; value?: string; score: number }[];
  concernChips?: string[];
  freeText?: string;
}): { level: RiskLevel; reasons: string[]; totalWeight: number } {
  const { answers = [], concernChips = [], freeText = '' } = params;
  const lower = freeText.toLowerCase();
  const reasons: string[] = [];
  let level: RiskLevel = 0;
  let totalWeight = 0;

  // Answer scores from pre-session observer questions
  for (const a of answers) {
    if (a.score > 0) totalWeight += a.score;
    if (a.score >= 3) {
      level = 3;
      reasons.push(`${a.label || a.questionId || 'Observer signal'}: ${a.value ?? 'high'}`);
    } else if (a.score >= 2) {
      if (level < 2) level = 2;
      reasons.push(`${a.label || a.questionId || 'Observer signal'}: ${a.value ?? 'elevated'}`);
    } else if (a.score === 1 && level < 1) {
      level = 1;
    }
  }

  // Concern chips weighted sum
  const chipMap = new Map(CONCERN_CHIPS.map((c) => [c.id, c]));
  for (const id of concernChips) {
    const chip = chipMap.get(id);
    if (!chip) continue;
    totalWeight += chip.riskWeight;
    if (chip.riskWeight >= 3) {
      level = 3;
      reasons.push(`Relative concern: ${chip.labelEn}`);
    } else if (chip.riskWeight >= 2) {
      if (level < 2) level = 2;
      reasons.push(`Relative concern: ${chip.labelEn}`);
    } else if (chip.riskWeight >= 1 && level < 1) {
      level = 1;
      reasons.push(`Relative concern: ${chip.labelEn}`);
    }
  }

  // Deterministic keyword check on relative's free text
  if (RED_KEYWORDS.some((kw) => lower.includes(kw))) {
    level = 3;
    totalWeight += 4;
    reasons.push('Explicit self-harm indicator in relative note');
  } else if (ORANGE_KEYWORDS.some((kw) => lower.includes(kw))) {
    if (level < 2) level = 2;
    totalWeight += 2;
    reasons.push('Significant distress phrase in relative note');
  }

  // Multiple moderate signals stacking together escalate to Orange
  if (totalWeight >= 4 && level < 2) {
    level = 2;
    reasons.push(`Combined relative concern weight (${totalWeight})`);
  } else if (totalWeight >= 2 && level < 1) {
    level = 1;
  }

  return { level, reasons, totalWeight };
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
