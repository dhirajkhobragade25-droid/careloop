import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyCallerToken, getAdminDb, type AuthenticatedUser } from "@/lib/firebase-admin";
import { langKey } from "@/lib/triage-rules";

// -----------------------------------------------------------------------------
// MULTILINGUAL 429 RATE LIMIT MESSAGES
// -----------------------------------------------------------------------------
export const RATE_LIMIT_MESSAGES: Record<string, string> = {
  en: "You've sent too many requests. Please wait a little while before trying again.",
  hi: "आपने बहुत अधिक अनुरोध भेजे हैं। कृपया थोड़ी देर प्रतीक्षा करने के बाद पुनः प्रयास करें।",
  bn: "আপনি খুব বেশি অনুরোধ পাঠিয়েছেন। অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।",
  mr: "तुम्ही खूप जास्त विनंत्या पाठवल्या आहेत. कृपया थोडा वेळ वाट पाहून पुन्हा प्रयत्न करा.",
};

export function getRateLimitMessage(language?: string): string {
  const lk = langKey(language || "English");
  return RATE_LIMIT_MESSAGES[lk] || RATE_LIMIT_MESSAGES.en;
}

export function rateLimitResponse(language?: string, retryAfter = 60) {
  return NextResponse.json(
    {
      error: getRateLimitMessage(language),
      code: "RATE_LIMITED",
      retryAfter,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
      },
    }
  );
}

// -----------------------------------------------------------------------------
// FIRESTORE PER-USER RATE LIMITER (SERVERLESS STATE WITH IN-MEMORY RESILIENCY)
// -----------------------------------------------------------------------------
// In-memory fallback map for unit test runners or when Firestore is unconfigured locally
const memoryFallbackRateLimit = new Map<string, { count: number; windowStart: number }>();

export async function checkRateLimitFirestore(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<{ allowed: boolean; remaining: number; retryAfter: number }> {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;

  // If running in test or local without service account / emulator, use fast in-memory store directly
  if (process.env.NODE_ENV === "test" || (!process.env.FIREBASE_SERVICE_ACCOUNT && !process.env.FIRESTORE_EMULATOR_HOST)) {
    const entry = memoryFallbackRateLimit.get(key);
    if (!entry || now - entry.windowStart > windowMs) {
      memoryFallbackRateLimit.set(key, { count: 1, windowStart: now });
      return { allowed: true, remaining: limit - 1, retryAfter: windowSeconds };
    }

    if (entry.count >= limit) {
      const retryAfter = Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfter };
    }

    entry.count++;
    return {
      allowed: true,
      remaining: Math.max(0, limit - entry.count),
      retryAfter: Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000)),
    };
  }

  try {
    const db = getAdminDb();
    const docRef = db.collection("rate_limits").doc(key);
    const snap = await docRef.get();

    if (!snap.exists) {
      await docRef.set({ count: 1, windowStart: now, updatedAt: new Date().toISOString() });
      return { allowed: true, remaining: limit - 1, retryAfter: windowSeconds };
    }

    const data = snap.data() || { count: 0, windowStart: now };
    const windowStart = Number(data.windowStart) || now;
    const elapsed = now - windowStart;

    if (elapsed > windowMs) {
      // Window expired, reset window
      await docRef.set({ count: 1, windowStart: now, updatedAt: new Date().toISOString() });
      return { allowed: true, remaining: limit - 1, retryAfter: windowSeconds };
    }

    if (data.count >= limit) {
      const retryAfter = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfter };
    }

    // Increment count
    await docRef.update({
      count: data.count + 1,
      updatedAt: new Date().toISOString(),
    });

    return {
      allowed: true,
      remaining: Math.max(0, limit - (data.count + 1)),
      retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
    };
  } catch {
    // Resilient fallback to memory map if Firestore Admin is uninitialized in local testing
    const entry = memoryFallbackRateLimit.get(key);
    if (!entry || now - entry.windowStart > windowMs) {
      memoryFallbackRateLimit.set(key, { count: 1, windowStart: now });
      return { allowed: true, remaining: limit - 1, retryAfter: windowSeconds };
    }

    if (entry.count >= limit) {
      const retryAfter = Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfter };
    }

    entry.count++;
    return {
      allowed: true,
      remaining: Math.max(0, limit - entry.count),
      retryAfter: Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000)),
    };
  }
}

// Reset rate limits helper for automated tests
export function clearMemoryRateLimits() {
  memoryFallbackRateLimit.clear();
}

// -----------------------------------------------------------------------------
// CENTRALIZED AUTHENTICATION & ROLE VERIFICATION
// -----------------------------------------------------------------------------
export interface AuthVerifyOptions {
  allowedRoles?: Array<"doctor" | "patient">;
  targetPatientId?: string;
  requireDemoDoctor?: boolean;
  allowCron?: boolean;
}

export type AuthResult =
  | { success: true; user: AuthenticatedUser }
  | { success: false; response: NextResponse };

export async function verifyApiAuth(
  req: Request | NextRequest,
  options: AuthVerifyOptions = {}
): Promise<AuthResult> {
  // 1. Check Cron Secret if cron is allowed (for Cloud Scheduler or Vercel Cron)
  if (options.allowCron) {
    const cronSecret = process.env.CRON_SECRET;
    const headerSecret =
      req.headers.get("x-cron-secret") ||
      (req.headers.get("authorization")?.startsWith("Bearer ")
        ? req.headers.get("authorization")?.slice(7).trim()
        : null);

    if (cronSecret && headerSecret === cronSecret) {
      return {
        success: true,
        user: { uid: "cron-scheduler", role: "doctor", demo: false },
      };
    }
  }

  // 2. Verify Caller Token
  const caller = await verifyCallerToken(req);
  if (!caller) {
    return {
      success: false,
      response: NextResponse.json(
        { error: "Unauthorized: Missing or invalid authentication token." },
        { status: 401 }
      ),
    };
  }

  // 3. Demo doctor requirement for /api/demo/reset
  if (options.requireDemoDoctor) {
    if (caller.role !== "doctor" || caller.demo !== true) {
      return {
        success: false,
        response: NextResponse.json(
          { error: "Forbidden: Demo doctor authentication required." },
          { status: 403 }
        ),
      };
    }
  }

  // 4. Role Authorization check
  if (options.allowedRoles && options.allowedRoles.length > 0) {
    if (!caller.role || !options.allowedRoles.includes(caller.role as "doctor" | "patient")) {
      return {
        success: false,
        response: NextResponse.json(
          { error: "Forbidden: Insufficient role permissions." },
          { status: 403 }
        ),
      };
    }
  }

  // 5. Patient ID ownership check
  if (options.targetPatientId) {
    if (caller.role === "patient") {
      const allowedPid = caller.patientId || caller.uid;
      if (allowedPid !== options.targetPatientId) {
        return {
          success: false,
          response: NextResponse.json(
            { error: "Forbidden: You may only access your own patient records." },
            { status: 403 }
          ),
        };
      }
    }
  }

  return { success: true, user: caller };
}

// -----------------------------------------------------------------------------
// COMMON ZOD SCHEMAS & INPUT VALIDATION
// -----------------------------------------------------------------------------
export const AllowedLanguageSchema = z.enum([
  "Hindi",
  "Bengali",
  "Marathi",
  "English",
  "hi",
  "bn",
  "mr",
  "en",
]);

export const PatientIdSchema = z
  .string()
  .min(1, "patientId is required")
  .max(100, "patientId too long")
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid patientId format");

export const SafeTextSchema = (maxLength = 4000) =>
  z
    .string()
    .min(1, "Text cannot be empty")
    .max(maxLength, `Text exceeds limit of ${maxLength} characters`);

export function validateInput<T>(
  schema: z.ZodSchema<T>,
  data: unknown
): { success: true; data: T } | { success: false; response: NextResponse } {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues || (result.error as any).errors || [];
    const errorDetails = issues
      .map((e: any) => `${(e.path && e.path.length > 0) ? e.path.join(".") : "field"}: ${e.message}`)
      .join("; ");

    return {
      success: false,
      response: NextResponse.json(
        { error: `Invalid input: ${errorDetails}` },
        { status: 400 }
      ),
    };
  }

  return { success: true, data: result.data };
}

// -----------------------------------------------------------------------------
// SANITIZED SERVER ERROR HANDLER (NO STACK TRACES, NO LEAKED TEXT)
// -----------------------------------------------------------------------------
export function safeServerError(
  err: unknown,
  fallbackMessage = "An internal error occurred. Please try again."
): NextResponse {
  // Log only the sanitized error name / code, never leak patient clinical text
  console.error("[CareLoop API Error]", err instanceof Error ? err.name : "ServerException");

  return NextResponse.json(
    { error: fallbackMessage },
    { status: 500 }
  );
}
