import { NextRequest, NextResponse } from "next/server";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  safeServerError,
} from "@/lib/api-security";
import { exportPatientData } from "@/lib/data-store";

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

    const rateCheck = await checkRateLimitFirestore(`export_${patientId}`, 10, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const data = await exportPatientData(patientId);

    // Return as downloadable JSON
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="careloop-data-${patientId}-${Date.now()}.json"`,
      },
    });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to export patient data");
  }
}
