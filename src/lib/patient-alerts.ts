/**
 * When the patient app shows the red emergency card.
 *
 * Only right after the patient's own red-flag message or reading: the system
 * sends a fixed emergency message into the chat at that moment. The card shows
 * while that message is less than 6 hours old and the doctor has not yet
 * acknowledged it. A triage colour alone never shows it (patients are not told
 * their triage colour).
 */

export interface EmergencyCandidate {
  sender?: string;
  isEmergency?: boolean;
  isFixedMessage?: boolean;
  timestamp?: string;
  text?: string;
}

export const EMERGENCY_CARD_HOURS = 6;

export function findRecentEmergency<T extends EmergencyCandidate>(
  messages: T[],
  clearedAt?: string | null,
  nowMs: number = Date.now()
): T | null {
  const cleared = clearedAt ? Date.parse(clearedAt) : NaN;
  const since = Math.max(nowMs - EMERGENCY_CARD_HOURS * 3600 * 1000, Number.isFinite(cleared) ? cleared : -Infinity);
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    const isEmergency = Boolean(m.isEmergency) || (m.sender === "system" && Boolean(m.isFixedMessage));
    if (!isEmergency) continue;
    const at = Date.parse(m.timestamp || "");
    if (Number.isFinite(at) && at > since) return m;
  }
  return null;
}
