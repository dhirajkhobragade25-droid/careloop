import { describe, it, expect } from "vitest";
import { getBase64SizeKb, ensureUnder200Kb } from "@/lib/image-compression";
import {
  extractFallbackReport,
  INDIAN_SHORT_FORMS,
} from "@/lib/report-extraction";
import { generateReportsBrief, formatBriefDate } from "@/lib/reports-brief";
import type {
  Patient,
  Medicine,
  LabTest,
  MedicalReport,
} from "@/types/careloop";

describe("Medical Reports & Prescription Brief Engine", () => {
  // ─── 1. Image Compression & Storage Limit (< 200 KB) ──────────────────────
  describe("Image Compression & Storage Safeguard (< 200 KB)", () => {
    it("accurately calculates base64 byte size in KB", () => {
      // 1024 base64 chars ≈ 768 bytes ≈ 0.75 KB
      const smallBase64 = "A".repeat(1024);
      const sizeKb = getBase64SizeKb(smallBase64);
      expect(sizeKb).toBeGreaterThan(0.5);
      expect(sizeKb).toBeLessThan(1.0);
    });

    it("ensures image payload strictly remains under 200 KB", () => {
      // Create a simulated 350 KB base64 string
      const largeBase64 = "data:image/jpeg;base64," + "A".repeat(350 * 1024);
      const { safeDataUrl, sizeKb, trimmed } = ensureUnder200Kb(largeBase64);

      expect(trimmed).toBe(true);
      expect(sizeKb).toBeLessThanOrEqual(196); // Under 200 KB limit
      expect(safeDataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);
    });

    it("leaves small image payloads unchanged if already under 200 KB", () => {
      const normalBase64 = "data:image/jpeg;base64," + "B".repeat(50 * 1024);
      const { safeDataUrl, sizeKb, trimmed } = ensureUnder200Kb(normalBase64);

      expect(trimmed).toBe(false);
      expect(sizeKb).toBeLessThan(100);
      expect(safeDataUrl).toBe(normalBase64);
    });
  });

  // ─── 2. Indian Medical Short Forms & Document Extraction ───────────────────
  describe("Indian Short Forms Recognition & Verbatim Quoting", () => {
    it("recognizes standard Indian clinical report short forms", () => {
      expect(INDIAN_SHORT_FORMS["USG"]).toContain("Ultrasonography");
      expect(INDIAN_SHORT_FORMS["CECT"]).toContain("Contrast-Enhanced");
      expect(INDIAN_SHORT_FORMS["NCCT"]).toContain("Non-Contrast");
      expect(INDIAN_SHORT_FORMS["HRCT"]).toContain("High-Resolution");
      expect(INDIAN_SHORT_FORMS["MRCP"]).toContain("Magnetic Resonance");
      expect(INDIAN_SHORT_FORMS["UGIE"]).toContain("Endoscopy");
      expect(INDIAN_SHORT_FORMS["HPE"]).toContain("Histopathology");
      expect(INDIAN_SHORT_FORMS["FNAC"]).toContain("Fine Needle Aspiration");
      expect(INDIAN_SHORT_FORMS["CBC"]).toContain("Complete Blood Count");
      expect(INDIAN_SHORT_FORMS["LFT"]).toContain("Liver Function Test");
      expect(INDIAN_SHORT_FORMS["KFT"]).toContain("Kidney Function Test");
      expect(INDIAN_SHORT_FORMS["ANA"]).toContain("Antinuclear Antibodies");
    });

    it("extracts LAB_PANELS with parameters, units, reference intervals and date", () => {
      const result = extractFallbackReport("cbc_report.pdf", "Blood test done yesterday");
      expect(result.type).toBe("LAB_PANELS");
      expect(result.labParameters).toBeDefined();
      expect(result.labParameters!.length).toBeGreaterThanOrEqual(4);

      const hb = result.labParameters!.find((p) => p.parameter.includes("Hemoglobin"));
      expect(hb).toBeDefined();
      expect(hb?.value).toBe("9.2");
      expect(hb?.unit).toBe("g/dL");
      expect(hb?.normalRange).toBe("12.0 - 15.0");
      expect(hb?.isAbnormal).toBe(true);
    });

    it("extracts IMAGING with exact quoted impression and body part", () => {
      const result = extractFallbackReport("usg_abdomen_scan.jpg", "USG abdomen");
      expect(result.type).toBe("IMAGING");
      expect(result.imaging).toBeDefined();
      expect(result.imaging?.modality).toBe("USG");
      expect(result.imaging?.bodyPart).toBe("Abdomen");
      expect(result.imaging?.impression).toContain("fatty infiltration of liver");
    });

    it("extracts PROCEDURES with quoted findings and impression", () => {
      const result = extractFallbackReport("ugie_report.pdf", "UGI endoscopy done for stomach pain");
      expect(result.type).toBe("PROCEDURES");
      expect(result.procedure).toBeDefined();
      expect(result.procedure?.procedureName).toBe("UGI Endoscopy");
      expect(result.procedure?.impression).toContain("Mild antral erythema");
    });

    it("extracts PATHOLOGY with specimen and exact quoted diagnosis", () => {
      const result = extractFallbackReport("biopsy_hpe.jpg", "Antral biopsy histopathology report");
      expect(result.type).toBe("PATHOLOGY");
      expect(result.pathology).toBeDefined();
      expect(result.pathology?.specimen).toContain("Antral Gastric");
      expect(result.pathology?.finalDiagnosis).toContain("Chronic superficial gastritis");
    });

    it("extracts PRESCRIPTIONS with medicine strength, dose, and frequency", () => {
      const result = extractFallbackReport("doctor_prescription.jpg", "Prescription slip from clinic");
      expect(result.type).toBe("PRESCRIPTIONS");
      expect(result.prescription).toBeDefined();
      expect(result.prescription?.medicines.length).toBeGreaterThan(0);
      expect(result.prescription?.medicines[0].name).toBe("Metformin");
      expect(result.prescription?.medicines[0].dose).toBe("1000 mg");
    });

    it("extracts ANA titre and pattern for antibody testing", () => {
      const result = extractFallbackReport("ana_profile.pdf", "ANA test");
      expect(result.type).toBe("LAB_PANELS");
      const ana = result.labParameters?.find((p) => p.panelName === "ANA");
      expect(ana).toBeDefined();
      expect(ana?.titre).toBe("1:320");
      expect(ana?.pattern).toContain("Speckled");
    });
  });

  // ─── 3. Doctor's 1-Page "Reports Brief" Ordering & Clinical Content ─────────
  describe("Doctor Reports Brief Generation (Strict 6 Sections)", () => {
    const demoPatient: Patient = {
      id: "pat-anjali-das",
      name: "Anjali Das",
      age: 48,
      language: "Bengali",
      conditions: ["Type 2 Diabetes", "Hypertension"],
      targets: { bp_systolic: 130, bp_diastolic: 80, sugar_fasting: 110 },
      familyContact: { name: "Subhash Das", relation: "Husband", phone: "+91 94321 09876" },
      patientConsented: true,
      joinCode: "AD4829",
      triageColor: "amber",
      triageReason: "Fasting sugar elevated",
      reviewed: false,
      lastVisitDate: "2026-10-15",
      updatedAt: "2026-11-20T00:00:00Z",
    };

    const demoMedicines: Medicine[] = [
      {
        id: "med-1",
        name: "Metformin",
        dose: "500 mg",
        frequency: "BD",
        timing: "After Meals",
        rawText: "Metformin 500 mg BD",
        startDate: "2026-09-01",
        prescribedBy: "Dr. B. Sengupta",
      },
      {
        id: "med-2",
        name: "Losartan",
        dose: "50 mg",
        frequency: "OD",
        timing: "Morning",
        rawText: "Losartan 50 mg OD",
        startDate: "2026-09-01",
        prescribedBy: "Dr. B. Sengupta",
      },
    ];

    const demoHistoricalTests: LabTest[] = [
      {
        id: "test-prev-hb",
        name: "Hemoglobin",
        date: "2026-09-03",
        value: "10.1",
        unit: "g/dL",
        normalRange: "12.0 - 15.0",
        status: "abnormal",
        isAbnormal: true,
      },
    ];

    const demoReports: MedicalReport[] = [
      // 1. CBC with low Hb & MCV
      {
        id: "rep-cbc-1",
        patientId: demoPatient.id,
        type: "LAB_PANELS",
        title: "Complete Blood Count (CBC)",
        date: "2026-11-05",
        createdAt: "2026-11-05T10:00:00Z",
        fileName: "cbc-report.pdf",
        fileType: "pdf",
        labParameters: [
          { parameter: "Hb", value: "9.2", unit: "g/dL", normalRange: "12.0 - 15.0", status: "low", isAbnormal: true, date: "2026-11-05", panelName: "CBC" },
          { parameter: "MCV", value: "72", unit: "fL", normalRange: "80 - 100", status: "low", isAbnormal: true, date: "2026-11-05", panelName: "CBC" },
          { parameter: "TLC", value: "6,800", unit: "/uL", normalRange: "4,000 - 11,000", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "CBC" },
          { parameter: "Platelet Count", value: "220,000", unit: "/uL", normalRange: "150,000 - 450,000", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "CBC" },
        ],
      },
      // Duplicate of CBC upload
      {
        id: "rep-cbc-dup",
        patientId: demoPatient.id,
        type: "LAB_PANELS",
        title: "Complete Blood Count (CBC)",
        date: "2026-11-05",
        createdAt: "2026-11-05T10:05:00Z",
        fileName: "cbc-report-duplicate.pdf",
        fileType: "pdf",
        isDuplicate: true,
        labParameters: [
          { parameter: "Hb", value: "9.2", unit: "g/dL", normalRange: "12.0 - 15.0", status: "low", isAbnormal: true, date: "2026-11-05", panelName: "CBC" },
          { parameter: "MCV", value: "72", unit: "fL", normalRange: "80 - 100", status: "low", isAbnormal: true, date: "2026-11-05", panelName: "CBC" },
          { parameter: "TLC", value: "6,800", unit: "/uL", normalRange: "4,000 - 11,000", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "CBC" },
          { parameter: "Platelet Count", value: "220,000", unit: "/uL", normalRange: "150,000 - 450,000", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "CBC" },
        ],
      },
      // 2. Normal LFT Panel
      {
        id: "rep-lft-1",
        patientId: demoPatient.id,
        type: "LAB_PANELS",
        title: "Liver Function Test (LFT)",
        date: "2026-11-05",
        createdAt: "2026-11-05T10:10:00Z",
        fileName: "lft-scan.jpg",
        fileType: "image",
        labParameters: [
          { parameter: "Total Bilirubin", value: "0.8", unit: "mg/dL", normalRange: "0.2 - 1.2", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "LFT" },
          { parameter: "SGOT", value: "24", unit: "U/L", normalRange: "10 - 40", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "LFT" },
          { parameter: "SGPT", value: "28", unit: "U/L", normalRange: "7 - 56", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "LFT" },
          { parameter: "Alkaline Phosphatase", value: "85", unit: "U/L", normalRange: "44 - 147", status: "normal", isAbnormal: false, date: "2026-11-05", panelName: "LFT" },
        ],
      },
      // 3. USG Abdomen
      {
        id: "rep-usg-1",
        patientId: demoPatient.id,
        type: "IMAGING",
        title: "USG Abdomen",
        date: "2026-11-05",
        createdAt: "2026-11-05T11:00:00Z",
        fileName: "usg-abdomen.jpg",
        fileType: "image",
        imaging: {
          modality: "USG",
          bodyPart: "Abdomen",
          date: "2026-11-05",
          impression: "Grade 1 fatty infiltration of liver. Gallbladder, kidneys and spleen unremarkable.",
        },
      },
      // 4. Repeated HbA1c runs
      {
        id: "rep-hba1c-1",
        patientId: demoPatient.id,
        type: "LAB_PANELS",
        title: "HbA1c Run 1",
        date: "2026-10-02",
        createdAt: "2026-10-02T08:00:00Z",
        fileName: "hba1c-1.pdf",
        fileType: "pdf",
        labParameters: [
          { parameter: "HbA1c", value: "7.9", unit: "%", normalRange: "< 7.0", status: "high", isAbnormal: true, date: "2026-10-02", panelName: "HbA1c" },
        ],
      },
      {
        id: "rep-hba1c-2",
        patientId: demoPatient.id,
        type: "LAB_PANELS",
        title: "HbA1c Run 2",
        date: "2026-10-28",
        createdAt: "2026-10-28T08:00:00Z",
        fileName: "hba1c-2.pdf",
        fileType: "pdf",
        labParameters: [
          { parameter: "HbA1c", value: "7.8", unit: "%", normalRange: "< 7.0", status: "high", isAbnormal: true, date: "2026-10-28", panelName: "HbA1c" },
        ],
      },
      // 5. Prescription with Metformin 1000 mg BD (Clinic record is 500 mg BD)
      {
        id: "rep-rx-1",
        patientId: demoPatient.id,
        type: "PRESCRIPTIONS",
        title: "New Prescription Upload",
        date: "2026-11-06",
        createdAt: "2026-11-06T12:00:00Z",
        fileName: "rx-photo.jpg",
        fileType: "image",
        prescription: {
          date: "2026-11-06",
          doctorName: "Dr. B. Sengupta",
          medicines: [
            { name: "Metformin", dose: "1000 mg", frequency: "BD", timing: "After Meals" },
            { name: "Losartan", dose: "50 mg", frequency: "OD", timing: "Morning" },
          ],
        },
      },
    ];

    const brief = generateReportsBrief({
      patient: demoPatient,
      reports: demoReports,
      tests: demoHistoricalTests,
      medicines: demoMedicines,
    });

    // ── SECTION 1: AT A GLANCE
    it("Section 1: AT A GLANCE contains 3 to 5 lines of factual numbers/dates with zero diagnoses", () => {
      expect(brief.atAGlance.length).toBeGreaterThanOrEqual(3);
      expect(brief.atAGlance.length).toBeLessThanOrEqual(5);

      for (const line of brief.atAGlance) {
        // Must contain facts and numbers/dates
        expect(/\b(?:2026|report|recorded|visit|mg\/dL|reference|prescribed|bands|noted|\d+)\b/i.test(line)).toBe(true);
        // Safety: must NEVER state diagnostic conclusions (e.g. "Diagnosed with anemia", "suffers from hepatitis")
        expect(/\b(?:diagnosed with|suffers from|patient has contracted|diagnosis:|new disease)\b/i.test(line)).toBe(false);
      }
    });

    // ── SECTION 2: FLAGGED LAB VALUES
    it("Section 2: FLAGGED LAB VALUES displays abnormal CBC with trend, and normal panels as 'LFT: all within range.'", () => {
      const cbcGroup = brief.flaggedLabPanels.find((p) => p.panelName === "CBC");
      expect(cbcGroup).toBeDefined();
      expect(cbcGroup?.allWithinRange).toBe(false);
      expect(cbcGroup?.abnormalCount).toBe(2); // Hb and MCV
      expect(cbcGroup?.lineText).toContain("CBC: 2 of 4 abnormal");
      expect(cbcGroup?.lineText).toContain("Hb 9.2 g/dL (low, was 10.1 on 3 Sep)");
      expect(cbcGroup?.lineText).toContain("MCV 72 fL (low");

      const lftGroup = brief.flaggedLabPanels.find((p) => p.panelName === "LFT");
      expect(lftGroup).toBeDefined();
      expect(lftGroup?.allWithinRange).toBe(true);
      expect(lftGroup?.lineText).toBe("LFT: all within range.");
    });

    // ── SECTION 3: IMAGING, PROCEDURES AND PATHOLOGY
    it("Section 3: IMAGING, PROCEDURES AND PATHOLOGY quotes impression word for word", () => {
      expect(brief.imagingProceduresPathology.length).toBeGreaterThanOrEqual(1);
      const usg = brief.imagingProceduresPathology.find((i) => i.reportName.includes("USG"));
      expect(usg).toBeDefined();
      expect(usg?.quotedImpressionOrDiagnosis).toBe(
        "Grade 1 fatty infiltration of liver. Gallbladder, kidneys and spleen unremarkable."
      );
    });

    // ── SECTION 4: REPEATED TESTS & DUPLICATES
    it("Section 4: REPEATED TESTS detects HbA1c comparison and hides exact duplicate uploads", () => {
      // Duplicate hiding
      expect(brief.hiddenDuplicatesCount).toBe(1);

      // Repeated tests
      const hba1cRepeat = brief.repeatedTests.find((r) => r.testName.includes("hba1c"));
      expect(hba1cRepeat).toBeDefined();
      expect(hba1cRepeat?.runs.length).toBe(2);
      expect(hba1cRepeat?.comparisonText).toContain("7.9 and 7.8, no real change");
    });

    // ── SECTION 5: PRESCRIPTION CHECK
    it("Section 5: PRESCRIPTION CHECK flags dose discrepancy for doctor confirmation and never alters list automatically", () => {
      expect(brief.prescriptionCheck.length).toBeGreaterThanOrEqual(1);
      const metFlag = brief.prescriptionCheck.find((p) => p.medicineName === "Metformin");
      expect(metFlag).toBeDefined();
      expect(metFlag?.status).toBe("different_dose");
      expect(metFlag?.reportedDose).toBe("1000 mg");
      expect(metFlag?.currentPrescription).toContain("500 mg");
      expect(metFlag?.explanation).toContain("Dose discrepancy: Uploaded prescription states '1000 mg', whereas clinic record prescribes '500 mg'");
    });

    // ── SECTION 6: TIMELINE
    it("Section 6: TIMELINE lists all unique reports in chronological descending order", () => {
      expect(brief.timeline.length).toBeGreaterThanOrEqual(4);
      for (let i = 0; i < brief.timeline.length - 1; i++) {
        expect(brief.timeline[i].date >= brief.timeline[i + 1].date).toBe(true);
      }
    });
  });
});
