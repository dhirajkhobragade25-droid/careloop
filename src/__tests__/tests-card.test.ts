import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  generateCodeTestSuggestions,
  combineCodeAndGeminiSuggestions,
  filterTestSuggestionText,
  isTestAbnormal,
  TEST_INTERVAL_CONFIG,
} from "@/lib/test-rules";
import { WeeklySummarySheet } from "@/components/patient/WeeklySummarySheet";
import {
  Patient,
  LabTest,
  Medicine,
  MedChange,
} from "@/types/careloop";
import {
  rameshKumar,
  mohammedIqbal,
  anjaliDas,
  sunitaDevi,
  priyaSharma,
} from "@/lib/seed-data";

describe("A6: Plain TypeScript Test Intervals & Code Rules (Safety Floor)", () => {
  // The seed patients' test dates are relative to today (getPastDate), so the
  // reference date must be today too. A fixed date here made "3 weeks ago"
  // drift to "2 weeks ago" a few days after it was written.
  const refDate = new Date();

  it("config table defines intervals and sources for all 5 guideline test types", () => {
    const keys = TEST_INTERVAL_CONFIG.map((c) => c.testKey);
    expect(keys).toContain("hba1c");
    expect(keys).toContain("egfr_creatinine");
    expect(keys).toContain("urine_acr");
    expect(keys).toContain("potassium");
    expect(keys).toContain("lipid_profile");
    expect(keys).toContain("ecg");

    // Check ADA 2026 citation for HbA1c
    const hba1c = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "hba1c");
    expect(hba1c?.source).toContain("ADA");

    // Check ESC Heart Failure citation for Potassium
    const pot = TEST_INTERVAL_CONFIG.find((c) => c.testKey === "potassium");
    expect(pot?.source).toContain("ESC Heart Failure");
  });

  it("places tests never done before into 'May be needed at the next blood draw' with 'no previous result recorded'", () => {
    // Anjali Das: Diabetes + Hypertension, but urine ACR and ECG are never recorded
    const suggestions = generateCodeTestSuggestions(
      anjaliDas.patient,
      anjaliDas.tests,
      anjaliDas.medicines,
      [],
      refDate
    );

    const nextDraw = suggestions.find((g) => g.group === "next_blood_draw")!;
    expect(nextDraw).toBeDefined();

    const uacr = nextDraw.items.find((it) => it.testName.includes("Urine Albumin"));
    expect(uacr).toBeDefined();
    expect(uacr?.lineText).toContain("may be needed at the next blood draw");
    expect(uacr?.lineText).toContain("Possible reason: no previous result recorded");

    const ecg = nextDraw.items.find((it) => it.testName.includes("ECG"));
    expect(ecg).toBeDefined();
    expect(ecg?.lineText).toContain("may be needed at the next blood draw");
    expect(ecg?.lineText).toContain("Possible reason: no previous result recorded");
  });

  it("CRITICAL SAFETY RULE: An abnormal latest result is NEVER placed in 'Done recently: repeat may not be needed yet'", () => {
    // Mohammed Iqbal: Heart Failure patient with latest Potassium 5.4 mmol/L (abnormal/high)
    const suggestions = generateCodeTestSuggestions(
      mohammedIqbal.patient,
      mohammedIqbal.tests,
      mohammedIqbal.medicines,
      [],
      refDate
    );

    const recentlyDone = suggestions.find((g) => g.group === "recently_done")!;
    const thisWeek = suggestions.find((g) => g.group === "this_week")!;

    // Must NOT be in recently_done!
    const inRecentlyDone = recentlyDone.items.find((it) => it.testName.includes("Potassium"));
    expect(inRecentlyDone).toBeUndefined();

    // MUST be in this_week with value and date as the reason!
    const inThisWeek = thisWeek.items.find((it) => it.testName.includes("Potassium"));
    expect(inThisWeek).toBeDefined();
    expect(inThisWeek?.lineText).toContain("Serum Potassium may be needed this week");
    expect(inThisWeek?.lineText).toContain("5.4 mmol/L");
    expect(inThisWeek?.isAbnormal).toBe(true);
  });

  it("places recently normal tests within guideline interval into 'Done recently: repeat may not be needed yet'", () => {
    // Priya Sharma: Lipid profile done 3 weeks ago (21 days ago) and normal
    const suggestions = generateCodeTestSuggestions(
      priyaSharma.patient,
      priyaSharma.tests,
      priyaSharma.medicines,
      [],
      refDate
    );

    const recentlyDone = suggestions.find((g) => g.group === "recently_done")!;
    const lipid = recentlyDone.items.find((it) => it.testName.includes("Lipid"));

    expect(lipid).toBeDefined();
    expect(lipid?.lineText).toContain("Lipid profile done 3 weeks ago and normal");
    expect(lipid?.lineText).toContain("Repeat may not be needed yet");
    expect(lipid?.lineText).toContain("Possible reason: recently normal");
  });

  it("places overdue tests into 'May be needed at the next blood draw'", () => {
    // Ramesh Kumar: Urine ACR done 14 months ago (> 365 days)
    const suggestions = generateCodeTestSuggestions(
      rameshKumar.patient,
      rameshKumar.tests,
      rameshKumar.medicines,
      [],
      refDate
    );

    const nextDraw = suggestions.find((g) => g.group === "next_blood_draw")!;
    const uacr = nextDraw.items.find((it) => it.testName.includes("Urine Albumin"));

    expect(uacr).toBeDefined();
    expect(uacr?.lineText).toContain("may be needed at the next blood draw");
    expect(uacr?.lineText).toContain("Possible reason: last ACR was");
  });
});

describe("A6: Fixed Cautious Wording Safety Filter", () => {
  it("approves lines with fixed required phrasing ('may be needed' and 'possible reason')", () => {
    const line1 =
      "HbA1c may be needed at the next blood draw. Possible reason: last HbA1c was 5 months ago.";
    const line2 =
      "Lipid profile done 3 weeks ago and normal. Repeat may not be needed yet. Possible reason: recently normal (ADA 2026).";

    expect(filterTestSuggestionText(line1).isSafe).toBe(true);
    expect(filterTestSuggestionText(line2).isSafe).toBe(true);
  });

  it("drops any line using forbidden imperative words: 'order', 'must', 'required', 'prescribe'", () => {
    const badLines = [
      "Doctor must order HbA1c immediately.",
      "Serum potassium is required this week.",
      "Order a 12-lead ECG right now.",
      "Mandatory urine ACR test needed.",
      "Start medication and prescribe statin.",
    ];

    for (const line of badLines) {
      const result = filterTestSuggestionText(line);
      expect(result.isSafe).toBe(false);
      expect(result.violation).toMatch(/Forbidden word/i);
    }
  });

  it("drops any line that makes a clinical diagnosis", () => {
    const diagLine =
      "Test may be needed. Possible reason: patient is diagnosed with severe nephropathy.";
    const result = filterTestSuggestionText(diagLine);
    expect(result.isSafe).toBe(false);
  });

  it("all code generated suggestions pass the strict wording filter", () => {
    const allPatients = [rameshKumar, mohammedIqbal, anjaliDas, sunitaDevi, priyaSharma];

    for (const p of allPatients) {
      const groups = generateCodeTestSuggestions(p.patient, p.tests, p.medicines, p.medChanges);
      for (const grp of groups) {
        for (const it of grp.items) {
          const filter = filterTestSuggestionText(it.lineText);
          expect(filter.isSafe).toBe(true);
          expect(it.lineText).not.toMatch(/\b(order|must|required|prescribe)\b/i);
        }
      }
    }
  });
});

describe("A6: Gemini + Code Rules Combination Engine", () => {
  it("Gemini can ADD a brand new clinical suggestion with 'AI suggestion' label", () => {
    const codeGroups = generateCodeTestSuggestions(
      rameshKumar.patient,
      rameshKumar.tests,
      rameshKumar.medicines,
      []
    );

    const geminiInput = [
      {
        testName: "Serum Vitamin B12",
        group: "next_blood_draw" as const,
        lineText:
          "Serum Vitamin B12 may be needed at the next blood draw. Possible reason: long-term metformin therapy (>1 year) is associated with biochemical vitamin B12 deficiency (ADA Standards of Care 2026).",
        reason: "Long-term metformin therapy (>1 year)",
        dataUsed: "Patient on Metformin 500 mg since Oct 2024",
        guideline: "ADA Standards of Care 2026",
      },
    ];

    const combined = combineCodeAndGeminiSuggestions(codeGroups, geminiInput);
    const nextDraw = combined.find((g) => g.group === "next_blood_draw")!;
    const b12 = nextDraw.items.find((it) => it.testName.includes("Vitamin B12"));

    expect(b12).toBeDefined();
    expect(b12?.sourceLabel).toBe("AI suggestion");
    expect(b12?.dataUsed).toContain("Metformin");
    expect(b12?.guideline).toBe("ADA Standards of Care 2026");
  });

  it("Gemini can NEVER remove, downgrade or move an abnormal code suggestion", () => {
    // Code rule puts abnormal Potassium (5.4 mmol/L) in this_week
    const codeGroups = generateCodeTestSuggestions(
      mohammedIqbal.patient,
      mohammedIqbal.tests,
      mohammedIqbal.medicines,
      []
    );

    // Gemini mistakenly suggests potassium repeat is not needed yet
    const geminiBadInput = [
      {
        testName: "Serum Potassium",
        group: "recently_done" as const,
        lineText: "Serum Potassium done 2 days ago. Repeat may not be needed yet. Possible reason: recently checked.",
        reason: "Recently checked",
        dataUsed: "Test on 2026-11-19",
      },
    ];

    const combined = combineCodeAndGeminiSuggestions(codeGroups, geminiBadInput);
    const thisWeek = combined.find((g) => g.group === "this_week")!;
    const recentlyDone = combined.find((g) => g.group === "recently_done")!;

    // Potassium MUST still be in this_week, NEVER downgraded to recently_done
    const inThisWeek = thisWeek.items.find((it) => it.testName.includes("Potassium"));
    expect(inThisWeek).toBeDefined();
    expect(inThisWeek?.isAbnormal).toBe(true);

    const inRecentlyDone = recentlyDone.items.find((it) => it.testName.includes("Potassium"));
    expect(inRecentlyDone).toBeUndefined();
  });

  it("if Gemini and a code rule disagree, show the line in the MORE CAUTIOUS group with BOTH reasons", () => {
    // Code says ECG is routine / next_blood_draw (since never done)
    const codeGroups = generateCodeTestSuggestions(
      anjaliDas.patient,
      anjaliDas.tests,
      anjaliDas.medicines,
      []
    );

    // Gemini suggests ECG may be needed this week due to recent dyspnea note
    const geminiInput = [
      {
        testName: "12-Lead ECG",
        group: "this_week" as const, // More cautious than next_blood_draw
        lineText:
          "12-Lead ECG may be needed this week. Possible reason: patient reported exertional breathlessness in recent note (ESC 2024 Hypertension).",
        reason: "Reported exertional breathlessness in recent note",
        dataUsed: "Patient note mentioning breathlessness",
        guideline: "ESC 2024 Hypertension",
      },
    ];

    const combined = combineCodeAndGeminiSuggestions(codeGroups, geminiInput);
    const thisWeek = combined.find((g) => g.group === "this_week")!;
    const nextDraw = combined.find((g) => g.group === "next_blood_draw")!;

    // Must be escalated to the MORE CAUTIOUS group (this_week)
    const inThisWeek = thisWeek.items.find((it) => it.testName.includes("ECG"));
    expect(inThisWeek).toBeDefined();
    expect(inThisWeek?.sourceType).toBe("disagreement");
    expect(inThisWeek?.codeReason).toBeDefined();
    expect(inThisWeek?.aiReason).toBeDefined();

    // Must be removed from the less cautious group
    const inNextDraw = nextDraw.items.find((it) => it.testName.includes("ECG"));
    expect(inNextDraw).toBeUndefined();
  });
});

describe("A6: Patient View Safety Rule", () => {
  it("WeeklySummarySheet NEVER renders test suggestions, only tests done with results", () => {
    const html = renderToStaticMarkup(
      React.createElement(WeeklySummarySheet, {
        patient: mohammedIqbal.patient,
        readings: mohammedIqbal.readings,
        doses: mohammedIqbal.doses,
        medicines: mohammedIqbal.medicines,
        tests: mohammedIqbal.tests,
        notes: mohammedIqbal.notes,
      })
    );

    // Rule: Never show test suggestions to the patient!
    expect(html).not.toContain("May be needed this week");
    expect(html).not.toContain("May be needed at the next blood draw");
    expect(html).not.toContain("Repeat may not be needed yet");
    expect(html).not.toContain("Possible reason:");
    expect(html).not.toContain("AI suggestion");
    expect(html).not.toContain("Doctor Approvals");

    // DOES contain tests done with results
    expect(html).toContain("4. Diagnostic Tests &amp; Laboratory Results");
    expect(html).toContain("Serum Potassium");
    expect(html).toContain("5.4 mmol/L");
  });
});
