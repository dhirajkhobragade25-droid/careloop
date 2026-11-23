import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { doc, collection, getDoc } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import { safeSetDoc, removeUndefined } from "@/lib/data-store";
import { extractMedicalReportWithGemini } from "@/lib/report-extraction";
import { ensureUnder200Kb, getBase64SizeKb } from "@/lib/image-compression";
import type { MedicalReport, Patient } from "@/types/careloop";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const ReportProcessSchema = z.object({
  patientId: PatientIdSchema,
  fileDataUrl: z.string().min(1, "fileDataUrl is required"),
  fileName: z.string().max(255).optional(),
  mimeType: z.string().max(100).optional(),
  captionText: z.string().max(2000).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(ReportProcessSchema, rawBody);
    if (!validated.success) return validated.response;

    const { patientId, fileDataUrl, fileName, mimeType, captionText } = validated.data;

    // Verify Auth: patient for own patientId OR Doctor
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    // Per-user rate limit: 20 per hour
    const rateCheck = await checkRateLimitFirestore(`reports_${auth.user.uid || patientId}`, 20, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const db = getFirebaseDb();
    const pSnap = await getDoc(doc(db, "patients", patientId));
    if (!pSnap.exists()) {
      return NextResponse.json({ error: "Patient not found" }, { status: 404 });
    }
    const patient = pSnap.data() as Patient;

    // 1. Ensure small compressed copy of each image is under 200 KB before saving to Firestore
    const effectiveMime = mimeType || (fileDataUrl.includes("application/pdf") ? "application/pdf" : "image/jpeg");
    const { safeDataUrl, sizeKb } = ensureUnder200Kb(fileDataUrl, effectiveMime);

    // 2. Run Gemini extraction engine
    const extraction = await extractMedicalReportWithGemini({
      fileDataUrlOrBase64: safeDataUrl,
      mimeType: effectiveMime,
      fileName: fileName || "medical-report",
      captionText: captionText || "",
    });

    const reportId = `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const isPdf = effectiveMime === "application/pdf" || (fileName && fileName.toLowerCase().endsWith(".pdf"));

    const newReport: MedicalReport = {
      id: reportId,
      patientId,
      type: extraction.type,
      title: extraction.title,
      date: extraction.date,
      createdAt: new Date().toISOString(),
      fileName: fileName || "medical-report",
      fileDataUrl: safeDataUrl,
      fileType: isPdf ? "pdf" : "image",
      originalMimeType: effectiveMime,
      fileSizeKb: sizeKb,
      labParameters: extraction.labParameters,
      imaging: extraction.imaging,
      procedure: extraction.procedure,
      pathology: extraction.pathology,
      prescription: extraction.prescription,
      rawExtractionText: extraction.rawText,
    };

    // 3. Save to Firestore under patients/{patientId}/reports/{reportId}
    await safeSetDoc(doc(db, "patients", patientId, "reports", reportId), newReport);

    // 4. If lab parameters extracted, sync into tests subcollection for Q6 compatibility
    if (extraction.type === "LAB_PANELS" && extraction.labParameters) {
      for (let i = 0; i < extraction.labParameters.length; i++) {
        const p = extraction.labParameters[i];
        const testId = `test-${reportId}-${i}`;
        await safeSetDoc(doc(db, "patients", patientId, "tests", testId), {
          id: testId,
          patientId,
          name: p.parameter,
          date: p.date,
          value: p.value,
          unit: p.unit,
          normalRange: p.normalRange,
          status: p.status,
          isAbnormal: p.isAbnormal,
          panelName: p.panelName,
          reportId,
        });
      }
    }

    // 5. Add confirmation assistant message in chat (patient sees only their uploaded file and values)
    let summaryForPatient = "";
    if (extraction.type === "LAB_PANELS" && extraction.labParameters) {
      const abnormalCount = extraction.labParameters.filter((p) => p.isAbnormal).length;
      summaryForPatient = `${extraction.title}: ${extraction.labParameters.length} values recorded (${abnormalCount} flagged for doctor).`;
    } else if (extraction.type === "IMAGING" && extraction.imaging) {
      summaryForPatient = `${extraction.imaging.modality} ${extraction.imaging.bodyPart} report recorded. Quoted impression forwarded to your doctor.`;
    } else if (extraction.type === "PROCEDURES" && extraction.procedure) {
      summaryForPatient = `${extraction.procedure.procedureName} procedure report recorded. Forwarded to your doctor.`;
    } else if (extraction.type === "PATHOLOGY" && extraction.pathology) {
      summaryForPatient = `${extraction.pathology.testType} pathology report recorded. Diagnosis forwarded to your doctor.`;
    } else if (extraction.type === "PRESCRIPTIONS" && extraction.prescription) {
      summaryForPatient = `Prescription uploaded with ${extraction.prescription.medicines.length} medicines. Doctor will review for confirmation.`;
    }

    const assistantMsgId = `msg-ack-${Date.now()}`;
    await safeSetDoc(doc(db, "patients", patientId, "messages", assistantMsgId), {
      id: assistantMsgId,
      patientId,
      sender: "assistant",
      text: `Report received: ${summaryForPatient}`,
      timestamp: new Date().toISOString(),
      reportId,
      reportSummary: summaryForPatient,
    });

    return NextResponse.json({
      success: true,
      report: newReport,
      summary: summaryForPatient,
    });
  } catch (error: unknown) {
    return safeServerError(error, "Failed to process medical report.");
  }
}
