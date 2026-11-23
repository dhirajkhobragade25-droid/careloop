import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGeminiClient } from "@/lib/gemini";
import { CARELOOP_SYSTEM_INSTRUCTION } from "@/lib/careloop-rules";
import { filterTestSuggestionText, GeminiTestSuggestionInput } from "@/lib/test-rules";
import { addAgentLogEntry } from "@/lib/data-store";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
} from "@/lib/api-security";

const TestSuggestionsInputSchema = z.object({
  patient: z.object({
    id: z.string(),
    name: z.string().optional(),
    age: z.number().optional(),
    gender: z.string().optional(),
    conditions: z.array(z.string()).optional(),
  }).passthrough(),
  tests: z.array(z.any()).optional(),
  medicines: z.array(z.any()).optional(),
  medChanges: z.array(z.any()).optional(),
  codeSuggestions: z.array(z.any()).optional(),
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
    const validated = validateInput(TestSuggestionsInputSchema, rawBody);
    if (!validated.success) return validated.response;

    // Doctor only (Tests card is strictly doctor-facing per A6)
    const auth = await verifyApiAuth(req, { allowedRoles: ["doctor"] });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`test_suggestions_${auth.user.uid}`, 60, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const {
      patient,
      tests = [],
      medicines = [],
      medChanges = [],
      codeSuggestions = [],
    } = validated.data;

    let rawSuggestions: any[] = [];

    try {
      const ai = getGeminiClient();

      const prompt = `You are CareLoop's clinical test suggestion assistant assisting the treating doctor.
Patient Context:
- Name: ${patient.name}, Age: ${patient.age}, Gender: ${patient.gender || "Not specified"}
- Conditions: ${(patient.conditions || []).join(", ") || "None recorded"}
- Current Medicines: ${medicines.map((m: any) => `${m.name} ${m.dose} (Started: ${m.startDate || "Unknown"}, Timing: ${m.timing})`).join("; ") || "None recorded"}
- Past Medication Changes: ${medChanges.map((mc: any) => `${mc.date}: ${mc.oldPlan} -> ${mc.newPlan} (${mc.doctorNote})`).join("; ") || "None"}
- Past Diagnostic Tests & Results: ${tests.map((t: any) => `${t.name}: ${t.value} ${t.unit || ""} on ${t.date} (Lab normal range: ${t.normalRange || "None"})`).join("; ") || "None recorded"}

Code Rules Safety Floor (Already Generated):
${codeSuggestions.map((g: any) => `Group: ${g.title}\n${(g.items || []).map((it: any) => `- ${it.lineText} [${it.sourceLabel}]`).join("\n")}`).join("\n\n")}

Task:
Suggest any FURTHER clinical test possibilities that the treating doctor should consider (e.g. Vitamin B12 on long-term Metformin > 1 year [ADA 2026], Thyroid TSH in older patient with heart failure or dyslipidemia, LFT on high-intensity statin with symptoms), naming the guideline where possible.

STRICT SAFETY AND WORDING RULES (CARELOOP_RULES.md):
1. Fixed wording ONLY: every line MUST include "may be needed" and "possible reason".
2. NEVER use orders, verdicts, or imperative words: DO NOT use "order", "must", "required", "mandatory".
3. NEVER prescribe, mention doses, or propose new medications (no mg, units, tablets, start/stop commands).
4. NEVER make a clinical diagnosis (do not say "diagnosed with", "suffering from").
5. Gemini only suggests possibilities for the doctor. The doctor is the sole authority.
6. Target group must be either "this_week", "next_blood_draw", or "recently_done".

Return JSON strictly in this structure:
{
  "suggestions": [
    {
      "testName": "string",
      "group": "this_week" | "next_blood_draw" | "recently_done",
      "lineText": "string containing 'may be needed' and 'possible reason'",
      "reason": "short clinical reason",
      "dataUsed": "exact patient data and history relied on",
      "guideline": "clinical guideline name e.g. ADA Standards of Care 2026"
    }
  ]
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
        clean = clean.trim();

        const parsed = JSON.parse(clean);
        if (Array.isArray(parsed.suggestions)) {
          rawSuggestions = parsed.suggestions;
        }
      }
    } catch (aiErr: any) {
      console.warn("[CareLoop Test Suggestions] Gemini unavailable or timed out, returning code suggestions alone:", aiErr?.message || aiErr);
      return NextResponse.json({ suggestions: [] });
    }

    // Server-side code enforcement of the wording safety filter
    const safeSuggestions: GeminiTestSuggestionInput[] = [];

    for (const item of rawSuggestions) {
      if (!item || !item.lineText) continue;

      const filterResult = filterTestSuggestionText(item.lineText);
      if (!filterResult.isSafe) {
        // Log to Agent Log
        try {
          await addAgentLogEntry(patient.id, {
            whatSaw: `Gemini generated test suggestion: "${item.lineText}"`,
            plan: "Validate test suggestion against CareLoop wording safety filter",
            why: `Filter violation: ${filterResult.violation}`,
            whatDid: `Dropped unsafe Gemini test suggestion for ${item.testName || "test"}`,
          });
        } catch (logErr) {
          console.warn("[CareLoop AgentLog] Failed to log dropped test suggestion:", logErr);
        }
        continue;
      }

      safeSuggestions.push({
        testName: String(item.testName || "Laboratory Test").trim(),
        group: ["this_week", "next_blood_draw", "recently_done"].includes(item.group)
          ? item.group
          : "next_blood_draw",
        lineText: String(item.lineText).trim(),
        reason: String(item.reason || "Clinical follow-up consideration").trim(),
        dataUsed: String(item.dataUsed || "Patient records and medication history").trim(),
        guideline: item.guideline ? String(item.guideline).trim() : undefined,
      });
    }

    return NextResponse.json({ suggestions: safeSuggestions });
  } catch (err: any) {
    console.error("[CareLoop API /tests/suggestions] Error:", err);
    return NextResponse.json({ suggestions: [] });
  }
}
