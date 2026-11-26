import { describe, it, expect } from "vitest";
import { findPatientTriggeredEmergency } from "@/lib/patient-alerts";

const now = Date.parse("2026-11-26T12:00:00Z");
const ago = (minutes: number) => new Date(now - minutes * 60 * 1000).toISOString();
const emergency = (minutesAgo: number) => ({
  sender: "system",
  isFixedMessage: true,
  isEmergency: true,
  text: "Go to hospital",
  timestamp: ago(minutesAgo),
});

describe("Patient emergency card", () => {
  it("is not shown without an emergency message (a red triage colour alone is not enough)", () => {
    expect(findPatientTriggeredEmergency([{ sender: "patient", text: "hello", timestamp: ago(1) }], { nowMs: now })).toBeNull();
  });

  it("shows right after the patient's own red-flag message", () => {
    const msgs = [{ sender: "patient", text: "severe chest pain", timestamp: ago(2) }, emergency(1.9)];
    expect(findPatientTriggeredEmergency(msgs, { nowMs: now })?.text).toBe("Go to hospital");
  });

  it("is not shown for an emergency message the patient did not trigger (old data, daily round, automatic job)", () => {
    const msgs = [{ sender: "patient", text: "ok", timestamp: ago(25) }, emergency(5)];
    expect(findPatientTriggeredEmergency(msgs, { nowMs: now })).toBeNull();
    expect(findPatientTriggeredEmergency([emergency(1)], { nowMs: now })).toBeNull();
  });

  it("goes away after 30 minutes", () => {
    const msgs = [{ sender: "patient", text: "chest pain", timestamp: ago(31) }, emergency(30.5)];
    expect(findPatientTriggeredEmergency(msgs, { nowMs: now })).toBeNull();
  });

  it("goes away once the patient closes it or the doctor acknowledges it", () => {
    const msgs = [{ sender: "patient", text: "chest pain", timestamp: ago(10) }, emergency(9.9)];
    expect(findPatientTriggeredEmergency(msgs, { nowMs: now, dismissedAt: ago(5) })).toBeNull();
    expect(findPatientTriggeredEmergency(msgs, { nowMs: now, clearedAt: ago(5) })).toBeNull();
    expect(findPatientTriggeredEmergency(msgs, { nowMs: now, dismissedAt: ago(20) })?.text).toBe("Go to hospital");
  });

  it("comes back for a new red flag after being closed", () => {
    const msgs = [
      { sender: "patient", text: "chest pain", timestamp: ago(20) },
      emergency(19.9),
      { sender: "patient", text: "pain again, breathless", timestamp: ago(2) },
      { ...emergency(1.9), text: "Go to hospital now" },
    ];
    expect(findPatientTriggeredEmergency(msgs, { nowMs: now, dismissedAt: ago(15) })?.text).toBe("Go to hospital now");
  });
});
