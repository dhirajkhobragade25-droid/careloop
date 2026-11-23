/**
 * API route: POST /api/triage
 *
 * Runs the triage engine for a single patient or all patients.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runTriageForPatient, runTriageForAllPatients } from "@/lib/run-triage";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const TriageInputSchema = z.object({
  patientId: PatientIdSchema.optional(),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(TriageInputSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId } = validated.data;

    // Doctor or Patient for their own patientId (Doctor can run for any/all patients)
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    // Patient cannot run triage across all patients
    if (auth.user.role === "patient" && !patientId) {
      return NextResponse.json(
        { error: "Forbidden: patientId is required for patient role." },
        { status: 403 }
      );
    }

    const rateCheck = await checkRateLimitFirestore(`triage_${auth.user.uid}`, 60, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    if (patientId) {
      const result = await runTriageForPatient(patientId);
      if (!result) {
        return NextResponse.json({ error: "Patient not found" }, { status: 404 });
      }
      return NextResponse.json({ patientId, result });
    }

    // Run for all patients
    const results = await runTriageForAllPatients();
    return NextResponse.json({ results });
  } catch (err: unknown) {
    return safeServerError(err, "Triage failed");
  }
}
