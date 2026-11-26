import "server-only";
import { ThinkingLevel } from "@google/genai";
import { getGeminiClient } from "./gemini";
import { CARELOOP_SYSTEM_INSTRUCTION } from "./careloop-rules";
import { translateOfflineFallback, type OfflineTranslationResult } from "./translation-offline";

export { translateOfflineFallback, type OfflineTranslationResult };

function withTimeout<T>(promise: Promise<T>, ms = 4000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Gemini call timed out")), ms)
    ),
  ]);
}

/**
 * Translation needs speed more than deep reasoning, so thinking is set low.
 * Gemini 3.8 Flash thinks at "medium" by default, which often ran past the old
 * 4-second limit, and the message then went out untranslated. Tries the main
 * model, then a lighter one, each with a 9-second limit.
 */
async function generateTranslationJson(
  ai: ReturnType<typeof getGeminiClient>,
  prompt: string
): Promise<{ text?: string }> {
  let lastErr: unknown = null;
  // Two different paths, so one bad setting or busy model can't stop translation
  const attempts = [
    { model: "gemini-3.8-flash", thinking: true, ms: 8000 },
    { model: "gemini-3.1-flash-lite", thinking: false, ms: 6000 },
  ];
  for (const { model, thinking, ms } of attempts) {
    try {
      const result = await withTimeout(
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction: CARELOOP_SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
            ...(thinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          },
        }),
        ms
      );
      if (result?.text) return result;
    } catch (err) {
      lastErr = err;
      console.warn(`[CareLoop Translation] ${model} failed:`, err instanceof Error ? err.message : err);
    }
  }
  throw lastErr || new Error("Translation returned no text");
}

/**
 * Translates patient message/note into English for the doctor.
 * Strict clinical rule: keeps all medicine names, doses, numbers, and units exact.
 * If unclear, writes "[unclear]" instead of guessing.
 * If translation fails, falls back gracefully with translationError: true without blocking the message.
 */
export interface PatientTranslationResult {
  englishText: string;
  detectedLanguage: string;
  script?: "native" | "romanized";
  translationError?: boolean;
  translationPending?: boolean;
}

/**
 * Translates patient message/note into English for the doctor using Gemini.
 * Detects language ("Hindi", "Marathi", "Bengali", "English") and script ("native" or "romanized").
 * Strict clinical rule: keeps all medicine names, doses, numbers, and units exact.
 * If Gemini fails, falls back gracefully without blocking saving.
 */
export async function translatePatientToEnglish(
  text: string,
  hintLanguage = "Hindi"
): Promise<PatientTranslationResult> {
  // If empty
  if (!text || text.trim().length === 0) {
    return { englishText: text, detectedLanguage: "English", script: "native", translationError: false };
  }

  const prompt = `You are an expert medical translator and clinical language analyst for a chronic disease clinic.
A patient sent this communication:
"${text}"

Your task:
1. Detect language: "Hindi", "Marathi", "Bengali", "English", or other Indian language.
2. Detect script: "native" (if written in Devanagari or Bengali script) or "romanized" (if written in Latin / English alphabet, e.g. Hinglish or romanized Marathi).
3. If the input is already in standard English, englishText must match original text.
4. Translate into clear, fluent English for their treating doctor:
   - Accurately translate Marathi, Hindi, Bengali, romanized Indian phrases (e.g., "mla khup severe pedal edema jhala ahe" -> "I have developed very severe pedal edema", "ye dawai se anaphylaxis jaisa lag raha" -> "It feels like anaphylaxis from this medicine"), and mixed English.
   - Keep ALL medicine names (e.g. Amlodipine, Telmisartan, Metformin, Torsemide, Glimepiride, Losartan), dosages (e.g. 5 mg, 40 mg, 500 mg), numbers, and clinical units strictly unchanged.
   - If unclear, write "[unclear]" instead of guessing.
   - Never diagnose, never suggest medications, and never add medical advice.

Respond strictly in this JSON format:
{
  "detectedLanguage": "Marathi" | "Hindi" | "Bengali" | "English" | string,
  "script": "native" | "romanized",
  "englishText": string
}`;

  try {
    const ai = getGeminiClient();
    const result = await generateTranslationJson(ai, prompt);

    if (result.text) {
      let cleanJson = result.text.trim();
      if (cleanJson.startsWith("```json")) {
        cleanJson = cleanJson.slice(7);
      }
      if (cleanJson.startsWith("```")) {
        cleanJson = cleanJson.slice(3);
      }
      if (cleanJson.endsWith("```")) {
        cleanJson = cleanJson.slice(0, -3);
      }
      const parsed = JSON.parse(cleanJson.trim());
      if (parsed.englishText) {
        return {
          englishText: parsed.englishText,
          detectedLanguage: parsed.detectedLanguage || hintLanguage,
          script: parsed.script || (/[\u0900-\u09FF]/.test(text) ? "native" : "romanized"),
          translationError: false,
          translationPending: false,
        };
      }
    }
  } catch (modelErr) {
    console.warn(`[CareLoop Translation] Gemini call failed or timed out:`, modelErr);
  }

  // Offline / deterministic fallback for known demo & clinical phrases
  return translateOfflineFallback(text, hintLanguage);
}

/**
 * Translates doctor's reply into patient's native language (Hindi, Bengali).
 * If target is English or translation fails, returns original text gracefully with translationError: true.
 */
export async function translateDoctorToPatient(
  englishText: string,
  targetLanguage: string
): Promise<{ translatedText: string; translationError?: boolean }> {
  if (!englishText || targetLanguage === "English") {
    return { translatedText: englishText, translationError: false };
  }

  const prompt = `Translate this treating doctor's message into simple, respectful, and kind ${targetLanguage} for the patient:
"${englishText}"

Strict Rules:
1. Keep all medicine names (e.g. Amlodipine, Telmisartan, Metformin), doses (e.g. 5 mg, 40 mg, 500 mg), numbers, and clinic dates strictly unchanged.
2. Use respectful, warm phrasing suitable for a doctor communicating to a patient ("From your doctor").
3. Do not add any new medical advice or change meaning.

Respond strictly in this JSON format:
{
  "translatedText": string
}`;

  try {
    const ai = getGeminiClient();
    const result = await generateTranslationJson(ai, prompt);

    if (result.text) {
      let cleanJson = result.text.trim();
      if (cleanJson.startsWith("```json")) {
        cleanJson = cleanJson.slice(7);
      }
      if (cleanJson.startsWith("```")) {
        cleanJson = cleanJson.slice(3);
      }
      if (cleanJson.endsWith("```")) {
        cleanJson = cleanJson.slice(0, -3);
      }
      const parsed = JSON.parse(cleanJson.trim());
      if (parsed.translatedText) {
        return {
          translatedText: parsed.translatedText,
          translationError: false,
        };
      }
    }
  } catch (modelErr) {
    console.warn(`[CareLoop Translation] Doctor translation failed or timed out:`, modelErr);
  }

  // Gemini could not translate. Only the fixed reply buttons have exact,
  // pre-written translations. Anything else is NOT guessed: a guessed phrase can
  // change the doctor's meaning. It goes out in English and the doctor is told.
  const exact = exactDoctorReplyTranslation(englishText, targetLanguage);
  if (exact) return { translatedText: exact, translationError: false };
  return { translatedText: englishText, translationError: true };
}

const FIXED_DOCTOR_REPLIES: Record<string, Record<string, string>> = {
  "you can take it.": {
    Hindi: "आप इसे ले सकते हैं।",
    Bengali: "আপনি এটি নিতে পারেন।",
    Marathi: "तुम्ही हे घेऊ शकता.",
  },
  "do not take it.": {
    Hindi: "इसे न लें।",
    Bengali: "এটি নেবেন না।",
    Marathi: "हे घेऊ नका.",
  },
  "go to hospital now / call 108": {
    Hindi: "अभी अस्पताल जाएँ / 108 पर कॉल करें",
    Bengali: "এখনই হাসপাতালে যান / 108-এ ফোন করুন",
    Marathi: "आत्ताच रुग्णालयात जा / 108 वर कॉल करा",
  },
  "please go to the nearest emergency department immediately or call 108 / 112.": {
    Hindi: "कृपया तुरंत नज़दीकी अस्पताल के आपातकालीन विभाग में जाएँ या 108 / 112 पर कॉल करें।",
    Bengali: "অনুগ্রহ করে এখনই নিকটতম হাসপাতালের জরুরি বিভাগে যান অথবা 108 / 112-এ ফোন করুন।",
    Marathi: "कृपया लगेच जवळच्या रुग्णालयाच्या आपत्कालीन विभागात जा किंवा 108 / 112 वर कॉल करा.",
  },
  "please come to the clinic tomorrow.": {
    Hindi: "कृपया कल क्लिनिक आएँ।",
    Bengali: "অনুগ্রহ করে আগামীকাল ক্লিনিকে আসুন।",
    Marathi: "कृपया उद्या क्लिनिकला या.",
  },
  "please come to the clinic on tomorrow for a check-up.": {
    Hindi: "कृपया कल जाँच के लिए क्लिनिक आएँ।",
    Bengali: "অনুগ্রহ করে আগামীকাল চেক-আপের জন্য ক্লিনিকে আসুন।",
    Marathi: "कृपया उद्या तपासणीसाठी क्लिनिकला या.",
  },
};

/** Exact translation for the fixed reply buttons only; null for any other text. */
export function exactDoctorReplyTranslation(englishText: string, targetLanguage: string): string | null {
  const key = englishText.trim().toLowerCase().replace(/\s+/g, " ");
  const fixed = FIXED_DOCTOR_REPLIES[key]?.[targetLanguage];
  if (fixed) return fixed;

  // "Please come to the clinic on 2026-12-01 for a check-up." (Come to clinic button)
  const dated = key.match(/^please come to the clinic on (\d{4}-\d{2}-\d{2}) for a check-up\.$/);
  if (dated) {
    const d = dated[1];
    if (targetLanguage === "Hindi") return `कृपया ${d} को जाँच के लिए क्लिनिक आएँ।`;
    if (targetLanguage === "Bengali") return `অনুগ্রহ করে ${d} তারিখে চেক-আপের জন্য ক্লিনিকে আসুন।`;
    if (targetLanguage === "Marathi") return `कृपया ${d} रोजी तपासणीसाठी क्लिनिकला या.`;
  }
  return null;
}
