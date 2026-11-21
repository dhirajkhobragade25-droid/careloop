import { NextRequest, NextResponse } from "next/server";
import { getGeminiClient } from "@/lib/gemini";
import { CARELOOP_SYSTEM_INSTRUCTION } from "@/lib/careloop-rules";

export async function POST(req: NextRequest) {
  try {
    const { prescriptionText } = await req.json();

    if (!prescriptionText || typeof prescriptionText !== "string") {
      return NextResponse.json({ error: "Prescription text is required" }, { status: 400 });
    }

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

    const parsed = JSON.parse(responseText);
    return NextResponse.json({ medicines: parsed.medicines || [] });
  } catch (error: unknown) {
    console.error("Prescription parse error:", error);
    // Simple fallback parser if Gemini call fails
    const { prescriptionText } = await req.clone().json().catch(() => ({ prescriptionText: "" }));
    const lines = (prescriptionText || "")
      .split("\n")
      .map((l: string) => l.trim())
      .filter(Boolean);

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
  }
}
