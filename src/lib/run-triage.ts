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
import { triagePatient, type TriageInput, type TriageResult } from "./triage";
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
      patientWords: matchedReasons,
      patientWordsOriginal: matchedReasons,
      englishText: matchedReasons,
      originalLanguage: patient.language || "English",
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

  // 11. LAYER 3: Gemini safety check (runs in background, NEVER blocks patient or doctor)
  // Only updates if Gemini raises it (e.g. GREEN/AMBER -> RED)
  if (result.colour !== "RED") {
    (async () => {
      try {
        const patientTexts = [
          ...notes.map((n) => n.text),
          ...chatMessages.map((m) => m.text),
        ].filter(Boolean);

        if (patientTexts.length === 0) return;
        const textToReview = patientTexts.slice(-3).join(" \n ");
        const { getGeminiClient } = await import("@/lib/gemini");
        const ai = getGeminiClient();
        const prompt = `You are CareLoop's safety net for chronic disease follow-up.
Review this patient's message to their doctor:
"${textToReview}"

Does this contain an acute medical emergency, red-flag symptom, severe crisis, or self-harm statement?
Answer strictly in JSON:
{ "redFlag": boolean, "reason": string }`;

        const geminiPromise = ai.models.generateContent({
          model: "gemini-3.8-flash",
          contents: prompt,
          config: { responseMimeType: "application/json" },
        });

        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Gemini safety net timed out")), 3500)
        );

        const aiRes: any = await Promise.race([geminiPromise, timeoutPromise]);
        if (aiRes?.text) {
          const parsed = JSON.parse(aiRes.text);
          if (parsed.redFlag === true) {
            console.log(`[Triage Layer 3 Background] Gemini escalated patient ${patientId} to RED: ${parsed.reason}`);
            const escalatedReasons = [
              ...result.reasons,
              {
                ruleId: "RED-GEMINI-SAFETY-NET",
                text: parsed.reason || "Severe symptom flagged by Layer 3 safety net",
                source: "CareLoop Layer 3 Safety Net",
              },
            ];

            // ONLY raise colour (never lower)
            await safeUpdateDoc(doc(db, "patients", patientId), {
              triageColor: "red",
              triageReason: parsed.reason || "Severe symptom flagged by Layer 3 safety net",
              reviewed: false,
              updatedAt: new Date().toISOString(),
              triage: {
                colour: "RED",
                reasons: escalatedReasons,
                updatedAt: new Date().toISOString(),
              },
            });

            // Dispatch emergency message & approval card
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
              timestamp: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              isFixedMessage: true,
              isEmergency: true,
              type: "safety",
            };
            await safeSetDoc(doc(db, "messages", msgId), l3Msg);
            await safeSetDoc(doc(db, "patients", patientId, "messages", msgId), l3Msg);

            const apprId = `appr-emer-l3-${Date.now()}`;
            await safeSetDoc(doc(db, "approvals", apprId), {
              id: apprId,
              patientId,
              patientName: patient.name,
              tool: "alert_doctor",
              details: {
                reason: `RED FLAG (Gemini Layer 3): ${parsed.reason}`,
                severity: "urgent",
                action: "Go to hospital now / Call 108",
              },
              patientWords: textToReview,
              patientWordsOriginal: textToReview,
              englishText: textToReview,
              originalLanguage: patient.language || "English",
              status: "pending",
              createdAt: Date.now(),
            });
          }
        }
      } catch (aiErr) {
        // On error (timeout, quota, network), keep the code result. Never lower colour.
        console.warn("[Triage Layer 3 Background] Gemini backup net skipped or timed out:", aiErr);
      }
    })();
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
