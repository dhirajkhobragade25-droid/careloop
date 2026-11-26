import { describe, it, expect, vi, beforeEach } from "vitest";
import { checkRedFlagText, formatCleanReason } from "@/lib/triage-rules";
import { translateOfflineFallback } from "@/lib/translation-offline";
import { translatePatientToEnglish, translateDoctorToPatient } from "@/lib/translation";
import { triagePatient, TriageInput } from "@/lib/triage";
import { priyaSharma } from "@/lib/seed-data";

// ─── 1. TEST THE 7 TEST MESSAGES (PURE CODE / LAYER 1 TRIAGE) ─────────────────
describe("Patient → Doctor 7 Test Messages Verification", () => {
  it('1. "सीने में दर्द हो रहा है और सांस फूल रही है" (Hindi, Devanagari) → expect RED', () => {
    const res = checkRedFlagText("सीने में दर्द हो रहा है और सांस फूल रही है");
    expect(res.isRed).toBe(true);
    expect(res.ruleId).toMatch(/RED-CHEST-PAIN|RED-BREATHING/);
    const trans = translateOfflineFallback("सीने में दर्द हो रहा है और सांस फूल रही है", "Hindi");
    expect(trans.englishText.toLowerCase()).toContain("chest pain");
    expect(trans.detectedLanguage).toBe("Hindi");
  });

  it('2. "seene mein dard aur saans phool rahi hai" (Hindi, Roman) → expect RED', () => {
    const res = checkRedFlagText("seene mein dard aur saans phool rahi hai");
    expect(res.isRed).toBe(true);
    expect(res.ruleId).toMatch(/RED-CHEST-PAIN|RED-BREATHING/);
    const trans = translateOfflineFallback("seene mein dard aur saans phool rahi hai", "Hindi");
    expect(trans.englishText.toLowerCase()).toContain("chest pain");
    expect(trans.detectedLanguage).toBe("Hindi");
  });

  it('3. "pair mein bahut sujan hai" (Hinglish) → expect at least AMBER', () => {
    const res = checkRedFlagText("pair mein bahut sujan hai", false);
    expect(res.isAmber).toBe(true);
    expect(res.ruleId).toBe("AMBER-SWELLING");
    const trans = translateOfflineFallback("pair mein bahut sujan hai", "Hindi");
    expect(trans.englishText.toLowerCase()).toContain("swelling");
    expect(trans.detectedLanguage).toBe("Hindi");
  });

  it('4. "मला चक्कर येते आहे" (Marathi) → expect at least AMBER', () => {
    const res = checkRedFlagText("मला चक्कर येते आहे");
    expect(res.isAmber).toBe(true);
    expect(res.ruleId).toBe("AMBER-DIZZINESS");
    const trans = translateOfflineFallback("मला चक्कर येते आहे", "Marathi");
    expect(trans.englishText.toLowerCase()).toContain("dizzy");
    expect(trans.detectedLanguage).toBe("Marathi");
  });

  it('5. "আমার পেটে খুব ব্যথা হচ্ছে" (Bengali script) → expect at least AMBER', () => {
    const res = checkRedFlagText("আমার পেটে খুব ব্যথা হচ্ছে", false, false);
    expect(res.isAmber).toBe(true);
    expect(res.ruleId).toBe("AMBER-ABDOMINAL-PAIN");
    const trans = translateOfflineFallback("আমার পেটে খুব ব্যথা হচ্ছে", "Bengali");
    expect(trans.englishText.toLowerCase()).toContain("stomach pain");
    expect(trans.detectedLanguage).toBe("Bengali");
  });

  it('6. "aaj dawai le li, sab theek hai" (Hinglish) → expect GREEN', () => {
    const res = checkRedFlagText("aaj dawai le li, sab theek hai");
    expect(res.isRed).toBe(false);
    expect(res.isAmber).toBeFalsy();
    const trans = translateOfflineFallback("aaj dawai le li, sab theek hai", "Hindi");
    expect(trans.englishText.toLowerCase()).toContain("took medicine");
    expect(trans.detectedLanguage).toBe("Hindi");

    // Full triagePatient check on stable patient
    const mockData: TriageInput = {
      patientId: priyaSharma.patient.id,
      conditions: priyaSharma.patient.conditions,
      targets: priyaSharma.patient.targets,
      language: priyaSharma.patient.language,
      readings: priyaSharma.readings,
      doses: priyaSharma.doses,
      notes: priyaSharma.notes,
      lastCheckIn: new Date().toISOString(),
      chatMessages: [
        {
          id: "m1",
          patientId: priyaSharma.patient.id,
          sender: "patient",
          text: "aaj dawai le li, sab theek hai",
          originalText: "aaj dawai le li, sab theek hai",
          englishText: "Took medicine today, everything is fine.",
          timestamp: new Date().toISOString(),
        },
      ],
    };
    const triage = triagePatient(mockData);
    expect(triage.colour).toBe("GREEN");
  });

  it('7. "I took my medicines today" (English) → expect GREEN, no translation needed', () => {
    const res = checkRedFlagText("I took my medicines today");
    expect(res.isRed).toBe(false);
    expect(res.isAmber).toBeFalsy();
    const trans = translateOfflineFallback("I took my medicines today", "English");
    expect(trans.englishText).toBe("I took my medicines today");
    expect(trans.detectedLanguage).toBe("English");
    expect(trans.translationError).toBe(false);

    const mockData: TriageInput = {
      patientId: priyaSharma.patient.id,
      conditions: priyaSharma.patient.conditions,
      targets: priyaSharma.patient.targets,
      language: priyaSharma.patient.language,
      readings: priyaSharma.readings,
      doses: priyaSharma.doses,
      notes: priyaSharma.notes,
      lastCheckIn: new Date().toISOString(),
      chatMessages: [
        {
          id: "m2",
          patientId: priyaSharma.patient.id,
          sender: "patient",
          text: "I took my medicines today",
          originalText: "I took my medicines today",
          englishText: "I took my medicines today",
          timestamp: new Date().toISOString(),
        },
      ],
    };
    const triage = triagePatient(mockData);
    expect(triage.colour).toBe("GREEN");
  });
});

// ─── 2. TEST CLEAN REASONS (NO RAW RULE CODES EXPOSED) ────────────────────────
describe("Clean Reasons Formatting (No Raw Rule Codes)", () => {
  it("formats emergency and amber reasons without exposing rule IDs", () => {
    expect(formatCleanReason({ ruleId: "RED-BREATHING", text: 'Red-flag symptom detected: "saans phool rahi" (breathing)', source: "ESC 2021" }))
      .toBe("Breathlessness: 'saans phool rahi' · ESC 2021");

    expect(formatCleanReason({ ruleId: "AMBER-SWELLING", text: "Leg swelling / edema reported", source: "CareLoop safety rule" }))
      .toBe("Leg swelling / edema reported · CareLoop safety rule");

    expect(formatCleanReason({ ruleId: "AMBER-DIZZINESS", text: "Dizziness reported", source: "CareLoop safety rule" }))
      .toBe("Dizziness reported (potential medication side effect) · CareLoop safety rule");

    expect(formatCleanReason({ ruleId: "AMBER-UNTRANSLATED", text: "Untranslated message, doctor to review", source: "CareLoop safety rule" }))
      .toBe("Untranslated message, doctor to review · CareLoop safety rule");

    // Strips any raw rule codes like (RED-BREATHING) or AMBER-BP-AVG
    expect(formatCleanReason({ text: "Emergency red flag: severe shortness of breath with orthopnea (RED-BREATHING)" }))
      .not.toContain("RED-BREATHING");
  });
});

// ─── 3. TEST GEMINI FAILURE FALLBACK (MOCKED GEMINI FAILURE) ─────────────────
describe("Mocked Gemini Failure Fallback", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("native-script emergency message is still flagged RED even when Gemini fails", async () => {
    // Plain code Layer 1 check works completely offline with zero AI
    const res = checkRedFlagText("सीने में दर्द हो रहा है और सांस फूल रही है");
    expect(res.isRed).toBe(true);

    const bengaliRes = checkRedFlagText("আমার পেটে খুব ব্যথা হচ্ছে");
    expect(bengaliRes.isAmber).toBe(true);
  });

  it("an untranslated non-English message shows AMBER 'Untranslated message, doctor to review' with 'Translating…'", async () => {
    // When a non-English message cannot be translated by AI and has no offline dictionary match:
    const untranslatedText = "अचानक अजीब सा लग रहा है कुछ समझ नहीं आ रहा";
    const offlineTrans = translateOfflineFallback(untranslatedText, "Hindi");
    expect(offlineTrans.englishText).toBe("Translating…");
    expect(offlineTrans.translationPending).toBe(true);

    // Patient with this untranslated message must turn AMBER
    const mockPatientData: TriageInput = {
      patientId: priyaSharma.patient.id,
      conditions: priyaSharma.patient.conditions,
      targets: priyaSharma.patient.targets,
      language: priyaSharma.patient.language,
      readings: priyaSharma.readings,
      doses: priyaSharma.doses,
      notes: priyaSharma.notes,
      lastCheckIn: new Date().toISOString(),
      chatMessages: [
        {
          id: "m-untranslated",
          patientId: priyaSharma.patient.id,
          sender: "patient",
          text: untranslatedText,
          originalText: untranslatedText,
          englishText: "Translating…",
          translationPending: true,
          translationError: true,
          timestamp: new Date().toISOString(),
        },
      ],
    };

    const triage = triagePatient(mockPatientData);
    expect(triage.colour).toBe("AMBER");
    const untranslatedReason = triage.reasons.find((r) => r.ruleId === "AMBER-UNTRANSLATED");
    expect(untranslatedReason).toBeDefined();
    expect(untranslatedReason?.text).toBe("Untranslated message, doctor to review");
  });

  it("doctor reply fallback: exact translations for the fixed reply buttons", async () => {
    // Gemini is unavailable in tests, so these come from the fixed table
    const hindiReply = await translateDoctorToPatient("Please come to the clinic tomorrow.", "Hindi");
    expect(hindiReply.translatedText).toContain("क्लिनिक");
    expect(hindiReply.translationError).toBe(false);

    const bengaliReply = await translateDoctorToPatient("You can take it.", "Bengali");
    expect(bengaliReply.translatedText).toContain("নিতে পারেন");

    const marathiReply = await translateDoctorToPatient("Please come to the clinic tomorrow.", "Marathi");
    expect(marathiReply.translatedText).toContain("क्लिनिकला");

    const dated = await translateDoctorToPatient("Please come to the clinic on 2026-12-01 for a check-up.", "Bengali");
    expect(dated.translatedText).toContain("2026-12-01");
    expect(dated.translationError).toBe(false);
  });

  it("doctor reply fallback never guesses other text: it stays English and is flagged", async () => {
    // A guessed phrase could change the doctor's meaning (e.g. turn "stop metformin" into "come to clinic")
    const free = await translateDoctorToPatient("Stop metformin for two days and check sugar twice daily.", "Marathi");
    expect(free.translatedText).toBe("Stop metformin for two days and check sugar twice daily.");
    expect(free.translationError).toBe(true);
  });
});
