import { NextRequest, NextResponse } from "next/server";
import { runAgentForPatient, runAgentForAllPatients } from "@/lib/agent";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { patientId } = body;

    if (patientId && typeof patientId === "string") {
      const result = await runAgentForPatient(patientId);
      return NextResponse.json({ success: true, result });
    } else {
      const results = await runAgentForAllPatients();
      return NextResponse.json({ success: true, results });
    }
  } catch (error: any) {
    console.error("[API Agent Run Error]:", error);
    return NextResponse.json(
      { error: error.message || "Failed to run CareLoop Agent Loop." },
      { status: 500 }
    );
  }
}
