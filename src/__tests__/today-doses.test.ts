import { describe, it, expect } from "vitest";
import { buildTodayDoses, todayDoseId } from "@/lib/today-doses";
import type { DoseRecord, Medicine } from "@/types/careloop";

const telmi: Medicine = {
  id: "med-rk-1",
  name: "Telmisartan",
  dose: "40 mg",
  frequency: "OD",
  timing: "Morning",
  rawText: "Telmisartan 40 mg OD 7 am",
  startDate: "2026-11-01",
  prescribedBy: "Dr. A. Verma",
};
const amlo: Medicine = {
  id: "med-rk-2",
  name: "Amlodipine",
  dose: "5 mg",
  frequency: "OD",
  timing: "Dinner",
  rawText: "Amlodipine 5 mg OD dinner",
  startDate: "2026-11-01",
  prescribedBy: "Dr. A. Verma",
};

const record = (over: Partial<DoseRecord>): DoseRecord => ({
  id: "x",
  medicine: "Telmisartan 40 mg",
  rawText: "Telmisartan 40 mg OD 7 am",
  date: "2026-11-30",
  timeOfDay: "Morning",
  taken: true,
  status: "taken",
  timestamp: "2026-11-30T08:00:00Z",
  ...over,
});

describe("buildTodayDoses", () => {
  it("gives a card for every prescribed medicine when nothing is recorded today", () => {
    const old = [record({ id: "dose-med-rk-1-3", date: "2026-11-27" })];
    const out = buildTodayDoses([telmi, amlo], old, "2026-11-30");
    expect(out.map((d) => d.id)).toEqual([todayDoseId("med-rk-1", "2026-11-30"), todayDoseId("med-rk-2", "2026-11-30")]);
    expect(out.every((d) => d.status === "no_report" && d.taken === null)).toBe(true);
    const { medicineId, medicine, timeOfDay } = out[1];
    expect({ medicineId, medicine, timeOfDay }).toEqual({ medicineId: "med-rk-2", medicine: "Amlodipine 5 mg", timeOfDay: "Dinner" });
  });

  it("keeps today's recorded dose and adds only the missing medicine", () => {
    const today = record({ id: "dose-med-rk-1-0" });
    const out = buildTodayDoses([telmi, amlo], [today], "2026-11-30");
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(today);
    expect(out[1].medicineId).toBe("med-rk-2");
  });

  it("matches a created record by medicine id, so a ticked card is not shown twice", () => {
    const ticked = record({ id: todayDoseId("med-rk-2", "2026-11-30"), medicineId: "med-rk-2", medicine: "Amlodipine 5 mg", rawText: "" });
    const out = buildTodayDoses([telmi, amlo], [ticked], "2026-11-30");
    expect(out.filter((d) => d.medicineId === "med-rk-2")).toHaveLength(1);
    expect(out).toHaveLength(2);
  });

  it("never invents a medicine: no prescription means no cards", () => {
    expect(buildTodayDoses([], [record({ date: "2026-11-29" })], "2026-11-30")).toEqual([]);
  });
});
