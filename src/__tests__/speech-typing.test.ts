import { describe, it, expect } from "vitest";
import {
  joinTyped,
  speechLangFor,
  speechResultsText,
  SPEECH_ERRORS_USE_RECORDER,
  getSpeechRecognition,
} from "@/lib/speech-typing";

const result = (transcript: string, isFinal: boolean) => ({ 0: { transcript }, isFinal, length: 1 });

describe("Live voice typing (words appear in the box as spoken)", () => {
  it("uses Indian speech recognition for each CareLoop language", () => {
    expect(speechLangFor("Hindi")).toBe("hi-IN");
    expect(speechLangFor("Bengali")).toBe("bn-IN");
    expect(speechLangFor("Marathi")).toBe("mr-IN");
    expect(speechLangFor("English")).toBe("en-IN");
    expect(speechLangFor("Tamil")).toBe("en-IN");
  });

  it("shows interim words while speaking and keeps the final words exactly", () => {
    expect(speechResultsText([result("आज सुबह बीपी", false)])).toEqual({
      finalText: "",
      shownText: "आज सुबह बीपी",
    });
    expect(speechResultsText([result("आज सुबह बीपी 150/95 था", true)])).toEqual({
      finalText: "आज सुबह बीपी 150/95 था",
      shownText: "आज सुबह बीपी 150/95 था",
    });
  });

  it("rebuilds from the whole list, so resent results are not repeated", () => {
    const list = [result("Aaj BP", true), result(" 150 by 95", true), result(" tha", false)];
    const first = speechResultsText(list);
    const again = speechResultsText(list);
    expect(first).toEqual(again);
    expect(first).toEqual({ finalText: "Aaj BP 150 by 95", shownText: "Aaj BP 150 by 95 tha" });
  });

  it("handles empty or malformed results", () => {
    expect(speechResultsText(undefined)).toEqual({ finalText: "", shownText: "" });
    expect(speechResultsText([{ isFinal: true } as never])).toEqual({ finalText: "", shownText: "" });
  });

  it("adds spoken words after what was already typed, and restores the box when nothing was heard", () => {
    expect(joinTyped("", "चक्कर आ रहे हैं")).toBe("चक्कर आ रहे हैं");
    expect(joinTyped("Doctor sahab,", "chakkar aa rahe hain")).toBe("Doctor sahab, chakkar aa rahe hain");
    expect(joinTyped("Doctor sahab, ", "  ")).toBe("Doctor sahab, ");
  });

  it("switches to recording + Gemini after speech recognition errors that will repeat", () => {
    for (const code of ["not-allowed", "service-not-allowed", "network", "language-not-supported"]) {
      expect(SPEECH_ERRORS_USE_RECORDER.has(code)).toBe(true);
    }
    expect(SPEECH_ERRORS_USE_RECORDER.has("no-speech")).toBe(false);
    expect(SPEECH_ERRORS_USE_RECORDER.has("aborted")).toBe(false);
  });

  it("finds no speech recognition outside a browser", () => {
    expect(getSpeechRecognition()).toBeNull();
  });
});
