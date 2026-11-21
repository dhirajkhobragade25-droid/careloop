import { NextRequest, NextResponse } from "next/server";
import { getGeminiClient } from "@/lib/gemini";
import { CARELOOP_SYSTEM_INSTRUCTION } from "@/lib/careloop-rules";
import { translatePatientToEnglish } from "@/lib/translation";
import {
  checkRedFlagText,
  FIXED_EMERGENCY_MESSAGES,
  FIXED_SELF_HARM_MESSAGES,
  FIXED_AMBER_MESSAGES,
  langKey,
} from "@/lib/triage-rules";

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
    const { message, patientId, isHeartFailure, patientLanguage = "English" } = await req.json();

    if (!message || typeof message !== "string") {
      return NextResponse.json({ error: "Message is required." }, { status: 400 });
    }

    const lk = langKey(patientLanguage);

    // 1. LAYER 1: RED-FLAG CHECK ON ORIGINAL TEXT FIRST (Plain code, immediate, zero AI)
    const origCheck = checkRedFlagText(message, Boolean(isHeartFailure));
    if (origCheck.isRed) {
      const emergencyReply = origCheck.isSelfHarm
        ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
        : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;

      return NextResponse.json({
        originalText: message,
        patientText: message,
        originalLanguage: patientLanguage,
        detectedLanguage: patientLanguage,
        script: /[\u0900-\u09FF]/.test(message) ? "native" : "romanized",
        englishText: message,
        extracted: {
          bp_systolic: null,
          bp_diastolic: null,
          sugar_fasting: null,
          sugar_after_meal: null,
          weight_kg: null,
          doses_missed: [],
          symptoms: [origCheck.matchedWord || "RED-FLAG EMERGENCY"],
          language: patientLanguage,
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
    extracted.language = translation.detectedLanguage || patientLanguage;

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
    console.error("Chat API error:", error);
    return NextResponse.json(
      {
        originalText: "",
        originalLanguage: "English",
        englishText: "Message received.",
        reply: "Thank you. Your message has been safely recorded for your doctor.",
        isEmergency: false,
      },
      { status: 200 }
    );
  }
}
