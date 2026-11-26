import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateWithFallback, stripJsonFences } from "@/lib/gemini-call";
import { getGeminiClient } from "@/lib/gemini";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  AllowedLanguageSchema,
} from "@/lib/api-security";

/**
 * Voice typing: a short WAV recording (at most about 30 seconds) in, the
 * spoken words out, written in the speaker's own script. The text goes into
 * the text box for the person to check and send; nothing is sent from here.
 */

// About 1.4 MB of base64 = roughly 40 s of 16 kHz mono WAV
const TranscribeSchema = z.object({
  audio: z
    .string()
    .min(100)
    .max(1_400_000)
    .regex(/^[A-Za-z0-9+/=]+$/),
  language: AllowedLanguageSchema.optional(),
});

const SCRIPT_HINT: Record<string, string> = {
  English: "English, in the Latin alphabet",
  Hindi: "Hindi, in Devanagari script",
  Bengali: "Bengali, in Bengali script",
  Marathi: "Marathi, in Devanagari script",
};

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(TranscribeSchema, rawBody);
    if (!validated.success) return validated.response;
    const { audio, language = "English" } = validated.data;

    const auth = await verifyApiAuth(req, { allowedRoles: ["patient", "doctor"] });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`transcribe_${auth.user.uid}`, 60, 3600);
    if (!rateCheck.allowed) return rateLimitResponse(language, rateCheck.retryAfter);

    const prompt = `Transcribe this short voice message from a patient or doctor in India.
The speaker most likely speaks ${SCRIPT_HINT[language] || SCRIPT_HINT.English}, and may mix in English words.
Write exactly what is said, in the script of the language spoken. Keep medicine names, numbers and units as spoken (for example "BP 140/90", "sugar 160").
Do not translate, summarise, answer or add anything. If there is no clear speech, return an empty transcript.
Answer only with JSON: {"transcript": "..."}`;

    const ai = getGeminiClient();
    try {
      // Shared model order: Flash-Lite first (answers in about a second), 3.8 Flash as backup
      const { text } = await generateWithFallback(
        ai,
        {
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }, { inlineData: { mimeType: "audio/wav", data: audio } }],
            },
          ],
          config: { responseMimeType: "application/json" },
        },
        {
          label: "Transcribe",
          attempts: [
            { model: "gemini-3.1-flash-lite", ms: 15000 },
            { model: "gemini-3.8-flash", ms: 15000, thinkingLow: true },
          ],
          accept: (t) => {
            try {
              return typeof JSON.parse(stripJsonFences(t))?.transcript === "string";
            } catch {
              return false;
            }
          },
        }
      );
      const parsed = JSON.parse(stripJsonFences(text));
      const transcript = String(parsed.transcript).trim().slice(0, 2000);
      return NextResponse.json({ transcript });
    } catch (err) {
      console.warn("[Transcribe] all models failed:", err instanceof Error ? err.message.slice(0, 200) : err);
    }
    return NextResponse.json({ transcript: "", error: "unavailable" }, { status: 503 });
  } catch (err) {
    console.error("[Transcribe Error]", err instanceof Error ? err.name : "TranscribeException");
    return NextResponse.json({ transcript: "", error: "failed" }, { status: 500 });
  }
}
