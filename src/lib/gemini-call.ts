import { ThinkingLevel, type GenerateContentParameters } from "@google/genai";

/**
 * One way to call Gemini for every server feature, with a model order that
 * matches what the live key can actually do.
 *
 * Live check on 26 Nov 2026 (/api/gemini/health?check=1):
 *   gemini-3.8-flash      -> 429 quota exceeded (thinking low), 503 high demand (default)
 *   gemini-3.1-flash-lite -> timed out with thinking, answered in ~1 s without it
 * So Flash-Lite without thinking goes first, and 3.8 Flash is the backup.
 *
 * A model that answers 429/503 (quota or busy) is skipped for 5 minutes, so the
 * next calls go straight to a model that works instead of waiting on one that won't.
 */

export type GeminiAttempt = { model: string; ms: number; thinkingLow?: boolean };

export const FAST_FIRST: GeminiAttempt[] = [
  { model: "gemini-3.1-flash-lite", ms: 8000 },
  { model: "gemini-3.8-flash", ms: 10000, thinkingLow: true },
];

export const COOLDOWN_MS = 5 * 60 * 1000;
const cooldownUntil = new Map<string, number>();

/** Quota, rate-limit or overload errors: worth skipping the model for a while. */
export function isBusyOrQuotaError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return /\b(429|503)\b|resource_exhausted|quota|unavailable|overloaded|high demand|rate limit/.test(msg);
}

/** For tests. */
export function resetGeminiCooldowns(): void {
  cooldownUntil.clear();
}

/** Ready models first (in the given order), then any still cooling down as a last resort. */
export function orderAttempts(attempts: GeminiAttempt[], nowMs: number): GeminiAttempt[] {
  const ready = attempts.filter((a) => (cooldownUntil.get(a.model) ?? 0) <= nowMs);
  const cooling = attempts.filter((a) => !ready.includes(a));
  return [...ready, ...cooling];
}

type MinimalGemini = {
  models: { generateContent: (p: GenerateContentParameters) => Promise<{ text?: string }> };
};

/** Removes ```json fences some models add around JSON. */
export function stripJsonFences(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
}

export async function generateWithFallback(
  ai: MinimalGemini,
  request: Omit<GenerateContentParameters, "model">,
  opts: {
    attempts?: GeminiAttempt[];
    label?: string;
    /** Return false to treat an answer as unusable and try the next model. */
    accept?: (text: string) => boolean;
    now?: () => number;
  } = {}
): Promise<{ text: string; model: string }> {
  const now = opts.now ?? Date.now;
  const label = opts.label ?? "Gemini";
  let lastErr: unknown = null;

  for (const attempt of orderAttempts(opts.attempts ?? FAST_FIRST, now())) {
    // Thinking is set per attempt only: Flash-Lite timed out with it on
    const { thinkingConfig: _ignored, ...baseConfig } = request.config ?? {};
    void _ignored;
    const config = {
      ...baseConfig,
      ...(attempt.thinkingLow ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const call = ai.models.generateContent({ ...request, model: attempt.model, config });
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${attempt.ms} ms`)), attempt.ms);
      });
      const res = await Promise.race([call, timeout]);
      const text = (res?.text || "").trim();
      if (text && (!opts.accept || opts.accept(text))) {
        return { text, model: attempt.model };
      }
      lastErr = new Error(`${attempt.model} returned no usable text`);
    } catch (err) {
      lastErr = err;
      if (isBusyOrQuotaError(err)) cooldownUntil.set(attempt.model, now() + COOLDOWN_MS);
      console.warn(`[${label}] ${attempt.model} failed:`, err instanceof Error ? err.message.slice(0, 200) : err);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastErr || new Error(`${label}: no model answered`);
}
