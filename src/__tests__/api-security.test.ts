import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { clearMemoryRateLimits } from "@/lib/api-security";

// Import Route Handlers
import { POST as chatRoute } from "@/app/api/chat/route";
import { POST as liveTokenRoute } from "@/app/api/live-token/route";
import { POST as demoResetRoute } from "@/app/api/demo/reset/route";
import { POST as dailyRoundRoute } from "@/app/api/daily-round/route";
import { POST as updateTargetsRoute } from "@/app/api/patient/update-targets/route";
import { POST as testSuggestionsRoute } from "@/app/api/tests/suggestions/route";
import { POST as reportProcessRoute } from "@/app/api/reports/process/route";
import { POST as prescriptionParseRoute } from "@/app/api/prescription/parse/route";
import { POST as noteRoute } from "@/app/api/note/route";
import { POST as liveToolRoute } from "@/app/api/live-tool/route";
import { POST as liveTurnRoute } from "@/app/api/live-turn/route";
import { POST as agentRunRoute } from "@/app/api/agent/run/route";
import { POST as fixTranslationsRoute } from "@/app/api/admin/fix-translations/route";
import { POST as triageRoute } from "@/app/api/triage/route";
import { POST as weeklyReviewRoute } from "@/app/api/weekly-review/points/route";
import nextConfig from "../../next.config";

function createReq(url: string, body?: unknown, authBearer?: string, extraHeaders: Record<string, string> = {}): NextRequest {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...extraHeaders,
  };
  if (authBearer) {
    headers["authorization"] = `Bearer ${authBearer}`;
  }
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method: "POST",
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("P1 API Security & Header Enforcement Contract", () => {
  beforeEach(() => {
    clearMemoryRateLimits();
  });

  // =========================================================================
  // 1. /api/chat
  // =========================================================================
  describe("/api/chat", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/chat", {
        message: "Hello doctor",
        patientId: "pat-ramesh-kumar",
      });
      const res = await chatRoute(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error).toMatch(/Unauthorized/i);
    });

    it("returns 403 when doctor tries to call patient-only chat endpoint", async () => {
      const req = createReq(
        "http://localhost:3000/api/chat",
        { message: "Hello", patientId: "pat-ramesh-kumar" },
        "mock-token-doctor"
      );
      const res = await chatRoute(req);
      expect(res.status).toBe(403);
    });

    it("returns 403 when patient A tries to chat for patient B", async () => {
      const req = createReq(
        "http://localhost:3000/api/chat",
        { message: "Hello", patientId: "pat-anjali-das" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await chatRoute(req);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toMatch(/only access your own/i);
    });

    it("returns 400 when invalid input is provided (Zod validation)", async () => {
      const req = createReq(
        "http://localhost:3000/api/chat",
        { message: "", patientId: "pat-ramesh-kumar" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await chatRoute(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toMatch(/Invalid input/i);
    });

    it("returns 429 with localized message when rate limit (30/hour) exceeded", async () => {
      // Send 30 allowed requests
      for (let i = 0; i < 30; i++) {
        const req = createReq(
          "http://localhost:3000/api/chat",
          { message: "Test BP 120/80", patientId: "pat-ramesh-kumar", patientLanguage: "Hindi" },
          "mock-token-patient-pat-ramesh-kumar"
        );
        const res = await chatRoute(req);
        expect(res.status).toBe(200);
      }

      // 31st request triggers 429
      const overReq = createReq(
        "http://localhost:3000/api/chat",
        { message: "Test BP 120/80", patientId: "pat-ramesh-kumar", patientLanguage: "Hindi" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const overRes = await chatRoute(overReq);
      expect(overRes.status).toBe(429);
      const overJson = await overRes.json();
      expect(overJson.error).toContain("आपने बहुत अधिक अनुरोध भेजे हैं");
    });
  });

  // =========================================================================
  // 2. /api/live-token
  // =========================================================================
  describe("/api/live-token", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/live-token", {
        patientId: "pat-ramesh-kumar",
      });
      const res = await liveTokenRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when caller patientId does not match token", async () => {
      const req = createReq(
        "http://localhost:3000/api/live-token",
        { patientId: "pat-anjali-das" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await liveTokenRoute(req);
      expect(res.status).toBe(403);
    });

    it("returns 429 with localized message when rate limit (5/hour) exceeded", async () => {
      for (let i = 0; i < 5; i++) {
        const req = createReq(
          "http://localhost:3000/api/live-token",
          { patientId: "pat-ramesh-kumar" },
          "mock-token-patient-pat-ramesh-kumar"
        );
        await liveTokenRoute(req);
      }

      const overReq = createReq(
        "http://localhost:3000/api/live-token",
        { patientId: "pat-ramesh-kumar" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const overRes = await liveTokenRoute(overReq);
      expect(overRes.status).toBe(429);
      const json = await overRes.json();
      expect(json.code).toBe("RATE_LIMITED");
    });
  });

  // =========================================================================
  // 3. /api/demo/reset
  // =========================================================================
  describe("/api/demo/reset", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/demo/reset", {});
      const res = await demoResetRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient tries to call reset", async () => {
      const req = createReq(
        "http://localhost:3000/api/demo/reset",
        {},
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await demoResetRoute(req);
      expect(res.status).toBe(403);
    });

    it("returns 403 when non-demo doctor tries to call reset", async () => {
      const req = createReq(
        "http://localhost:3000/api/demo/reset",
        {},
        "mock-token-doctor-nondemo"
      );
      const res = await demoResetRoute(req);
      expect(res.status).toBe(403);
    });

    it("returns 429 when reset rate limit (10/day) is exceeded", async () => {
      for (let i = 0; i < 10; i++) {
        const req = createReq("http://localhost:3000/api/demo/reset", {}, "mock-token-doctor");
        await demoResetRoute(req);
      }

      const overReq = createReq("http://localhost:3000/api/demo/reset", {}, "mock-token-doctor");
      const overRes = await demoResetRoute(overReq);
      expect(overRes.status).toBe(429);
    });
  });

  // =========================================================================
  // 4. /api/daily-round
  // =========================================================================
  describe("/api/daily-round", () => {
    it("returns 401 when unauthenticated and missing cron secret", async () => {
      const req = createReq("http://localhost:3000/api/daily-round", {});
      const res = await dailyRoundRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient tries to call daily-round", async () => {
      const req = createReq(
        "http://localhost:3000/api/daily-round",
        {},
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await dailyRoundRoute(req);
      expect(res.status).toBe(403);
    });

    it("allows execution when valid CRON_SECRET header is supplied", async () => {
      const oldSecret = process.env.CRON_SECRET;
      process.env.CRON_SECRET = "test-secret-careloop";
      try {
        const req = createReq(
          "http://localhost:3000/api/daily-round",
          {},
          undefined,
          { "x-cron-secret": "test-secret-careloop" }
        );
        const res = await dailyRoundRoute(req);
        expect(res.status).toBe(200);
      } finally {
        process.env.CRON_SECRET = oldSecret;
      }
    });
  });

  // =========================================================================
  // 5. /api/patient/update-targets
  // =========================================================================
  describe("/api/patient/update-targets", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/patient/update-targets", {
        patientId: "pat-ramesh-kumar",
        targets: { bp_systolic: 130 },
      });
      const res = await updateTargetsRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient tries to update targets", async () => {
      const req = createReq(
        "http://localhost:3000/api/patient/update-targets",
        { patientId: "pat-ramesh-kumar", targets: { bp_systolic: 130 } },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await updateTargetsRoute(req);
      expect(res.status).toBe(403);
    });

    it("returns 400 when invalid target values are supplied", async () => {
      const req = createReq(
        "http://localhost:3000/api/patient/update-targets",
        { patientId: "pat-ramesh-kumar", targets: { bp_systolic: 99999 } },
        "mock-token-doctor"
      );
      const res = await updateTargetsRoute(req);
      expect(res.status).toBe(400);
    });
  });

  // =========================================================================
  // 6. /api/tests/suggestions
  // =========================================================================
  describe("/api/tests/suggestions", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/tests/suggestions", {
        patient: { id: "pat-ramesh-kumar" },
      });
      const res = await testSuggestionsRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient tries to request test suggestions", async () => {
      const req = createReq(
        "http://localhost:3000/api/tests/suggestions",
        { patient: { id: "pat-ramesh-kumar" } },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await testSuggestionsRoute(req);
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // 7. /api/reports/process
  // =========================================================================
  describe("/api/reports/process", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/reports/process", {
        patientId: "pat-ramesh-kumar",
        fileDataUrl: "data:image/jpeg;base64,123",
      });
      const res = await reportProcessRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient A tries to process report for patient B", async () => {
      const req = createReq(
        "http://localhost:3000/api/reports/process",
        { patientId: "pat-anjali-das", fileDataUrl: "data:image/jpeg;base64,123" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await reportProcessRoute(req);
      expect(res.status).toBe(403);
    });

    it("returns 400 when missing required fileDataUrl", async () => {
      const req = createReq(
        "http://localhost:3000/api/reports/process",
        { patientId: "pat-ramesh-kumar" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await reportProcessRoute(req);
      expect(res.status).toBe(400);
    });
  });

  // =========================================================================
  // 8. /api/prescription/parse
  // =========================================================================
  describe("/api/prescription/parse", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/prescription/parse", {
        prescriptionText: "Telmisartan 40mg OD",
      });
      const res = await prescriptionParseRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 400 when prescriptionText is empty", async () => {
      const req = createReq(
        "http://localhost:3000/api/prescription/parse",
        { prescriptionText: "" },
        "mock-token-doctor"
      );
      const res = await prescriptionParseRoute(req);
      expect(res.status).toBe(400);
    });
  });

  // =========================================================================
  // 9. /api/note
  // =========================================================================
  describe("/api/note", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/note", {
        note: "Took morning medicine",
        patientId: "pat-ramesh-kumar",
      });
      const res = await noteRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient A submits note for patient B", async () => {
      const req = createReq(
        "http://localhost:3000/api/note",
        { note: "Took morning medicine", patientId: "pat-anjali-das" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await noteRoute(req);
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // 10. /api/live-tool & /api/live-turn
  // =========================================================================
  describe("/api/live-tool & /api/live-turn", () => {
    it("live-tool returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/live-tool", {
        patientId: "pat-ramesh-kumar",
        toolName: "get_today_plan",
      });
      const res = await liveToolRoute(req);
      expect(res.status).toBe(401);
    });

    it("live-turn returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/live-turn", {
        patientId: "pat-ramesh-kumar",
        transcript: "Hello CareLoop",
      });
      const res = await liveTurnRoute(req);
      expect(res.status).toBe(401);
    });

    it("live-tool returns 403 for mismatched patient token", async () => {
      const req = createReq(
        "http://localhost:3000/api/live-tool",
        { patientId: "pat-anjali-das", toolName: "get_today_plan" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await liveToolRoute(req);
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // 11. /api/agent/run
  // =========================================================================
  describe("/api/agent/run", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/agent/run", {});
      const res = await agentRunRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient calls agent/run", async () => {
      const req = createReq(
        "http://localhost:3000/api/agent/run",
        {},
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await agentRunRoute(req);
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // 12. /api/triage
  // =========================================================================
  describe("/api/triage", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/triage", {});
      const res = await triageRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient calls triage across all patients without patientId", async () => {
      const req = createReq(
        "http://localhost:3000/api/triage",
        {},
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await triageRoute(req);
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // 13. /api/weekly-review/points
  // =========================================================================
  describe("/api/weekly-review/points", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = createReq("http://localhost:3000/api/weekly-review/points", {
        facts: ["BP stable"],
      });
      const res = await weeklyReviewRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when patient A requests points for patient B", async () => {
      const req = createReq(
        "http://localhost:3000/api/weekly-review/points",
        { facts: ["BP stable"], patientId: "pat-anjali-das" },
        "mock-token-patient-pat-ramesh-kumar"
      );
      const res = await weeklyReviewRoute(req);
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // 14. SECURITY HEADERS IN NEXT.CONFIG CONTRACT
  // =========================================================================
  describe("next.config Security Headers Contract", () => {
    it("configures HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, and CSP", async () => {
      expect(typeof nextConfig.headers).toBe("function");
      const headersConfig = await nextConfig.headers!();
      expect(headersConfig.length).toBeGreaterThan(0);

      const rootHeaders = headersConfig[0].headers;
      const headerMap = new Map(rootHeaders.map((h: { key: string; value: string }) => [h.key, h.value]));

      // 1. Strict-Transport-Security (HSTS)
      expect(headerMap.get("Strict-Transport-Security")).toContain("max-age=");

      // 2. X-Frame-Options DENY
      expect(headerMap.get("X-Frame-Options")).toBe("DENY");

      // 3. X-Content-Type-Options nosniff
      expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");

      // 4. Referrer-Policy strict-origin-when-cross-origin
      expect(headerMap.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");

      // 5. Permissions-Policy
      const permPolicy = headerMap.get("Permissions-Policy");
      expect(permPolicy).toContain("microphone=(self)");
      expect(permPolicy).toContain("camera=()");
      expect(permPolicy).toContain("geolocation=()");

      // 6. Content-Security-Policy
      const csp = headerMap.get("Content-Security-Policy");
      expect(csp).toBeDefined();
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("https://apis.google.com");
      expect(csp).toContain("https://fonts.googleapis.com");
      expect(csp).toContain("wss://generativelanguage.googleapis.com");
      expect(csp).toContain("blob:");
      expect(csp).toContain("data:");
    });
  });
});
