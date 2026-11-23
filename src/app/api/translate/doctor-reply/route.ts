import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { translateDoctorToPatient } from "@/lib/translation";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  SafeTextSchema,
  AllowedLanguageSchema,
} from "@/lib/api-security";

const DoctorReplySchema = z.object({
  text: SafeTextSchema(4000),
  targetLanguage: AllowedLanguageSchema.optional(),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(DoctorReplySchema, rawBody);
    if (!validated.success) return validated.response;

    const { text, targetLanguage = "Hindi" } = validated.data;

    // Doctor only
    const auth = await verifyApiAuth(req, { allowedRoles: ["doctor"] });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`translate_reply_${auth.user.uid}`, 60, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse(targetLanguage, rateCheck.retryAfter);
    }

    const res = await translateDoctorToPatient(text, targetLanguage);
    return NextResponse.json(res);
  } catch (err: unknown) {
    console.error("[Doctor Translation Error]", err instanceof Error ? err.name : "TranslationException");
    return NextResponse.json({
      translatedText: "",
      translationError: true,
    });
  }
}
