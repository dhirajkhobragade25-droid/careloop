/**
 * API route: POST /api/patient/update-targets
 *
 * Doctor updates a patient's targets (BP, sugar, weight).
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { doc, updateDoc } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import { runTriageForPatient } from "@/lib/run-triage";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const UpdateTargetsSchema = z.object({
  patientId: PatientIdSchema,
  targets: z.object({
    bp_systolic: z.number().int().min(50).max(300).optional(),
    bp_diastolic: z.number().int().min(30).max(200).optional(),
    sugar_fasting: z.number().min(30).max(600).optional(),
    sugar_after_meal: z.number().min(30).max(600).optional(),
    weight_kg: z.number().min(20).max(300).optional(),
  }),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(UpdateTargetsSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId, targets } = validated.data;

    // Doctor only
    const auth = await verifyApiAuth(req, { allowedRoles: ["doctor"] });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`update_targets_${auth.user.uid}`, 60, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const db = getFirebaseDb();
    await updateDoc(doc(db, "patients", patientId), {
      targets,
      updatedAt: new Date().toISOString(),
    });

    // Re-run triage with new targets
    const triageResult = await runTriageForPatient(patientId);

    return NextResponse.json({ success: true, targets, triageResult });
  } catch (err: unknown) {
    return safeServerError(err, "Update targets failed");
  }
}
