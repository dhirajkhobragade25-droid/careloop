import { NextRequest, NextResponse } from "next/server";
import { doc, getDoc } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import { safeUpdateDoc } from "@/lib/data-store";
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
  safeServerError,
  PatientIdSchema,
  SafeTextSchema,
  AllowedLanguageSchema,
} from "@/lib/api-security";

const ChatSchema = z.object({
  message: SafeTextSchema(4000),
  patientId: PatientIdSchema,
  isHeartFailure: z.boolean().optional(),
  patientLanguage: AllowedLanguageSchema.optional(),
  /** The saved message to receive the English translation (server-side, so it completes even if the app closes). */
  messageId: z.string().max(120).regex(/^[A-Za-z0-9_-]+$/).optional(),
});

/** A translation the doctor can read: never the "Translating…" placeholder, never empty. */
function finalEnglish(message: string, englishText?: string, translationError?: boolean) {
  const english = (englishText || "").trim();
  const usable = Boolean(english) && english !== "Translating…";
  return {
    englishText: usable ? english : message,
    translationError: !usable || Boolean(translationError),
    translationPending: false,
  };
}

/** Saves the translation on the patient's message. Only touches a message that belongs to this patient. */
async function saveTranslationOnServer(
  patientId: string,
  messageId: string | undefined,
  data: Record<string, unknown>
): Promise<void> {
  if (!messageId) return;
  try {
    const db = getFirebaseDb();
    if (!db) return;
    const own = await getDoc(doc(db, "patients", patientId, "messages", messageId));
    if (!own.exists()) return;
    await safeUpdateDoc(doc(db, "patients", patientId, "messages", messageId), data).catch(() => {});
    const shared = await getDoc(doc(db, "messages", messageId));
    if (shared.exists() && shared.data()?.patientId === patientId) {
      await safeUpdateDoc(doc(db, "messages", messageId), data).catch(() => {});
    }
  } catch (err) {
    console.warn("[Chat API] Could not save translation:", err instanceof Error ? err.message : err);
  }
}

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
    const validated = validateInput(ChatSchema, rawBody);
    if (!validated.success) return validated.response;

    const { message, patientId, messageId, isHeartFailure, patientLanguage = "English" } = validated.data;

    // Verify Auth: patient only for their own patientId
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    // Per-user rate limit: 30 / hour stored in Firestore
    const rateCheck = await checkRateLimitFirestore(`chat_${auth.user.uid || patientId}`, 30, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse(patientLanguage, rateCheck.retryAfter);
    }

    const lk = langKey(patientLanguage);

    // 1. LAYER 1: RED-FLAG CHECK ON ORIGINAL TEXT FIRST (Plain code, immediate, zero AI)
    const origCheck = checkRedFlagText(message, Boolean(isHeartFailure));
    if (origCheck.isRed) {
      const emergencyReply = origCheck.isSelfHarm
        ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
        : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;

      // The doctor must be able to read an emergency: translate it properly, too.
      const offlineTrans = translateOfflineFallback(message, patientLanguage);
      const redTranslation = await translatePatientToEnglish(message, patientLanguage).catch(() => offlineTrans);
      const redFinal = finalEnglish(message, redTranslation.englishText, redTranslation.translationError);
      const englishText = redFinal.englishText;
      await saveTranslationOnServer(patientId, messageId, {
        ...redFinal,
        detectedLanguage: redTranslation.detectedLanguage || patientLanguage,
        originalLanguage: redTranslation.detectedLanguage || patientLanguage,
      });

      return NextResponse.json({
        originalText: message,
        patientText: message,
        originalLanguage: offlineTrans.detectedLanguage || patientLanguage,
        detectedLanguage: offlineTrans.detectedLanguage || patientLanguage,
        script: /[\u0900-\u09FF]/.test(message) ? "native" : "romanized",
        englishText,
        extracted: {
          bp_systolic: null,
          bp_diastolic: null,
          sugar_fasting: null,
          sugar_after_meal: null,
          weight_kg: null,
          doses_missed: [],
          symptoms: [origCheck.matchedWord || "RED-FLAG EMERGENCY"],
          language: offlineTrans.detectedLanguage || patientLanguage,
        },
        reply: emergencyReply,
        isEmergency: true,
        isSelfHarm: origCheck.isSelfHarm,
        ruleId: origCheck.ruleId,
        matchedWord: origCheck.matchedWord,
      });
    }

    // 2. Parallel background-friendly processing: Translate to English + Data extraction
    const translationPromise = translatePatientToEnglish(message, patientLanguage);

    // 2. Process clinical data extraction / follow-up with Gemini
    let agentReply = "";
    let extracted = {
      bp_systolic: null as number | null,
      bp_diastolic: null as number | null,
      sugar_fasting: null as number | null,
      sugar_after_meal: null as number | null,
      weight_kg: null as number | null,
      doses_missed: [] as Array<{ medicine: string; time: string }>,
      symptoms: [] as string[],
      language: patientLanguage,
    };

    try {
      const ai = getGeminiClient();
      const prompt = `A patient with a chronic disease sent this follow-up message:
"${message}"

Extract any numerical health measurements and formulate a 1-2 sentence kind reply in ${patientLanguage}.
Output strictly in this JSON format:
{
  "bp_systolic": number or null,
  "bp_diastolic": number or null,
  "sugar_fasting": number or null,
  "sugar_after_meal": number or null,
  "weight_kg": number or null,
  "doses_missed": [{"medicine": string, "time": string}],
  "symptoms": string[],
  "reply": string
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
        agentReply = parsed.reply || "";
        extracted = {
          bp_systolic: parsed.bp_systolic ?? null,
          bp_diastolic: parsed.bp_diastolic ?? null,
          sugar_fasting: parsed.sugar_fasting ?? null,
          sugar_after_meal: parsed.sugar_after_meal ?? null,
          weight_kg: parsed.weight_kg ?? null,
          doses_missed: parsed.doses_missed || [],
          symptoms: parsed.symptoms || [],
          language: patientLanguage,
        };
      }
    } catch (aiErr) {
      console.warn("[CareLoop API Chat] AI call timed out or failed, using rule-based fallback:", aiErr);
    }

    const translation = await translationPromise;
    const final = finalEnglish(message, translation.englishText, translation.translationError);
    translation.englishText = final.englishText;
    translation.translationError = final.translationError;
    await saveTranslationOnServer(patientId, messageId, {
      ...final,
      detectedLanguage: translation.detectedLanguage || patientLanguage,
      originalLanguage: translation.detectedLanguage || patientLanguage,
      script: translation.script,
    });
    const detLang = translation.detectedLanguage;
    if (detLang && ["Hindi", "Bengali", "Marathi", "English", "en", "hi", "bn", "mr"].includes(detLang)) {
      extracted.language = detLang as any;
    } else {
      extracted.language = patientLanguage;
    }

    // Deterministic code fallback for measurement extraction (resilient if AI times out or omits field)
    const combinedText = `${message} ${translation.englishText || ""}`;

    if (extracted.sugar_fasting == null && extracted.sugar_after_meal == null) {
      const postMealMatch = combinedText.match(
        /\b(?:post[\s-]*meal|after[\s-]*meal|pp|khana\s*khane\s*ke\s*baad)\s*(?:sugar|glucose)?\s*[:=]?\s*(\d{2,3})\b/i
      ) || combinedText.match(/\b(?:sugar|glucose)\s*(\d{2,3})\s*(?:post[\s-]*meal|after[\s-]*meal|pp)\b/i);

      if (postMealMatch) {
        const val = parseInt(postMealMatch[1], 10);
        if (val >= 40 && val <= 600) extracted.sugar_after_meal = val;
      } else {
        const fastingMatch = combinedText.match(
          /\b(?:sugar|glucose)\s*(\d{2,3})\s*(?:fasting|bhookhe\s*pet)?\b/i
        ) || combinedText.match(/\b(?:fasting|bhookhe\s*pet)\s*(?:sugar|glucose)?\s*[:=]?\s*(\d{2,3})\b/i);
        if (fastingMatch) {
          const val = parseInt(fastingMatch[1], 10);
          if (val >= 40 && val <= 600) extracted.sugar_fasting = val;
        }
      }
    }

    if (extracted.bp_systolic == null || extracted.bp_diastolic == null) {
      const bpMatch = combinedText.match(/\b(\d{2,3})\s*[\/|\\]\s*(\d{2,3})\b/);
      if (bpMatch) {
        const sys = parseInt(bpMatch[1], 10);
        const dia = parseInt(bpMatch[2], 10);
        if (sys >= 60 && sys <= 260 && dia >= 30 && dia <= 160) {
          extracted.bp_systolic = sys;
          extracted.bp_diastolic = dia;
        }
      }
    }

    if (extracted.weight_kg == null) {
      const wMatch = combinedText.match(/\b(?:weight|wt|vajan)\s*[:=]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kilos?)?\b/i);
      if (wMatch) {
        const w = parseFloat(wMatch[1]);
        if (w >= 30 && w <= 250) extracted.weight_kg = w;
      }
    }

    // Check if English translation reveals any red flag (escalate, never lower)
    const engCheck = checkRedFlagText(translation.englishText, Boolean(isHeartFailure));
    if (engCheck.isRed) {
      const emergencyReply = engCheck.isSelfHarm
        ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
        : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;

      return NextResponse.json({
        originalText: message,
        patientText: message,
        originalLanguage: translation.detectedLanguage,
        detectedLanguage: translation.detectedLanguage,
        script: translation.script,
        englishText: translation.englishText,
        extracted: {
          ...extracted,
          symptoms: [engCheck.matchedWord || "RED-FLAG EMERGENCY"],
        },
        reply: emergencyReply,
        isEmergency: true,
        isSelfHarm: engCheck.isSelfHarm,
        ruleId: engCheck.ruleId,
        matchedWord: engCheck.matchedWord,
      });
    }

    // Default kind fallback
    if (!agentReply) {
      if (origCheck.isAmberNegation || engCheck.isAmberNegation) {
        agentReply = FIXED_AMBER_MESSAGES[lk] || FIXED_AMBER_MESSAGES.en;
      } else if (patientLanguage === "Hindi") {
        agentReply = "धन्यवाद, आपकी जानकारी सुरक्षित रूप से दर्ज कर ली गई है।";
      } else if (patientLanguage === "Bengali") {
        agentReply = "ধন্যবাদ, আপনার তথ্যটি নিরাপদে রেকর্ড করা হয়েছে।";
      } else {
        agentReply = "Thank you. Your message has been safely recorded for your doctor.";
      }
    }

    return NextResponse.json({
      originalText: message,
      patientText: message,
      originalLanguage: translation.detectedLanguage,
      detectedLanguage: translation.detectedLanguage,
      script: translation.script,
      englishText: translation.englishText,
      translationError: translation.translationError,
      extracted,
      reply: agentReply,
      isEmergency: false,
    });
  } catch (error: unknown) {
    console.error("[Chat API Error]", error instanceof Error ? error.name : "ChatException");
    return NextResponse.json(
      {
        originalText: "",
        originalLanguage: "English",
        englishText: "",
        translationError: true,
        reply: "Thank you. Your message has been safely recorded for your doctor.",
        isEmergency: false,
      },
      { status: 200 }
    );
  }
}
