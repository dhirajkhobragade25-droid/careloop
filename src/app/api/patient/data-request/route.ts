import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
  SafeTextSchema,
} from "@/lib/api-security";
import {
  createDataRequest,
  getDataRequestsByPatient,
  resolveDataRequest,
  purgePatientData,
} from "@/lib/data-store";

const CreateRequestSchema = z.object({
  patientId: PatientIdSchema,
  patientName: z.string().min(1).max(100),
  type: z.enum(["correction", "deletion"]),
  details: SafeTextSchema(4000),
  retentionNoticeAcknowledged: z.boolean().optional(),
});

const ResolveRequestSchema = z.object({
  patientId: PatientIdSchema,
  requestId: z.string().min(1).max(100),
  status: z.enum(["approved", "rejected"]),
  doctorResponseNote: SafeTextSchema(2000).optional(),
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

    const requests = await getDataRequestsByPatient(patientId);
    return NextResponse.json({ requests });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to load data requests");
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(CreateRequestSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId, patientName, type, details, retentionNoticeAcknowledged } =
      validated.data;

    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`req_${patientId}`, 20, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const reqRecord = await createDataRequest(patientId, {
      type,
      details,
      patientName,
      retentionNoticeAcknowledged,
    });

    return NextResponse.json({ success: true, request: reqRecord });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to submit data request");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(ResolveRequestSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId, requestId, status, doctorResponseNote } = validated.data;

    // Doctor only can resolve/approve/reject requests
    const auth = await verifyApiAuth(req, { allowedRoles: ["doctor"] });
    if (!auth.success) return auth.response;

    await resolveDataRequest(patientId, requestId, {
      status,
      doctorResponseNote,
      doctorId: auth.user.uid,
    });

    let purgeResult = null;
    // If doctor approves deletion request, trigger statutory-compliant data purge
    if (status === "approved") {
      purgeResult = await purgePatientData(
        patientId,
        auth.user.uid,
        doctorResponseNote || "Approved patient DPDP erasure request"
      );
    }

    return NextResponse.json({
      success: true,
      requestId,
      status,
      purged: purgeResult,
    });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to resolve data request");
  }
}
