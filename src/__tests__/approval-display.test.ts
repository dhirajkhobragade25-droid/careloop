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
