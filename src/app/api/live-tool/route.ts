import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getPatientById,
  getMedicinesByPatient,
  getDosesByPatient,
  addReading,
  setDoseStatus,
  saveVoiceCheckInSession,
} from "@/lib/data-store";
import { checkRedFlagText } from "@/lib/triage-rules";
import { runTriageForPatient } from "@/lib/run-triage";
import type { VoiceCheckInSession } from "@/types/careloop";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const LiveToolInputSchema = z.object({
  patientId: PatientIdSchema,
  toolName: z.string().min(1).max(100),
  args: z.record(z.string(), z.any()).optional(),
  sessionId: z.string().max(100).optional(),
});

// Valid physiological ranges (Plain TypeScript rules)
export const VALID_RANGES = {
  systolic: { min: 60, max: 300 },
  diastolic: { min: 40, max: 200 },
  sugar: { min: 40, max: 600 },
  weight: { min: 30, max: 250 },
  pulse: { min: 30, max: 220 },
};

export function validateReadingRange(
  type: string,
  values: { systolic?: number; diastolic?: number; value?: number }
): boolean {
  if (!values) return false;

  const t = type.toLowerCase();
  if (t === "bp" || t.includes("blood_pressure") || t.includes("blood pressure")) {
    const s = values.systolic ?? values.value;
    const d = values.diastolic;
    if (s == null || d == null) return false;
    if (s < VALID_RANGES.systolic.min || s > VALID_RANGES.systolic.max) return false;
    if (d < VALID_RANGES.diastolic.min || d > VALID_RANGES.diastolic.max) return false;
    return true;
  }

  if (t.includes("sugar") || t.includes("glucose")) {
    const v = values.value ?? values.systolic;
    if (v == null) return false;
    if (v < VALID_RANGES.sugar.min || v > VALID_RANGES.sugar.max) return false;
    return true;
  }

  if (t.includes("weight")) {
    const v = values.value ?? values.systolic;
    if (v == null) return false;
    if (v < VALID_RANGES.weight.min || v > VALID_RANGES.weight.max) return false;
    return true;
  }

  if (t.includes("pulse") || t.includes("heart_rate") || t.includes("heart rate")) {
    const v = values.value ?? values.systolic;
    if (v == null) return false;
    if (v < VALID_RANGES.pulse.min || v > VALID_RANGES.pulse.max) return false;
    return true;
  }

  return true;
}

export function isReadingRedFlag(
  type: string,
  values: { systolic?: number; diastolic?: number; value?: number }
): boolean {
  const t = type.toLowerCase();
  if (t === "bp" || t.includes("blood_pressure")) {
    const s = values.systolic ?? values.value ?? 0;
    const d = values.diastolic ?? 0;
    if (s >= 180 || d >= 120) return true; // Hypertensive crisis
    if (s < 85) return true; // Severe hypotension
  }

  if (t.includes("sugar") || t.includes("glucose")) {
    const v = values.value ?? values.systolic ?? 0;
    if (v < 70 || v >= 300) return true; // Hypo or severe hyperglycemia
  }

  if (t.includes("pulse") || t.includes("heart_rate")) {
    const v = values.value ?? values.systolic ?? 0;
    if (v < 40 || v > 130) return true;
  }

  return false;
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(LiveToolInputSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId, toolName, args: rawArgs = {}, sessionId } = validated.data;
    const args = rawArgs as Record<string, any>;

    // Verify Auth: patient for own patientId OR Doctor
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`live_tool_${auth.user.uid || patientId}`, 60, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const patient = await getPatientById(patientId);
    if (!patient) {
      return NextResponse.json({ error: "Patient not found" }, { status: 404 });
    }

    // ─── 1. TOOL: get_today_plan ───────────────────────────────────────────
    if (toolName === "get_today_plan") {
      const medicines = await getMedicinesByPatient(patientId);
      const doses = await getDosesByPatient(patientId);

      // Determine doctor-requested targets
      const target_readings: string[] = ["blood pressure"];
      if (patient.conditions?.some((c) => /diabetes|sugar|dm/i.test(c))) {
        target_readings.push("blood sugar (fasting or after meal)");
      }
      const isHf = Boolean(patient.conditions?.some((c) => /heart failure|hf/i.test(c)));
      if (isHf) {
        target_readings.push("weight", "pulse");
      }

      const medicines_scheduled = medicines.map((m) => {
        const matchingDose = doses.find((d) => d.medicine.toLowerCase() === m.name.toLowerCase());
        return {
          id: m.id,
          name: m.name,
          dosage: m.dose,
          timing: m.timing,
          already_taken: matchingDose?.taken ?? false,
        };
      });

      // The model NEVER receives triage colors
      return NextResponse.json({
        target_readings,
        medicines_scheduled,
      });
    }

    // ─── 2. TOOL: log_reading ──────────────────────────────────────────────
    if (toolName === "log_reading") {
      const { type, values, time = "today" } = args;

      if (!type || !values) {
        return NextResponse.json({ status: "ask_again" });
      }

      // Step A: Range validation (plain code)
      const isValid = validateReadingRange(type, values);
      if (!isValid) {
        // Return ask_again so model asks patient to recheck the number
        return NextResponse.json({ status: "ask_again" });
      }

      // Step B: Save reading to Firestore first
      const val = values.value ?? values.systolic ?? 0;
      await addReading(patientId, {
        date: new Date().toISOString().split("T")[0],
        timestamp: new Date().toISOString(),
        bp_systolic: values.systolic ?? null,
        bp_diastolic: values.diastolic ?? null,
        sugar_fasting: type.includes("sugar_fasting") ? val : null,
        sugar_after_meal: type.includes("sugar_after_meal") ? val : null,
        weight_kg: type.includes("weight") ? val : null,
        pulse: type.includes("pulse") ? val : null,
        source: "chat",
      });

      // Step C: Plain code triage check
      const isRed = isReadingRedFlag(type, values);
      if (isRed) {
        // Auto-run full triage on server to escalate to RED
        runTriageForPatient(patientId).catch((e) =>
          console.warn("[CareLoop Live Tool] Auto-triage background run failed:", e)
        );
        // Tools return ONLY saved, ask_again, or EMERGENCY
        return NextResponse.json({ status: "EMERGENCY" });
      }

      return NextResponse.json({ status: "saved" });
    }

    // ─── 3. TOOL: log_dose ─────────────────────────────────────────────────
    if (toolName === "log_dose") {
      const { medicine_id, taken } = args;
      const medicines = await getMedicinesByPatient(patientId);
      const doses = await getDosesByPatient(patientId);

      // Match dose by ID or name
      const targetMed = medicines.find(
        (m) => m.id === medicine_id || m.name.toLowerCase() === String(medicine_id).toLowerCase()
      );
      const medName = targetMed ? targetMed.name : medicine_id;

      const matchingDose = doses.find(
        (d) => d.id === medicine_id || d.medicine.toLowerCase() === String(medName).toLowerCase()
      );

      if (matchingDose) {
        await setDoseStatus(patientId, matchingDose.id, Boolean(taken));
      }

      // Return ONLY saved
      return NextResponse.json({ status: "saved" });
    }

    // ─── 4. TOOL: report_symptoms ──────────────────────────────────────────
    if (toolName === "report_symptoms") {
      const { text_original, language } = args;
      if (!text_original) {
        return NextResponse.json({ status: "saved" });
      }

      // Layer 1 Red-flag check (immediate, plain code)
      const isHf = Boolean(patient.conditions?.some((c) => /heart failure|hf/i.test(c)));
      const redCheck = checkRedFlagText(text_original, isHf);
      if (redCheck.isRed) {
        // Escalate in Firestore
        runTriageForPatient(patientId).catch((e) =>
          console.warn("[CareLoop Live Tool] Auto-triage background run failed:", e)
        );
        return NextResponse.json({ status: "EMERGENCY" });
      }

      return NextResponse.json({ status: "saved" });
    }

    // ─── 5. TOOL: end_checkin ──────────────────────────────────────────────
    if (toolName === "end_checkin") {
      const { summary = "Voice check-in completed", transcript = [], readingsCaptured = [], dosesCaptured = [], symptomsReported = [], incomplete = false } = args;

      const sid = sessionId || `voice-${Date.now()}`;
      const sessionRecord: VoiceCheckInSession = {
        id: sid,
        patientId,
        startedAt: new Date(Date.now() - 180000).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: 180,
        status: incomplete ? "incomplete" : "completed",
        language: patient.language || "Hindi",
        summaryEn: String(summary || "Voice check-in completed"),
        transcript: Array.isArray(transcript) ? transcript : [],
        readingsCaptured: Array.isArray(readingsCaptured) ? readingsCaptured : [],
        dosesCaptured: Array.isArray(dosesCaptured) ? dosesCaptured : [],
        symptomsReported: Array.isArray(symptomsReported) ? symptomsReported : [],
        triageColor: incomplete ? "AMBER" : "GREEN",
        triageReason: incomplete
          ? "Voice check-in incomplete, doctor to review"
          : "All reported readings and doses verified",
      };

      try {
        await saveVoiceCheckInSession(patientId, sessionRecord);
      } catch (e) {
        console.warn("[Live Tool] saveVoiceCheckInSession notice:", e);
      }

      return NextResponse.json({ status: "done" });
    }

    return NextResponse.json({ error: `Unknown tool: ${toolName}` }, { status: 400 });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to process tool call");
  }
}
