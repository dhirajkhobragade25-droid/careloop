import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGeminiClient } from "@/lib/gemini";
import { CARELOOP_SYSTEM_INSTRUCTION } from "@/lib/careloop-rules";
import { translatePatientToEnglish } from "@/lib/translation";
import { translateOfflineFallback } from "@/lib/translation-offline";
import {
  checkRedFlagText,
  FIXED_EMERGENCY_MESSAGES,
  FIXED_SELF_HARM_MESSAGES,
  FIXED_AMBER_MESSAGES,
  langKey,
} from "@/lib/triage-rules";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  PatientIdSchema,
  SafeTextSchema,
  AllowedLanguageSchema,
} from "@/lib/api-security";

const NoteSchema = z.object({
  note: SafeTextSchema(4000),
  patientId: PatientIdSchema,
  isHeartFailure: z.boolean().optional(),
  patientLanguage: AllowedLanguageSchema.optional(),
});

function withTimeout<T>(promise: Promise<T>, ms = 4000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Gemini call timed out")), ms)
    ),
  ]);
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(NoteSchema, rawBody);
    if (!validated.success) return validated.response;

    const { note, patientId, isHeartFailure, patientLanguage = "English" } = validated.data;

    // Verify Auth: patient for own patientId OR Doctor
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    // Per-user rate limit: 30 per hour
    const rateCheck = await checkRateLimitFirestore(`note_${auth.user.uid || patientId}`, 30, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse(patientLanguage, rateCheck.retryAfter);
    }

    const lk = langKey(patientLanguage);

    // 1. LAYER 1: RED-FLAG CHECK ON ORIGINAL TEXT FIRST (Plain code, immediate, zero AI)
    const origCheck = checkRedFlagText(note, Boolean(isHeartFailure));
    if (origCheck.isRed) {
      const emergencyReply = origCheck.isSelfHarm
        ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
        : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;

      const offlineTrans = translateOfflineFallback(note, patientLanguage);
      const englishText = offlineTrans.englishText || note;

      return NextResponse.json({
        originalText: note,
        patientText: note,
        originalLanguage: offlineTrans.detectedLanguage || patientLanguage,
        detectedLanguage: offlineTrans.detectedLanguage || patientLanguage,
        script: /[\u0900-\u09FF]/.test(note) ? "native" : "romanized",
        englishText,
        extracted: {
          missed_doses: [],
          medicine_not_working: false,
          symptoms: [origCheck.matchedWord || "Red flag"],
          side_effects: [],
          question_about_medicine: false,
          language: offlineTrans.detectedLanguage || patientLanguage,
        },
        reply: emergencyReply,
        isEmergency: true,
        isSelfHarm: origCheck.isSelfHarm,
        triageSuggestion: "red",
        requiresDoctorAttention: true,
        ruleId: origCheck.ruleId,
        matchedWord: origCheck.matchedWord,
      });
    }

    // 2. Parallel processing: Translate patient note + extract data
    const translationPromise = translatePatientToEnglish(note, patientLanguage);

    const noteLower = note.toLowerCase();
    const isMedProblemText =
      noteLower.includes("kaam nahi kar rah") ||
      noteLower.includes("kam nahi kar rah") ||
      noteLower.includes("not working") ||
      noteLower.includes("kaaj korchhe na") ||
      noteLower.includes("chhakkar") ||
      noteLower.includes("side effect") ||
      noteLower.includes("dawai") ||
      noteLower.includes("dawa") ||
      noteLower.includes("medicine") ||
      noteLower.includes("tablet") ||
      noteLower.includes("pill");

    let extracted: any = {
      missed_doses: [],
      medicine_not_working: isMedProblemText,
      medicine_not_working_details: isMedProblemText ? note : null,
      side_effects: [],
      symptoms: [],
      question_about_medicine: isMedProblemText,
      language: patientLanguage,
    };

    try {
      const ai = getGeminiClient();
      const prompt = `Analyze this patient note addressed to their doctor:
"${note}"

Extract strictly in this JSON format:
{
  "missed_doses": [{"medicine": string, "time": string}],
  "medicine_not_working": boolean,
  "medicine_not_working_details": string | null,
  "side_effects": string[],
  "symptoms": string[],
  "question_about_medicine": boolean,
  "language": "Hindi" | "Bengali" | "English"
}`;

      const result = await withTimeout(
        ai.models.generateContent({
          model: "gemini-3.8-flash",
          contents: prompt,
          config: {
            systemInstruction: CARELOOP_SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
          },
        }),
        4000
      );

      if (result.text) {
        const parsed = JSON.parse(result.text);
        extracted = {
          missed_doses: parsed.missed_doses || [],
          medicine_not_working: Boolean(parsed.medicine_not_working) || isMedProblemText,
          medicine_not_working_details: parsed.medicine_not_working_details || (isMedProblemText ? note : null),
          side_effects: parsed.side_effects || [],
          symptoms: parsed.symptoms || [],
          question_about_medicine: Boolean(parsed.question_about_medicine) || isMedProblemText,
          language: parsed.language || patientLanguage,
        };
      }
    } catch (aiErr) {
      console.warn("[CareLoop API Note] AI call bypassed, using rule-based fallback:", aiErr);
    }

    const translation = await translationPromise;
    extracted.language = translation.detectedLanguage || patientLanguage;

    // Check if English translation reveals any red flag (escalate, never lower)
    const engCheck = checkRedFlagText(translation.englishText, Boolean(isHeartFailure));
    if (engCheck.isRed) {
      const emergencyReply = engCheck.isSelfHarm
        ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
        : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;

      return NextResponse.json({
        originalText: note,
        patientText: note,
        originalLanguage: translation.detectedLanguage,
        detectedLanguage: translation.detectedLanguage,
        script: translation.script,
        englishText: translation.englishText,
        extracted: {
          ...extracted,
          symptoms: [engCheck.matchedWord || "Red flag"],
        },
        reply: emergencyReply,
        isEmergency: true,
        isSelfHarm: engCheck.isSelfHarm,
        triageSuggestion: "red",
        requiresDoctorAttention: true,
        ruleId: engCheck.ruleId,
        matchedWord: engCheck.matchedWord,
      });
    }

    // Fixed reply: AMBER with safety line
    const fixedAmberReply = FIXED_AMBER_MESSAGES[lk] || FIXED_AMBER_MESSAGES.en;

    const hasSideEffects = Array.isArray(extracted.side_effects) && extracted.side_effects.length > 0;
    const requiresDoctorAttention =
      Boolean(extracted.medicine_not_working) ||
      hasSideEffects ||
      Boolean(extracted.question_about_medicine) ||
      (Array.isArray(extracted.missed_doses) && extracted.missed_doses.length > 0) ||
      isMedProblemText ||
      origCheck.isAmberNegation ||
      engCheck.isAmberNegation;

    return NextResponse.json({
      originalText: note,
      patientText: note,
      originalLanguage: translation.detectedLanguage,
      detectedLanguage: translation.detectedLanguage,
      script: translation.script,
      englishText: translation.englishText,
      translationError: translation.translationError,
      extracted,
      reply: fixedAmberReply,
      requiresDoctorAttention,
      triageSuggestion: requiresDoctorAttention ? "amber" : null,
    });
  } catch (error: unknown) {
    console.error("[Note API Error]", error instanceof Error ? error.name : "NoteException");
    const lk = "en";
    return NextResponse.json({
      originalText: "",
      originalLanguage: "English",
      englishText: "Patient note received.",
      translationError: true,
      extracted: {
        missed_doses: [],
        medicine_not_working: true,
        medicine_not_working_details: "Patient note received",
        side_effects: [],
        symptoms: [],
        question_about_medicine: true,
        language: "English",
      },
      reply: FIXED_AMBER_MESSAGES[lk],
      requiresDoctorAttention: true,
      triageSuggestion: "amber",
    });
  }
}
