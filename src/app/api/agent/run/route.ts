import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runAgentForPatient, runAgentForAllPatients } from "@/lib/agent";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const AgentRunInputSchema = z.object({
  patientId: PatientIdSchema.optional(),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(AgentRunInputSchema, rawBody);
    if (!validated.success) return validated.response;

    // Doctor only
    const auth = await verifyApiAuth(req, { allowedRoles: ["doctor"] });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`agent_run_${auth.user.uid}`, 30, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const { patientId } = validated.data;

    if (patientId) {
      const result = await runAgentForPatient(patientId);
      return NextResponse.json({ success: true, result });
    } else {
      const results = await runAgentForAllPatients();
      return NextResponse.json({ success: true, results });
    }
  } catch (error: unknown) {
    return safeServerError(error, "Failed to run CareLoop Agent Loop.");
  }
}
