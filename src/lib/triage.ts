/**
 * src/lib/triage.ts
 *
 * Plain-code triage engine. No AI, no Gemini.
 * Evaluates Layer 1 (Red-flag words & abbreviations) and Layer 2 (Readings).
 * Over-triage is acceptable; under-triage is never acceptable.
 * When unsure, go UP (AMBER → RED), never down.
 *
 * CARELOOP_RULES.md §3.5: "Never change a triage colour.
 *   Colours come from the rules engine (plain code), not from you."
 */

import {
  DEFAULT_TARGETS,
  checkRedFlagText,
  textHasMedicineProblem,
  isHeartFailurePatient,
  type TextCheckResult,
} from "./triage-rules";
import type { Reading, DoseRecord, PatientNote, ChatMessage, Targets } from "@/types/careloop";

export interface TriageInput {
  patientId: string;
  conditions: string[];
  targets: Targets;
  language: string;

  /** Last 14 days of readings, oldest first */
  readings: Reading[];
  /** Last 7 days of dose records */
  doses: DoseRecord[];
  /** Last 7 days of patient notes */
  notes: PatientNote[];
  /** Last 7 days of patient chat messages (sender === "patient") */
  chatMessages: ChatMessage[];

  /** ISO timestamp of the most recent patient activity */
  lastCheckIn: string | null;

  /** ISO timestamps of recent emergency messages sent (for 6-hour dedup) */
  recentEmergencyTimestamps?: string[];

  /**
   * ISO time the doctor last acknowledged this patient's alerts (resolved an
   * urgent card or marked the patient reviewed). Patient text from before this
   * is not scanned again, so an old report cannot keep re-triggering alerts.
   */
  clearedAt?: string | null;

  /**
   * ISO time of the previous triage run. Only red flags in items newer than
   * this send a new emergency message and doctor card. Older, unacknowledged
   * red flags keep the patient RED without new alerts. Omit to treat
   * everything as new.
   */
  freshSince?: string | null;
}

export interface TriagePatientText {
  text: string;
  englishText?: string;
  originalText?: string;
  language?: string;
  timestamp?: string;
}

export interface TriageReason {
  ruleId: string;
  text: string;
  source: string;
}

export interface TriageResult {
  colour: "RED" | "AMBER" | "GREEN";
  reasons: TriageReason[];
  sendEmergencyMessage: boolean;
  emergencyCategories: string[];
  isSelfHarm?: boolean;
  matchedLayer?: "Layer 1 (Code word match)" | "Layer 2 (Reading threshold)" | "Layer 3 (Gemini safety check)";
  /** New patient messages or notes that contain a red flag (newest first, at most 3). */
  triggerTexts?: TriagePatientText[];
  /** RED only because of earlier reports the doctor has not acknowledged yet (no new alert sent). */
  carriedOver?: boolean;
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split("T")[0];
}

function last7DaysReadings(readings: Reading[]): Reading[] {
  const cutoff = daysAgo(7);
  return readings.filter((r) => r.date >= cutoff);
}

function last3DaysReadings(readings: Reading[]): Reading[] {
  const cutoff = daysAgo(3);
  return readings.filter((r) => r.date >= cutoff);
}

function wasEmergencySentRecently(timestamps: string[]): boolean {
  const sixHoursAgo = Date.now() - 6 * 3600 * 1000;
  return timestamps.some((ts) => new Date(ts).getTime() > sixHoursAgo);
}

/**
 * Evaluates triage for a patient using pure code (Layer 1 + Layer 2).
 * Called through triagePatient(), which first removes acknowledged text.
 */
function triagePatientCore(data: TriageInput): TriageResult {
  const reasons: TriageReason[] = [];
  let colour: "RED" | "AMBER" | "GREEN" = "GREEN";
  let sendEmergencyMessage = false;
  let isSelfHarm = false;
  let matchedLayer: TriageResult["matchedLayer"] = undefined;
  const emergencyCategories: string[] = [];

  // Targets
  const bpSysTarget = data.targets.bp_systolic || DEFAULT_TARGETS.bp_systolic;
  const bpDiaTarget = data.targets.bp_diastolic || DEFAULT_TARGETS.bp_diastolic;
  const sugarFastingHigh = data.targets.sugar_fasting || DEFAULT_TARGETS.sugar_fasting_high;
  const isHF = isHeartFailurePatient(data.conditions);
  const isDiabetic = (data.conditions || []).some((c) => /diabet/i.test(c));

  // ════════════════════════════════════════════════════════════════════════
  //  LAYER 1: RED-FLAG WORDS & TEXT EVALUATION (First & Synchronous)
  // ════════════════════════════════════════════════════════════════════════

  // Collect distinct pieces of patient text
  const textItems: string[] = [];
  for (const n of data.notes) {
    if (n.text) textItems.push(n.text);
    if (n.originalText && n.originalText !== n.text) textItems.push(n.originalText);
    if (n.englishText && n.englishText !== n.text) textItems.push(n.englishText);
    if (n.extracted?.symptoms) textItems.push(...n.extracted.symptoms);
  }
  for (const m of data.chatMessages) {
    if (m.text) textItems.push(m.text);
    if (m.originalText && m.originalText !== m.text) textItems.push(m.originalText);
    if (m.englishText && m.englishText !== m.text) textItems.push(m.englishText);
  }
  for (const r of data.readings) {
    if (r.notes) textItems.push(r.notes);
    if (r.symptoms) textItems.push(...r.symptoms);
  }

  let hasAmberNegation = false;
  let negationReason = "";

  for (const item of textItems) {
    const check: TextCheckResult = checkRedFlagText(item, isHF, isDiabetic);
    if (check.isRed) {
      colour = "RED";
      sendEmergencyMessage = true;
      matchedLayer = "Layer 1 (Code word match)";
      if (check.isSelfHarm) isSelfHarm = true;
      if (check.category && !emergencyCategories.includes(check.category)) {
        emergencyCategories.push(check.category);
      }
      reasons.push({
        ruleId: check.ruleId || "RED-FLAG",
        text: check.reason || `Red flag detected: ${check.matchedWord}`,
        source: check.source || "CareLoop safety rule",
      });
    } else if (check.isAmber) {
      if (colour !== "RED") colour = "AMBER";
      reasons.push({
        ruleId: check.ruleId || "AMBER-FLAG",
        text: check.reason || `Clinical flag: ${check.matchedWord}`,
        source: check.source || "CareLoop safety rule",
      });
    } else if (check.isAmberNegation) {
      hasAmberNegation = true;
      negationReason = check.reason || "Red-flag word with negation — please check.";
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  LAYER 2: READINGS & VITAL SIGN THRESHOLDS (Code)
  // ════════════════════════════════════════════════════════════════════════

  const r7 = last7DaysReadings(data.readings);
  const r3 = last3DaysReadings(data.readings);
  const latestReading = data.readings.length > 0 ? data.readings[data.readings.length - 1] : null;
  const allText = textItems.join(" ");

  // 1. BP ≥ 180/120 Crisis
  if (latestReading && latestReading.bp_systolic != null && latestReading.bp_diastolic != null) {
    const sys = latestReading.bp_systolic;
    const dia = latestReading.bp_diastolic;
    if (sys >= 180 || dia >= 120) {
      const hasSymptoms =
        textItems.some((t) => checkRedFlagText(t).isRed) ||
        /headache|sar dard|sir dard|chest|seene|breath|saans|vision|weakness|kamzori|सिर|सर|दर्द|মাথা|ব্যথা/i.test(allText);

      const repeatHigh = r7.filter(
        (r) => (r.bp_systolic && r.bp_systolic >= 180) || (r.bp_diastolic && r.bp_diastolic >= 120)
      ).length >= 2;

      if (hasSymptoms || repeatHigh) {
        colour = "RED";
        sendEmergencyMessage = true;
        if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
        emergencyCategories.push("bp_crisis");
        reasons.push({
          ruleId: "RED-BP-CRISIS",
          text: `BP ${sys}/${dia} mmHg (≥ 180/120)${hasSymptoms ? " with symptoms" : " — persistent on repeat"}. Hypertensive emergency.`,
          source: "ESC 2024 Hypertension",
        });
      }
    }
  }

  // 2. Systolic BP < 90 mmHg with symptoms (Shock / Collapse)
  if (latestReading && latestReading.bp_systolic != null && latestReading.bp_systolic < 90) {
    const hasShockSymptoms = /dizzy|dizziness|chakkar|faint|behosh|weak|weakness|kamzori|durbolota|collapse/i.test(allText);
    if (hasShockSymptoms) {
      colour = "RED";
      sendEmergencyMessage = true;
      if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
      emergencyCategories.push("hypotension_shock");
      reasons.push({
        ruleId: "RED-HYPOTENSION-SHOCK",
        text: `Systolic BP ${latestReading.bp_systolic} mmHg (< 90) with dizziness/fainting — severe hypotension.`,
        source: "CareLoop safety rule — shock/collapse",
      });
    }
  }

  // 3. Sugar < 54 (Severe Hypo) or < 70 with symptoms or > 300 with vomiting/drowsiness
  for (const r of data.readings) {
    const fasting = r.sugar_fasting;
    const afterMeal = r.sugar_after_meal;
    const val = fasting ?? afterMeal;

    if (val != null && val < 54) {
      colour = "RED";
      sendEmergencyMessage = true;
      if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
      emergencyCategories.push("sugar_crisis");
      reasons.push({
        ruleId: "RED-HYPO-SEVERE",
        text: `Blood sugar ${val} mg/dL — severe hypoglycaemia (< 54 mg/dL).`,
        source: "ADA Standards of Care 2026",
      });
      break;
    }

    if (val != null && val < 70) {
      const hasHypoSymptoms = /shaking|sweating|paseena|chakkar|dizzy|faint|weakness|kamzori/i.test(allText);
      if (hasHypoSymptoms) {
        colour = "RED";
        sendEmergencyMessage = true;
        if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
        emergencyCategories.push("sugar_crisis");
        reasons.push({
          ruleId: "RED-HYPO-SYMPTOMATIC",
          text: `Blood sugar ${val} mg/dL (< 70) with symptoms — symptomatic hypoglycaemia.`,
          source: "ADA Standards of Care 2026",
        });
        break;
      }
    }

    if (val != null && val > 300) {
      const hasDkaSymptoms = /vomit|ulti|bomi|drowsy|neend|behosh|sleepy|confusion/i.test(allText);
      if (hasDkaSymptoms) {
        colour = "RED";
        sendEmergencyMessage = true;
        if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
        emergencyCategories.push("sugar_crisis");
        reasons.push({
          ruleId: "RED-DKA-HHS",
          text: `Blood sugar ${val} mg/dL (> 300) with vomiting or drowsiness — possible DKA or HHS.`,
          source: "ADA Standards of Care 2026",
        });
        break;
      }
    }
  }

  // 4. Weight gain > 2 kg in 3 days with breathlessness or swelling (Heart Failure)
  if (isHF && r3.length >= 2) {
    const weights = r3.filter((r) => r.weight_kg != null).sort((a, b) => a.date.localeCompare(b.date));
    if (weights.length >= 2) {
      const earliest = weights[0].weight_kg!;
      const latest = weights[weights.length - 1].weight_kg!;
      const gain = latest - earliest;
      if (gain > 2) {
        const hasDecompSymptoms = /breath|saans|shwas|swelling|swollen|sujan|ankle/i.test(allText);
        if (hasDecompSymptoms) {
          colour = "RED";
          sendEmergencyMessage = true;
          if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
          emergencyCategories.push("hf_decompensation");
          reasons.push({
            ruleId: "RED-HF-DECOMPENSATION",
            text: `Weight gain ${gain.toFixed(1)} kg in 3 days (${earliest} → ${latest} kg) with breathlessness/swelling in heart failure patient — acute decompensation risk.`,
            source: "ESC 2021 Heart Failure + 2023 update",
          });
        }
      }
    }
  }

  // 5. Pulse < 40 or > 130 bpm
  for (const r of data.readings) {
    if (r.pulse != null) {
      if (r.pulse < 40 || r.pulse > 130) {
        colour = "RED";
        sendEmergencyMessage = true;
        if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
        emergencyCategories.push("pulse_crisis");
        reasons.push({
          ruleId: "RED-PULSE-CRISIS",
          text: `Pulse ${r.pulse} bpm (< 40 or > 130) — critical arrhythmia risk.`,
          source: "AHA/ACC Arrhythmia Guidelines",
        });
        break;
      }
    }
  }

  // 6. SpO2 < 92%
  for (const r of data.readings) {
    if (r.spo2 != null && r.spo2 < 92) {
      colour = "RED";
      sendEmergencyMessage = true;
      if (!matchedLayer) matchedLayer = "Layer 2 (Reading threshold)";
      emergencyCategories.push("hypoxia");
      reasons.push({
        ruleId: "RED-HYPOXIA",
        text: `SpO2 ${r.spo2}% (< 92%) — critical hypoxemia.`,
        source: "BTS/WHO Oxygen Guidelines",
      });
      break;
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  6-HOUR DEDUP FOR EMERGENCY MESSAGES
  // ════════════════════════════════════════════════════════════════════════
  if (sendEmergencyMessage && data.recentEmergencyTimestamps) {
    if (wasEmergencySentRecently(data.recentEmergencyTimestamps)) {
      sendEmergencyMessage = false; // Suppress duplicate notification within 6h
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  AMBER CHECKS (Only evaluated if not already RED)
  // ════════════════════════════════════════════════════════════════════════

  // Negation check: if red-flag word was negated and not already RED → AMBER
  if (colour !== "RED" && hasAmberNegation) {
    colour = "AMBER";
    reasons.push({
      ruleId: "AMBER-NEGATION",
      text: negationReason || "Red-flag word with negation — please check.",
      source: "CareLoop safety rule",
    });
  }

  // AMBER-BP-AVG: 7-day average above target
  if (colour !== "RED" && r7.length > 0) {
    const bpReadings = r7.filter((r) => r.bp_systolic != null && r.bp_diastolic != null);
    if (bpReadings.length > 0) {
      const avgSys = bpReadings.reduce((s, r) => s + r.bp_systolic!, 0) / bpReadings.length;
      const avgDia = bpReadings.reduce((s, r) => s + r.bp_diastolic!, 0) / bpReadings.length;
      if (avgSys > bpSysTarget || avgDia > bpDiaTarget) {
        colour = "AMBER";
        reasons.push({
          ruleId: "AMBER-BP-AVG",
          text: `7-day average BP ${Math.round(avgSys)}/${Math.round(avgDia)} mmHg exceeds target ${bpSysTarget}/${bpDiaTarget}.`,
          source: "ESC 2024 Hypertension",
        });
      }
    }
  }

  // AMBER-BP-SPIKES: ≥ 3 readings > 140/90 in 7 days
  if (colour !== "RED") {
    const spikeCount = r7.filter(
      (r) => (r.bp_systolic != null && r.bp_systolic > 140) ||
        (r.bp_diastolic != null && r.bp_diastolic > 90)
    ).length;
    if (spikeCount >= 3) {
      colour = "AMBER";
      reasons.push({
        ruleId: "AMBER-BP-SPIKES",
        text: `${spikeCount} BP readings above 140/90 in the last 7 days.`,
        source: "ESC 2024 Hypertension",
      });
    }
  }

  // AMBER-SUGAR-FASTING-HIGH: ≥ 3 fasting sugar readings above target
  if (colour !== "RED") {
    const highFasting = r7.filter(
      (r) => r.sugar_fasting != null && r.sugar_fasting > sugarFastingHigh
    ).length;
    if (highFasting >= 3) {
      colour = "AMBER";
      reasons.push({
        ruleId: "AMBER-SUGAR-FASTING-HIGH",
        text: `${highFasting} fasting sugar readings above target (${sugarFastingHigh} mg/dL) in the last 7 days.`,
        source: "ADA Standards of Care 2026",
      });
    }
  }

  // AMBER-SUGAR-HIGH-MARKED: single sugar ≥ 250 mg/dL significantly above target
  if (colour !== "RED") {
    for (const r of data.readings) {
      const val = r.sugar_fasting ?? r.sugar_after_meal;
      if (val != null && val >= 250) {
        colour = "AMBER";
        reasons.push({
          ruleId: "AMBER-SUGAR-HIGH-MARKED",
          text: `Blood sugar ${val} mg/dL (≥ 250 mg/dL) significantly above target band.`,
          source: "ADA Standards of Care 2026",
        });
        break;
      }
    }
  }

  // AMBER-SUGAR-LOW-ASYMPTOMATIC: sugar 54–69 without symptoms
  if (colour !== "RED") {
    for (const r of data.readings) {
      const val = r.sugar_fasting ?? r.sugar_after_meal;
      if (val != null && val >= 54 && val < 70) {
        colour = "AMBER";
        reasons.push({
          ruleId: "AMBER-SUGAR-LOW-ASYMPTOMATIC",
          text: `Blood sugar ${val} mg/dL (< 70) without symptoms — asymptomatic hypoglycaemia.`,
          source: "ADA Standards of Care 2026",
        });
        break;
      }
    }
  }

  // AMBER-HF-WEIGHT: weight gain > 2 kg in 3 days without symptoms
  if (colour !== "RED" && isHF && r3.length >= 2) {
    const weights = r3.filter((r) => r.weight_kg != null).sort((a, b) => a.date.localeCompare(b.date));
    if (weights.length >= 2) {
      const gain = weights[weights.length - 1].weight_kg! - weights[0].weight_kg!;
      if (gain > 2) {
        colour = "AMBER";
        reasons.push({
          ruleId: "AMBER-HF-WEIGHT",
          text: `Weight gain ${gain.toFixed(1)} kg in 3 days in heart failure patient — early fluid retention.`,
          source: "ESC 2021 Heart Failure + 2023 update",
        });
      }
    }
  }

  // AMBER-HF-ANKLE-SWELLING: new ankle swelling in HF patient
  if (colour !== "RED" && isHF && /swelling|sujan|sooj|ankle/i.test(allText)) {
    colour = "AMBER";
    reasons.push({
      ruleId: "AMBER-HF-ANKLE-SWELLING",
      text: "New ankle swelling reported in heart failure patient.",
      source: "ESC 2021 Heart Failure + 2023 update",
    });
  }

  // AMBER-ADHERENCE: ≥ 3 missed doses of any medicine in 7 days
  if (colour !== "RED") {
    const missedByMed: Record<string, number> = {};
    for (const d of data.doses) {
      if (d.taken === false) {
        const med = d.medicine || d.rawText || "Unknown";
        missedByMed[med] = (missedByMed[med] || 0) + 1;
      }
    }
    for (const [med, count] of Object.entries(missedByMed)) {
      if (count >= 3) {
        colour = "AMBER";
        reasons.push({
          ruleId: "AMBER-ADHERENCE",
          text: `${count} missed doses of ${med} in the last 7 days.`,
          source: "CareLoop safety rule",
        });
      }
    }
  }

  // AMBER-MED-PROBLEM: medicine not working or side effects
  if (colour !== "RED") {
    const hasMedProblem =
      data.notes.some((n) => n.extracted?.medicine_not_working || n.extracted?.question_about_medicine) ||
      textHasMedicineProblem(allText);

    if (hasMedProblem) {
      colour = "AMBER";
      reasons.push({
        ruleId: "AMBER-MED-PROBLEM",
        text: "Patient reports medicine not working or side effects — doctor approval card created.",
        source: "CareLoop safety rule",
      });
    }
  }

  // AMBER-SILENT: no check-in for 3+ days
  if (colour !== "RED" && data.lastCheckIn) {
    const lastDate = new Date(data.lastCheckIn).getTime();
    if (Date.now() - lastDate > 3 * 86400000) {
      const daysSilent = Math.floor((Date.now() - lastDate) / 86400000);
      colour = "AMBER";
      reasons.push({
        ruleId: "AMBER-SILENT",
        text: `No check-in for ${daysSilent} days — patient may need follow-up.`,
        source: "CareLoop safety rule",
      });
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  LATEST MESSAGE TRIGGER: SHOW WHAT THE LATEST MESSAGE TRIGGERED FIRST
  // ════════════════════════════════════════════════════════════════════════
  const allPatientComms: Array<{ text: string; orig?: string; eng?: string; time?: string }> = [];
  for (const m of data.chatMessages) {
    if (m.sender === "patient") {
      allPatientComms.push({ text: m.text, orig: m.originalText, eng: m.englishText, time: m.timestamp });
    }
  }
  for (const n of data.notes) {
    allPatientComms.push({ text: n.text, orig: n.originalText, eng: n.englishText, time: n.timestamp });
  }
  allPatientComms.sort((a, b) => new Date(b.time || 0).getTime() - new Date(a.time || 0).getTime());
  const latestComm = allPatientComms[0];
  if (latestComm) {
    const rawToCheck = `${latestComm.text || ""} ${latestComm.orig || ""} ${latestComm.eng || ""}`;
    const latestCheck = checkRedFlagText(rawToCheck, isHF, isDiabetic);
    if (latestCheck.isRed) {
      let timeStr = "";
      if (latestComm.time) {
        try {
          timeStr = new Date(latestComm.time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
        } catch { }
      }
      const timeSuffix = timeStr ? ` — message at ${timeStr}` : "";
      let latestHeadline = "";
      if (latestCheck.category === "anaphylaxis") {
        latestHeadline = `Possible anaphylaxis after medicine${timeSuffix}`;
      } else if (latestCheck.category === "hf_swelling") {
        latestHeadline = `Severe pedal edema / leg swelling in heart failure${timeSuffix}`;
      } else if (latestCheck.category === "dka_abdominal_pain") {
        latestHeadline = `Severe abdominal pain with possible DKA${timeSuffix}`;
      } else if (latestCheck.matchedWord) {
        const catLabel = latestCheck.category === "breathing" ? "Breathlessness" : latestCheck.category === "chest" ? "Chest pain" : "Red flag";
        latestHeadline = `${catLabel}: '${latestCheck.matchedWord}'${timeSuffix}`;
      }

      if (latestHeadline) {
        // Prepend so it is shown FIRST
        reasons.unshift({
          ruleId: latestCheck.ruleId || "RED-LATEST-FLAG",
          text: latestHeadline,
          source: latestCheck.source || "CareLoop safety rule",
        });
      }
    } else if (latestCheck.isAmber && latestCheck.category === "abdominal_pain") {
      let timeStr = "";
      if (latestComm.time) {
        try {
          timeStr = new Date(latestComm.time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
        } catch { }
      }
      const timeSuffix = timeStr ? ` — message at ${timeStr}` : "";
      reasons.unshift({
        ruleId: latestCheck.ruleId || "AMBER-ABDOMINAL-PAIN",
        text: `Severe abdominal pain${timeSuffix}`,
        source: latestCheck.source || "CareLoop safety rule",
      });
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  SAFETY RULE: ANY PATIENT MESSAGE OR NOTE REPORTING A NEW SYMPTOM MUST
  //  NEVER LEAVE THE PATIENT GREEN. MINIMUM AMBER.
  // ════════════════════════════════════════════════════════════════════════
  if (colour === "GREEN") {
    for (const comm of allPatientComms) {
      const commRaw = `${comm.eng || ""} ${comm.orig || ""} ${comm.text || ""}`;
      const check = checkRedFlagText(commRaw, isHF, isDiabetic);
      const hasSymKeywords =
        /pain|dard|byatha|dukhtay|headache|fever|cough|vomit|dizzy|chakkar|swelling|rash|nausea|symptom|दर्द|चक्कर|सूजन|उल्टी|बुखार|ব্যথা|ঘুরছে|বমি/i.test(
          commRaw
        );
      if (check.isRed || check.isAmber || hasSymKeywords) {
        colour = "AMBER";
        const engText = (comm.eng && comm.eng !== "Translating…") ? comm.eng : comm.orig || comm.text;
        reasons.unshift({
          ruleId: "AMBER-NEW-SYMPTOM",
          text: `New symptom reported: ${engText}`,
          source: "CareLoop safety rule",
        });
        break;
      }
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  SAFETY RULE: AN UNTRANSLATED NON-ENGLISH MESSAGE MUST NEVER LEAVE
  //  THE PATIENT GREEN. MINIMUM AMBER WITH "Untranslated message, doctor to review"
  // ════════════════════════════════════════════════════════════════════════
  if (colour === "GREEN") {
    for (const comm of allPatientComms) {
      const raw = `${comm.orig || ""} ${comm.text || ""}`;
      const isUntranslated =
        (comm as any).translationPending ||
        (comm as any).translationError ||
        comm.eng === "Translating…" ||
        (/[\u0900-\u09FF\u0980-\u09FF]/.test(raw) && (!comm.eng || comm.eng === comm.orig || comm.eng === comm.text));

      if (isUntranslated) {
        colour = "AMBER";
        reasons.unshift({
          ruleId: "AMBER-UNTRANSLATED",
          text: "Untranslated message, doctor to review",
          source: "CareLoop safety rule",
        });
        break;
      }
    }
  }

  return { colour, reasons, sendEmergencyMessage, emergencyCategories, isSelfHarm, matchedLayer };
}

// ════════════════════════════════════════════════════════════════════════
//  WRAPPER: acknowledgement boundary, new-vs-earlier flags, de-duplication
// ════════════════════════════════════════════════════════════════════════

/** Allows for small clock differences between the patient's phone and the server. */
const FRESH_MARGIN_MS = 2 * 60 * 1000;

/** RED rules decided by a reading (with or without symptoms), not by text alone. */
const READING_RED_RULES = new Set([
  "RED-BP-CRISIS",
  "RED-HYPOTENSION-SHOCK",
  "RED-HYPO-SEVERE",
  "RED-HYPO-SYMPTOMATIC",
  "RED-DKA-HHS",
  "RED-HF-DECOMPENSATION",
  "RED-PULSE-CRISIS",
  "RED-HYPOXIA",
]);

function toMs(ts?: string | null): number {
  if (!ts) return NaN;
  const t = Date.parse(ts);
  return Number.isFinite(t) ? t : NaN;
}

/** Every patient message and note in the input, newest first. */
export function collectPatientTexts(data: Pick<TriageInput, "chatMessages" | "notes">): TriagePatientText[] {
  const items: TriagePatientText[] = [
    ...data.chatMessages
      .filter((m) => !m.sender || m.sender === "patient")
      .map((m) => ({
        text: m.text,
        englishText: m.englishText,
        originalText: m.originalText,
        language: m.detectedLanguage || (m.originalLanguage as string | undefined),
        timestamp: m.timestamp,
      })),
    ...data.notes.map((n) => ({
      text: n.text,
      englishText: n.englishText,
      originalText: n.originalText,
      language: n.originalLanguage as string | undefined,
      timestamp: n.timestamp || n.date,
    })),
  ].filter((t) => Boolean(t.text || t.originalText || t.englishText));
  return items.sort((a, b) => (toMs(b.timestamp) || 0) - (toMs(a.timestamp) || 0));
}

/**
 * Evaluates triage for a patient using pure code (Layer 1 + Layer 2).
 *
 * 1. Patient text from before the doctor's last acknowledgement (clearedAt) is
 *    not scanned again. Readings keep counting: they describe the patient now.
 * 2. Reasons are listed once, however many messages repeat them.
 * 3. A new emergency message is sent only when the red flag is in something new
 *    since the previous run (freshSince). Otherwise the patient stays RED with
 *    carriedOver = true until the doctor acknowledges.
 * Items without a timestamp always count, so nothing is missed by accident.
 */
export function triagePatient(input: TriageInput): TriageResult {
  const clearedMs = toMs(input.clearedAt);
  const afterClear = (ts?: string) => {
    const t = toMs(ts);
    return Number.isNaN(clearedMs) || Number.isNaN(t) || t > clearedMs;
  };

  const data: TriageInput = Number.isNaN(clearedMs)
    ? input
    : {
        ...input,
        notes: input.notes.filter((n) => afterClear(n.timestamp || n.date)),
        chatMessages: input.chatMessages.filter((m) => afterClear(m.timestamp)),
        readings: input.readings.map((r) =>
          afterClear(r.timestamp) ? r : { ...r, notes: undefined, symptoms: undefined }
        ),
      };

  const result = triagePatientCore(data);

  // Each reason once
  const seen = new Set<string>();
  result.reasons = result.reasons.filter((r) => {
    const key = (r.text || "").trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const isHF = isHeartFailurePatient(data.conditions);
  const isDiabetic = (data.conditions || []).some((c) => /diabet/i.test(c));
  const freshMs = toMs(input.freshSince);
  const isFresh = (ts?: string) => {
    const t = toMs(ts);
    return Number.isNaN(freshMs) || Number.isNaN(t) || t > freshMs - FRESH_MARGIN_MS;
  };

  const redTexts = collectPatientTexts(data).filter((c) =>
    [c.text, c.originalText, c.englishText].some(
      (t) => Boolean(t) && checkRedFlagText(t as string, isHF, isDiabetic).isRed
    )
  );
  const freshRedTexts = redTexts.filter((c) => isFresh(c.timestamp));
  result.triggerTexts = freshRedTexts.slice(0, 3);

  if (result.colour === "RED" && !Number.isNaN(freshMs)) {
    const latestReading = data.readings.length > 0 ? data.readings[data.readings.length - 1] : null;
    const freshReadingRed =
      Boolean(latestReading) &&
      isFresh(latestReading?.timestamp) &&
      result.reasons.some((r) => READING_RED_RULES.has(r.ruleId));
    const hasFreshTrigger = freshRedTexts.length > 0 || freshReadingRed;

    if (!hasFreshTrigger) {
      result.sendEmergencyMessage = false;
      result.carriedOver = true;
      const earliest = redTexts[redTexts.length - 1]?.timestamp;
      let when = "";
      if (earliest) {
        try {
          when = ` (${new Date(earliest).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })})`;
        } catch {
          when = "";
        }
      }
      result.reasons.unshift({
        ruleId: "RED-UNACKNOWLEDGED",
        text: `Earlier red-flag report${when} not yet acknowledged by the doctor`,
        source: "CareLoop safety rule: red stays until the doctor acts",
      });
    }
  }

  return result;
}
