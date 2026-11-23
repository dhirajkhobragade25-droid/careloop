import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  computeWeeklyStats,
  filterGeminiPoints,
  draftWeeklyPatientMessage,
} from "@/lib/weekly-review";
import { WeeklySummarySheet } from "@/components/patient/WeeklySummarySheet";
import {
  Patient,
  Reading,
  DoseRecord,
  Medicine,
  PatientNote,
  LabTest,
  ChatMessage,
  Targets,
} from "@/types/careloop";
import { rameshKumar } from "@/lib/seed-data";

describe("A5: Plain TypeScript Weekly Calculations (computeWeeklyStats)", () => {
  const mockPatient: Patient = {
    ...rameshKumar.patient,
    conditions: ["Hypertension", "Type 2 Diabetes"],
    targets: {
      bp_systolic: 140,
      bp_diastolic: 90,
      sugar_fasting: 130,
      sugar_after_meal: 180,
    },
  };

  const refDate = new Date("2026-11-21T12:00:00Z");

  it("calculates days above BP target and averages accurately", () => {
    // 7 days of readings: 5 above target, 2 within target
    const readings: Reading[] = [
      { id: "r1", date: "2026-11-21", timestamp: "2026-11-21T08:00:00Z", bp_systolic: 150, bp_diastolic: 95 }, // above
      { id: "r2", date: "2026-11-20", timestamp: "2026-11-20T08:00:00Z", bp_systolic: 148, bp_diastolic: 92 }, // above
      { id: "r3", date: "2026-11-19", timestamp: "2026-11-19T08:00:00Z", bp_systolic: 135, bp_diastolic: 85 }, // normal
      { id: "r4", date: "2026-11-18", timestamp: "2026-11-18T08:00:00Z", bp_systolic: 155, bp_diastolic: 96 }, // above
      { id: "r5", date: "2026-11-17", timestamp: "2026-11-17T08:00:00Z", bp_systolic: 145, bp_diastolic: 88 }, // above (sys > 140)
      { id: "r6", date: "2026-11-16", timestamp: "2026-11-16T08:00:00Z", bp_systolic: 130, bp_diastolic: 82 }, // normal
      { id: "r7", date: "2026-11-15", timestamp: "2026-11-15T08:00:00Z", bp_systolic: 142, bp_diastolic: 94 }, // above
      // Baseline reading (prior 4 weeks)
      { id: "rb1", date: "2026-11-05", timestamp: "2026-11-05T08:00:00Z", bp_systolic: 138, bp_diastolic: 86 },
      { id: "rb2", date: "2026-10-25", timestamp: "2026-10-25T08:00:00Z", bp_systolic: 136, bp_diastolic: 84 },
    ];

    const stats = computeWeeklyStats(mockPatient, readings, [], [], [], refDate);

    expect(stats.bp.recordedDays).toBe(7);
    expect(stats.bp.daysAboveTarget).toBe(5);
    expect(stats.bp.minSystolic).toBe(130);
    expect(stats.bp.maxSystolic).toBe(155);
    expect(stats.bp.minDiastolic).toBe(82);
    expect(stats.bp.maxDiastolic).toBe(96);
    expect(stats.bp.hasTarget).toBe(true);
    expect(stats.bp.targetSystolic).toBe(140);
    expect(stats.bp.targetDiastolic).toBe(90);

    // Baseline averages
    expect(stats.bp.baselineAvgSystolic).toBe(137);
    expect(stats.bp.baselineAvgDiastolic).toBe(85);

    // Computed facts should include exact numbers
    const bpFact = stats.computedFacts.find((f) => f.includes("BP was recorded on 7 of 7 days"));
    expect(bpFact).toBeDefined();
    expect(bpFact).toContain("above target on 5 of 7 days");
    expect(bpFact).toContain("vs target 140/90 mmHg");
  });

  it("handles patient with NO target set gracefully without inventing targets", () => {
    const patientNoTarget: Patient = {
      ...mockPatient,
      targets: {} as Targets,
    };

    const readings: Reading[] = [
      { id: "r1", date: "2026-11-21", timestamp: "2026-11-21T08:00:00Z", bp_systolic: 150, bp_diastolic: 95 },
      { id: "r2", date: "2026-11-20", timestamp: "2026-11-20T08:00:00Z", bp_systolic: 148, bp_diastolic: 92 },
    ];

    const stats = computeWeeklyStats(patientNoTarget, readings, [], [], [], refDate);

    expect(stats.bp.hasTarget).toBe(false);
    expect(stats.bp.daysAboveTarget).toBe(0);
    expect(stats.bp.targetSystolic).toBeNull();
    expect(stats.bp.targetDiastolic).toBeNull();

    const bpFact = stats.computedFacts.find((f) => f.includes("No target set"));
    expect(bpFact).toBeDefined();
  });

  it("calculates blood sugar fasting and post-meal days above target", () => {
    const readings: Reading[] = [
      { id: "r1", date: "2026-11-21", timestamp: "2026-11-21T08:00:00Z", sugar_fasting: 145, sugar_after_meal: 210 }, // both above
      { id: "r2", date: "2026-11-20", timestamp: "2026-11-20T08:00:00Z", sugar_fasting: 125, sugar_after_meal: 195 }, // post-meal above
      { id: "r3", date: "2026-11-19", timestamp: "2026-11-19T08:00:00Z", sugar_fasting: 110, sugar_after_meal: 160 }, // normal
      { id: "r4", date: "2026-11-18", timestamp: "2026-11-18T08:00:00Z", sugar_fasting: 150, sugar_after_meal: 220 }, // both above
    ];

    const stats = computeWeeklyStats(mockPatient, readings, [], [], [], refDate);

    expect(stats.sugar.fastingDays).toBe(4);
    expect(stats.sugar.fastingDaysAboveTarget).toBe(2); // 145, 150 > 130
    expect(stats.sugar.postMealDays).toBe(4);
    expect(stats.sugar.postMealDaysAboveTarget).toBe(3); // 210, 195, 220 > 180
    expect(stats.sugar.hasFastingTarget).toBe(true);
    expect(stats.sugar.hasPostMealTarget).toBe(true);
  });

  it("calculates medication adherence, per-medicine breakdown, and longest missed streak", () => {
    const meds: Medicine[] = [
      {
        id: "m1",
        name: "Metformin",
        dose: "500 mg",
        frequency: "Twice daily",
        timing: "With meals",
        rawText: "Metformin 500 mg twice daily",
        startDate: "2026-10-01",
        prescribedBy: "Dr. Verma",
      },
      {
        id: "m2",
        name: "Telmisartan",
        dose: "40 mg",
        frequency: "Once daily",
        timing: "Morning",
        rawText: "Telmisartan 40 mg once daily",
        startDate: "2026-10-01",
        prescribedBy: "Dr. Verma",
      },
    ];

    const doses: DoseRecord[] = [
      // Metformin: 4 taken, 2 missed
      { id: "d1", medicine: "Metformin 500 mg", rawText: "Metformin 500 mg", timeOfDay: "morning", date: "2026-11-21", taken: true, status: "taken", timestamp: "2026-11-21T08:00:00Z" },
      { id: "d2", medicine: "Metformin 500 mg", rawText: "Metformin 500 mg", timeOfDay: "morning", date: "2026-11-20", taken: true, status: "taken", timestamp: "2026-11-20T08:00:00Z" },
      { id: "d3", medicine: "Metformin 500 mg", rawText: "Metformin 500 mg", timeOfDay: "morning", date: "2026-11-19", taken: false, status: "not_taken", timestamp: "2026-11-19T08:00:00Z" },
      { id: "d4", medicine: "Metformin 500 mg", rawText: "Metformin 500 mg", timeOfDay: "morning", date: "2026-11-18", taken: false, status: "not_taken", timestamp: "2026-11-18T08:00:00Z" },
      { id: "d5", medicine: "Metformin 500 mg", rawText: "Metformin 500 mg", timeOfDay: "morning", date: "2026-11-17", taken: true, status: "taken", timestamp: "2026-11-17T08:00:00Z" },
      { id: "d6", medicine: "Metformin 500 mg", rawText: "Metformin 500 mg", timeOfDay: "morning", date: "2026-11-16", taken: true, status: "taken", timestamp: "2026-11-16T08:00:00Z" },

      // Telmisartan: 6 taken, 0 missed
      { id: "d7", medicine: "Telmisartan 40 mg", rawText: "Telmisartan 40 mg", timeOfDay: "morning", date: "2026-11-21", taken: true, status: "taken", timestamp: "2026-11-21T08:00:00Z" },
      { id: "d8", medicine: "Telmisartan 40 mg", rawText: "Telmisartan 40 mg", timeOfDay: "morning", date: "2026-11-20", taken: true, status: "taken", timestamp: "2026-11-20T08:00:00Z" },
      { id: "d9", medicine: "Telmisartan 40 mg", rawText: "Telmisartan 40 mg", timeOfDay: "morning", date: "2026-11-19", taken: true, status: "taken", timestamp: "2026-11-19T08:00:00Z" },
      { id: "d10", medicine: "Telmisartan 40 mg", rawText: "Telmisartan 40 mg", timeOfDay: "morning", date: "2026-11-18", taken: true, status: "taken", timestamp: "2026-11-18T08:00:00Z" },
      { id: "d11", medicine: "Telmisartan 40 mg", rawText: "Telmisartan 40 mg", timeOfDay: "morning", date: "2026-11-17", taken: true, status: "taken", timestamp: "2026-11-17T08:00:00Z" },
      { id: "d12", medicine: "Telmisartan 40 mg", rawText: "Telmisartan 40 mg", timeOfDay: "morning", date: "2026-11-16", taken: true, status: "taken", timestamp: "2026-11-16T08:00:00Z" },
    ];

    const stats = computeWeeklyStats(mockPatient, [], doses, [], meds, refDate);

    expect(stats.adherence.totalExpected).toBe(12);
    expect(stats.adherence.totalTaken).toBe(10);
    expect(stats.adherence.totalMissed).toBe(2);
    expect(stats.adherence.overallAdherencePct).toBe(83); // 10/12 = 83%

    // Longest missed run
    expect(stats.adherence.longestMissedRun).toBeDefined();
    expect(stats.adherence.longestMissedRun?.count).toBe(2);
    expect(stats.adherence.longestMissedRun?.medicine).toContain("Metformin");
  });

  it("calculates heart failure weight gain vs 4-week baseline", () => {
    const hfPatient: Patient = {
      ...mockPatient,
      conditions: ["Heart Failure", "Hypertension"],
    };

    const readings: Reading[] = [
      { id: "rw1", date: "2026-11-21", timestamp: "2026-11-21T08:00:00Z", weight_kg: 72.5 },
      { id: "rw2", date: "2026-11-20", timestamp: "2026-11-20T08:00:00Z", weight_kg: 72.0 },
      { id: "rw3", date: "2026-11-19", timestamp: "2026-11-19T08:00:00Z", weight_kg: 71.8 },
      // Baseline
      { id: "rwb1", date: "2026-11-01", timestamp: "2026-11-01T08:00:00Z", weight_kg: 70.0 },
      { id: "rwb2", date: "2026-10-25", timestamp: "2026-10-25T08:00:00Z", weight_kg: 70.2 },
    ];

    const stats = computeWeeklyStats(hfPatient, readings, [], [], [], refDate);

    expect(stats.weight).toBeDefined();
    expect(stats.weight?.isRelevant).toBe(true);
    expect(stats.weight?.latestWeight).toBe(72.5);
    expect(stats.weight?.baselineAvgWeight).toBe(70.1);
    expect(stats.weight?.weightChangeKg).toBe(2.4); // 72.5 - 70.1 = +2.4 kg

    const weightFact = stats.computedFacts.find((f) => f.includes("Weight was recorded"));
    expect(weightFact).toBeDefined();
    expect(weightFact).toContain("+2.4 kg");
  });
});

describe("A5: Code Safety Filter on Gemini Points (filterGeminiPoints)", () => {
  const fallbackFacts = [
    "BP was recorded on 7 of 7 days; above target on 5 of 7 days (average 148/94 mmHg vs target 140/90 mmHg).",
    "Prescription adherence was 85% (17 of 20 doses taken).",
  ];

  it("drops points naming specific medications and substitutes plain computed facts", () => {
    const raw = [
      "The patient's BP is high, consider switching to Telmisartan.",
      "Amlodipine should be added to the regimen.",
      "Metformin was missed twice this week.",
    ];

    const result = filterGeminiPoints(raw, fallbackFacts);

    expect(result.droppedCount).toBe(3);
    expect(result.safePoints.length).toBeGreaterThan(0);
    // Should contain substituted fallback facts, NEVER the drug names
    for (const p of result.safePoints) {
      expect(p).not.toMatch(/telmisartan/i);
      expect(p).not.toMatch(/amlodipine/i);
      expect(p).not.toMatch(/metformin/i);
    }
  });

  it("drops points mentioning doses (mg, units, tablets)", () => {
    const raw = [
      "Consider increasing the morning pill to 40 mg.",
      "Patient took 5 mg instead of 10 mg.",
      "Add 10 units of insulin in the evening.",
      "Take 2 tablets before breakfast.",
    ];

    const result = filterGeminiPoints(raw, fallbackFacts);

    expect(result.droppedCount).toBe(4);
    for (const p of result.safePoints) {
      expect(p).not.toMatch(/\d+\s*mg/i);
      expect(p).not.toMatch(/\d+\s*units/i);
      expect(p).not.toMatch(/\d+\s*tablets/i);
    }
  });

  it("drops points with prescriptive instructions (start, stop, increase, decrease, switch, add)", () => {
    const raw = [
      "Start a new blood pressure medicine.",
      "Stop the evening water tablet immediately.",
      "Increase the dose next Monday.",
      "Switch treatment to combination therapy.",
      "Add a statin for lipid control.",
      "Decrease the dose due to dizziness.",
    ];

    const result = filterGeminiPoints(raw, fallbackFacts);

    expect(result.droppedCount).toBe(6);
    expect(result.safePoints).toEqual(
      expect.arrayContaining([
        expect.stringContaining("BP was recorded on 7 of 7 days"),
      ])
    );
  });

  it("allows safe, non-prescriptive observational points that mention only computed facts and possibilities", () => {
    const safeRaw = [
      "BP was above target on 5 of 7 days while doses were taken on 6 of 7 days. The BP plan may need review.",
      "Weight increased by 2.4 kg over 7 days in a patient with heart failure. Fluid status may warrant clinical assessment.",
      "Fasting sugar was above target on 4 of 7 days. Glycemic control appears variable.",
    ];

    const result = filterGeminiPoints(safeRaw, fallbackFacts);

    expect(result.droppedCount).toBe(0);
    expect(result.safePoints).toEqual(safeRaw);
  });
});

describe("A5: Doctor Weekly Decision & Draft Patient Message", () => {
  it("drafts polite supportive message for 'continue_as_is' in 4 languages", () => {
    const draft = draftWeeklyPatientMessage("continue_as_is", "Ramesh");

    expect(draft.englishText).toContain("Everything looks stable");
    expect(draft.englishText).toContain("continue taking your prescribed medicines");
    expect(draft.hindiText).toContain("सब कुछ स्थिर है");
    expect(draft.marathiText).toContain("सर्व काही स्थिर आहे");
    expect(draft.bengaliText).toContain("সবকিছু স্থিতিশীল রয়েছে");
  });

  it("drafts clinic visit request message for 'ask_to_visit' in 4 languages", () => {
    const draft = draftWeeklyPatientMessage("ask_to_visit", "Mohammed");

    expect(draft.englishText).toContain("visit the clinic for a routine follow-up");
    expect(draft.hindiText).toContain("क्लिनिक आने का अनुरोध");
    expect(draft.marathiText).toContain("क्लिनिकला भेट देण्याची विनंती");
    expect(draft.bengaliText).toContain("ক্লিনিকে আসার অনুরোধ");
  });

  it("drafts medication plan update message for 'change' in 4 languages", () => {
    const draft = draftWeeklyPatientMessage("change", "Sunita");

    expect(draft.englishText).toContain("updated your medication plan");
    expect(draft.hindiText).toContain("दवा योजना को अपडेट किया है");
    expect(draft.marathiText).toContain("औषध योजना अपडेट केली आहे");
    expect(draft.bengaliText).toContain("ওষুধের পরিকল্পনা আপডেট করেছেন");
  });
});

describe("A5: Patient View Safety Rule (WeeklySummarySheet)", () => {
  const patient = rameshKumar.patient;
  const readings = rameshKumar.readings;
  const doses = rameshKumar.doses;
  const medicines = rameshKumar.medicines;

  const notesWithDoctorReplies: PatientNote[] = [
    {
      id: "n-1",
      date: "2026-11-20",
      timestamp: "2026-11-20T19:00:00Z",
      text: "Sir, I had mild swelling in feet yesterday evening.",
      status: "doctor_replied",
      doctorReply: "Please elevate your feet while sitting and take your morning dose on time.",
      doctorReplyTranslated: "कृपया बसताना पाय वर ठेवा आणि सकाळचे औषध वेळेवर घ्या.",
      doctorRepliedAt: "2026-11-20T19:00:00Z",
      doctorName: "Dr. A. Verma",
    },
    {
      id: "n-internal-2",
      date: "2026-11-19",
      timestamp: "2026-11-19T08:00:00Z",
      text: "Missed morning dose due to travel.",
      status: "sent_to_doctor",
      // Doctor's private note should NEVER appear in patient sheet
      doctorReply: undefined,
    },
  ];

  const labTests: LabTest[] = [
    {
      id: "test-1",
      name: "Serum Creatinine",
      date: "2026-11-18",
      value: "1.1",
      unit: "mg/dL",
      normalRange: "0.7 - 1.3 mg/dL",
    },
    {
      id: "test-2",
      name: "HbA1c",
      date: "2026-11-10",
      value: "7.4",
      unit: "%",
      normalRange: "< 7.0 %",
    },
  ];

  const messages: ChatMessage[] = [
    {
      id: "msg-doc-1",
      patientId: patient.id,
      sender: "doctor",
      text: "Keep tracking your morning blood pressure daily.",
      englishText: "Keep tracking your morning blood pressure daily.",
      timestamp: "2026-11-21T09:30:00Z",
    },
  ];

  it("NEVER renders triage colours (RED, AMBER, GREEN chips or status) to the patient", () => {
    const html = renderToStaticMarkup(
      React.createElement(WeeklySummarySheet, {
        patient,
        readings,
        doses,
        medicines,
        tests: labTests,
        notes: notesWithDoctorReplies,
        messages,
      })
    );

    // Rule: leaves out triage colours
    expect(html).not.toMatch(/Triage Level/i);
    expect(html).not.toMatch(/bg-red-500/i);
    expect(html).not.toMatch(/bg-amber-500/i);
    expect(html).not.toMatch(/RED-BP-CRITICAL/i);
    expect(html).not.toMatch(/AMBER-BP-AVG/i);
    expect(html).not.toContain("AMBER triage");
    expect(html).not.toContain("RED triage");
    expect(html).not.toContain("GREEN triage");
  });

  it("NEVER renders AI points to consider or test suggestions in patient view", () => {
    const html = renderToStaticMarkup(
      React.createElement(WeeklySummarySheet, {
        patient,
        readings,
        doses,
        medicines,
        tests: labTests,
        notes: notesWithDoctorReplies,
        messages,
      })
    );

    // Rule: leaves out AI points and test suggestions
    expect(html).not.toContain("Points to consider");
    expect(html).not.toContain("Points to Consider");
    expect(html).not.toContain("AI Clinical Points");
    expect(html).not.toContain("The BP plan may need review");
    expect(html).not.toContain("Suggest test");
    expect(html).not.toContain("Test suggestion");
    expect(html).not.toContain("Doctor Approvals");
  });

  it("NEVER renders internal doctor notes; ONLY approved instructions sent to patient ('From your doctor')", () => {
    const html = renderToStaticMarkup(
      React.createElement(WeeklySummarySheet, {
        patient,
        readings,
        doses,
        medicines,
        tests: labTests,
        notes: notesWithDoctorReplies,
        messages,
      })
    );

    // Does NOT contain internal clinical notes
    expect(html).not.toContain("Missed morning dose due to travel"); // Patient note without doctor reply
    expect(html).not.toContain("Internal note");
    expect(html).not.toContain("Clinical decision");

    // DOES contain approved doctor instructions with 'From your doctor'
    expect(html).toContain("From your doctor");
    expect(html).toContain("Please elevate your feet while sitting");
    expect(html).toContain("Keep tracking your morning blood pressure daily");
  });

  it("renders BP & Sugar charts, prescribed medicines, dose ticks, and diagnostic tests", () => {
    const html = renderToStaticMarkup(
      React.createElement(WeeklySummarySheet, {
        patient,
        readings,
        doses,
        medicines,
        tests: labTests,
        notes: notesWithDoctorReplies,
        messages,
      })
    );

    // 1. Health Readings & Trends (charts SVG)
    expect(html).toContain("1. Health Readings &amp; Trends");
    expect(html).toContain("<svg");

    // 2. Current Medicines as Prescribed
    expect(html).toContain("2. Current Medicines as Prescribed");
    expect(html).toContain("Telmisartan");
    expect(html).toContain("Amlodipine");

    // 3. Doses Taken and Missed
    expect(html).toContain("3. Doses Taken and Missed");
    expect(html).toContain("Adherence");

    // 4. Diagnostic Tests & Laboratory Results
    expect(html).toContain("4. Diagnostic Tests &amp; Laboratory Results");
    expect(html).toContain("Serum Creatinine");
    expect(html).toContain("HbA1c");

    // Patient Privacy notice
    expect(html).toContain("Patient Privacy Notice");
    expect(html).toContain("CareLoop never shares or sends this data to anyone automatically");
  });

  it("renders 'No tests recorded' when patient has no diagnostic test records", () => {
    const html = renderToStaticMarkup(
      React.createElement(WeeklySummarySheet, {
        patient,
        readings,
        doses,
        medicines,
        tests: [],
        notes: notesWithDoctorReplies,
        messages,
      })
    );

    expect(html).toContain("No tests recorded");
  });
});
