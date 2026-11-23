import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getPatientById, saveVoiceCheckInSession } from "@/lib/data-store";
import {
  checkRedFlagText,
  FIXED_EMERGENCY_MESSAGES,
  FIXED_SELF_HARM_MESSAGES,
  langKey,
} from "@/lib/triage-rules";
import { runTriageForPatient } from "@/lib/run-triage";
import type { VoiceCheckInSession } from "@/types/careloop";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
  SafeTextSchema,
  AllowedLanguageSchema,
} from "@/lib/api-security";

const LiveTurnInputSchema = z.object({
  patientId: PatientIdSchema,
  transcript: SafeTextSchema(4000),
  patientLanguage: AllowedLanguageSchema.optional(),
  sessionId: z.string().max(100).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(LiveTurnInputSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId, transcript, patientLanguage, sessionId } = validated.data;

    // Verify Auth: patient for own patientId OR Doctor
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`live_turn_${auth.user.uid || patientId}`, 120, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse(patientLanguage, rateCheck.retryAfter);
    }

    const patient = await getPatientById(patientId);
    if (!patient) {
      return NextResponse.json({ error: "Patient not found" }, { status: 404 });
    }

    // Safety net: Plain code red-flag analysis on every turn transcript
    const isHf = Boolean(patient.conditions?.some((c) => /heart failure|hf/i.test(c)));
    const redCheck = checkRedFlagText(transcript, isHf);

    if (redCheck.isRed) {
      // 1. Triage patient document to RED in Firestore
      await runTriageForPatient(patientId).catch((e) =>
        console.warn("[CareLoop Live Turn] Red flag auto-triage failed:", e)
      );

      // 2. Determine localized fixed emergency message
      const lk = langKey(patientLanguage || patient.language);
      const emergencyMessage = redCheck.isSelfHarm
        ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
        : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;

      // 3. Save emergency voice check-in record
      const sid = sessionId || `voice-${Date.now()}`;
      const emergencyRecord: VoiceCheckInSession = {
        id: sid,
        patientId,
        startedAt: new Date(Date.now() - 30000).toISOString(),
        endedAt: new Date().toISOString(),
        status: "emergency",
        language: patient.language || "Hindi",
        summaryEn: `EMERGENCY TRIGGERED: ${redCheck.matchedWord || "Red-flag detected in user voice utterance"}.`,
        transcript: [
          {
            speaker: "patient",
            text: transcript,
            timestamp: new Date().toISOString(),
          },
        ],
        readingsCaptured: [],
        dosesCaptured: [],
        symptomsReported: [redCheck.matchedWord || transcript],
        triageColor: "RED",
        triageReason: `Emergency red-flag symptom detected (${redCheck.matchedWord})`,
        ruleId: redCheck.ruleId,
      };

      await saveVoiceCheckInSession(patientId, emergencyRecord).catch((e) =>
        console.warn("[CareLoop Live Turn] Failed to save emergency session:", e)
      );

      return NextResponse.json({
        isEmergency: true,
        isSelfHarm: redCheck.isSelfHarm,
        ruleId: redCheck.ruleId,
        matchedWord: redCheck.matchedWord,
        emergencyMessage,
      });
    }

    return NextResponse.json({
      isEmergency: false,
    });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to analyze turn transcript");
  }
}
