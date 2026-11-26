import { NextRequest, NextResponse } from "next/server";
import { ThinkingLevel } from "@google/genai";
import { getGeminiClient } from "@/lib/gemini";
import { FAST_FIRST } from "@/lib/gemini-call";

/**
 * Health check for the Gemini connection. Gemini calls stay on the server.
 *
 * GET /api/gemini/health          -> is a client configured?
 * GET /api/gemini/health?check=1  -> makes one tiny real call per model and
 *   reports ok / error message / time, so a failing key, quota or model name
 *   can be seen from the live site. Demo mode only, cached for 60 seconds.
 *   Never returns the key.
 */

type ModelCheck = { model: string; config: string; ok: boolean; ms: number; reply?: string; error?: string };

let cached: { at: number; results: ModelCheck[] } | null = null;

function cleanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/AIza[0-9A-Za-z_-]{20,}/g, "[key]").replace(/key=[^&\s"]+/gi, "key=[key]").slice(0, 300);
}

async function tryModel(model: string, withThinking: boolean): Promise<ModelCheck> {
  const started = Date.now();
  try {
    const ai = getGeminiClient();
    const call = ai.models.generateContent({
      model,
      contents: 'Translate to English and answer only with JSON {"englishText": "..."}: "मुझे चक्कर आ रहे हैं"',
      config: {
        responseMimeType: "application/json",
        ...(withThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      },
    });
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out after 15 s")), 15000));
    const res = await Promise.race([call, timeout]);
    return { model, config: withThinking ? "thinking low" : "default", ok: Boolean(res?.text), ms: Date.now() - started, reply: (res?.text || "").slice(0, 120) };
  } catch (err) {
    return { model, config: withThinking ? "thinking low" : "default", ok: false, ms: Date.now() - started, error: cleanError(err) };
  }
}

export async function GET(req: NextRequest) {
  let configured = false;
  let configError = "";
  try {
    configured = Boolean(getGeminiClient());
  } catch (error: unknown) {
    configError = error instanceof Error ? error.message : "Unknown error";
  }

  if (!req.nextUrl.searchParams.get("check")) {
    return configured
      ? NextResponse.json({ status: "ok", serverConfigured: true, hasGeminiClient: true })
      : NextResponse.json({ status: "waiting_for_configuration", message: configError }, { status: 503 });
  }

  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "true") {
    return NextResponse.json({ error: "Live check is available in demo mode only" }, { status: 403 });
  }
  if (!configured) {
    return NextResponse.json({ status: "waiting_for_configuration", message: configError }, { status: 503 });
  }

  if (!cached || Date.now() - cached.at > 60_000) {
    const results = await Promise.all([
      tryModel("gemini-3.8-flash", true),
      tryModel("gemini-3.8-flash", false),
      tryModel("gemini-3.1-flash-lite", true),
      tryModel("gemini-3.1-flash-lite", false),
    ]);
    cached = { at: Date.now(), results };
  }
  return NextResponse.json({
    status: "checked",
    checkedAt: new Date(cached.at).toISOString(),
    appModelOrder: FAST_FIRST.map((a) => a.model),
    results: cached.results,
  });
}
