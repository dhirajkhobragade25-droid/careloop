import { describe, it, expect } from "vitest";
import { cleanReasonList, isRuleTextNotPatientWords } from "@/lib/approval-display";

describe("Approval card display", () => {
  it("lists each reason once and drops the RED FLAG prefix", () => {
    const stored =
      'RED FLAG: Red-flag symptom detected: "shortness of breath" (breathing). Immediate emergency evaluation required.; ' +
      'Red-flag symptom detected: "orthopnea" (breathing). Immediate emergency evaluation required.; ' +
      'Red-flag symptom detected: "shortness of breath" (breathing). Immediate emergency evaluation required.; ' +
      'Severe presentation: "severe dizziness". Immediate medical attention required.; ' +
      'Severe presentation: "severe dizziness". Immediate medical attention required.';
    const list = cleanReasonList(stored);
    expect(list).toHaveLength(3);
    expect(list[0].startsWith("Red-flag symptom detected")).toBe(true);
  });

  it("recognises rule text stored where the patient's words should be", () => {
    expect(isRuleTextNotPatientWords('Red-flag symptom detected: "shortness of breath"')).toBe(true);
    expect(isRuleTextNotPatientWords("I have been breathless since last night")).toBe(false);
    expect(isRuleTextNotPatientWords("")).toBe(false);
  });
});

import { isStillTranslating } from "@/lib/approval-display";

describe("Doctor never sees 'Translating…' forever", () => {
  const now = Date.parse("2026-11-26T12:00:00Z");
  it("shows Translating only while pending, without English, for under two minutes", () => {
    expect(isStillTranslating({ translationPending: true, timestamp: "2026-11-26T11:59:30Z" }, now)).toBe(true);
    expect(isStillTranslating({ translationPending: true, timestamp: "2026-11-26T11:50:00Z" }, now)).toBe(false);
    expect(isStillTranslating({ translationPending: true, englishText: "My feet are swollen", timestamp: "2026-11-26T11:59:30Z" }, now)).toBe(false);
    expect(isStillTranslating({ translationPending: false, timestamp: "2026-11-26T11:59:30Z" }, now)).toBe(false);
    expect(isStillTranslating({ translationPending: true, createdAt: now - 10_000 }, now)).toBe(true);
  });
});
