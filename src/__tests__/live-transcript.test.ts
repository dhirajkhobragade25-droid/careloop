import { describe, it, expect } from "vitest";
import { appendPiece, isSpokenTextPart, readTranscriptPieces } from "@/lib/live-transcript";

describe("Live voice transcript (patient's words shown as heard)", () => {
  it("reads the patient's and CareLoop's words from serverContent", () => {
    expect(
      readTranscriptPieces({ serverContent: { inputTranscription: { text: " Aaj subah BP" } } })
    ).toEqual({ patient: " Aaj subah BP", agent: "" });
    expect(
      readTranscriptPieces({ serverContent: { outputTranscription: { text: "Namaste" } } })
    ).toEqual({ patient: "", agent: "Namaste" });
  });

  it("also reads transcription sent at the top level of a message", () => {
    expect(readTranscriptPieces({ inputTranscription: { text: "चक्कर" } }).patient).toBe("चक्कर");
  });

  it("returns empty words for audio-only, malformed or empty messages", () => {
    expect(readTranscriptPieces({ serverContent: { modelTurn: { parts: [{ inlineData: { data: "AA==" } }] } } })).toEqual({
      patient: "",
      agent: "",
    });
    expect(readTranscriptPieces(null)).toEqual({ patient: "", agent: "" });
    expect(readTranscriptPieces("text")).toEqual({ patient: "", agent: "" });
    expect(readTranscriptPieces({ serverContent: { inputTranscription: { text: 42 } } }).patient).toBe("");
  });

  it("builds a sentence from pieces exactly as spoken, without translating or reordering", () => {
    let said = "";
    for (const piece of [" Aaj", " subah", " BP 150", " by 95", " tha"]) said = appendPiece(said, piece);
    expect(said).toBe("Aaj subah BP 150 by 95 tha");

    let hindi = "";
    for (const piece of ["आज", " सुबह", " बीपी", " 150/95"]) hindi = appendPiece(hindi, piece);
    expect(hindi).toBe("आज सुबह बीपी 150/95");
  });

  it("keeps words split inside a piece and collapses extra spaces", () => {
    expect(appendPiece("Metfor", "min")).toBe("Metformin");
    expect(appendPiece("BP  150", "   ")).toBe("BP 150 ");
    expect(appendPiece("same", "")).toBe("same");
  });

  it("never treats the model's thinking as words to show the patient", () => {
    expect(isSpokenTextPart({ text: "Namaste ji" })).toBe(true);
    expect(isSpokenTextPart({ text: "Patient BP high, consider triage", thought: true })).toBe(false);
    expect(isSpokenTextPart({ text: "   " })).toBe(false);
    expect(isSpokenTextPart({ inlineData: { data: "AA==" } })).toBe(false);
    expect(isSpokenTextPart(null)).toBe(false);
  });
});
