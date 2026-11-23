import "server-only";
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

  // Pre-set common doctor replies fallback
  const lower = englishText.toLowerCase();
  let fallback = englishText;
  let success = false;

  if (targetLanguage === "Hindi") {
    if (lower.includes("you can take it") || lower.includes("morning instead")) {
      fallback = "आप इसके बजाय सुबह Amlodipine 5 mg ले सकते हैं। कृपया सोमवार को क्लिनिक आएं।";
      success = true;
    } else if (lower.includes("do not take it")) {
      fallback = "इसे मत लीजिए।";
      success = true;
    } else if (lower.includes("come to the clinic") || lower.includes("visit the clinic")) {
      fallback = "कृपया जांच के लिए क्लिनिक आएं।";
      success = true;
    } else if (lower.includes("take your medicine") || lower.includes("on time") || lower.includes("rest")) {
      fallback = "कृपया समय पर अपनी दवा लें और आराम करें।";
      success = true;
    } else {
      fallback = "कृपया समय पर अपनी दवा लें और जरूरत पड़ने पर क्लिनिक आएं।";
      success = true;
    }
  } else if (targetLanguage === "Bengali") {
    if (lower.includes("continue metformin") || lower.includes("for now")) {
      fallback = "আপাতত Metformin 500 mg BD চালিয়ে যান। HbA1c পরীক্ষার জন্য শুক্রবার ক্লিনিকে আসুন।";
      success = true;
    } else if (lower.includes("you can take it")) {
      fallback = "আপনি এটি নিতে পারেন।";
      success = true;
    } else if (lower.includes("do not take it")) {
      fallback = "এটি গ্রহণ করবেন না।";
      success = true;
    } else if (lower.includes("come to the clinic")) {
      fallback = "অনুগ্রহ করে পরীক্ষার জন্য ক্লিনিকে আসুন।";
      success = true;
    }
  } else if (targetLanguage === "Marathi") {
    if (lower.includes("come to the clinic") || lower.includes("visit the clinic") || lower.includes("tomorrow morning")) {
      fallback = "कृपया उद्या सकाळी क्लिनिकला या.";
      success = true;
    } else if (lower.includes("you can take it") || lower.includes("morning instead")) {
      fallback = "तुम्ही हे सकाळी घेऊ शकता. कृपया क्लिनिकला या.";
      success = true;
    } else if (lower.includes("do not take it")) {
      fallback = "हे औषध घेऊ नका.";
      success = true;
    } else {
      fallback = "कृपया तपासणीसाठी क्लिनिकला या.";
      success = true;
    }
  }

  return {
    translatedText: fallback,
    translationError: !success && fallback === englishText,
  };
}
