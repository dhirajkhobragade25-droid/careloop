/**
 * src/lib/speech-typing.ts
 *
 * Live voice typing with the phone browser's own speech recognition
 * (Chrome on Android, Safari on iPhone). The words appear in the text box
 * while the person speaks, exactly as heard; nothing is sent until they tap Send.
 * Where the browser has no speech recognition (some in-app browsers), voice
 * typing falls back to recording + Gemini on the server (use-dictation.ts).
 */

/** Speech recognition language for each CareLoop language */
export const SPEECH_LANG: Record<string, string> = {
  English: "en-IN",
  Hindi: "hi-IN",
  Bengali: "bn-IN",
  Marathi: "mr-IN",
};

export function speechLangFor(language: string): string {
  return SPEECH_LANG[language] || SPEECH_LANG.English;
}

/** The browser's SpeechRecognition constructor, or null when it has none */
export function getSpeechRecognition(): (new () => any) | null {
  if (typeof window === "undefined") return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface ResultLike {
  isFinal?: boolean;
  0?: { transcript?: string };
  [index: number]: { transcript?: string } | undefined;
}

/**
 * Builds the words heard so far from a SpeechRecognition results list.
 * Rebuilt from the whole list on every event (not appended), so phones that
 * resend earlier results do not repeat words.
 */
export function speechResultsText(results: ArrayLike<ResultLike> | null | undefined): {
  finalText: string;
  shownText: string;
} {
  let finalText = "";
  let interimText = "";
  const count = results?.length ?? 0;
  for (let i = 0; i < count; i++) {
    const r = results![i];
    const t = typeof r?.[0]?.transcript === "string" ? r[0]!.transcript! : "";
    if (r?.isFinal) finalText += ` ${t}`;
    else interimText += ` ${t}`;
  }
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  return { finalText: clean(finalText), shownText: clean(`${finalText} ${interimText}`) };
}

/** Speech errors after which the next tap should use recording + Gemini instead */
export const SPEECH_ERRORS_USE_RECORDER = new Set([
  "not-allowed",
  "service-not-allowed",
  "network",
  "language-not-supported",
  "audio-capture",
  "bad-grammar",
]);

/** Adds spoken words after what is already in the text box */
export function joinTyped(base: string, spoken: string): string {
  const b = base.trimEnd();
  const s = spoken.trim();
  if (!s) return base;
  return b ? `${b} ${s}` : s;
}
