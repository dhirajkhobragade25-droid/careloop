import { NextRequest, NextResponse } from "next/server";
import { translateDoctorToPatient } from "@/lib/translation";

export async function POST(req: NextRequest) {
  try {
    const { text, targetLanguage = "Hindi" } = await req.json();

    if (!text || typeof text !== "string") {
      return NextResponse.json({ error: "Text is required" }, { status: 400 });
    }

    const res = await translateDoctorToPatient(text, targetLanguage);
    return NextResponse.json(res);
  } catch (err) {
    console.error("Doctor translation error:", err);
    return NextResponse.json({
      translatedText: (await req.json().catch(() => ({})))?.text || "",
      translationError: true,
    });
  }
}
