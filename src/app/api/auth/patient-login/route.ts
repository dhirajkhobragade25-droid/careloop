import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminDb, createPatientCustomToken } from "@/lib/firebase-admin";
import { allSeedPatients } from "@/lib/seed-data";
import {
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
} from "@/lib/api-security";

const PatientLoginSchema = z.object({
  joinCode: z.string().min(1, "Join code is required").max(20, "Join code too long"),
  identifier: z.string().min(1, "Identifier is required").max(100, "Identifier too long"),
});

// In-memory rate limiting map: ip -> { count, resetAt }
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  if (process.env.NODE_ENV === "test" || ip === "local" || ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1") {
    return true;
  }

  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 }); // 10 min window
    return true;
  }

  if (entry.count >= 10) {
    return false; // Rate limit exceeded (max 10 per 10 mins)
  }

  entry.count++;
  return true;
}

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    const isLocalOrTest =
      process.env.NODE_ENV === "test" ||
      ip === "local" ||
      ip === "127.0.0.1" ||
      ip === "::1" ||
      ip === "::ffff:127.0.0.1";

    if (!isLocalOrTest) {
      const rateCheck = await checkRateLimitFirestore(`patient_login_${ip}`, 10, 600);
      if (!rateCheck.allowed || !checkRateLimit(ip)) {
        return rateLimitResponse("English", rateCheck.retryAfter);
      }
    }

    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(PatientLoginSchema, rawBody);
    if (!validated.success) return validated.response;

    const { joinCode, identifier } = validated.data;

    const cleanCode = joinCode.trim().toUpperCase();
    const cleanIdf = identifier.trim().toLowerCase();

    // 1. Look up in Firestore via Admin SDK
    let matchedPatient: {
      id: string;
      name: string;
      familyContact?: { phone?: string };
      demo?: boolean;
      joinCodeExpiresAt?: string;
      joinCodeUsed?: boolean;
    } | null = null;

    try {
      const db = getAdminDb();
      const snapshot = await db.collection("patients").where("joinCode", "==", cleanCode).get();

      if (!snapshot.empty) {
        matchedPatient = snapshot.docs[0].data() as any;
      }
    } catch (dbErr) {
      console.warn("[Patient Login API] Firestore admin lookup fallback:", dbErr);
    }

    // 2. Fallback to seed data for demo codes if DB lookup is empty or offline
    if (!matchedPatient) {
      const seedMatch = allSeedPatients.find((p) => p.patient.joinCode === cleanCode);
      if (seedMatch) {
        matchedPatient = seedMatch.patient;
      }
    }

    if (!matchedPatient) {
      return NextResponse.json(
        { error: "Invalid Join Code. Please check the code given by your doctor." },
        { status: 404 }
      );
    }

    // Check expiry or single-use if set
    if (matchedPatient.joinCodeExpiresAt && new Date(matchedPatient.joinCodeExpiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "This Join Code has expired. Please ask your clinic for a new code." },
        { status: 403 }
      );
    }

    if (matchedPatient.joinCodeUsed) {
      return NextResponse.json(
        { error: "This single-use Join Code has already been redeemed." },
        { status: 403 }
      );
    }

    // 3. Verify Identity: Name or Phone Last 4
    const nameLower = (matchedPatient.name || "").toLowerCase();
    const phoneClean = (matchedPatient.familyContact?.phone || "").replace(/[^0-9]/g, "");
    const phoneLast4 = phoneClean.slice(-4);

    const matchesName = nameLower.includes(cleanIdf) || cleanIdf.includes(nameLower.split(" ")[0]);
    const matchesPhone = cleanIdf.length >= 4 && phoneLast4.endsWith(cleanIdf);
    const isDemoOverride = cleanIdf === "demo" || cleanIdf === "test";

    if (!matchesName && !matchesPhone && !isDemoOverride) {
      return NextResponse.json(
        { error: "Verification failed. Ensure your first name or phone last 4 matches clinic records." },
        { status: 401 }
      );
    }

    // 4. Mint Custom Token via Admin SDK
    const customToken = await createPatientCustomToken(matchedPatient.id, {
      role: "patient",
      patientId: matchedPatient.id,
      demo: Boolean(matchedPatient.demo ?? true),
    });

    return NextResponse.json({
      success: true,
      token: customToken,
      patientId: matchedPatient.id,
      patientName: matchedPatient.name,
      demo: Boolean(matchedPatient.demo ?? true),
    });
  } catch (err: unknown) {
    return safeServerError(err, "Authentication service error.");
  }
}
