import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";
import {
  getPatientConsent,
  saveConsentRecord,
  withdrawConsent,
} from "@/lib/data-store";

const ConsentPostSchema = z.object({
  patientId: PatientIdSchema,
  action: z.enum(["grant", "withdraw"]),
  version: z.string().max(20).default("1.0"),
  language: z.enum(["Hindi", "Bengali", "Marathi", "English"]).default("English"),
  choices: z
    .object({
      careProcessing: z.boolean(),
      researchUse: z.boolean().default(false),
      familyContact: z.boolean().default(false),
      isAdultOrGuardian: z.boolean(),
      guardianName: z.string().max(200).optional(),
    })
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const patientId = url.searchParams.get("patientId");
    if (!patientId) {
      return NextResponse.json({ error: "patientId required" }, { status: 400 });
    }

    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    const consent = await getPatientConsent(patientId);
    return NextResponse.json({ consent });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to fetch consent record");
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(ConsentPostSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId, action, version, language, choices } = validated.data;

    // Patient for own patientId OR Doctor
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`consent_${patientId}`, 20, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse(language, rateCheck.retryAfter);
    }

    if (action === "withdraw") {
      const record = await withdrawConsent(patientId);
      return NextResponse.json({ success: true, record });
    }

    // Grant consent
    if (!choices || !choices.careProcessing || !choices.isAdultOrGuardian) {
      return NextResponse.json(
        { error: "Care processing consent and adult/guardian verification are required." },
        { status: 400 }
      );
    }

    const record = await saveConsentRecord(patientId, {
      patientId,
      version: version || "1.0",
      timestamp: new Date().toISOString(),
      language,
      status: "active",
      choices: {
        careProcessing: Boolean(choices.careProcessing),
        researchUse: Boolean(choices.researchUse),
        familyContact: Boolean(choices.familyContact),
        isAdultOrGuardian: Boolean(choices.isAdultOrGuardian),
        guardianName: choices.guardianName || undefined,
      },
      noticeSummary: {
        whatData: [
          "daily readings (BP, sugar, weight, pulse)",
          "medicine adherence ticks",
          "messages and check-in notes",
          "voice check-in transcripts",
          "medical reports uploaded by you",
        ],
        purpose: "Continuous chronic care follow-up by treating doctor between visits",
        recipients: [
          "Your treating doctor",
          "Google Gemini AI processing (server-side only, under doctor oversight)",
        ],
        retention: "Duration of care + statutory medical record retention (typically 3 years)",
        grievanceContact: "grievance@careloop.in",
      },
    });

    return NextResponse.json({ success: true, record });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to update consent record");
  }
}
