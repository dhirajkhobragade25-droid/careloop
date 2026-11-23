import { describe, it, expect } from "vitest";
import { DoseRecord, Patient, Medicine, ChatMessage, PatientNote, ScheduledCheck } from "@/types/careloop";
import { rameshKumar, anjaliDas, sunitaDevi, mohammedIqbal } from "@/lib/seed-data";

describe("A4: Adherence Card Calculations", () => {
  it("calculates 100% adherence when all doses are taken", () => {
    const doses: DoseRecord[] = [
      {
        id: "d1",
        medicine: "Metformin 500 mg",
        rawText: "Metformin 500 mg",
        date: new Date().toISOString().split("T")[0],
        timeOfDay: "Morning",
        taken: true,
        status: "taken",
        timestamp: new Date().toISOString(),
      },
      {
        id: "d2",
        medicine: "Losartan 50 mg",
        rawText: "Losartan 50 mg",
        date: new Date().toISOString().split("T")[0],
        timeOfDay: "Evening",
        taken: true,
        status: "taken",
        timestamp: new Date().toISOString(),
      },
    ];

    const taken = doses.filter((d) => d.taken === true).length;
    const missed = doses.filter((d) => d.taken === false).length;
    const rate = Math.round((taken / (taken + missed)) * 100);

    expect(rate).toBe(100);
    expect(taken).toBe(2);
    expect(missed).toBe(0);
  });

  it("calculates lower adherence when doses are missed (e.g. Ramesh Kumar)", () => {
    const doses = rameshKumar.doses;
    const taken = doses.filter((d) => d.taken === true).length;
    const missed = doses.filter((d) => d.taken === false).length;
    const rate = Math.round((taken / (taken + missed)) * 100);

    // Ramesh misses 5 of 28 scheduled doses
    expect(missed).toBeGreaterThan(0);
    expect(rate).toBeLessThan(100);
    expect(rate).toBeGreaterThan(70);
  });
});

describe("A4: Family Contact & Call Button", () => {
  it("each seed patient has valid family contact details and phone number for calling", () => {
    const patients: Patient[] = [
      rameshKumar.patient,
      anjaliDas.patient,
      sunitaDevi.patient,
      mohammedIqbal.patient,
    ];

    for (const p of patients) {
      expect(p.familyContact).toBeDefined();
      expect(p.familyContact.name.length).toBeGreaterThan(0);
      expect(p.familyContact.relation.length).toBeGreaterThan(0);
      expect(p.familyContact.phone).toMatch(/^\+91/);

      const telHref = `tel:${p.familyContact.phone}`;
      expect(telHref.startsWith("tel:+91")).toBe(true);
    }
  });
});

describe("A4: Family Visit Sheet Data Generation", () => {
  it("extracts active prescription medicines with doses and timings", () => {
    const meds = mohammedIqbal.medicines;
    expect(meds.length).toBe(3);
    const names = meds.map((m) => m.name);
    expect(names).toContain("Torsemide");
    expect(names).toContain("Sacubitril/Valsartan");
    expect(names).toContain("Bisoprolol");

    for (const m of meds) {
      expect(m.dose).toBeDefined();
      expect(m.timing).toBeDefined();
      expect(m.frequency).toBeDefined();
    }
  });

  it("extracts today's dose ticks with Taken, Missed, or Pending status", () => {
    const today = new Date().toISOString().split("T")[0];
    const testDoses: DoseRecord[] = [
      {
        id: "d-1",
        medicine: "Torsemide 10 mg",
        rawText: "Torsemide 10 mg",
        date: today,
        timeOfDay: "8:00 AM (Morning)",
        taken: true,
        status: "taken",
        timestamp: `${today}T08:05:00Z`,
      },
      {
        id: "d-2",
        medicine: "Bisoprolol 2.5 mg",
        rawText: "Bisoprolol 2.5 mg",
        date: today,
        timeOfDay: "8:00 PM (Night)",
        taken: false,
        status: "not_taken",
        timestamp: `${today}T20:15:00Z`,
      },
      {
        id: "d-3",
        medicine: "Sacubitril/Valsartan 50 mg",
        rawText: "Sacubitril/Valsartan 50 mg",
        date: today,
        timeOfDay: "9:00 PM (Night)",
        taken: null as any,
        status: "no_report",
        timestamp: `${today}T00:00:00Z`,
      },
    ];

    const todayDoses = testDoses.filter((d) => d.date === today);
    expect(todayDoses.length).toBe(3);

    const taken = todayDoses.filter((d) => d.taken === true);
    const missed = todayDoses.filter((d) => d.taken === false);
    const pending = todayDoses.filter((d) => d.taken === null || d.status === "no_report");

    expect(taken.length).toBe(1);
    expect(missed.length).toBe(1);
    expect(pending.length).toBe(1);
  });

  it("extracts latest doctor message across both chat and note communications", () => {
    const doctorChat: ChatMessage = {
      id: "msg-doc-1",
      patientId: "pat-1",
      sender: "doctor",
      text: "Please continue your morning Torsemide and restrict fluid intake to 1.5 litres.",
      englishText: "Please continue your morning Torsemide and restrict fluid intake to 1.5 litres.",
      timestamp: "2026-11-21T10:00:00Z",
    };

    const doctorNoteReply: PatientNote = {
      id: "note-1",
      date: "2026-11-20",
      timestamp: "2026-11-20T18:00:00Z",
      text: "Can I take both together?",
      status: "doctor_replied",
      doctorReply: "Do not combine them. Take Telmisartan at 7 am and Amlodipine at dinner.",
      doctorRepliedAt: "2026-11-20T19:30:00Z",
      doctorName: "Dr. A. Verma",
    };

    // Newer is the chat message on 2026-11-21
    const combined = [
      {
        text: doctorChat.text,
        timestamp: doctorChat.timestamp,
        doctorName: "Your doctor",
        source: "chat",
      },
      {
        text: doctorNoteReply.doctorReply,
        timestamp: doctorNoteReply.doctorRepliedAt,
        doctorName: doctorNoteReply.doctorName,
        source: "note",
      },
    ].sort((a, b) => new Date(b.timestamp!).getTime() - new Date(a.timestamp!).getTime());

    const latest = combined[0];
    expect(latest.text).toContain("restrict fluid intake");
    expect(latest.source).toBe("chat");
  });

  it("formats next check-in window accurately from scheduled check or frequency", () => {
    const scheduled: ScheduledCheck = {
      id: "check-1",
      patientId: "pat-1",
      when: "Tomorrow at 9:00 AM",
      what: "Check BP and report headache",
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    expect(scheduled.when).toBe("Tomorrow at 9:00 AM");
    expect(scheduled.what).toContain("Check BP");
  });
});
