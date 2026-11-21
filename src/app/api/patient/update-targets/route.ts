/**
 * API route: POST /api/patient/update-targets
 *
 * Doctor updates a patient's targets (BP, sugar, weight).
 *
 * Body: { patientId: string, targets: { bp_systolic?, bp_diastolic?, sugar_fasting?, sugar_after_meal?, weight_kg? } }
 */

import { NextRequest, NextResponse } from "next/server";
import { doc, updateDoc } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import { runTriageForPatient } from "@/lib/run-triage";

export async function POST(req: NextRequest) {
  try {
    const { patientId, targets } = await req.json();

    if (!patientId || !targets) {
      return NextResponse.json({ error: "patientId and targets are required" }, { status: 400 });
    }

    const db = getFirebaseDb();
    await updateDoc(doc(db, "patients", patientId), {
      targets,
      updatedAt: new Date().toISOString(),
    });

    // Re-run triage with new targets
    const triageResult = await runTriageForPatient(patientId);

    return NextResponse.json({ success: true, targets, triageResult });
  } catch (err: any) {
    console.error("[API /api/patient/update-targets] Error:", err);
    return NextResponse.json({ error: err.message || "Update failed" }, { status: 500 });
  }
}
