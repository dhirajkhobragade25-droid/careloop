import { NextRequest, NextResponse } from "next/server";
import { collection, getDocs } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import { runAgentForAllPatients } from "@/lib/agent";
import { queryClinicSummary } from "@/lib/queries";
import { formatCleanReason } from "@/lib/triage-rules";
import type { Patient } from "@/types/careloop";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  safeServerError,
} from "@/lib/api-security";

export async function POST(req: NextRequest) {
  try {
    // 1. Verify Auth: only with a CRON_SECRET header (for Vercel Cron/Cloud Scheduler), or signed-in doctor
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor"],
      allowCron: true,
    });
    if (!auth.success) return auth.response;

    // 2. Per-user rate limit for doctor requests (30 per hour)
    if (auth.user.uid !== "cron-scheduler") {
      const rateCheck = await checkRateLimitFirestore(`daily_round_${auth.user.uid}`, 30, 3600);
      if (!rateCheck.allowed) {
        return rateLimitResponse("English", rateCheck.retryAfter);
      }
    }

    let allPatients: Patient[] = [];
    let agentResults: Record<string, any> = {};
    let q7: Awaited<ReturnType<typeof queryClinicSummary>> = {
      redCount: 0,
      amberCount: 0,
      greenCount: 0,
      newRedFlags: [],
      openApprovals: 0,
      silentPatients: [],
    };

    try {
      agentResults = await runAgentForAllPatients();
      q7 = await queryClinicSummary();
      const db = getFirebaseDb();
      const pSnap = await getDocs(collection(db, "patients"));
      pSnap.forEach((d) => allPatients.push(d.data() as Patient));
    } catch {
      const { allSeedPatients } = await import("@/lib/seed-data");
      allPatients = allSeedPatients.map((s) => s.patient);
    }

    // Sort: RED first with reason, then AMBER with reason, then GREEN
    const redPatients = allPatients
      .filter((p) => p.triageColor === "red")
      .map((p) => ({
        id: p.id,
        name: p.name,
        age: p.age,
        gender: p.gender,
        conditions: p.conditions,
        joinCode: p.joinCode,
        triageColor: p.triageColor,
        reason:
          p.triage?.reasons && p.triage.reasons.length > 0
            ? p.triage.reasons.map((r) => formatCleanReason(r)).join("; ")
            : p.triageReason || "Urgent review required",
      }));

    const amberPatients = allPatients
      .filter((p) => p.triageColor === "amber")
      .map((p) => ({
        id: p.id,
        name: p.name,
        age: p.age,
        gender: p.gender,
        conditions: p.conditions,
        joinCode: p.joinCode,
        triageColor: p.triageColor,
        reason:
          p.triage?.reasons && p.triage.reasons.length > 0
            ? p.triage.reasons.map((r) => formatCleanReason(r)).join("; ")
            : p.triageReason || "Moderate attention needed",
      }));

    const greenPatients = allPatients.filter((p) => p.triageColor === "green");

    // Count reminders sent across the agent runs
    let remindersSent = 0;
    for (const res of Object.values(agentResults)) {
      if (res.toolCallsExecuted) {
        for (const call of res.toolCallsExecuted) {
          if (call.tool === "send_patient_message" || call.tool === "schedule_check") {
            remindersSent++;
          }
        }
      }
    }

    const morningSummary = {
      runAt: new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }) + " IST",
      schedulerCadence: "Daily at 8:00 AM IST (Cloud Scheduler)",
      totalPatients: allPatients.length,
      redCount: redPatients.length,
      amberCount: amberPatients.length,
      greenCount: greenPatients.length,
      redPatients,
      amberPatients,
      greenPatientNames: greenPatients.map((p) => p.name),
      remindersSent,
      openApprovals: q7.openApprovals,
      silentPatients: q7.silentPatients,
    };

    return NextResponse.json({
      success: true,
      ...morningSummary,
      morningSummary,
      agentResultsCount: Object.keys(agentResults).length,
    });
  } catch (error: unknown) {
    return safeServerError(error, "Failed to execute morning daily round.");
  }
}

// Allow GET for Cloud Scheduler HTTP target or health triggers
export async function GET(req: NextRequest) {
  return POST(req);
}
