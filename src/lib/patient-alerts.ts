/**
 * When the patient app shows the red emergency card.
 *
 * Only right after the patient has sent a red-flag message or reading: the
 * system then puts a fixed emergency message in the chat. The card shows when
 * - that emergency message came within a few minutes of a message the patient
 *   sent (so it was the patient's own words, not old data, a daily round or an
 *   automatic job), and
 * - it is less than 30 minutes old, and
 * - the patient has not closed the card, and the doctor has not acknowledged it.
 *
 * A triage colour alone never shows it (patients are not told their colour).
 * The fixed emergency message itself stays in the chat thread.
 */

export interface EmergencyCandidate {
  sender?: string;
  isEmergency?: boolean;
  isFixedMessage?: boolean;
  timestamp?: string;
  text?: string;
}

export const EMERGENCY_CARD_MINUTES = 30;
/** How soon after the patient's own message the emergency message must follow. */
export const TRIGGER_WINDOW_MINUTES = 3;

function timeOf(m: EmergencyCandidate): number {
  return Date.parse(m.timestamp || "");
}

function isEmergencyMessage(m: EmergencyCandidate): boolean {
  return Boolean(m.isEmergency) || (m.sender === "system" && Boolean(m.isFixedMessage));
}

export function findPatientTriggeredEmergency<T extends EmergencyCandidate>(
  messages: T[],
  opts: { clearedAt?: string | null; dismissedAt?: string | null; nowMs?: number } = {}
): T | null {
  const nowMs = opts.nowMs ?? Date.now();
  const limits = [nowMs - EMERGENCY_CARD_MINUTES * 60 * 1000];
  for (const stamp of [opts.clearedAt, opts.dismissedAt]) {
    const t = stamp ? Date.parse(stamp) : NaN;
    if (Number.isFinite(t)) limits.push(t);
  }
  const since = Math.max(...limits);

  const patientTimes = messages
    .filter((m) => m.sender === "patient")
    .map(timeOf)
    .filter((t) => Number.isFinite(t));

  let best: T | null = null;
  for (const m of messages) {
    if (!isEmergencyMessage(m)) continue;
    const at = timeOf(m);
    if (!Number.isFinite(at) || at <= since) continue;
    const triggeredByPatient = patientTimes.some(
      (p) => p <= at + 5000 && p >= at - TRIGGER_WINDOW_MINUTES * 60 * 1000
    );
    if (!triggeredByPatient) continue;
    if (!best || at > timeOf(best)) best = m;
  }
  return best;
}
