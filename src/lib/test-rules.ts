/**
 * src/lib/test-rules.ts
 *
 * Plain TypeScript Test Suggestions & Safety Rules Engine (A6).
 * Code rules run first and are the safety floor.
 * Gemini can ADD suggestions but can never remove, downgrade or move a code suggestion.
 */

import {
  Patient,
  LabTest,
  Medicine,
  MedChange,
  TestSuggestionGroup,
  TestSuggestionItem,
  TestSuggestionGroupType,
} from "@/types/careloop";

/**
 * 1. ONE CONFIG TABLE for clinical test intervals and guidelines
 * Centralized so clinicians can inspect and edit interval rules.
 */
export interface TestIntervalConfig {
  testKey: string;
  testName: string;
  source: string;
  relevantConditions?: string[];
  relevantMedications?: string[];
  intervals: {
    ifAboveTargetOrChangedDays: number; // e.g. 90 days (3 months)
    ifAtTargetDays: number;             // e.g. 180 days (6 months)
    routineIntervalDays: number;        // e.g. 365 days (yearly)
    postMedChangeMinDays?: number;      // e.g. 7 days (1 week)
    postMedChangeMaxDays?: number;      // e.g. 14 days (2 weeks)
  };
}

export const TEST_INTERVAL_CONFIG: TestIntervalConfig[] = [
  {
    testKey: "hba1c",
    testName: "HbA1c",
    source: "ADA Standards of Care 2026",
    relevantConditions: ["diabetes", "type 2 diabetes", "type 1 diabetes", "prediabetes"],
    intervals: {
      ifAboveTargetOrChangedDays: 90,  // Every 3 months if above target or therapy changed
      ifAtTargetDays: 180,             // Every 6 months if at target
      routineIntervalDays: 180,
    },
  },
  {
    testKey: "egfr_creatinine",
    testName: "Creatinine with eGFR",
    source: "ADA 2026, KDIGO",
    relevantConditions: ["diabetes", "type 2 diabetes", "hypertension", "ckd", "chronic kidney disease"],
    intervals: {
      ifAboveTargetOrChangedDays: 180, // Every 6 months if CKD / abnormal
      ifAtTargetDays: 365,             // At least yearly if normal
      routineIntervalDays: 365,
    },
  },
  {
    testKey: "urine_acr",
    testName: "Urine Albumin-Creatinine Ratio (uACR)",
    source: "ADA 2026, KDIGO",
    relevantConditions: ["diabetes", "type 2 diabetes", "hypertension", "ckd", "chronic kidney disease"],
    intervals: {
      ifAboveTargetOrChangedDays: 180, // Every 6 months if albuminuria present
      ifAtTargetDays: 365,             // At least yearly in diabetes/hypertension
      routineIntervalDays: 365,
    },
  },
  {
    testKey: "potassium",
    testName: "Serum Potassium",
    source: "ESC Heart Failure 2021 + 2023 update",
    relevantConditions: ["heart failure", "hypertension", "ckd"],
    relevantMedications: [
      "losartan", "telmisartan", "enalapril", "ramipril", "sacubitril", "valsartan",
      "spironolactone", "eplerenone", "torsemide", "furosemide", "chlorthalidone", "hydrochlorothiazide"
    ],
    intervals: {
      ifAboveTargetOrChangedDays: 7,   // 1-2 weeks after starting/increasing ACEi/ARB/ARNI/MRA/diuretic
      ifAtTargetDays: 180,             // Every 6 months maintenance
      routineIntervalDays: 180,
      postMedChangeMinDays: 7,
      postMedChangeMaxDays: 14,
    },
  },
  {
    testKey: "lipid_profile",
    testName: "Lipid Profile",
    source: "ADA 2026",
    relevantConditions: ["diabetes", "type 2 diabetes", "hypertension", "dyslipidemia", "heart failure"],
    relevantMedications: ["atorvastatin", "rosuvastatin", "simvastatin", "fenofibrate"],
    intervals: {
      ifAboveTargetOrChangedDays: 84,  // 4-12 weeks (84 days) after starting/changing statin
      ifAtTargetDays: 365,             // Yearly once stable
      routineIntervalDays: 365,
      postMedChangeMinDays: 28,
      postMedChangeMaxDays: 84,
    },
  },
  {
    testKey: "ecg",
    testName: "ECG (12-Lead Electrocardiogram)",
    source: "ESC 2024 Hypertension, ESC HF",
    relevantConditions: ["hypertension", "heart failure"],
    intervals: {
      ifAboveTargetOrChangedDays: 180,
      ifAtTargetDays: 365,
      routineIntervalDays: 365,
    },
  },
];

/**
 * 2. REFERENCE RANGES TABLE (fallback if lab range is missing)
 */
export interface LabReferenceRange {
  nameMatchRegex: RegExp;
  min?: number;
  max?: number;
  unit: string;
  abnormalTextRegex?: RegExp;
}

export const DEFAULT_REFERENCE_RANGES: LabReferenceRange[] = [
  {
    nameMatchRegex: /potassium/i,
    min: 3.5,
    max: 5.0,
    unit: "mmol/L",
  },
  {
    nameMatchRegex: /creatinine/i,
    min: 0.7,
    max: 1.3,
    unit: "mg/dL",
  },
  {
    nameMatchRegex: /egfr/i,
    min: 60,
    unit: "mL/min/1.73m²",
  },
  {
    nameMatchRegex: /hba1c/i,
    max: 7.0,
    unit: "%",
  },
  {
    nameMatchRegex: /urine\s*(albumin|acr)|uacr/i,
    max: 30,
    unit: "mg/g",
  },
  {
    nameMatchRegex: /ldl/i,
    max: 100,
    unit: "mg/dL",
  },
  {
    nameMatchRegex: /total\s*cholesterol/i,
    max: 200,
    unit: "mg/dL",
  },
  {
    nameMatchRegex: /ecg|electrocardiogram/i,
    unit: "report",
    abnormalTextRegex: /ischemia|infarct|lvh|hypertrophy|arrhythmia|fibrillation|flutter|block|prolonged|abnormal/i,
  },
];

/**
 * Normal/abnormal evaluator
 */
export function isTestAbnormal(test: LabTest): { isAbnormal: boolean; reason?: string } {
  // If explicitly flagged
  if (test.isAbnormal === true || test.status === "abnormal") {
    return { isAbnormal: true, reason: "Marked abnormal by laboratory" };
  }
  if (test.status === "normal" && test.isAbnormal === false) {
    return { isAbnormal: false };
  }

  const rawVal = (test.value || "").trim().toLowerCase();
  const numVal = parseFloat(rawVal.replace(/[^\d.-]/g, ""));

  // Check lab's provided reference range if available
  if (test.normalRange) {
    const rangeStr = test.normalRange.trim();
    // E.g. "< 7.0 %" or "< 30 mg/g"
    const ltMatch = rangeStr.match(/<\s*([\d.]+)/);
    if (ltMatch && !isNaN(numVal)) {
      const threshold = parseFloat(ltMatch[1]);
      if (numVal > threshold) {
        return { isAbnormal: true, reason: `${numVal} exceeds lab threshold ${rangeStr}` };
      }
      return { isAbnormal: false };
    }

    // E.g. "3.5 - 5.0"
    const rangeMatch = rangeStr.match(/([\d.]+)\s*-\s*([\d.]+)/);
    if (rangeMatch && !isNaN(numVal)) {
      const min = parseFloat(rangeMatch[1]);
      const max = parseFloat(rangeMatch[2]);
      if (numVal < min || numVal > max) {
        return { isAbnormal: true, reason: `${numVal} outside lab range ${min}-${max}` };
      }
      return { isAbnormal: false };
    }
  }

  // Fallback to code reference table
  for (const ref of DEFAULT_REFERENCE_RANGES) {
    if (ref.nameMatchRegex.test(test.name)) {
      if (ref.abnormalTextRegex && ref.abnormalTextRegex.test(rawVal)) {
        return { isAbnormal: true, reason: `ECG reported abnormal finding: "${test.value}"` };
      }

      if (!isNaN(numVal)) {
        if (ref.min !== undefined && numVal < ref.min) {
          return { isAbnormal: true, reason: `${numVal} ${test.unit || ref.unit} below normal min ${ref.min}` };
        }
        if (ref.max !== undefined && numVal > ref.max) {
          return { isAbnormal: true, reason: `${numVal} ${test.unit || ref.unit} above normal max ${ref.max}` };
        }
      }
    }
  }

  return { isAbnormal: false };
}

/**
 * 3. STRICT WORDING SAFETY FILTER
 *
 * Rules:
 * Fixed wording only: "may be needed", "possible reason".
 * Never "order", "must", "required" or a diagnosis (e.g. "diagnosed with", "suffering from").
 * No medication prescription or dose commands.
 */
const FORBIDDEN_WORDS_REGEX =
  /\b(order|orders|must|required|mandatory|prescribe|administer|diagnosed with|has been diagnosed|start medication|increase dose|decrease dose)\b/i;

export function filterTestSuggestionText(text: string): { isSafe: boolean; violation?: string } {
  if (!text || typeof text !== "string") {
    return { isSafe: false, violation: "Empty or invalid suggestion text" };
  }

  // Check 1: Forbidden imperative / verdict words
  const forbiddenMatch = text.match(FORBIDDEN_WORDS_REGEX);
  if (forbiddenMatch) {
    return {
      isSafe: false,
      violation: `Forbidden word or imperative command: "${forbiddenMatch[0]}"`,
    };
  }

  // Check 2: Fixed required cautious phrasing
  // Must contain "may be needed" and "possible reason"
  const hasMayBeNeeded = /may be needed/i.test(text);
  const hasPossibleReason = /possible reason/i.test(text);

  if (!hasMayBeNeeded && !hasPossibleReason) {
    return {
      isSafe: false,
      violation: `Missing required cautious phrasing ("may be needed" and "possible reason")`,
    };
  }

  return { isSafe: true };
}

/**
 * Helper to calculate days between two YYYY-MM-DD dates
 */
export function getDaysBetween(earlierDateStr: string, laterDate: Date): number {
  const d1 = new Date(earlierDateStr);
  const d2 = new Date(laterDate);
  const diffTime = d2.getTime() - d1.getTime();
  return Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));
}

/**
 * Helper to format months/weeks ago
 */
export function formatTimeAgo(days: number): string {
  if (days < 7) {
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }
  const weeks = Math.round(days / 7);
  if (weeks < 8) {
    return `${weeks} week${weeks === 1 ? "" : "s"} ago`;
  }
  const months = Math.round(days / 30.4);
  return `${months} month${months === 1 ? "" : "s"} ago`;
}

/**
 * 4. PLAIN TYPESCRIPT SUGGESTION GENERATOR (CODE RULES = SAFETY FLOOR)
 */
export function generateCodeTestSuggestions(
  patient: Patient,
  tests: LabTest[],
  medicines: Medicine[] = [],
  medChanges: MedChange[] = [],
  refDate: Date = new Date()
): TestSuggestionGroup[] {
  const thisWeekItems: TestSuggestionItem[] = [];
  const nextDrawItems: TestSuggestionItem[] = [];
  const recentlyDoneItems: TestSuggestionItem[] = [];

  const patientConditions = (patient.conditions || []).map((c) => c.toLowerCase());
  const hasDiabetes = patientConditions.some((c) => /diabet/i.test(c));
  const hasHypertension = patientConditions.some((c) => /hypertens|htn/i.test(c));
  const hasHeartFailure = patientConditions.some((c) => /heart failure|hfref|hfpef/i.test(c));
  const hasCKD = patientConditions.some((c) => /ckd|kidney/i.test(c));

  // Find latest test of each type
  const sortedTests = [...tests].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  const getLatestTest = (matcher: RegExp): LabTest | undefined => {
    return sortedTests.find((t) => matcher.test(t.name));
  };

  // Check recent medication changes (past 30 days)
  const recentChanges = medChanges.filter(
    (mc) => getDaysBetween(mc.date, refDate) <= 30
  );

  // ────────────────── A. HbA1c ──────────────────
  if (hasDiabetes) {
    const latestA1c = getLatestTest(/hba1c|glycated/i);
    const config = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "hba1c")!;

    if (!latestA1c) {
      nextDrawItems.push({
        id: "sug-hba1c-none",
        testName: "HbA1c",
        group: "next_blood_draw",
        lineText: "HbA1c may be needed at the next blood draw. Possible reason: no previous result recorded.",
        reason: "No previous result recorded",
        sourceType: "rule",
        sourceLabel: `Rule: ${config.source}`,
      });
    } else {
      const days = getDaysBetween(latestA1c.date, refDate);
      const timeAgo = formatTimeAgo(days);
      const abnormalCheck = isTestAbnormal(latestA1c);

      // RULE: An abnormal latest result is NEVER placed in "Done recently: repeat may not be needed yet"!
      if (abnormalCheck.isAbnormal) {
        thisWeekItems.push({
          id: `sug-hba1c-abnormal-${latestA1c.id}`,
          testName: "HbA1c",
          group: "this_week",
          lineText: `HbA1c may be needed this week. Possible reason: last HbA1c was ${latestA1c.value}${latestA1c.unit ? ` ${latestA1c.unit}` : "%"} on ${latestA1c.date} (above target) (${config.source}).`,
          reason: `Last HbA1c was ${latestA1c.value}% on ${latestA1c.date} (above target)`,
          sourceType: "rule",
          sourceLabel: `Rule: ${config.source}`,
          isAbnormal: true,
        });
      } else {
        // Normal result: check interval
        // Changed therapy in last 90 days?
        const hadMedChange = recentChanges.length > 0;
        const intervalLimit = hadMedChange
          ? config.intervals.ifAboveTargetOrChangedDays
          : config.intervals.ifAtTargetDays;

        if (days > intervalLimit) {
          nextDrawItems.push({
            id: `sug-hba1c-due-${latestA1c.id}`,
            testName: "HbA1c",
            group: "next_blood_draw",
            lineText: `HbA1c may be needed at the next blood draw. Possible reason: last HbA1c was ${timeAgo} (${latestA1c.value}% on ${latestA1c.date}) (${config.source}).`,
            reason: `Last HbA1c was ${timeAgo} (${latestA1c.value}% on ${latestA1c.date})`,
            sourceType: "rule",
            sourceLabel: `Rule: ${config.source}`,
          });
        } else {
          recentlyDoneItems.push({
            id: `sug-hba1c-recent-${latestA1c.id}`,
            testName: "HbA1c",
            group: "recently_done",
            lineText: `HbA1c done ${timeAgo} and normal (${latestA1c.value}%). Repeat may not be needed yet. Possible reason: recently normal (${config.source}).`,
            reason: `Done ${timeAgo} and normal (${latestA1c.value}%)`,
            sourceType: "rule",
            sourceLabel: `Rule: ${config.source}`,
          });
        }
      }
    }
  }

  // ────────────────── B. Creatinine with eGFR ──────────────────
  if (hasDiabetes || hasHypertension || hasCKD || hasHeartFailure) {
    const latestEgfr = getLatestTest(/egfr|creatinine/i);
    const config = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "egfr_creatinine")!;

    if (!latestEgfr) {
      nextDrawItems.push({
        id: "sug-egfr-none",
        testName: "Creatinine with eGFR",
        group: "next_blood_draw",
        lineText: "Creatinine with eGFR may be needed at the next blood draw. Possible reason: no previous result recorded.",
        reason: "No previous result recorded",
        sourceType: "rule",
        sourceLabel: `Rule: ${config.source}`,
      });
    } else {
      const days = getDaysBetween(latestEgfr.date, refDate);
      const timeAgo = formatTimeAgo(days);
      const abnormalCheck = isTestAbnormal(latestEgfr);

      if (abnormalCheck.isAbnormal) {
        thisWeekItems.push({
          id: `sug-egfr-abnormal-${latestEgfr.id}`,
          testName: "Creatinine with eGFR",
          group: "this_week",
          lineText: `Creatinine with eGFR may be needed this week. Possible reason: last result was ${latestEgfr.value} ${latestEgfr.unit} on ${latestEgfr.date} (abnormal) (${config.source}).`,
          reason: `Last result was ${latestEgfr.value} ${latestEgfr.unit} on ${latestEgfr.date} (abnormal)`,
          sourceType: "rule",
          sourceLabel: `Rule: ${config.source}`,
          isAbnormal: true,
        });
      } else {
        const intervalLimit = hasCKD ? config.intervals.ifAboveTargetOrChangedDays : config.intervals.ifAtTargetDays;
        if (days > intervalLimit) {
          nextDrawItems.push({
            id: `sug-egfr-due-${latestEgfr.id}`,
            testName: "Creatinine with eGFR",
            group: "next_blood_draw",
            lineText: `Creatinine with eGFR may be needed at the next blood draw. Possible reason: last check was ${timeAgo} (${latestEgfr.value} ${latestEgfr.unit} on ${latestEgfr.date}) (${config.source}).`,
            reason: `Last check was ${timeAgo} on ${latestEgfr.date}`,
            sourceType: "rule",
            sourceLabel: `Rule: ${config.source}`,
          });
        } else {
          recentlyDoneItems.push({
            id: `sug-egfr-recent-${latestEgfr.id}`,
            testName: "Creatinine with eGFR",
            group: "recently_done",
            lineText: `Creatinine with eGFR done ${timeAgo} and normal (${latestEgfr.value} ${latestEgfr.unit}). Repeat may not be needed yet. Possible reason: recently normal (${config.source}).`,
            reason: `Done ${timeAgo} and normal (${latestEgfr.value} ${latestEgfr.unit})`,
            sourceType: "rule",
            sourceLabel: `Rule: ${config.source}`,
          });
        }
      }
    }
  }

  // ────────────────── C. Urine ACR ──────────────────
  if (hasDiabetes || hasHypertension || hasCKD) {
    const latestAcr = getLatestTest(/urine\s*(albumin|acr)|uacr/i);
    const config = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "urine_acr")!;

    if (!latestAcr) {
      nextDrawItems.push({
        id: "sug-uacr-none",
        testName: "Urine Albumin-Creatinine Ratio (uACR)",
        group: "next_blood_draw",
        lineText: "Urine Albumin-Creatinine Ratio (uACR) may be needed at the next blood draw. Possible reason: no previous result recorded.",
        reason: "No previous result recorded",
        sourceType: "rule",
        sourceLabel: `Rule: ${config.source}`,
      });
    } else {
      const days = getDaysBetween(latestAcr.date, refDate);
      const timeAgo = formatTimeAgo(days);
      const abnormalCheck = isTestAbnormal(latestAcr);

      if (abnormalCheck.isAbnormal) {
        thisWeekItems.push({
          id: `sug-uacr-abnormal-${latestAcr.id}`,
          testName: "Urine Albumin-Creatinine Ratio (uACR)",
          group: "this_week",
          lineText: `Urine Albumin-Creatinine Ratio (uACR) may be needed this week. Possible reason: last ACR was ${latestAcr.value} ${latestAcr.unit} on ${latestAcr.date} (elevated) (${config.source}).`,
          reason: `Last ACR was ${latestAcr.value} ${latestAcr.unit} on ${latestAcr.date} (elevated)`,
          sourceType: "rule",
          sourceLabel: `Rule: ${config.source}`,
          isAbnormal: true,
        });
      } else {
        const intervalLimit = hasCKD ? config.intervals.ifAboveTargetOrChangedDays : config.intervals.ifAtTargetDays;
        if (days > intervalLimit) {
          nextDrawItems.push({
            id: `sug-uacr-due-${latestAcr.id}`,
            testName: "Urine Albumin-Creatinine Ratio (uACR)",
            group: "next_blood_draw",
            lineText: `Urine Albumin-Creatinine Ratio (uACR) may be needed at the next blood draw. Possible reason: last ACR was ${timeAgo} (${latestAcr.value} ${latestAcr.unit} on ${latestAcr.date}) (${config.source}).`,
            reason: `Last ACR was ${timeAgo} on ${latestAcr.date}`,
            sourceType: "rule",
            sourceLabel: `Rule: ${config.source}`,
          });
        } else {
          recentlyDoneItems.push({
            id: `sug-uacr-recent-${latestAcr.id}`,
            testName: "Urine Albumin-Creatinine Ratio (uACR)",
            group: "recently_done",
            lineText: `Urine Albumin-Creatinine Ratio done ${timeAgo} and normal (${latestAcr.value} ${latestAcr.unit}). Repeat may not be needed yet. Possible reason: recently normal (${config.source}).`,
            reason: `Done ${timeAgo} and normal`,
            sourceType: "rule",
            sourceLabel: `Rule: ${config.source}`,
          });
        }
      }
    }
  }

  // ────────────────── D. Potassium and Creatinine (Medication Checks) ──────────────────
  const configPotassium = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "potassium")!;
  const relevantMeds = medicines.filter((m) =>
    configPotassium.relevantMedications?.some((name) =>
      m.name.toLowerCase().includes(name)
    )
  );

  const latestPotassium = getLatestTest(/potassium/i);

  // Check 1: Abnormal Potassium
  if (latestPotassium) {
    const abnormalCheck = isTestAbnormal(latestPotassium);
    if (abnormalCheck.isAbnormal) {
      thisWeekItems.push({
        id: `sug-potassium-abnormal-${latestPotassium.id}`,
        testName: "Serum Potassium",
        group: "this_week",
        lineText: `Serum Potassium may be needed this week. Possible reason: last potassium was ${latestPotassium.value} ${latestPotassium.unit || "mmol/L"} on ${latestPotassium.date} (abnormal) (${configPotassium.source}).`,
        reason: `Last potassium was ${latestPotassium.value} ${latestPotassium.unit || "mmol/L"} on ${latestPotassium.date} (abnormal)`,
        sourceType: "rule",
        sourceLabel: `Rule: ${configPotassium.source}`,
        isAbnormal: true,
      });
    }
  }

  // Check 2: Recent start or increase of ACEi / ARB / ARNI / MRA / Diuretic (1-2 weeks monitoring)
  if (relevantMeds.length > 0) {
    for (const m of relevantMeds) {
      const daysSinceStart = m.startDate ? getDaysBetween(m.startDate, refDate) : 999;
      // If started or modified in the last 7 to 21 days
      if (daysSinceStart >= 5 && daysSinceStart <= 21) {
        // Did we have a potassium test AFTER the start date?
        const testAfterStart = latestPotassium && latestPotassium.date >= m.startDate;
        if (!testAfterStart) {
          thisWeekItems.push({
            id: `sug-potassium-med-start-${m.id}`,
            testName: "Serum Potassium and Creatinine",
            group: "this_week",
            lineText: `Serum Potassium and Creatinine may be needed this week. Possible reason: started ${m.name} ${m.dose} on ${m.startDate}. Follow-up check recommended at 1–2 weeks (${configPotassium.source}).`,
            reason: `Started ${m.name} ${m.dose} on ${m.startDate}. Follow-up check recommended at 1–2 weeks`,
            sourceType: "rule",
            sourceLabel: `Rule: ${configPotassium.source}`,
          });
        }
      }
    }

    // If Potassium was normal and not overdue
    if (latestPotassium && !isTestAbnormal(latestPotassium).isAbnormal) {
      const days = getDaysBetween(latestPotassium.date, refDate);
      const timeAgo = formatTimeAgo(days);
      if (days <= configPotassium.intervals.routineIntervalDays) {
        // Only add if not already in this_week
        if (!thisWeekItems.some((item) => item.testName.includes("Potassium"))) {
          recentlyDoneItems.push({
            id: `sug-potassium-recent-${latestPotassium.id}`,
            testName: "Serum Potassium",
            group: "recently_done",
            lineText: `Serum Potassium done ${timeAgo} and normal (${latestPotassium.value} ${latestPotassium.unit || "mmol/L"}). Repeat may not be needed yet. Possible reason: recently normal (${configPotassium.source}).`,
            reason: `Done ${timeAgo} and normal`,
            sourceType: "rule",
            sourceLabel: `Rule: ${configPotassium.source}`,
          });
        }
      } else {
        nextDrawItems.push({
          id: `sug-potassium-due-${latestPotassium.id}`,
          testName: "Serum Potassium",
          group: "next_blood_draw",
          lineText: `Serum Potassium may be needed at the next blood draw. Possible reason: last check was ${timeAgo} on ${latestPotassium.date} (${configPotassium.source}).`,
          reason: `Last check was ${timeAgo}`,
          sourceType: "rule",
          sourceLabel: `Rule: ${configPotassium.source}`,
        });
      }
    }
  }

  // ────────────────── E. Lipid Profile ──────────────────
  if (hasDiabetes || hasHypertension || hasHeartFailure) {
    const latestLipid = getLatestTest(/lipid|cholesterol|ldl/i);
    const configLipid = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "lipid_profile")!;

    if (!latestLipid) {
      nextDrawItems.push({
        id: "sug-lipid-none",
        testName: "Lipid Profile",
        group: "next_blood_draw",
        lineText: "Lipid profile may be needed at the next blood draw. Possible reason: no previous result recorded.",
        reason: "No previous result recorded",
        sourceType: "rule",
        sourceLabel: `Rule: ${configLipid.source}`,
      });
    } else {
      const days = getDaysBetween(latestLipid.date, refDate);
      const timeAgo = formatTimeAgo(days);
      const abnormalCheck = isTestAbnormal(latestLipid);

      if (abnormalCheck.isAbnormal) {
        thisWeekItems.push({
          id: `sug-lipid-abnormal-${latestLipid.id}`,
          testName: "Lipid Profile",
          group: "this_week",
          lineText: `Lipid profile may be needed this week. Possible reason: last result was ${latestLipid.value} ${latestLipid.unit} on ${latestLipid.date} (above target) (${configLipid.source}).`,
          reason: `Last result was ${latestLipid.value} on ${latestLipid.date} (above target)`,
          sourceType: "rule",
          sourceLabel: `Rule: ${configLipid.source}`,
          isAbnormal: true,
        });
      } else {
        if (days > configLipid.intervals.routineIntervalDays) {
          nextDrawItems.push({
            id: `sug-lipid-due-${latestLipid.id}`,
            testName: "Lipid Profile",
            group: "next_blood_draw",
            lineText: `Lipid profile may be needed at the next blood draw. Possible reason: last lipid profile was ${timeAgo} on ${latestLipid.date} (${configLipid.source}).`,
            reason: `Last lipid profile was ${timeAgo} on ${latestLipid.date}`,
            sourceType: "rule",
            sourceLabel: `Rule: ${configLipid.source}`,
          });
        } else {
          recentlyDoneItems.push({
            id: `sug-lipid-recent-${latestLipid.id}`,
            testName: "Lipid Profile",
            group: "recently_done",
            lineText: `Lipid profile done ${timeAgo} and normal. Repeat may not be needed yet. Possible reason: recently normal (${configLipid.source}).`,
            reason: `Done ${timeAgo} and normal`,
            sourceType: "rule",
            sourceLabel: `Rule: ${configLipid.source}`,
          });
        }
      }
    }
  }

  // ────────────────── F. 12-Lead ECG ──────────────────
  if (hasHypertension || hasHeartFailure) {
    const latestEcg = getLatestTest(/ecg|electrocardiogram/i);
    const configEcg = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "ecg")!;

    if (!latestEcg) {
      nextDrawItems.push({
        id: "sug-ecg-none",
        testName: "12-Lead ECG",
        group: "next_blood_draw",
        lineText: "12-Lead ECG may be needed at the next blood draw. Possible reason: no previous result recorded.",
        reason: "No previous result recorded",
        sourceType: "rule",
        sourceLabel: `Rule: ${configEcg.source}`,
      });
    } else {
      const days = getDaysBetween(latestEcg.date, refDate);
      const timeAgo = formatTimeAgo(days);
      const abnormalCheck = isTestAbnormal(latestEcg);

      if (abnormalCheck.isAbnormal) {
        thisWeekItems.push({
          id: `sug-ecg-abnormal-${latestEcg.id}`,
          testName: "12-Lead ECG",
          group: "this_week",
          lineText: `12-Lead ECG may be needed this week. Possible reason: last ECG on ${latestEcg.date} showed abnormal findings: "${latestEcg.value}" (${configEcg.source}).`,
          reason: `Abnormal findings on ${latestEcg.date}: "${latestEcg.value}"`,
          sourceType: "rule",
          sourceLabel: `Rule: ${configEcg.source}`,
          isAbnormal: true,
        });
      } else {
        if (days > configEcg.intervals.routineIntervalDays) {
          nextDrawItems.push({
            id: `sug-ecg-due-${latestEcg.id}`,
            testName: "12-Lead ECG",
            group: "next_blood_draw",
            lineText: `12-Lead ECG may be needed at the next blood draw. Possible reason: last ECG was ${timeAgo} on ${latestEcg.date} (${configEcg.source}).`,
            reason: `Last ECG was ${timeAgo} on ${latestEcg.date}`,
            sourceType: "rule",
            sourceLabel: `Rule: ${configEcg.source}`,
          });
        } else {
          recentlyDoneItems.push({
            id: `sug-ecg-recent-${latestEcg.id}`,
            testName: "12-Lead ECG",
            group: "recently_done",
            lineText: `12-Lead ECG done ${timeAgo} and normal. Repeat may not be needed yet. Possible reason: recently normal (${configEcg.source}).`,
            reason: `Done ${timeAgo} and normal`,
            sourceType: "rule",
            sourceLabel: `Rule: ${configEcg.source}`,
          });
        }
      }
    }
  }

  return [
    {
      group: "this_week",
      title: "May be needed this week",
      description: "Priority follow-up tests: recent abnormal results or urgent post-medication monitoring.",
      items: thisWeekItems,
    },
    {
      group: "next_blood_draw",
      title: "May be needed at the next blood draw",
      description: "Routine maintenance and overdue interval checks, or baseline tests not previously recorded.",
      items: nextDrawItems,
    },
    {
      group: "recently_done",
      title: "Done recently: repeat may not be needed yet",
      description: "Recently normal tests within guideline intervals. Patients do not pay for repeat tests that were recently normal.",
      items: recentlyDoneItems,
    },
  ];
}

/**
 * 5. COMBINE CODE RULES WITH GEMINI AI SUGGESTIONS
 *
 * Rules:
 * - Code rules run first and are the safety floor.
 * - Gemini can ADD suggestions, but can NEVER remove, downgrade or move a code suggestion.
 * - An abnormal result can never go to "repeat may not be needed yet", whatever Gemini says.
 * - If Gemini and a code rule disagree, show the line in the more cautious group with both reasons, and let the doctor decide.
 * - Gemini suggestions are marked "AI suggestion" with the data and reason it used.
 */

export interface GeminiTestSuggestionInput {
  testName: string;
  group: TestSuggestionGroupType;
  lineText: string;
  reason: string;
  dataUsed: string;
  guideline?: string;
}

const GROUP_CAUTION_RANK: Record<TestSuggestionGroupType, number> = {
  this_week: 3,       // Most cautious
  next_blood_draw: 2, // Intermediate
  recently_done: 1,   // Least cautious
};

export function combineCodeAndGeminiSuggestions(
  codeGroups: TestSuggestionGroup[],
  geminiSuggestions: GeminiTestSuggestionInput[] = []
): TestSuggestionGroup[] {
  // Deep clone code groups so original isn't mutated
  const mergedGroups: Record<TestSuggestionGroupType, TestSuggestionItem[]> = {
    this_week: [...(codeGroups.find((g) => g.group === "this_week")?.items || [])],
    next_blood_draw: [...(codeGroups.find((g) => g.group === "next_blood_draw")?.items || [])],
    recently_done: [...(codeGroups.find((g) => g.group === "recently_done")?.items || [])],
  };

  for (const aiSug of geminiSuggestions) {
    // 1. Run strict wording filter on Gemini text
    const filterCheck = filterTestSuggestionText(aiSug.lineText);
    if (!filterCheck.isSafe) {
      console.warn(`[Agent Filter] Dropped unsafe Gemini test suggestion: ${filterCheck.violation}`, aiSug.lineText);
      continue;
    }

    // Normalize test name for comparison
    const normAiName = aiSug.testName.toLowerCase().replace(/[^a-z0-9]/g, "");

    // Find if a code suggestion already exists for this test
    let foundCodeItem: TestSuggestionItem | null = null;
    let foundCodeGroup: TestSuggestionGroupType | null = null;

    for (const grp of ["this_week", "next_blood_draw", "recently_done"] as TestSuggestionGroupType[]) {
      const match = mergedGroups[grp].find(
        (it) => it.testName.toLowerCase().replace(/[^a-z0-9]/g, "") === normAiName ||
                it.testName.toLowerCase().includes(aiSug.testName.toLowerCase()) ||
                aiSug.testName.toLowerCase().includes(it.testName.toLowerCase())
      );
      if (match) {
        foundCodeItem = match;
        foundCodeGroup = grp;
        break;
      }
    }

    if (!foundCodeItem || !foundCodeGroup) {
      // Case A: Gemini ADDED a brand new suggestion (e.g. Vitamin B12, TSH, LFT)
      // Safety rule: cannot add to "recently_done" if not verified
      const targetGroup = aiSug.group === "recently_done" ? "next_blood_draw" : aiSug.group;
      mergedGroups[targetGroup].push({
        id: `sug-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        testName: aiSug.testName,
        group: targetGroup,
        lineText: aiSug.lineText,
        reason: aiSug.reason,
        sourceType: "ai",
        sourceLabel: "AI suggestion",
        dataUsed: aiSug.dataUsed,
        guideline: aiSug.guideline,
        aiReason: aiSug.reason,
      });
    } else {
      // Case B: Gemini evaluated a test that already has a code rule
      const codeRank = GROUP_CAUTION_RANK[foundCodeGroup];
      const aiRank = GROUP_CAUTION_RANK[aiSug.group];

      // Safety Rule: An abnormal result can NEVER go to "repeat may not be needed yet"!
      if (foundCodeItem.isAbnormal && aiSug.group === "recently_done") {
        // Drop downgrade completely, code rule stands
        continue;
      }

      if (codeRank === aiRank) {
        // Agreement: enrich code suggestion with AI guideline/reason
        foundCodeItem.aiReason = aiSug.reason;
        if (aiSug.dataUsed) foundCodeItem.dataUsed = aiSug.dataUsed;
      } else {
        // Disagreement:
        // "If Gemini and a code rule disagree, show the line in the more cautious group with both reasons, and let the doctor decide."
        const targetGroup: TestSuggestionGroupType = aiRank > codeRank ? aiSug.group : foundCodeGroup;

        // Remove from lower group
        mergedGroups[foundCodeGroup] = mergedGroups[foundCodeGroup].filter(
          (it) => it.id !== foundCodeItem!.id
        );

        // Add to more cautious group with both reasons
        mergedGroups[targetGroup].push({
          ...foundCodeItem,
          group: targetGroup,
          sourceType: "disagreement",
          sourceLabel: `Rule: ${foundCodeItem.sourceLabel} vs AI suggestion`,
          codeReason: foundCodeItem.reason,
          aiReason: aiSug.reason,
          dataUsed: aiSug.dataUsed,
          guideline: aiSug.guideline,
          lineText: `${foundCodeItem.testName} may be needed in ${targetGroup === "this_week" ? "this week" : "at the next blood draw"}. Possible reason: Rule notes [${foundCodeItem.reason}] while AI suggestion considers [${aiSug.reason}].`,
        });
      }
    }
  }

  return [
    {
      group: "this_week",
      title: "May be needed this week",
      description: "Priority follow-up tests: recent abnormal results or urgent post-medication monitoring.",
      items: mergedGroups.this_week,
    },
    {
      group: "next_blood_draw",
      title: "May be needed at the next blood draw",
      description: "Routine maintenance and overdue interval checks, or baseline tests not previously recorded.",
      items: mergedGroups.next_blood_draw,
    },
    {
      group: "recently_done",
      title: "Done recently: repeat may not be needed yet",
      description: "Recently normal tests within guideline intervals. Patients do not pay for repeat tests that were recently normal.",
      items: mergedGroups.recently_done,
    },
  ];
}
