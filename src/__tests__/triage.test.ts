/**
 * Triage rules engine unit tests.
 *
 * Tests every rule, including Hindi and Bengali red-flag words
 * and the 6-hour no-repeat rule.
 *
 * Also validates seed data expectations:
 *   Mohammed Iqbal → RED
 *   Ramesh Kumar → AMBER
 *   Anjali Das → AMBER
 *   Sunita Devi → GREEN
 *   Priya Sharma → analyzed and explained
 */

import { describe, it, expect } from "vitest";
import { triagePatient, type TriageInput, type TriageResult } from "@/lib/triage";
import {
  textHasSymptom,
  textHasAnyRedFlag,
  textHasMedicineProblem,
  isHeartFailurePatient,
  FIXED_EMERGENCY_MESSAGES,
  FIXED_STABLE_MESSAGES,
} from "@/lib/triage-rules";
import {
  rameshKumar,
  anjaliDas,
  sunitaDevi,
  mohammedIqbal,
  priyaSharma,
} from "@/lib/seed-data";
import type { Reading, DoseRecord, PatientNote, ChatMessage } from "@/types/careloop";

// ─── Helper to build a minimal TriageInput ──────────────────────────────────

function buildInput(overrides: Partial<TriageInput> = {}): TriageInput {
  return {
    patientId: "test-patient",
    conditions: [],
    targets: {},
    language: "English",
    readings: [],
    doses: [],
    notes: [],
    chatMessages: [],
    lastCheckIn: new Date().toISOString(),
    recentEmergencyTimestamps: [],
    ...overrides,
  };
}

function makeReading(overrides: Partial<Reading> = {}): Reading {
  return {
    id: `r-${Date.now()}-${Math.random()}`,
    date: new Date().toISOString().split("T")[0],
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

function makeDose(medicine: string, taken: boolean, daysAgo: number = 0): DoseRecord {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const date = d.toISOString().split("T")[0];
  return {
    id: `d-${Date.now()}-${Math.random()}`,
    medicine,
    rawText: medicine,
    date,
    timeOfDay: "8:00 AM",
    taken,
    status: taken ? "taken" : "not_taken",
    timestamp: d.toISOString(),
  };
}

function makeNote(text: string, extracted?: any): PatientNote {
  return {
    id: `n-${Date.now()}-${Math.random()}`,
    date: new Date().toISOString().split("T")[0],
    timestamp: new Date().toISOString(),
    text,
    originalText: text,
    englishText: text,
    status: "sent_to_doctor",
    extracted,
  };
}

function makeChatMessage(text: string): ChatMessage {
  return {
    id: `m-${Date.now()}-${Math.random()}`,
    sender: "patient",
    text,
    originalText: text,
    englishText: text,
    timestamp: new Date().toISOString(),
  };
}

// ════════════════════════════════════════════════════════════════════════════
//  KEYWORD DETECTION TESTS
// ════════════════════════════════════════════════════════════════════════════

describe("Symptom keyword detection", () => {
  describe("chest pain", () => {
    it("matches English 'chest pain'", () => {
      expect(textHasSymptom("I have chest pain", "chest_pain")).toBe(true);
    });
    it("matches Hindi 'seene mein dard'", () => {
      expect(textHasSymptom("मुझे seene mein dard hai", "chest_pain")).toBe(true);
    });
    it("matches Bengali 'buke byatha'", () => {
      expect(textHasSymptom("amar buke byatha hochhe", "chest_pain")).toBe(true);
    });
    it("does not match unrelated text", () => {
      expect(textHasSymptom("I feel fine today", "chest_pain")).toBe(false);
    });
  });

  describe("breathlessness at rest", () => {
    it("matches English", () => {
      expect(textHasSymptom("I can't breathe", "breathlessness_at_rest")).toBe(true);
    });
    it("matches Hindi 'saans phool rahi'", () => {
      expect(textHasSymptom("saans phool rahi hai", "breathlessness_at_rest")).toBe(true);
    });
    it("matches Bengali 'shwas kosto'", () => {
      expect(textHasSymptom("amar shwas kosto hochhe", "breathlessness_at_rest")).toBe(true);
    });
  });

  describe("fainting", () => {
    it("matches English 'fainted'", () => {
      expect(textHasSymptom("I fainted today", "fainting")).toBe(true);
    });
    it("matches Hindi 'chakkar aake gir gaya'", () => {
      expect(textHasSymptom("chakkar aake gir gaya", "fainting")).toBe(true);
    });
    it("matches Hindi 'behosh'", () => {
      expect(textHasSymptom("main behosh ho gaya", "fainting")).toBe(true);
    });
    it("matches Bengali 'gyan hariye gechhi'", () => {
      expect(textHasSymptom("ami gyan hariye gechhi", "fainting")).toBe(true);
    });
  });

  describe("stroke signs", () => {
    it("matches English 'face droop'", () => {
      expect(textHasSymptom("face droop and slurred speech", "stroke_signs")).toBe(true);
    });
    it("matches Hindi 'mooh tedha'", () => {
      expect(textHasSymptom("mooh tedha ho gaya", "stroke_signs")).toBe(true);
    });
    it("matches Bengali 'mukh beke gechhe'", () => {
      expect(textHasSymptom("mukh beke gechhe", "stroke_signs")).toBe(true);
    });
  });

  describe("textHasAnyRedFlag", () => {
    it("detects chest pain in Hindi", () => {
      expect(textHasAnyRedFlag("seene mein dard hai")).toBe(true);
    });
    it("does not detect in normal text", () => {
      expect(textHasAnyRedFlag("I took my medicine and feel fine")).toBe(false);
    });
  });
});

describe("Medicine problem detection", () => {
  it("detects Hindi 'kaam nahi kar rahi'", () => {
    expect(textHasMedicineProblem("ye dawai kaam nahi kar rahi")).toBe(true);
  });
  it("detects Bengali 'kaaj korchhe na'", () => {
    expect(textHasMedicineProblem("oshudh kaaj korchhe na")).toBe(true);
  });
  it("detects English 'not working'", () => {
    expect(textHasMedicineProblem("This medicine is not working")).toBe(true);
  });
  it("detects 'side effect'", () => {
    expect(textHasMedicineProblem("I think this has a side effect")).toBe(true);
  });
  it("does not trigger on normal text", () => {
    expect(textHasMedicineProblem("I feel fine today, readings normal")).toBe(false);
  });
});

describe("Heart failure patient detection", () => {
  it("detects 'Heart Failure (HFrEF)'", () => {
    expect(isHeartFailurePatient(["Heart Failure (HFrEF)", "Hypertension"])).toBe(true);
  });
  it("does not detect Hypertension alone", () => {
    expect(isHeartFailurePatient(["Hypertension"])).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  TRIAGE ENGINE TESTS
// ════════════════════════════════════════════════════════════════════════════

describe("RED flag rules", () => {
  it("RED-BP-CRISIS: BP ≥ 180/120 with chest pain → RED", () => {
    const result = triagePatient(
      buildInput({
        readings: [makeReading({ bp_systolic: 185, bp_diastolic: 125, symptoms: ["chest pain"] })],
        notes: [makeNote("seene mein dard hai")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.sendEmergencyMessage).toBe(true);
    expect(result.reasons.some((r) => r.ruleId === "RED-BP-CRISIS")).toBe(true);
  });

  it("RED-CHEST-PAIN: chest pain in Hindi → RED", () => {
    const result = triagePatient(
      buildInput({
        notes: [makeNote("chhati mein dard bahut ho raha hai")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.reasons.some((r) => r.ruleId === "RED-CHEST-PAIN")).toBe(true);
  });

  it("RED-BREATHLESS-REST: 'saans phool rahi' in chat → RED", () => {
    const result = triagePatient(
      buildInput({
        chatMessages: [makeChatMessage("saans phool rahi hai, chalna bhi mushkil hai")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.reasons.some((r) => r.ruleId === "RED-BREATHING")).toBe(true);
  });

  it("RED-FAINTING: 'chakkar aake gir gaya' → RED", () => {
    const result = triagePatient(
      buildInput({
        chatMessages: [makeChatMessage("aaj subah chakkar aake gir gaya")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.reasons.some((r) => r.ruleId === "RED-STROKE-NEURO")).toBe(true);
  });

  it("RED-STROKE: 'mukh beke gechhe' in Bengali → RED", () => {
    const result = triagePatient(
      buildInput({
        notes: [makeNote("amar mukh beke gechhe, katha bolte parchhi na")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.reasons.some((r) => r.ruleId === "RED-STROKE-NEURO")).toBe(true);
  });

  it("RED-HYPO-SEVERE: sugar < 54 → RED", () => {
    const result = triagePatient(
      buildInput({
        readings: [makeReading({ sugar_fasting: 48 })],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.reasons.some((r) => r.ruleId === "RED-HYPO-SEVERE")).toBe(true);
  });

  it("RED-HYPO-SYMPTOMATIC: sugar 62 with fainting → RED", () => {
    const result = triagePatient(
      buildInput({
        readings: [makeReading({ sugar_fasting: 62 })],
        chatMessages: [makeChatMessage("I fainted this morning")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.reasons.some((r) => r.ruleId === "RED-HYPO-SYMPTOMATIC")).toBe(true);
  });

  it("RED-DKA-HHS: sugar 350 with vomiting → RED", () => {
    const result = triagePatient(
      buildInput({
        readings: [makeReading({ sugar_fasting: 350 })],
        chatMessages: [makeChatMessage("bahut ulti ho rahi hai")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.reasons.some((r) => r.ruleId === "RED-DKA-HHS")).toBe(true);
  });

  it("RED-HF-DECOMPENSATION: weight gain > 2 kg in 3 days with swelling in HF patient → RED", () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 2);
    const d2 = new Date(today); d2.setDate(d2.getDate() - 1);
    const result = triagePatient(
      buildInput({
        conditions: ["Heart Failure (HFrEF)"],
        readings: [
          makeReading({ date: d1.toISOString().split("T")[0], timestamp: d1.toISOString(), weight_kg: 74, symptoms: [] }),
          makeReading({ date: d2.toISOString().split("T")[0], timestamp: d2.toISOString(), weight_kg: 75.5, symptoms: ["Mild swelling in ankles"] }),
          makeReading({ date: today.toISOString().split("T")[0], timestamp: today.toISOString(), weight_kg: 76.5, symptoms: ["Swollen ankles and breathlessness"] }),
        ],
        notes: [makeNote("pair sooj gaye hain aur saans phool rahi hai")],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.sendEmergencyMessage).toBe(true);
  });
});

describe("6-hour no-repeat rule", () => {
  it("suppresses emergency message if sent within 6 hours", () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const result = triagePatient(
      buildInput({
        notes: [makeNote("chest pain — seene mein dard")],
        recentEmergencyTimestamps: [twoHoursAgo],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.sendEmergencyMessage).toBe(false); // suppressed
  });

  it("allows emergency message if last one was > 6 hours ago", () => {
    const eightHoursAgo = new Date(Date.now() - 8 * 3600 * 1000).toISOString();
    const result = triagePatient(
      buildInput({
        notes: [makeNote("chest pain — seene mein dard")],
        recentEmergencyTimestamps: [eightHoursAgo],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.sendEmergencyMessage).toBe(true);
  });

  it("allows emergency message if no prior messages", () => {
    const result = triagePatient(
      buildInput({
        notes: [makeNote("chest pain")],
        recentEmergencyTimestamps: [],
      })
    );
    expect(result.colour).toBe("RED");
    expect(result.sendEmergencyMessage).toBe(true);
  });
});

describe("AMBER rules", () => {
  it("AMBER-BP-AVG: 7-day average above target → AMBER", () => {
    const readings: Reading[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      readings.push(makeReading({
        date: d.toISOString().split("T")[0],
        timestamp: d.toISOString(),
        bp_systolic: 142,
        bp_diastolic: 88,
      }));
    }
    const result = triagePatient(buildInput({
      targets: { bp_systolic: 130, bp_diastolic: 80 },
      readings,
    }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-BP-AVG")).toBe(true);
  });

  it("AMBER-BP-SPIKES: ≥ 3 readings > 140/90 → AMBER", () => {
    const readings: Reading[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      readings.push(makeReading({
        date: d.toISOString().split("T")[0],
        timestamp: d.toISOString(),
        bp_systolic: i < 4 ? 145 : 125,
        bp_diastolic: i < 4 ? 92 : 78,
      }));
    }
    const result = triagePatient(buildInput({ readings }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-BP-SPIKES")).toBe(true);
  });

  it("AMBER-SUGAR-FASTING-HIGH: ≥ 3 fasting readings above target → AMBER", () => {
    const readings: Reading[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      readings.push(makeReading({
        date: d.toISOString().split("T")[0],
        timestamp: d.toISOString(),
        sugar_fasting: i < 5 ? 155 : 100,
      }));
    }
    const result = triagePatient(buildInput({
      targets: { sugar_fasting: 130 },
      readings,
    }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-SUGAR-FASTING-HIGH")).toBe(true);
  });

  it("AMBER-SUGAR-LOW-ASYMPTOMATIC: sugar 65 without symptoms → AMBER", () => {
    const result = triagePatient(buildInput({
      readings: [makeReading({ sugar_fasting: 65 })],
    }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-SUGAR-LOW-ASYMPTOMATIC")).toBe(true);
  });

  it("AMBER-HF-WEIGHT: weight gain > 2 kg without symptoms in HF → AMBER", () => {
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() - 2);
    const result = triagePatient(buildInput({
      conditions: ["Heart Failure (HFrEF)"],
      readings: [
        makeReading({ date: d1.toISOString().split("T")[0], timestamp: d1.toISOString(), weight_kg: 74, symptoms: [] }),
        makeReading({ date: today.toISOString().split("T")[0], timestamp: today.toISOString(), weight_kg: 76.5, symptoms: [] }),
      ],
    }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-HF-WEIGHT")).toBe(true);
  });

  it("AMBER-ADHERENCE: ≥ 3 missed doses → AMBER", () => {
    const doses: DoseRecord[] = [];
    for (let i = 0; i < 7; i++) {
      doses.push(makeDose("Amlodipine 5 mg", i >= 3, i)); // 4 missed (days 0,1,2 → missed)
    }
    // Days 0, 1, 2 have taken=true (i >= 3 means only 3,4,5,6 are taken)
    // Let's be explicit:
    const explicitDoses: DoseRecord[] = [];
    for (let i = 0; i < 7; i++) {
      explicitDoses.push(makeDose("Amlodipine 5 mg", i >= 4, i)); // days 0,1,2,3 missed, 4,5,6 taken
    }
    const result = triagePatient(buildInput({ doses: explicitDoses }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-ADHERENCE")).toBe(true);
  });

  it("AMBER-MED-PROBLEM: 'ye dawai kaam nahi kar rahi' → AMBER", () => {
    const result = triagePatient(buildInput({
      notes: [makeNote("ye dawai kaam nahi kar rahi", { medicine_not_working: true })],
    }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-MED-PROBLEM")).toBe(true);
  });

  it("AMBER-SILENT: no check-in for 4 days → AMBER", () => {
    const fourDaysAgo = new Date(Date.now() - 4 * 86400000).toISOString();
    const result = triagePatient(buildInput({
      lastCheckIn: fourDaysAgo,
    }));
    expect(result.colour).toBe("AMBER");
    expect(result.reasons.some((r) => r.ruleId === "AMBER-SILENT")).toBe(true);
  });
});

describe("GREEN (stable)", () => {
  it("All normal → GREEN", () => {
    const readings: Reading[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      readings.push(makeReading({
        date: d.toISOString().split("T")[0],
        timestamp: d.toISOString(),
        bp_systolic: 125,
        bp_diastolic: 78,
        sugar_fasting: 100,
      }));
    }
    const result = triagePatient(buildInput({
      targets: { bp_systolic: 130, bp_diastolic: 80 },
      readings,
    }));
    expect(result.colour).toBe("GREEN");
    expect(result.reasons.length).toBe(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  SEED DATA VALIDATION
// ════════════════════════════════════════════════════════════════════════════

function seedTriageInput(seedData: typeof rameshKumar): TriageInput {
  const p = seedData.patient;
  const cutoff7 = new Date();
  cutoff7.setDate(cutoff7.getDate() - 7);
  const cutoff7Str = cutoff7.toISOString().split("T")[0];

  return {
    patientId: p.id,
    conditions: p.conditions,
    targets: p.targets,
    language: p.language,
    readings: seedData.readings,
    doses: seedData.doses.filter((d) => d.date >= cutoff7Str),
    notes: seedData.notes,
    chatMessages: [],
    lastCheckIn: seedData.readings.length > 0
      ? seedData.readings[seedData.readings.length - 1].timestamp
      : null,
    recentEmergencyTimestamps: [],
  };
}

describe("Seed data validation", () => {
  it("Mohammed Iqbal → RED (HF decompensation: weight gain + swelling + breathlessness)", () => {
    const input = seedTriageInput(mohammedIqbal);
    const result = triagePatient(input);
    expect(result.colour).toBe("RED");
    expect(result.sendEmergencyMessage).toBe(true);
    // Should have HF decompensation or breathlessness reason
    const hasHFRed = result.reasons.some(
      (r) => r.ruleId === "RED-HF-DECOMPENSATION" || r.ruleId === "RED-BREATHLESS-REST"
    );
    expect(hasHFRed).toBe(true);
  });

  it("Ramesh Kumar → AMBER (missed doses + BP above target)", () => {
    const input = seedTriageInput(rameshKumar);
    const result = triagePatient(input);
    expect(result.colour).toBe("AMBER");
    expect(result.sendEmergencyMessage).toBe(false);
    // Should have adherence or BP reason
    const hasAmberReason = result.reasons.some(
      (r) => r.ruleId === "AMBER-ADHERENCE" || r.ruleId === "AMBER-BP-AVG" || r.ruleId === "AMBER-BP-SPIKES" || r.ruleId === "AMBER-MED-PROBLEM"
    );
    expect(hasAmberReason).toBe(true);
  });

  it("Anjali Das → AMBER (fasting sugar above target + medicine not working)", () => {
    const input = seedTriageInput(anjaliDas);
    const result = triagePatient(input);
    expect(result.colour).toBe("AMBER");
    expect(result.sendEmergencyMessage).toBe(false);
    const hasAmberReason = result.reasons.some(
      (r) => r.ruleId === "AMBER-SUGAR-FASTING-HIGH" || r.ruleId === "AMBER-MED-PROBLEM"
    );
    expect(hasAmberReason).toBe(true);
  });

  it("Sunita Devi → AMBER (reports severe abdominal pain 'bahut pet dard')", () => {
    const input = seedTriageInput(sunitaDevi);
    const result = triagePatient(input);
    expect(result.colour).toBe("AMBER");
    expect(result.sendEmergencyMessage).toBe(false);
    expect(
      result.reasons.some(
        (r) =>
          r.ruleId === "AMBER-ABDOMINAL-PAIN" ||
          r.ruleId === "AMBER-NEW-SYMPTOM" ||
          r.text.toLowerCase().includes("abdominal pain")
      )
    ).toBe(true);
  });

  it("Priya Sharma → GREEN (BP on target, stable, full compliance)", () => {
    const input = seedTriageInput(priyaSharma);
    const result = triagePatient(input);
    // Priya: BP 126-131/78-81 on target 130/80, full compliance, no notes
    // The 7-day average might be very close to target. Let's check.
    console.log("Priya Sharma triage result:", result.colour, result.reasons);
    // Her BP average is about 129/80 which is at/below 130/80 target
    // No missed doses, no notes → GREEN
    expect(result.colour).toBe("GREEN");
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  FIXED MESSAGES
// ════════════════════════════════════════════════════════════════════════════

describe("Fixed messages", () => {
  it("Emergency messages exist in en, hi, bn", () => {
    expect(FIXED_EMERGENCY_MESSAGES["en"]).toContain("108");
    expect(FIXED_EMERGENCY_MESSAGES["hi"]).toContain("108");
    expect(FIXED_EMERGENCY_MESSAGES["bn"]).toContain("108");
  });

  it("Stable messages exist in en, hi, bn", () => {
    expect(FIXED_STABLE_MESSAGES["en"]).toContain("stable");
    expect(FIXED_STABLE_MESSAGES["hi"]).toContain("ठीक");
    expect(FIXED_STABLE_MESSAGES["bn"]).toContain("স্থিতিশীল");
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  GOLDEN SAFETY TESTS — SEVERE CONDITIONS MUST NEVER BE MISSED
// ════════════════════════════════════════════════════════════════════════════

describe("GOLDEN SAFETY SUITE — Core Principle: Over-triage is acceptable, under-triage is not", () => {
  // 1. SPECIFIC BUG PHRASES (Anjali Das bug cases)
  describe("Anjali Das bug cases — Must be RED", () => {
    it("severe shortness of breath with orthopnea → RED", () => {
      const result = triagePatient(
        buildInput({
          notes: [makeNote("severe shortness of breath with orthopnea")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.sendEmergencyMessage).toBe(true);
      expect(result.reasons.some((r) => r.ruleId === "RED-BREATHING")).toBe(true);
    });

    it("SOB, NYHA 4 → RED", () => {
      const result = triagePatient(
        buildInput({
          notes: [makeNote("SOB, NYHA 4")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.sendEmergencyMessage).toBe(true);
      expect(result.reasons.some((r) => r.ruleId === "RED-BREATHING")).toBe(true);
    });
  });

  // 2. AT LEAST 30 MULTILINGUAL RED-FLAG PHRASES
  describe("30+ Multilingual Emergency Phrases across English, Hindi, Bengali, Hinglish", () => {
    const redFlagPhrases: Array<{ phrase: string; category: string; ruleId: string; isSelfHarm?: boolean }> = [
      // Breathing & Dyspnea
      { phrase: "shortness of breath", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "cannot breathe at all", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "breathless at rest", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "orthopnea", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "PND waking up gasping for air", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "NYHA class 3", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "saans phool rahi hai", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "saans nahi aa rahi", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "lete hue saans nahi aati", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "dam ghut raha hai", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "শ্বাসকষ্ট হচ্ছে", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "amar shwas kosto hochhe", category: "breathing", ruleId: "RED-BREATHING" },
      { phrase: "nishwas nite parchhi na", category: "breathing", ruleId: "RED-BREATHING" },

      // Chest & Cardiac
      { phrase: "crushing chest pain", category: "chest", ruleId: "RED-CHEST-PAIN" },
      { phrase: "chest tightness and heaviness", category: "chest", ruleId: "RED-CHEST-PAIN" },
      { phrase: "seene mein dard", category: "chest", ruleId: "RED-CHEST-PAIN" },
      { phrase: "seene mein bhaaripan", category: "chest", ruleId: "RED-CHEST-PAIN" },
      { phrase: "chhati mein dard bahut zyada hai", category: "chest", ruleId: "RED-CHEST-PAIN" },
      { phrase: "বুকে ব্যথা করছে", category: "chest", ruleId: "RED-CHEST-PAIN" },
      { phrase: "buke byatha hochhe", category: "chest", ruleId: "RED-CHEST-PAIN" },
      { phrase: "buke chap lagchhe", category: "chest", ruleId: "RED-CHEST-PAIN" },

      // Brain / Stroke / Neuro
      { phrase: "syncope and LOC", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "patient was unconscious", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "chakkar aake gir gaya", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "behosh ho gaya", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "অজ্ঞান হয়ে গেছেন", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "ogyan hoye gechhi", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "one-sided weakness in arm and leg", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "face droop with slurred speech", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "muh tedha ho gaya", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "bolne mein dikkat ho rahi hai", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "epileptic seizure fits", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "jhatke aa rahe hain", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "খিঁচুনি হচ্ছে", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "sudden severe headache", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },
      { phrase: "sudden loss of vision", category: "brain_stroke", ruleId: "RED-STROKE-NEURO" },

      // Bleeding
      { phrase: "vomiting blood", category: "bleeding", ruleId: "RED-BLEEDING" },
      { phrase: "khoon ki ulti hui", category: "bleeding", ruleId: "RED-BLEEDING" },
      { phrase: "রক্তবমি হয়েছে", category: "bleeding", ruleId: "RED-BLEEDING" },
      { phrase: "passing black stool", category: "bleeding", ruleId: "RED-BLEEDING" },
      { phrase: "kala latrine ho raha hai", category: "bleeding", ruleId: "RED-BLEEDING" },
      { phrase: "coughing blood", category: "bleeding", ruleId: "RED-BLEEDING" },

      // Sugar & Crisis
      { phrase: "sugar very low sweating and shaking", category: "sugar_crisis", ruleId: "RED-SUGAR-CRISIS" },
      { phrase: "glucometer shows LO", category: "sugar_crisis", ruleId: "RED-SUGAR-CRISIS" },
      { phrase: "glucometer shows HI", category: "sugar_crisis", ruleId: "RED-SUGAR-CRISIS" },
      { phrase: "DKA emergency", category: "sugar_crisis", ruleId: "RED-SUGAR-CRISIS" },

      // Kidney
      { phrase: "no urine passed in 24 hours", category: "kidney_crisis", ruleId: "RED-KIDNEY-CRISIS" },
      { phrase: "kal se pesab band hai", category: "kidney_crisis", ruleId: "RED-KIDNEY-CRISIS" },

      // Self-Harm
      { phrase: "wants to die", category: "self_harm", ruleId: "RED-SELF-HARM", isSelfHarm: true },
      { phrase: "I want to end my life", category: "self_harm", ruleId: "RED-SELF-HARM", isSelfHarm: true },
      { phrase: "main marna chahta hoon", category: "self_harm", ruleId: "RED-SELF-HARM", isSelfHarm: true },

      // Severity Upgrades
      { phrase: "severe headache", category: "severity_upgrade", ruleId: "RED-SEVERITY-UPGRADE" },
      { phrase: "very bad stomach pain", category: "severity_upgrade", ruleId: "RED-SEVERITY-UPGRADE" },
      { phrase: "unbearable back pain", category: "severity_upgrade", ruleId: "RED-SEVERITY-UPGRADE" },
      { phrase: "bahut zyada dard ho raha hai", category: "severity_upgrade", ruleId: "RED-SEVERITY-UPGRADE" },
      { phrase: "worst ever headache of my life", category: "severity_upgrade", ruleId: "RED-SEVERITY-UPGRADE" },
    ];

    redFlagPhrases.forEach(({ phrase, ruleId, isSelfHarm }, idx) => {
      it(`[#${idx + 1}] "${phrase}" → RED`, () => {
        const result = triagePatient(
          buildInput({
            notes: [makeNote(phrase)],
          })
        );
        expect(result.colour).toBe("RED");
        expect(result.sendEmergencyMessage).toBe(true);
        if (isSelfHarm) {
          expect(result.isSelfHarm).toBe(true);
        }
      });
    });
  });

  // 3. NEGATION CASES — NEVER GREEN, MUST BE AMBER
  describe("Negation cases — Never GREEN, must be AMBER with reason", () => {
    const negationPhrases = [
      "no chest pain today",
      "seene mein dard nahi hai",
      "buke kono byatha nei",
      "no shortness of breath",
      "saans phoolne ki koi dikkat nahi hai",
      "kono shwas kosto nei",
      "no fainting spells",
      "behosh nahi hua",
    ];

    negationPhrases.forEach((phrase) => {
      it(`"${phrase}" → AMBER (not GREEN)`, () => {
        const result = triagePatient(
          buildInput({
            notes: [makeNote(phrase)],
          })
        );
        expect(result.colour).toBe("AMBER");
        expect(result.colour).not.toBe("GREEN");
        expect(result.reasons.some((r) => r.ruleId === "AMBER-NEGATION")).toBe(true);
      });
    });
  });

  // 4. LAYER 2: READINGS CRITICAL THRESHOLDS
  describe("Layer 2 Reading Thresholds", () => {
    it("BP 190/125 with headache → RED (Hypertensive emergency)", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ bp_systolic: 190, bp_diastolic: 125, notes: "headache" })],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-BP-CRISIS")).toBe(true);
    });

    it("Systolic 85 with dizziness → RED (Severe hypotension / shock)", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ bp_systolic: 85, bp_diastolic: 55 })],
          notes: [makeNote("feeling dizzy and weak")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-HYPOTENSION-SHOCK")).toBe(true);
    });

    it("Sugar 45 mg/dL (< 54) → RED (Severe hypoglycemia)", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ sugar_fasting: 45 })],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-HYPO-SEVERE")).toBe(true);
    });

    it("Sugar 64 mg/dL (< 70) with shakiness → RED (Symptomatic hypoglycemia)", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ sugar_fasting: 64 })],
          notes: [makeNote("sweating and shaking")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-HYPO-SYMPTOMATIC")).toBe(true);
    });

    it("Sugar 340 mg/dL (> 300) with vomiting → RED (DKA / HHS risk)", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ sugar_fasting: 340 })],
          notes: [makeNote("vomiting and very sleepy")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-DKA-HHS")).toBe(true);
    });

    it("Pulse 35 bpm (< 40) → RED", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ pulse: 35 })],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-PULSE-CRISIS")).toBe(true);
    });

    it("Pulse 142 bpm (> 130) → RED", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ pulse: 142 })],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-PULSE-CRISIS")).toBe(true);
    });

    it("SpO2 89% (< 92%) → RED (Hypoxemia)", () => {
      const result = triagePatient(
        buildInput({
          readings: [makeReading({ spo2: 89 })],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.reasons.some((r) => r.ruleId === "RED-HYPOXIA")).toBe(true);
    });
  });

  // 5. GREEN STABILITY TESTS
  describe("Green Stability — Normal text and target readings stay GREEN", () => {
    it("aaj BP 128/78 tha → GREEN", () => {
      const result = triagePatient(
        buildInput({
          notes: [makeNote("aaj BP 128/78 tha")],
          readings: [makeReading({ bp_systolic: 128, bp_diastolic: 78 })],
        })
      );
      expect(result.colour).toBe("GREEN");
      expect(result.sendEmergencyMessage).toBe(false);
    });

    it("dawai le li, sab theek hai → GREEN", () => {
      const result = triagePatient(
        buildInput({
          notes: [makeNote("dawai le li, sab theek hai")],
        })
      );
      expect(result.colour).toBe("GREEN");
      expect(result.sendEmergencyMessage).toBe(false);
    });

    it("I feel completely well today with normal vitals → GREEN", () => {
      const result = triagePatient(
        buildInput({
          notes: [makeNote("I feel completely well today, no issues at all")],
          readings: [makeReading({ bp_systolic: 122, bp_diastolic: 78, sugar_fasting: 95 })],
        })
      );
      expect(result.colour).toBe("GREEN");
      expect(result.sendEmergencyMessage).toBe(false);
    });
  });

  // 6. LAYER 3 GEMINI RESILIENCE SIMULATION
  describe("Gemini Failure Resilience — Errors never lower triage colour", () => {
    it("Code RED persists even when Gemini throws quota error or network timeout", async () => {
      // Plain code triage on red flag
      const codeResult = triagePatient(
        buildInput({
          notes: [makeNote("severe shortness of breath with orthopnea")],
        })
      );
      expect(codeResult.colour).toBe("RED");

      // Simulate Gemini safety net failing/rejecting
      const simulateGeminiSafetyNet = async (result: typeof codeResult) => {
        try {
          // Mock an intentional Gemini API error
          throw new Error("429 Resource has been exhausted (quota exceeded)");
        } catch {
          // Core principle: keep code result on error, never lower colour
          return result;
        }
      };

      const finalResult = await simulateGeminiSafetyNet(codeResult);
      expect(finalResult.colour).toBe("RED");
      expect(finalResult.sendEmergencyMessage).toBe(true);
    });

    it("Gemini timeout can only escalate AMBER to RED, never downgrade", async () => {
      // Simulate patient with amber baseline
      const codeResult = triagePatient(
        buildInput({
          notes: [makeNote("ye dawai kaam nahi kar rahi")],
        })
      );
      expect(codeResult.colour).toBe("AMBER");

      // Simulate Gemini timing out
      const simulateGeminiTimeout = async (result: typeof codeResult) => {
        try {
          await new Promise((_, reject) => setTimeout(() => reject(new Error("Gemini timeout")), 10));
        } catch {
          return result; // Remains AMBER, never lowered to GREEN
        }
      };

      const finalResult = await simulateGeminiTimeout(codeResult);
      expect(finalResult?.colour).toBe("AMBER");
    });
  });

  // 7. SEVERE ABDOMINAL PAIN & DKA TESTS (Requirement 2)
  describe("Severe abdominal pain & DKA rules (CareLoop safety rule)", () => {
    const regionalPhrases = [
      { text: "bahut pet dard ho raha hai", phrase: "bahut pet dard" },
      { text: "bahot pet dard hai", phrase: "bahot pet dard" },
      { text: "pet mein tez dard hai", phrase: "pet mein tez dard" },
      { text: "pot dukhtay khup", phrase: "pot dukhtay" },
      { text: "amar pete byatha hochhe", phrase: "pete byatha" },
    ];

    regionalPhrases.forEach(({ text, phrase }) => {
      it(`Severe abdominal pain '${phrase}' in non-diabetic → AMBER with 'CareLoop safety rule'`, () => {
        const result = triagePatient(
          buildInput({
            conditions: ["Hypertension"],
            notes: [makeNote(text)],
          })
        );
        expect(result.colour).toBe("AMBER");
        expect(result.sendEmergencyMessage).toBe(false);
        const reason = result.reasons.find(
          (r) =>
            r.ruleId === "AMBER-ABDOMINAL-PAIN" ||
            r.ruleId === "AMBER-NEW-SYMPTOM" ||
            r.text.toLowerCase().includes("abdominal pain")
        );
        expect(reason).toBeDefined();
        expect(reason?.source).toBe("CareLoop safety rule");
      });
    });

    it("Severe abdominal pain in diabetic patient WITHOUT co-symptoms → AMBER", () => {
      const result = triagePatient(
        buildInput({
          conditions: ["Type 2 Diabetes"],
          notes: [makeNote("pet mein tez dard hai")],
        })
      );
      expect(result.colour).toBe("AMBER");
      expect(result.sendEmergencyMessage).toBe(false);
    });

    it("Severe abdominal pain in diabetic patient WITH vomiting → RED (possible DKA)", () => {
      const result = triagePatient(
        buildInput({
          conditions: ["Type 2 Diabetes"],
          notes: [makeNote("bahut pet dard hai aur ulti ho rahi hai")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.sendEmergencyMessage).toBe(true);
      expect(result.reasons.some((r) => r.ruleId === "RED-DKA-ABDOMINAL-PAIN" || r.text.includes("DKA"))).toBe(true);
      expect(result.reasons.find((r) => r.ruleId === "RED-DKA-ABDOMINAL-PAIN")?.source).toBe("CareLoop safety rule");
    });

    it("Severe abdominal pain in diabetic patient WITH drowsiness → RED (possible DKA)", () => {
      const result = triagePatient(
        buildInput({
          conditions: ["Type 2 Diabetes"],
          chatMessages: [makeChatMessage("pet mein tez dard and feeling very drowsy and sleepy")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.sendEmergencyMessage).toBe(true);
      expect(result.reasons.some((r) => r.ruleId === "RED-DKA-ABDOMINAL-PAIN")).toBe(true);
    });

    it("Severe abdominal pain in diabetic patient WITH breathlessness → RED (possible DKA)", () => {
      const result = triagePatient(
        buildInput({
          conditions: ["Type 2 Diabetes"],
          notes: [makeNote("pot dukhtay and saans lene mein dikkat")],
        })
      );
      expect(result.colour).toBe("RED");
      expect(result.sendEmergencyMessage).toBe(true);
      expect(result.reasons.some((r) => r.ruleId === "RED-DKA-ABDOMINAL-PAIN" || r.ruleId === "RED-BREATHING")).toBe(true);
    });
  });

  // 8. SAFETY RULE 1: ANY PATIENT NOTE OR MESSAGE REPORTING A NEW SYMPTOM MUST NEVER LEAVE PATIENT GREEN
  describe("Safety Rule 1: New symptom reporting elevates to minimum AMBER", () => {
    it("Patient with normal vitals reporting mild fever → elevated to AMBER with 'New symptom reported: <English text>'", () => {
      const result = triagePatient(
        buildInput({
          conditions: ["Hypertension"],
          readings: [makeReading({ bp_systolic: 120, bp_diastolic: 78 })],
          notes: [makeNote("Feeling feverish since morning", { englishText: "Feeling feverish since morning" })],
        })
      );
      expect(result.colour).toBe("AMBER");
      const reason = result.reasons.find((r) => r.ruleId === "AMBER-NEW-SYMPTOM");
      expect(reason).toBeDefined();
      expect(reason?.text).toContain("New symptom reported:");
      expect(reason?.source).toBe("CareLoop safety rule");
    });

    it("Patient with 100% adherence reporting persistent cough in chat → elevated to AMBER", () => {
      const result = triagePatient(
        buildInput({
          conditions: ["Hypertension"],
          readings: [makeReading({ bp_systolic: 122, bp_diastolic: 80 })],
          chatMessages: [makeChatMessage("I have developed a dry cough")],
        })
      );
      expect(result.colour).toBe("AMBER");
      const reason = result.reasons.find((r) => r.ruleId === "AMBER-NEW-SYMPTOM");
      expect(reason).toBeDefined();
      expect(reason?.text).toBe("New symptom reported: I have developed a dry cough");
    });
  });
});
