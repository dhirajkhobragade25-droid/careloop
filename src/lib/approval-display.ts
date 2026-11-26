/**
 * Display helpers for doctor approval cards (pure functions, unit tested).
 */

/** Splits a card's stored reason into a short list, each reason once. */
export function cleanReasonList(reason?: string | null): string[] {
  if (!reason) return [];
  const withoutPrefix = reason.replace(/^\s*RED FLAG(?:\s+in chat|\s*\([^)]*\))?\s*:\s*/i, "");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of withoutPrefix.split(/;\s*/)) {
    const text = part.trim().replace(/\.+$/, "");
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/**
 * Older alert cards stored the rule reasons in "Patient wrote" instead of the
 * patient's words. Those should not be shown as a quote from the patient.
 */
export function isRuleTextNotPatientWords(text?: string | null): boolean {
  if (!text) return false;
  return /Red-flag symptom detected|Immediate (?:emergency evaluation|medical attention) required|Severe presentation:|\(≥ ?180\/120\)/i.test(
    text
  );
}
