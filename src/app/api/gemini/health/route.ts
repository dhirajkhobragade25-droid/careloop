import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { getGeminiClient } from "@/lib/gemini";
import { FAST_FIRST } from "@/lib/gemini-call";

/**
 * Health check for the Gemini connection. Gemini calls stay on the server.
 *
 * GET /api/gemini/health          -> is a client configured?
 * GET /api/gemini/health?check=live -> opens each voice (Live) model, asks it to say OK
 *   and reports whether it answered, or the close reason (same demo-mode and cache rules).
 * GET /api/gemini/health?check=1  -> makes one tiny real call per model and
 *   reports ok / error message / time, so a failing key, quota or model name
 *   can be seen from the live site. Demo mode only, cached for 60 seconds.
 *   Never returns the key.
 */

type ModelCheck = { model: string; config: string; ok: boolean; ms: number; reply?: string; error?: string };

let cached: { at: number; results: ModelCheck[] } | null = null;
let cachedLive: { at: number; results: ModelCheck[] } | null = null;

const LIVE_MODELS = ["models/gemini-3.8-live", "models/gemini-3.1-flash-live-preview"];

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

/**
 * Opens a Live websocket the same way the patient app does and asks the model to
 * say OK. ("key" = server API key on v1beta; "token" = the app's path: a one-use
 * ephemeral token on v1alpha BidiGenerateContentConstrained.)
 */
function rawLive(url: string, model: string, config: string, started: number): Promise<ModelCheck> {
  return new Promise<ModelCheck>((resolve) => {
    if (typeof WebSocket === "undefined") {
      resolve({ model, config, ok: false, ms: 0, error: "no WebSocket in this server runtime" });
      return;
    }
    let settled = false;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const finish = (ok: boolean, detail: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // already closed
      }
      resolve({ model, config, ok, ms: Date.now() - started, ...(ok ? { reply: detail } : { error: cleanError(detail) }) });
    };
    const timer = setTimeout(() => finish(false, "timed out after 12 s"), 12000);
    ws.onopen = () => ws.send(JSON.stringify({ setup: { model } }));
    ws.onmessage = (ev) => {
      const text = typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data as ArrayBuffer);
      let data: { setupComplete?: unknown; serverContent?: unknown } | null = null;
      try {
        data = JSON.parse(text);
      } catch {
        return;
      }
      if (data?.setupComplete) {
        ws.send(
          JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: "Say OK." }] }], turnComplete: true } })
        );
        return;
      }
      if (data?.serverContent) finish(true, "answered");
    };
    ws.onclose = (e) => finish(false, `closed ${e.code} ${e.reason || ""}`.trim());
  });
}

async function tryLive(model: string, path: "key" | "token"): Promise<ModelCheck> {
  const started = Date.now();
  const apiKey = process.env.GEMINI_API_KEY || "";
  const base = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage";
  if (path === "key") {
    return rawLive(`${base}.v1beta.GenerativeService.BidiGenerateContent?key=${apiKey}`, model, "live, server key", started);
  }
  try {
    const alpha = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1alpha" } });
    const token = await alpha.authTokens.create({
      config: { uses: 1, expireTime: new Date(Date.now() + 60_000).toISOString(), liveConnectConstraints: { model } },
    });
    return rawLive(
      `${base}.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${token.name || ""}`,
      model,
      "live, app token",
      started
    );
  } catch (err) {
    return { model, config: "live, app token", ok: false, ms: Date.now() - started, error: cleanError(err) };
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

  if (req.nextUrl.searchParams.get("check") === "live") {
    if (!cachedLive || Date.now() - cachedLive.at > 60_000) {
      cachedLive = {
        at: Date.now(),
        results: await Promise.all(LIVE_MODELS.flatMap((m) => [tryLive(m, "token"), tryLive(m, "key")])),
      };
    }
    return NextResponse.json({
      status: "checked",
      checkedAt: new Date(cachedLive.at).toISOString(),
      appLiveOrder: [process.env.GEMINI_LIVE_MODEL || LIVE_MODELS[0], LIVE_MODELS[1]],
      results: cachedLive.results,
    });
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
