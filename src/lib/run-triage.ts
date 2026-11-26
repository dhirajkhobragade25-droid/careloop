/**
 * src/lib/run-triage.ts
 *
 * Server-callable function that runs the 3-layer triage engine for a patient:
 *   Layer 1: Red-flag words & abbreviations (plain code, immediate, zero AI)
 *   Layer 2: Vital sign & reading thresholds (plain code)
 *   Layer 3: Gemini backup safety net (server-only, only escalates, never lowers on error)
 *
 * Persists result to Firestore, logs triage events, sends fixed emergency messages,
 * creates urgent doctor approval cards, and writes Agent log traces.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
} from "firebase/firestore";
import { safeSetDoc, safeUpdateDoc } from "@/lib/data-store";
import { getFirebaseDb } from "@/lib/firebase";
import { triagePatient, collectPatientTexts, type TriageInput, type TriageResult, type TriageReason } from "./triage";
import { mergeTriageColours, reviewWithGemini, type TriageColour } from "./gemini-triage";
import {
  FIXED_EMERGENCY_MESSAGES,
  FIXED_SELF_HARM_MESSAGES,
  FIXED_AMBER_MESSAGES,
  langKey,
} from "./triage-rules";
import type {
  Patient,
  Reading,
  DoseRecord,
  PatientNote,
  ChatMessage,
  ApprovalCard,
  AgentLogEntry,
} from "@/types/careloop";

function getDb() {
  return getFirebaseDb();
}

function daysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split("T")[0];
}

/**
 * Run 3-layer triage for a single patient.
 */
export async function runTriageForPatient(patientId: string): Promise<TriageResult | null> {
  const db = getDb();
  // Anything that arrives after this moment is "new" for the next run.
  const runStartedAt = new Date().toISOString();

  // 1. Load patient document
  const pSnap = await getDoc(doc(db, "patients", patientId));
  if (!pSnap.exists()) {
    console.error(`[Triage] Patient ${patientId} not found`);
    return null;
  }
  const patient = pSnap.data() as Patient;

  // 2. Load readings (last 14 days)
  const cutoff14 = daysAgoISO(14);
  const rSnap = await getDocs(collection(db, "patients", patientId, "readings"));
  const readings: Reading[] = [];
  rSnap.forEach((d) => {
    const r = d.data() as Reading;
    if (r.date >= cutoff14) readings.push(r);
  });
  readings.sort((a, b) => a.date.localeCompare(b.date));

  // 3. Load doses (last 7 days)
  const cutoff7 = daysAgoISO(7);
  const dSnap = await getDocs(collection(db, "patients", patientId, "doses"));
  const doses: DoseRecord[] = [];
  dSnap.forEach((d) => {
    const dose = d.data() as DoseRecord;
    if (dose.date >= cutoff7) doses.push(dose);
  });

  // 4. Load notes (last 7 days)
  const cutoff7TS = new Date(cutoff7).toISOString();
  const nSnap = await getDocs(collection(db, "patients", patientId, "notes"));
  const notes: PatientNote[] = [];
  nSnap.forEach((d) => {
    const n = d.data() as PatientNote;
    if ((n.timestamp || n.date) >= cutoff7TS) notes.push(n);
  });

  // 5. Load patient chat messages (last 7 days)
  const mSnap = await getDocs(collection(db, "patients", patientId, "messages"));
  const chatMessages: ChatMessage[] = [];
  let lastCheckIn = "";
  mSnap.forEach((d) => {
    const m = d.data() as ChatMessage;
    if (m.sender === "patient" && m.timestamp >= cutoff7TS) chatMessages.push(m);
    if (m.sender === "patient" && m.timestamp > lastCheckIn) lastCheckIn = m.timestamp;
  });

  for (const r of readings) {
    if (r.timestamp > lastCheckIn) lastCheckIn = r.timestamp;
  }
  for (const d of doses) {
    if (d.timestamp > lastCheckIn) lastCheckIn = d.timestamp;
  }
  for (const n of notes) {
    if (n.timestamp > lastCheckIn) lastCheckIn = n.timestamp;
  }

  // 6. Load recent emergency message timestamps (for 6-hour dedup)
  const recentEmergencyTimestamps: string[] = [];
  const teSnap = await getDocs(collection(db, "patients", patientId, "triageEvents"));
  teSnap.forEach((d) => {
    const ev = d.data();
    if (ev.emergencyMessageSent && ev.timestamp) {
      recentEmergencyTimestamps.push(ev.timestamp);
    }
  });

  // 7. Layer 1 & 2: Plain code triage (instant, zero AI)
  const input: TriageInput = {
    patientId,
    conditions: patient.conditions || [],
    targets: patient.targets || {},
    language: patient.language || "English",
    readings,
    doses,
    notes,
    chatMessages,
    lastCheckIn: lastCheckIn || null,
    recentEmergencyTimestamps,
    // Doctor's last acknowledgement: older patient text is not scanned again.
    clearedAt: patient.triageClearedAt || null,
    // Previous run: only flags newer than this send a new emergency message.
    freshSince: patient.lastTriageRunAt || patient.triage?.updatedAt || null,
  };

  const result = triagePatient(input);

  // 8. Persist code triage result to patient document IMMEDIATELY (< 1 second)
  const triageData = {
    triageColor: result.colour.toLowerCase(),
    triageReason: result.reasons.length > 0
      ? result.reasons.map((r) => r.text).join("; ")
      : "All readings stable and within target.",
    reviewed: false,
    updatedAt: new Date().toISOString(),
    lastTriageRunAt: runStartedAt,
    triage: {
      colour: result.colour,
      reasons: result.reasons,
      updatedAt: new Date().toISOString(),
    },
  };

  await safeUpdateDoc(doc(db, "patients", patientId), triageData);
  console.log(`[Triage Immediate] Patient ${patientId} → ${result.colour} (${result.reasons.length} reasons, layer: ${result.matchedLayer || "Code"})`);

  // 9. Log triage event
  const eventId = `triage-${Date.now()}`;
  await safeSetDoc(doc(db, "patients", patientId, "triageEvents", eventId), {
    id: eventId,
    patientId,
    colour: result.colour,
    previousColour: patient.triageColor,
    reasons: result.reasons,
    emergencyMessageSent: result.sendEmergencyMessage,
    emergencyCategories: result.emergencyCategories,
    matchedLayer: result.matchedLayer || "Layer 1 (Code word match)",
    timestamp: new Date().toISOString(),
  });

  // 10. Emergency actions if code detected RED flag
  if (result.sendEmergencyMessage) {
    const lk = langKey(patient.language);
    const emergencyMsg = result.isSelfHarm
      ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES["en"]
      : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES["en"];
    const englishEmergencyMsg = result.isSelfHarm
      ? FIXED_SELF_HARM_MESSAGES["en"]
      : FIXED_EMERGENCY_MESSAGES["en"];

    // 10a. Send fixed emergency message to patient (Immediate, fixed text) in shared and subcollection
    const msgId = `msg-emergency-${Date.now()}`;
    const autoMsg: ChatMessage = {
      id: msgId,
      patientId,
      sender: "system",
      text: emergencyMsg,
      originalText: emergencyMsg,
      originalLanguage: patient.language || "English",
      englishText: englishEmergencyMsg,
      patientText: emergencyMsg,
      timestamp: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      isFixedMessage: true,
      isEmergency: true,
      type: "safety",
    };
    await safeSetDoc(doc(db, "messages", msgId), autoMsg);
    await safeSetDoc(doc(db, "patients", patientId, "messages", msgId), autoMsg);

    // 10b. Create urgent doctor approval card
    const approvalId = `appr-emergency-${Date.now()}`;
    const matchedReasons = result.reasons.filter((r) => r.ruleId.startsWith("RED")).map((r) => r.text).join("; ");
    const words = patientWordsForCard(result.triggerTexts || [], patient.language);
    const approvalCard: ApprovalCard = {
      id: approvalId,
      patientId,
      patientName: patient.name,
      tool: "alert_doctor",
      details: {
        reason: `RED FLAG: ${matchedReasons}`,
        severity: "urgent",
        action: "Go to hospital now / Call 108",
      },
      patientWords: words.english || "No message: flagged from readings",
      patientWordsOriginal: words.original || words.english || "",
      englishText: words.english || "No message: flagged from readings",
      originalLanguage: words.language,
      status: "pending",
      createdAt: Date.now(),
    };
    await safeSetDoc(doc(db, "approvals", approvalId), approvalCard);

    // 10c. Write Agent log entry with layer trace
    const logId = `log-triage-${Date.now()}`;
    const layerCaught = result.matchedLayer || "Layer 1 (Code word match)";
    const logEntry: AgentLogEntry = {
      id: logId,
      date: new Date().toISOString().split("T")[0],
      timestamp: new Date().toISOString(),
      whatSaw: `Red flag detected: ${matchedReasons}. Caught by: ${layerCaught}.`,
      plan: `1. Send fixed emergency message in ${patient.language}. 2. Pin RED at top of queue. 3. Dispatch urgent doctor card with 'Go to hospital now / Call 108'.`,
      why: "CARELOOP_RULES.md §3.4: For red-flag symptoms the app sends a fixed, pre-written message. Core Principle: Under-triage is never acceptable.",
      whatDid: `Sent fixed emergency message in ${patient.language}. Marked ${patient.name} RED at top of queue. Created urgent approval card. Layer: ${layerCaught}.`,
    };
    await safeSetDoc(doc(db, "patients", patientId, "agentLog", logId), logEntry);

    console.log(`[Triage] EMERGENCY: Patient ${patientId} — dispatched fixed emergency message, created urgent card, logged trace (${layerCaught}).`);
  }

  // 11. LAYER 3: Gemini review of the patient's NEW messages (escalate-only).
  // Awaited, so it finishes on serverless hosting (a fire-and-forget promise can be cut off).
  if (result.colour !== "RED") {
    await runGeminiLayer({ patientId, patient, input, result, readings }).catch((e) =>
      console.warn("[Triage Layer 3] skipped:", e instanceof Error ? e.message : e)
    );
  }

  return result;
}

/**
 * Run triage for ALL patients in parallel (< 1 second).
 */
export async function runTriageForAllPatients(): Promise<Record<string, TriageResult>> {
  const db = getDb();
  const pSnap = await getDocs(collection(db, "patients"));
  const results: Record<string, TriageResult> = {};

  await Promise.all(
    pSnap.docs.map(async (pDoc) => {
      const p = pDoc.data() as Patient;
      const result = await runTriageForPatient(p.id);
      if (result) results[p.id] = result;
    })
  );

  return results;
}

/** English and original text for a doctor card, from the messages that triggered it. */
function patientWordsForCard(
  texts: Array<{ text: string; englishText?: string; originalText?: string; language?: string }>,
  fallbackLanguage?: string
): { english: string; original: string; language: string } {
  const top = texts.slice(0, 2);
  const english = top
    .map((t) => (t.englishText && t.englishText !== "Translating…" ? t.englishText : t.text))
    .filter(Boolean)
    .join(" / ");
  const original = top.map((t) => t.originalText || t.text).filter(Boolean).join(" / ");
  const language = top[0]?.language || (english === original ? "English" : fallbackLanguage || "English");
  return { english, original, language };
}

function summariseReadings(readings: Reading[]): string {
  const latest = [...readings].sort((a, b) => (a.timestamp || a.date).localeCompare(b.timestamp || b.date)).slice(-3);
  return latest
    .map((r) => {
      const parts: string[] = [];
      if (r.bp_systolic != null && r.bp_diastolic != null) parts.push(`BP ${r.bp_systolic}/${r.bp_diastolic}`);
      if (r.sugar_fasting != null) parts.push(`fasting sugar ${r.sugar_fasting}`);
      if (r.sugar_after_meal != null) parts.push(`after-meal sugar ${r.sugar_after_meal}`);
      if (r.weight_kg != null) parts.push(`weight ${r.weight_kg} kg`);
      return parts.length ? `${parts.join(", ")} (${r.date})` : "";
    })
    .filter(Boolean)
    .join("; ");
}

/**
 * Gemini reads only messages that are new since the previous run (and since the
 * doctor's last acknowledgement) and may raise GREEN to AMBER or RED, or AMBER
 * to RED. If Gemini cannot answer, a GREEN patient with a new message becomes
 * AMBER so that a person reads it: no message is left unread by both.
 */
async function runGeminiLayer(args: {
  patientId: string;
  patient: Patient;
  input: TriageInput;
  result: TriageResult;
  readings: Reading[];
}): Promise<void> {
  const { patientId, patient, input, result, readings } = args;
  const db = getDb();

  const since = Math.max(
    input.freshSince ? Date.parse(input.freshSince) - 2 * 60 * 1000 : -Infinity,
    input.clearedAt ? Date.parse(input.clearedAt) : -Infinity
  );
  const newTexts = collectPatientTexts(input).filter((t) => {
    const ts = t.timestamp ? Date.parse(t.timestamp) : NaN;
    return Number.isNaN(ts) || !Number.isFinite(since) || ts > since;
  });
  if (newTexts.length === 0) return;

  const codeColour = result.colour as TriageColour;
  let verdict: Awaited<ReturnType<typeof reviewWithGemini>> = null;
  try {
    verdict = await reviewWithGemini({
      conditions: patient.conditions || [],
      codeColour,
      readingsSummary: summariseReadings(readings),
      texts: newTexts,
    });
  } catch (e) {
    console.warn("[Triage Layer 3] Gemini unavailable:", e instanceof Error ? e.message : e);
  }

  let finalColour: TriageColour = codeColour;
  let added: TriageReason | null = null;

  if (verdict) {
    finalColour = mergeTriageColours(codeColour, verdict.level);
    if (finalColour !== codeColour) {
      added = {
        ruleId: finalColour === "RED" ? "RED-GEMINI-REVIEW" : "AMBER-GEMINI-REVIEW",
        text: verdict.reason || `Gemini review: ${finalColour.toLowerCase()} concern in the patient's message`,
        source: "Gemini review (can raise, never lower)",
      };
    }
  } else if (codeColour === "GREEN") {
    finalColour = "AMBER";
    added = {
      ruleId: "AMBER-AI-CHECK-UNAVAILABLE",
      text: "Automatic AI check could not run. Please read the latest message.",
      source: "CareLoop safety rule: every new message is checked by AI or read by the doctor",
    };
  }

  console.log(
    `[Triage Layer 3] ${patientId}: code ${codeColour}, Gemini ${verdict ? verdict.level : "unavailable"} -> ${finalColour}`
  );
  if (!added) return;

  const reasons = [added, ...result.reasons];
  const now = new Date().toISOString();
  await safeUpdateDoc(doc(db, "patients", patientId), {
    triageColor: finalColour.toLowerCase(),
    triageReason: reasons.map((r) => r.text).join("; "),
    reviewed: false,
    updatedAt: now,
    triage: { colour: finalColour, reasons, updatedAt: now },
  });

  const sendEmergency =
    finalColour === "RED" &&
    !(input.recentEmergencyTimestamps || []).some((ts) => Date.parse(ts) > Date.now() - 6 * 3600 * 1000);

  const eventId = `triage-l3-${Date.now()}`;
  await safeSetDoc(doc(db, "patients", patientId, "triageEvents", eventId), {
    id: eventId,
    patientId,
    colour: finalColour,
    previousColour: codeColour,
    reasons,
    emergencyMessageSent: sendEmergency,
    matchedLayer: "Layer 3 (Gemini safety check)",
    timestamp: now,
  });

  if (!sendEmergency) return;

  const lk = langKey(patient.language);
  const emergencyMsg = FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES["en"];
  const msgId = `msg-emer-l3-${Date.now()}`;
  const l3Msg: ChatMessage = {
    id: msgId,
    patientId,
    sender: "system",
    text: emergencyMsg,
    originalText: emergencyMsg,
    originalLanguage: patient.language || "English",
    englishText: FIXED_EMERGENCY_MESSAGES.en,
    patientText: emergencyMsg,
    timestamp: now,
    createdAt: now,
    isFixedMessage: true,
    isEmergency: true,
    type: "safety",
  };
  await safeSetDoc(doc(db, "messages", msgId), l3Msg);
  await safeSetDoc(doc(db, "patients", patientId, "messages", msgId), l3Msg);

  const words = patientWordsForCard(newTexts, patient.language);
  const apprId = `appr-emer-l3-${Date.now()}`;
  await safeSetDoc(doc(db, "approvals", apprId), {
    id: apprId,
    patientId,
    patientName: patient.name,
    tool: "alert_doctor",
    details: {
      reason: `RED FLAG (Gemini review): ${added.text}`,
      severity: "urgent",
      action: "Go to hospital now / Call 108",
    },
    patientWords: words.english,
    patientWordsOriginal: words.original,
    englishText: words.english,
    originalLanguage: words.language,
    status: "pending",
    createdAt: Date.now(),
  });
}
