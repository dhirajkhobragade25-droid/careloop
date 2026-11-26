import { describe, it, expect } from "vitest";
import { findRecentEmergency } from "@/lib/patient-alerts";

const now = Date.parse("2026-11-26T12:00:00Z");
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600 * 1000).toISOString();

describe("Patient emergency card", () => {
  it("is not shown without an emergency message (a red triage colour alone is not enough)", () => {
    expect(findRecentEmergency([{ sender: "patient", text: "hello", timestamp: at(0.1) }], null, now)).toBeNull();
  });

  it("shows right after the patient's own red flag", () => {
    const msgs = [
      { sender: "patient", text: "severe chest pain", timestamp: at(0.02) },
      { sender: "system", isFixedMessage: true, isEmergency: true, text: "Go to hospital", timestamp: at(0.01) },
    ];
    expect(findRecentEmergency(msgs, null, now)?.text).toBe("Go to hospital");
  });

  it("stops after 6 hours, or once the doctor has acknowledged", () => {
    const msgs = [{ sender: "system", isEmergency: true, text: "Go to hospital", timestamp: at(7) }];
    expect(findRecentEmergency(msgs, null, now)).toBeNull();
    const recent = [{ sender: "system", isEmergency: true, text: "Go to hospital", timestamp: at(1) }];
    expect(findRecentEmergency(recent, at(0.5), now)).toBeNull();
    expect(findRecentEmergency(recent, at(2), now)?.text).toBe("Go to hospital");
  });
});
