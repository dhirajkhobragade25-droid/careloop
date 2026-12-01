/**
 * src/lib/live-transcript.ts
 *
 * Reads the words Gemini Live writes out during a voice check-in, so the
 * patient sees exactly what they said and the code rules can check it.
 *
 * Live sends the words in small pieces inside `serverContent`:
 * `inputTranscription` is what the patient said, `outputTranscription` is
 * what CareLoop's voice said. The pieces carry their own spaces.
 */

export interface LiveTranscriptPieces {
  /** Words the patient said in this message ("" if none) */
  patient: string;
  /** Words CareLoop's voice said in this message ("" if none) */
  agent: string;
}

function textOf(value: unknown): string {
  if (value && typeof value === "object" && typeof (value as { text?: unknown }).text === "string") {
    return (value as { text: string }).text;
  }
  return "";
}

/** Pulls the transcription pieces out of one Live server message. */
export function readTranscriptPieces(message: unknown): LiveTranscriptPieces {
  if (!message || typeof message !== "object") return { patient: "", agent: "" };
  const m = message as Record<string, unknown>;
  const sc = (m.serverContent && typeof m.serverContent === "object" ? m.serverContent : {}) as Record<
    string,
    unknown
  >;
  return {
    patient: textOf(sc.inputTranscription) || textOf(m.inputTranscription),
    agent: textOf(sc.outputTranscription) || textOf(m.outputTranscription),
  };
}

/** Adds one piece to the words heard so far in a turn, keeping the speaker's own words and spacing. */
export function appendPiece(soFar: string, piece: string): string {
  if (!piece) return soFar;
  return (soFar + piece).replace(/\s+/g, " ").replace(/^ /, "");
}

/**
 * True for a model text part that is spoken words, not the model's own thinking.
 * Thinking is never shown to the patient (CareLoop rule: no reasoning to the patient).
 */
export function isSpokenTextPart(part: unknown): part is { text: string } {
  if (!part || typeof part !== "object") return false;
  const p = part as { text?: unknown; thought?: unknown };
  return typeof p.text === "string" && p.text.trim().length > 0 && p.thought !== true;
}
