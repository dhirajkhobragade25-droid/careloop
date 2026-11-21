/**
 * API route: POST /api/triage
 *
 * Runs the triage engine for a single patient or all patients.
 *
 * Body: { patientId?: string }
 *   - If patientId provided: run triage for that patient
 *   - If not provided: run triage for all patients
 */

import { NextRequest, NextResponse } from "next/server";
import { runTriageForPatient, runTriageForAllPatients } from "@/lib/run-triage";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { patientId } = body;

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
  } catch (err: any) {
    console.error("[API /api/triage] Error:", err);
    return NextResponse.json({ error: err.message || "Triage failed" }, { status: 500 });
  }
}
