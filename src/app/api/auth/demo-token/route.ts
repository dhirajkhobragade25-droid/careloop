import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDoctorCustomToken, createPatientCustomToken } from "@/lib/firebase-admin";
import {
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const VALID_DEMO_PATIENTS = [
  "pat-ramesh-kumar",
  "pat-anjali-das",
  "pat-sunita-devi",
  "pat-mohammed-iqbal",
  "pat-priya-sharma",
  "pat-sunita-sharma",
  "pat-vikram-malhotra",
  "pat-priya-patel",
];

const DemoTokenSchema = z.object({
  role: z.enum(["doctor", "patient"]),
  patientId: PatientIdSchema.optional(),
});

export async function POST(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "false") {
    return NextResponse.json(
      { error: "Demo mode is disabled in this environment." },
      { status: 403 }
    );
  }

  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    const rateCheck = await checkRateLimitFirestore(`demo_token_${ip}`, 30, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(DemoTokenSchema, rawBody);
    if (!validated.success) return validated.response;

    const { role, patientId } = validated.data;

    if (role === "doctor") {
      const token = await createDoctorCustomToken("demo-doctor", {
        role: "doctor",
        demo: true,
      });

      return NextResponse.json({
        success: true,
        token,
        role: "doctor",
        doctorId: "demo-doctor",
        demo: true,
      });
    }

    if (role === "patient") {
      const pid = patientId || "pat-ramesh-kumar";
      if (!VALID_DEMO_PATIENTS.includes(pid)) {
        return NextResponse.json(
          { error: "Invalid demo patient identifier." },
          { status: 400 }
        );
      }

      const token = await createPatientCustomToken(pid, {
        role: "patient",
        patientId: pid,
        demo: true,
      });

      return NextResponse.json({
        success: true,
        token,
        role: "patient",
        patientId: pid,
        demo: true,
      });
    }

    return NextResponse.json({ error: "Invalid role specified." }, { status: 400 });
  } catch (err: any) {
    console.error("[Demo Token API Error]:", err);
    return NextResponse.json({ error: "Failed to mint demo token." }, { status: 500 });
  }
}
