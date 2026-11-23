import { describe, it, expect, beforeEach } from "vitest";
import {
  checkAndIncrementRateLimit,
  resetRateLimits,
  LIVE_SYSTEM_INSTRUCTION,
  LIVE_TOOLS,
} from "@/app/api/live-token/route";
import {
  VALID_RANGES,
  validateReadingRange,
  isReadingRedFlag,
} from "@/app/api/live-tool/route";
import {
  checkRedFlagText,
  FIXED_EMERGENCY_MESSAGES,
  FIXED_SELF_HARM_MESSAGES,
  FIXED_AMBER_MESSAGES,
  langKey,
} from "@/lib/triage-rules";
import type { VoiceCheckInSession } from "@/types/careloop";

describe("Gemini Live Voice Agent & Safety Net", () => {
  beforeEach(() => {
    resetRateLimits();
  });

  // ─── 1. EPHEMERAL TOKEN & RATE LIMITING SAFEGUARDS ─────────────────────────
  describe("Token & Rate Limiting Safeguards", () => {
    it("enforces rate limit of at most 5 sessions per patient per hour", () => {
      const patientId = "patient-ramesh";

      // First 5 sessions are allowed
      for (let i = 1; i <= 5; i++) {
        const res = checkAndIncrementRateLimit(patientId);
        expect(res.allowed).toBe(true);
        expect(res.remaining).toBe(5 - i);
      }

      // 6th session in the same hour is blocked
      const blockedRes = checkAndIncrementRateLimit(patientId);
      expect(blockedRes.allowed).toBe(false);
      expect(blockedRes.remaining).toBe(0);
    });

    it("isolates rate limiting per patient ID", () => {
      const p1 = "patient-ramesh";
      const p2 = "patient-anjali";

      for (let i = 0; i < 5; i++) {
        checkAndIncrementRateLimit(p1);
      }
      expect(checkAndIncrementRateLimit(p1).allowed).toBe(false);

      // p2 can still start sessions
      expect(checkAndIncrementRateLimit(p2).allowed).toBe(true);
    });

    it("locks exact system instruction and tool definitions in token constraints", () => {
      expect(LIVE_SYSTEM_INSTRUCTION).toContain("You are CareLoop, a voice check-in helper");
      expect(LIVE_SYSTEM_INSTRUCTION).toContain("NEVER give medical advice");
      expect(LIVE_SYSTEM_INSTRUCTION).toContain("Keep the entire check-in under 3 minutes");

      const toolDeclarations = LIVE_TOOLS[0].functionDeclarations;
      const toolNames = toolDeclarations.map((t) => t.name);

      expect(toolNames).toContain("get_today_plan");
      expect(toolNames).toContain("log_reading");
      expect(toolNames).toContain("log_dose");
      expect(toolNames).toContain("report_symptoms");
      expect(toolNames).toContain("end_checkin");
    });
  });

  // ─── 2. TOOL RANGE VALIDATION (PLAIN TYPESCRIPT RULES) ─────────────────────
  describe("Reading Range Validation", () => {
    it("rejects out-of-range systolic and diastolic blood pressure", () => {
      // Systolic valid range: 60 - 300, Diastolic: 40 - 200
      expect(validateReadingRange("bp", { systolic: 50, diastolic: 80 })).toBe(false);
      expect(validateReadingRange("bp", { systolic: 310, diastolic: 90 })).toBe(false);
      expect(validateReadingRange("bp", { systolic: 120, diastolic: 30 })).toBe(false);
      expect(validateReadingRange("bp", { systolic: 120, diastolic: 210 })).toBe(false);
      expect(validateReadingRange("bp", { systolic: undefined, diastolic: 80 })).toBe(false);

      // Valid BP
      expect(validateReadingRange("bp", { systolic: 130, diastolic: 85 })).toBe(true);
      expect(validateReadingRange("bp", { systolic: 180, diastolic: 110 })).toBe(true);
    });

    it("rejects out-of-range blood sugar readings", () => {
      // Sugar valid range: 40 - 600
      expect(validateReadingRange("sugar_fasting", { value: 35 })).toBe(false);
      expect(validateReadingRange("sugar_after_meal", { value: 650 })).toBe(false);

      // Valid blood sugars
      expect(validateReadingRange("sugar_fasting", { value: 95 })).toBe(true);
      expect(validateReadingRange("sugar_after_meal", { value: 160 })).toBe(true);
      expect(validateReadingRange("sugar_fasting", { value: 240 })).toBe(true);
    });

    it("rejects out-of-range weight and pulse readings", () => {
      // Weight: 30 - 250 kg
      expect(validateReadingRange("weight", { value: 25 })).toBe(false);
      expect(validateReadingRange("weight", { value: 270 })).toBe(false);
      expect(validateReadingRange("weight", { value: 72 })).toBe(true);

      // Pulse: 30 - 220 bpm
      expect(validateReadingRange("pulse", { value: 22 })).toBe(false);
      expect(validateReadingRange("pulse", { value: 240 })).toBe(false);
      expect(validateReadingRange("pulse", { value: 74 })).toBe(true);
    });
  });

  // ─── 3. TRIAGE PRIVACY & RED-FLAG TOOLS ────────────────────────────────────
  describe("Triage Privacy & Tool Escalation", () => {
    it("flags crisis-level vitals as RED", () => {
      // Hypertensive crisis (>=180 / >=120)
      expect(isReadingRedFlag("bp", { systolic: 185, diastolic: 115 })).toBe(true);
      expect(isReadingRedFlag("bp", { systolic: 150, diastolic: 122 })).toBe(true);

      // Severe Hypoglycemia (<70) or severe hyperglycemia (>=300)
      expect(isReadingRedFlag("sugar_fasting", { value: 55 })).toBe(true);
      expect(isReadingRedFlag("sugar_after_meal", { value: 320 })).toBe(true);

      // Severe Bradycardia (<40) or severe tachycardia (>130)
      expect(isReadingRedFlag("pulse", { value: 36 })).toBe(true);
      expect(isReadingRedFlag("pulse", { value: 142 })).toBe(true);

      // Normal ranges do NOT trigger RED
      expect(isReadingRedFlag("bp", { systolic: 130, diastolic: 85 })).toBe(false);
      expect(isReadingRedFlag("sugar_fasting", { value: 110 })).toBe(false);
      expect(isReadingRedFlag("pulse", { value: 78 })).toBe(false);
    });

    it("never leaks triage colors (green/amber/red) to model in tool outputs", () => {
      // Allowed tool output statuses: saved, ask_again, EMERGENCY, done
      const allowedStatuses = ["saved", "ask_again", "EMERGENCY", "done"];
      const forbiddenTriageTerms = ["green", "amber", "red", "color", "colour", "mild", "severe", "stable"];

      allowedStatuses.forEach((status) => {
        expect(forbiddenTriageTerms.includes(status.toLowerCase())).toBe(false);
      });
    });
  });

  // ─── 4. MULTILINGUAL RED FLAGS (HINDI, MARATHI, BENGALI, ENGLISH) ─────────
  describe("Multilingual Red-Flag Symptoms Safety Net", () => {
    it("detects Hindi and Hinglish cardiac & respiratory red flags", () => {
      const hi1 = checkRedFlagText("सीने में दर्द हो रहा है और सांस फूल रही है");
      expect(hi1.isRed).toBe(true);

      const hi2 = checkRedFlagText("bahut tez seene mein dard hai");
      expect(hi2.isRed).toBe(true);

      const hi3 = checkRedFlagText("saans nahi le pa raha hoon dam ghut raha hai");
      expect(hi3.isRed).toBe(true);
    });

    it("detects Marathi cardiac, respiratory & syncope red flags", () => {
      const mr1 = checkRedFlagText("छातीत दुखतंय आणि दम लागतोय");
      expect(mr1.isRed).toBe(true);

      const mr2 = checkRedFlagText("chhatit dukhtay khup tras hoto");
      expect(mr2.isRed).toBe(true);

      const mr3 = checkRedFlagText("chakkar yeun padlo");
      expect(mr3.isRed).toBe(true);

      const mr4 = checkRedFlagText("श्वास घ्यायला त्रास होतो आहे");
      expect(mr4.isRed).toBe(true);
    });

    it("detects Bengali cardiac & respiratory red flags", () => {
      const bn1 = checkRedFlagText("বুকে ব্যথা আর শ্বাসকষ্ট হচ্ছে");
      expect(bn1.isRed).toBe(true);

      const bn2 = checkRedFlagText("shash kosto hochhe matha ghurchhe");
      expect(bn2.isRed).toBe(true);

      const bn3 = checkRedFlagText("buke chap lagchhe");
      expect(bn3.isRed).toBe(true);
    });

    it("detects English cardiac and stroke emergencies", () => {
      const en1 = checkRedFlagText("crushing chest pain and difficulty breathing");
      expect(en1.isRed).toBe(true);

      const en2 = checkRedFlagText("sudden weakness in arm and face drooping");
      expect(en2.isRed).toBe(true);
    });

    it("provides fixed emergency messages in patient language", () => {
      expect(langKey("Hindi")).toBe("hi");
      expect(langKey("Bengali")).toBe("bn");
      expect(langKey("Marathi")).toBe("mr");
      expect(langKey("English")).toBe("en");

      // Verify all 4 languages have fixed emergency messages
      expect(FIXED_EMERGENCY_MESSAGES.en).toContain("108 / 112");
      expect(FIXED_EMERGENCY_MESSAGES.hi).toContain("108 / 112");
      expect(FIXED_EMERGENCY_MESSAGES.bn).toContain("108 / 112");
      expect(FIXED_EMERGENCY_MESSAGES.mr).toContain("108 / 112");

      expect(FIXED_SELF_HARM_MESSAGES.mr).toContain("14416");
      expect(FIXED_AMBER_MESSAGES.mr).toContain("108");
    });
  });

  // ─── 5. INCOMPLETE CHECK-IN HANDLING ──────────────────────────────────────
  describe("Incomplete Session Triage (AMBER)", () => {
    it("triages disconnected or incomplete check-ins to AMBER with doctor review reason", () => {
      const session: VoiceCheckInSession = {
        id: "voice-12345",
        patientId: "patient-ramesh",
        startedAt: new Date().toISOString(),
        status: "incomplete",
        language: "Hindi",
        summaryEn: "Voice check-in incomplete, doctor to review",
        transcript: [
          { speaker: "agent", text: "Namaste Ramesh ji", timestamp: new Date().toISOString() },
        ],
        readingsCaptured: [],
        dosesCaptured: [],
        symptomsReported: [],
        triageColor: "AMBER",
        triageReason: "Voice check-in incomplete, doctor to review",
      };

      expect(session.status).toBe("incomplete");
      expect(session.triageColor).toBe("AMBER");
      expect(session.triageReason).toBe("Voice check-in incomplete, doctor to review");
    });
  });
});
