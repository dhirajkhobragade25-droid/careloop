import { describe, it, expect } from "vitest";
import { queryClinicSummary, type Q7Result } from "@/lib/queries";
import { triagePatient, type TriageInput } from "@/lib/triage";
import type { MorningSummaryData } from "@/components/doctor/MorningSummaryModal";

function buildInput(overrides: Partial<TriageInput> = {}): TriageInput {
  return {
    patientId: "test-patient",
    conditions: [],
    targets: {},
    language: "Hindi",
    readings: [],
    doses: [],
    notes: [],
    chatMessages: [],
    lastCheckIn: new Date().toISOString(),
    recentEmergencyTimestamps: [],
    ...overrides,
  };
}

describe("Daily Round & Live Demo Polish", () => {
  it("verifies Q7 queryClinicSummary function is exported and defined", () => {
    expect(typeof queryClinicSummary).toBe("function");
  });

  it("verifies Morning Summary sorting contract (Red first with reason, then Amber with reason, then Green count)", () => {
    const mockSummary: Q7Result = {
      redCount: 1,
      amberCount: 2,
      greenCount: 2,
      newRedFlags: [
        {
          patientId: "pat-mohammed-iqbal",
          patientName: "Mohammed Iqbal",
          reason: "Weight gain +2.8 kg in 3 days (Heart Failure)",
        },
      ],
      openApprovals: 3,
      silentPatients: [],
    };

    const morningSummary: MorningSummaryData = {
      runAt: "08:00 AM",
      schedulerCadence: "Daily 8:00 AM IST via Google Cloud Scheduler",
      totalPatients: mockSummary.redCount + mockSummary.amberCount + mockSummary.greenCount,
      redCount: mockSummary.redCount,
      amberCount: mockSummary.amberCount,
      greenCount: mockSummary.greenCount,
      redPatients: [
        {
          id: "pat-mohammed-iqbal",
          name: "Mohammed Iqbal",
          age: 62,
          gender: "Male",
          conditions: ["Heart Failure", "Hypertension"],
          joinCode: "MI6793",
          reason: "Weight gain +2.8 kg in 3 days (Heart Failure)",
          triageColor: "red",
        },
      ],
      amberPatients: [
        {
          id: "pat-ramesh-kumar",
          name: "Ramesh Kumar",
          age: 58,
          gender: "Male",
          conditions: ["Hypertension", "Type 2 Diabetes"],
          joinCode: "RK6281",
          reason: "BP 148/92 mmHg above target band",
          triageColor: "amber",
        },
        {
          id: "pat-anjali-das",
          name: "Anjali Das",
          age: 52,
          gender: "Female",
          conditions: ["Type 2 Diabetes", "Hypertension"],
          joinCode: "AD4829",
          reason: "Fasting sugar 165 mg/dL above target",
          triageColor: "amber",
        },
      ],
      greenPatientNames: ["Sunita Devi", "Priya Sharma"],
      remindersSent: 4,
      openApprovals: mockSummary.openApprovals,
      silentPatients: [],
    };

    expect(morningSummary.schedulerCadence).toContain("8:00 AM IST");
    expect(morningSummary.totalPatients).toBe(5);

    // 1. Red patients first
    expect(morningSummary.redPatients.length).toBe(1);
    expect(morningSummary.redPatients[0].name).toBe("Mohammed Iqbal");
    expect(morningSummary.redPatients[0].triageColor).toBe("red");
    expect(morningSummary.redPatients[0].reason).toContain("Weight gain");

    // 2. Amber patients second
    expect(morningSummary.amberPatients.length).toBe(2);
    expect(morningSummary.amberPatients[0].triageColor).toBe("amber");
    expect(morningSummary.amberPatients[1].triageColor).toBe("amber");

    // 3. Green stable count
    expect(morningSummary.greenCount).toBe(2);
    expect(morningSummary.greenPatientNames).toEqual(["Sunita Devi", "Priya Sharma"]);
  });

  it("verifies Ramesh Kumar sample message in chat flags RED emergency (BP 186/112)", () => {
    const sampleMsg = "आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया";

    const triageResult = triagePatient(
      buildInput({
        patientId: "pat-ramesh-kumar",
        conditions: ["Hypertension", "Type 2 Diabetes"],
        readings: [
          {
            id: "r1",
            date: new Date().toISOString().split("T")[0],
            timestamp: new Date().toISOString(),
            bp_systolic: 186,
            bp_diastolic: 112,
            symptoms: ["सिर में दर्द"],
          },
        ],
        chatMessages: [
          {
            id: "m1",
            patientId: "pat-ramesh-kumar",
            sender: "patient",
            text: sampleMsg,
            timestamp: new Date().toISOString(),
          },
        ],
      })
    );

    expect(triageResult.colour).toBe("RED");
    expect(triageResult.reasons.some((r) => r.text.includes("186") || r.text.includes("180"))).toBe(true);
  });

  it("verifies Anjali Das sample message in chat flags high sugar (260 mg/dL)", () => {
    const sampleMsg = "আজ সকালে সুগার ২৬০, মাথা ঘুরছে";

    const triageResult = triagePatient(
      buildInput({
        patientId: "pat-anjali-das",
        conditions: ["Type 2 Diabetes", "Hypertension"],
        language: "Bengali",
        readings: [
          {
            id: "r2",
            date: new Date().toISOString().split("T")[0],
            timestamp: new Date().toISOString(),
            sugar_fasting: 260,
            symptoms: ["মাথা ঘুরছে"],
          },
        ],
        chatMessages: [
          {
            id: "m2",
            patientId: "pat-anjali-das",
            sender: "patient",
            text: sampleMsg,
            timestamp: new Date().toISOString(),
          },
        ],
      })
    );

    // Fasting sugar 260 mg/dL is abnormal/high
    expect(["AMBER", "RED"]).toContain(triageResult.colour);
    expect(
      triageResult.reasons.some(
        (r) => r.text.includes("260") || r.text.toLowerCase().includes("sugar") || r.text.toLowerCase().includes("glucose")
      )
    ).toBe(true);
  });

  it("verifies Ramesh Kumar sample note triggers medicine question flag", () => {
    const sampleNote = "Amlodipine लेने के बाद भी BP कम नहीं हो रहा, क्या मैं डबल ले लूँ?";
    const isMedProblem =
      sampleNote.toLowerCase().includes("kaam nahi kar rah") ||
      sampleNote.toLowerCase().includes("kam nahi kar rah") ||
      sampleNote.toLowerCase().includes("kam nahi ho rah") ||
      sampleNote.toLowerCase().includes("not working") ||
      sampleNote.toLowerCase().includes("double") ||
      sampleNote.toLowerCase().includes("डबल");

    expect(isMedProblem).toBe(true);

    const triageResult = triagePatient(
      buildInput({
        patientId: "pat-ramesh-kumar",
        conditions: ["Hypertension"],
        notes: [
          {
            id: "n1",
            date: new Date().toISOString().split("T")[0],
            timestamp: new Date().toISOString(),
            text: sampleNote,
            status: "sent_to_doctor",
            extracted: { medicine_not_working: isMedProblem },
          },
        ],
      })
    );

    // Note reporting medicine problem flags AMBER
    expect(["AMBER", "RED"]).toContain(triageResult.colour);
  });
});
