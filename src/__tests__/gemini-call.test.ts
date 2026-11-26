import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  generateWithFallback,
  isBusyOrQuotaError,
  orderAttempts,
  resetGeminiCooldowns,
  stripJsonFences,
  FAST_FIRST,
  COOLDOWN_MS,
} from "@/lib/gemini-call";

type Req = { model: string; config?: Record<string, unknown> };

function fakeAi(behaviour: Record<string, () => Promise<{ text?: string }>>) {
  const calls: Req[] = [];
  return {
    calls,
    models: {
      generateContent: (p: Req) => {
        calls.push(p);
        return (behaviour[p.model] ?? (() => Promise.reject(new Error("unknown model"))))();
      },
    },
  };
}

describe("generateWithFallback", () => {
  beforeEach(() => {
    resetGeminiCooldowns();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("tries Flash-Lite first, without thinking", async () => {
    const ai = fakeAi({ "gemini-3.1-flash-lite": async () => ({ text: '{"ok":true}' }) });
    const out = await generateWithFallback(ai as never, { contents: "hi", config: { responseMimeType: "application/json" } });
    expect(out).toEqual({ text: '{"ok":true}', model: "gemini-3.1-flash-lite" });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0].config?.thinkingConfig).toBeUndefined();
    expect(ai.calls[0].config?.responseMimeType).toBe("application/json");
  });

  it("drops a caller's thinking setting on Flash-Lite", async () => {
    const ai = fakeAi({ "gemini-3.1-flash-lite": async () => ({ text: "x" }) });
    await generateWithFallback(ai as never, { contents: "hi", config: { thinkingConfig: { thinkingBudget: 99 } } });
    expect(ai.calls[0].config?.thinkingConfig).toBeUndefined();
  });

  it("falls back to 3.8 Flash with low thinking when Flash-Lite fails", async () => {
    const ai = fakeAi({
      "gemini-3.1-flash-lite": async () => {
        throw new Error("500 internal");
      },
      "gemini-3.8-flash": async () => ({ text: "answer" }),
    });
    const out = await generateWithFallback(ai as never, { contents: "hi" });
    expect(out.model).toBe("gemini-3.8-flash");
    expect(ai.calls.map((c) => c.model)).toEqual(["gemini-3.1-flash-lite", "gemini-3.8-flash"]);
    expect(ai.calls[1].config?.thinkingConfig).toBeDefined();
  });

  it("moves on when an answer is not usable", async () => {
    const ai = fakeAi({
      "gemini-3.1-flash-lite": async () => ({ text: "not json" }),
      "gemini-3.8-flash": async () => ({ text: '{"a":1}' }),
    });
    const out = await generateWithFallback(ai as never, { contents: "hi" }, {
      accept: (t) => t.startsWith("{"),
    });
    expect(out.text).toBe('{"a":1}');
  });

  it("times out a slow model and uses the next one", async () => {
    const ai = fakeAi({
      slow: () => new Promise(() => {}),
      fast: async () => ({ text: "done" }),
    });
    const out = await generateWithFallback(ai as never, { contents: "hi" }, {
      attempts: [
        { model: "slow", ms: 20 },
        { model: "fast", ms: 1000 },
      ],
    });
    expect(out.model).toBe("fast");
  });

  it("skips a model for 5 minutes after a quota error", async () => {
    let t = 1_000_000;
    const now = () => t;
    const ai = fakeAi({
      "gemini-3.1-flash-lite": async () => {
        throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
      },
      "gemini-3.8-flash": async () => ({ text: "ok" }),
    });
    await generateWithFallback(ai as never, { contents: "1" }, { now });
    ai.calls.length = 0;

    await generateWithFallback(ai as never, { contents: "2" }, { now });
    expect(ai.calls.map((c) => c.model)).toEqual(["gemini-3.8-flash"]);

    t += COOLDOWN_MS + 1;
    ai.calls.length = 0;
    await generateWithFallback(ai as never, { contents: "3" }, { now });
    expect(ai.calls[0].model).toBe("gemini-3.1-flash-lite");
  });

  it("still tries a cooling model last if every other model fails", async () => {
    const t = 5_000_000;
    const ai = fakeAi({
      "gemini-3.1-flash-lite": async () => {
        throw new Error("503 high demand");
      },
      "gemini-3.8-flash": async () => {
        throw new Error("503 high demand");
      },
    });
    await expect(generateWithFallback(ai as never, { contents: "1" }, { now: () => t })).rejects.toThrow("503");
    ai.calls.length = 0;
    await expect(generateWithFallback(ai as never, { contents: "2" }, { now: () => t })).rejects.toThrow();
    expect(ai.calls).toHaveLength(2);
  });
});

describe("helpers", () => {
  beforeEach(() => resetGeminiCooldowns());

  it("recognises quota and busy errors", () => {
    expect(isBusyOrQuotaError(new Error("got status: 429 RESOURCE_EXHAUSTED"))).toBe(true);
    expect(isBusyOrQuotaError(new Error("503 UNAVAILABLE: high demand"))).toBe(true);
    expect(isBusyOrQuotaError(new Error("timed out after 8000 ms"))).toBe(false);
    expect(isBusyOrQuotaError(new Error("400 invalid argument"))).toBe(false);
  });

  it("keeps the given order when nothing is cooling down", () => {
    expect(orderAttempts(FAST_FIRST, Date.now()).map((a) => a.model)).toEqual([
      "gemini-3.1-flash-lite",
      "gemini-3.8-flash",
    ]);
  });

  it("strips JSON code fences", () => {
    expect(stripJsonFences('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripJsonFences('{"a":1}')).toBe('{"a":1}');
  });
});
