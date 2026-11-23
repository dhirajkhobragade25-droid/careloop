import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGeminiClient } from "@/lib/gemini";
import { CARELOOP_SYSTEM_INSTRUCTION } from "@/lib/careloop-rules";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  SafeTextSchema,
} from "@/lib/api-security";

const PrescriptionParseSchema = z.object({
  prescriptionText: SafeTextSchema(10000),
});

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(PrescriptionParseSchema, rawBody);
    if (!validated.success) return validated.response;

    // Doctor or Patient
    const auth = await verifyApiAuth(req, { allowedRoles: ["doctor", "patient"] });
    if (!auth.success) return auth.response;

    const rateCheck = await checkRateLimitFirestore(`prescription_parse_${auth.user.uid}`, 30, 3600);
    if (!rateCheck.allowed) {
      return rateLimitResponse("English", rateCheck.retryAfter);
    }

    const { prescriptionText } = validated.data;

    const lines = prescriptionText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      return NextResponse.json({ medicines: [] });
    }

    const ai = getGeminiClient();

    const prompt = `You are a medical assistant parsing prescription lines into structured medicine items.
Input lines:
${lines.map((l, i) => `${i + 1}. "${l}"`).join("\n")}

Parse EACH line into:
- name: medicine name (e.g. "Amlodipine", "Telmisartan", "Metformin")
- dose: dosage strength with units (e.g. "5 mg", "40 mg", "500 mg")
- frequency: e.g. "OD", "BD", "TDS", "SOS", "Once daily", "Twice daily"
- timing: instruction or time of day (e.g. "8:00 PM (Dinner)", "7:00 AM (Morning)", "With meals")
- rawText: the exact input line

Respond strictly with a JSON object:
{
  "medicines": [
    {
      "name": string,
      "dose": string,
      "frequency": string,
      "timing": string,
      "rawText": string
    }
  ]
}`;

    let responseText = "";
    try {
      const result = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
        config: {
          systemInstruction: CARELOOP_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
        },
      });
      responseText = result.text || "";
    } catch {
      const result = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: prompt,
        config: {
          systemInstruction: CARELOOP_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
        },
      });
      responseText = result.text || "";
    }

    try {
      const parsed = JSON.parse(responseText);
      if (parsed && Array.isArray(parsed.medicines)) {
        return NextResponse.json({ medicines: parsed.medicines });
      }
    } catch {
      // Use code-based fallback below
    }

    const fallbackMeds = lines.map((line: string) => {
      const parts = line.split(" ");
      const name = parts[0] || "Medicine";
      const dose = parts.slice(1, 3).join(" ") || "Standard dose";
      const freq = parts.includes("OD") ? "OD" : parts.includes("BD") ? "BD" : "OD";
      return {
        name,
        dose,
        frequency: freq,
        timing: parts.slice(3).join(" ") || "As prescribed",
        rawText: line,
      };
    });

    return NextResponse.json({ medicines: fallbackMeds });
  } catch (error: unknown) {
    return safeServerError(error, "Failed to parse prescription");
  }
}
