import { describe, it, expect, vi } from "vitest";
import {
  queryReadings14Days,
  queryDoses7Days,
  queryNotesAndChat7Days,
  queryOpenQuestions,
  queryTimestamps,
  queryReports,
  queryClinicSummary,
} from "@/lib/queries";

describe("Fixed Firestore Queries Q1-Q7", () => {
  it("exports all 7 fixed query functions for the agent", () => {
    expect(typeof queryReadings14Days).toBe("function");
    expect(typeof queryDoses7Days).toBe("function");
    expect(typeof queryNotesAndChat7Days).toBe("function");
    expect(typeof queryOpenQuestions).toBe("function");
    expect(typeof queryTimestamps).toBe("function");
    expect(typeof queryReports).toBe("function");
    expect(typeof queryClinicSummary).toBe("function");
  });
});
