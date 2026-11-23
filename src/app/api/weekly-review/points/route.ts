import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGeminiClient } from "@/lib/gemini";
import { CARELOOP_SYSTEM_INSTRUCTION } from "@/lib/careloop-rules";
import { filterGeminiPoints } from "@/lib/weekly-review";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const WeeklyReviewPointsSchema = z.object({
  facts: z.array(z.string().max(500)).max(50),
  patientId: PatientIdSchema.optional(),
});

function withTimeout<T>(promise: Promise<T>, ms = 4000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Gemini call timed out")), ms)
    ),
  ]);
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(WeeklyReviewPointsSchema, rawBody);
    if (!validated.success) return validated.response;

    const { facts = [], patientId } = validated.data;

    // Doctor or Patient for own patientId
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["doctor", "patient"],
      targetPatientId: patientId,
    });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`weekly_review_${auth.user.uid || patientId || "user"}`, 60, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    if (facts.length === 0) {
      return NextResponse.json({
        points: ["Stable weekly parameters recorded. Continue routine follow-up."],
      });
    }

    let rawPoints: string[] = [];

    try {
      const ai = getGeminiClient();
      const prompt = `A chronic disease patient has these objective computed weekly statistics for the treating doctor:
${facts.map((f, i) => `${i + 1}. ${f}`).join("\n")}

Write 1 to 3 concise "Points to consider" for the treating doctor.
Strict Rules from CARELOOP_RULES.md:
1. Frame every point ONLY as a possibility with a clinical reason (e.g. "BP was above target on 5 of 7 days while doses were taken on 6 of 7 days. The BP plan may need review.").
2. NEVER name a specific medicine (do not say Telmisartan, Amlodipine, Metformin, etc.).
3. NEVER mention a dose, unit, or number of tablets (no mg, units, tablets, ml).
4. NEVER give instructions or commands (do not use start, stop, increase, decrease, switch, add, prescribe, change dose).
5. Always quote the exact numbers provided in the facts.
6. Return JSON format strictly:
{
  "points": ["string"]
}`;

      const res = await withTimeout(
        ai.models.generateContent({
          model: "gemini-3.8-flash",
          contents: prompt,
          config: {
            systemInstruction: CARELOOP_SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
          },
        }),
        4000
      );

      if (res.text) {
        let clean = res.text.trim();
        if (clean.startsWith("```json")) clean = clean.slice(7);
        if (clean.startsWith("```")) clean = clean.slice(3);
        if (clean.endsWith("```")) clean = clean.slice(0, -3);
        const parsed = JSON.parse(clean.trim());
        if (Array.isArray(parsed.points)) {
          rawPoints = parsed.points;
        }
      }
    } catch (modelErr) {
      console.warn("[Weekly Review Points] Gemini call timed out or failed:", modelErr);
    }

    // CODE ENFORCEMENT: Run code safety filter on Gemini points
    const { safePoints, droppedCount, droppedReasons } = filterGeminiPoints(
      rawPoints,
      facts
    );

    if (droppedCount > 0) {
      console.warn(
        `[Weekly Review Safety Filter] Dropped ${droppedCount} unsafe point(s):`,
        droppedReasons
      );
    }

    return NextResponse.json({
      points: safePoints,
      filteredCount: droppedCount,
    });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to generate points");
  }
}
