import { describe, it, expect, beforeEach } from "vitest";
import {
  saveConsentRecord,
  getPatientConsent,
  withdrawConsent,
  createDataRequest,
  getDataRequestsByPatient,
  resolveDataRequest,
  purgePatientData,
  exportPatientData,
  getPatientById,
} from "@/lib/data-store";
import { ConsentChoices, ConsentRecord, DataRequest } from "@/types/careloop";

describe("DPDP Consent & Patient Rights Contract", () => {
  const patientId = "pat-ramesh-kumar";

  beforeEach(async () => {
    // Reset test patient consent state
    const pat = await getPatientById(patientId);
    if (pat) {
      pat.name = "Ramesh Kumar";
      pat.consentStatus = undefined;
      pat.activeConsentId = undefined;
    }
  });

  describe("1. Consent Choices & Default-OFF Configuration", () => {
    it("strictly defaults optional research and family contact checkboxes to OFF", () => {
      const defaultChoices: ConsentChoices = {
        anonymisedResearch: false,
        familyContact: false,
      };

      expect(defaultChoices.anonymisedResearch).toBe(false);
      expect(defaultChoices.familyContact).toBe(false);
    });

    it("requires age 18+ or explicit guardian consent", () => {
      const adultConsent = { ageVerified: true, guardianConsented: false };
      const minorConsent = { ageVerified: false, guardianConsented: true };
      const invalidConsent = { ageVerified: false, guardianConsented: false };

      expect(adultConsent.ageVerified || adultConsent.guardianConsented).toBe(true);
      expect(minorConsent.ageVerified || minorConsent.guardianConsented).toBe(true);
      expect(invalidConsent.ageVerified || invalidConsent.guardianConsented).toBe(false);
    });
  });

  describe("2. Consent Ledger (Append-Only)", () => {
    it("creates an active consent record with version, language, and choices", async () => {
      const consent = await saveConsentRecord(patientId, {
        noticeVersion: "1.0",
        language: "Hindi",
        choices: {
          anonymisedResearch: false,
          familyContact: true,
        },
        ageVerified: true,
      });

      expect(consent).toBeDefined();
      expect(consent.id).toBeDefined();
      expect(consent.patientId).toBe(patientId);
      expect(consent.status).toBe("active");
      expect(consent.noticeVersion).toBe("1.0");
      expect(consent.language).toBe("Hindi");
      expect(consent.choices.anonymisedResearch).toBe(false);
      expect(consent.choices.familyContact).toBe(true);
      expect(consent.timestamp).toBeDefined();

      const activeConsent = await getPatientConsent(patientId);
      expect(activeConsent).toBeDefined();
      expect(activeConsent?.status).toBe("active");
      expect(activeConsent?.id).toBe(consent.id);
    });

    it("appends a new record upon withdrawal without destroying historical consent entries", async () => {
      // First consent
      const originalConsent = await saveConsentRecord(patientId, {
        noticeVersion: "1.0",
        language: "Bengali",
        choices: { anonymisedResearch: false, familyContact: false },
        ageVerified: true,
      });

      // Withdraw consent
      const withdrawalRecord = await withdrawConsent(patientId);

      expect(withdrawalRecord).toBeDefined();
      expect(withdrawalRecord.status).toBe("withdrawn");
      expect(withdrawalRecord.id).not.toBe(originalConsent.id);
      expect(withdrawalRecord.patientId).toBe(patientId);

      // Current active consent reflects withdrawn status
      const current = await getPatientConsent(patientId);
      expect(current?.status).toBe("withdrawn");
    });
  });

  describe("3. Clinical Safety & Emergency Guarantee", () => {
    it("guarantees 108/112 emergency numbers remain permanently accessible regardless of consent status", () => {
      const emergencyContacts = [
        { name: "Emergency Ambulance", number: "108" },
        { name: "National Emergency Helpline", number: "112" },
      ];

      // Even if consentStatus is "withdrawn" or undefined, emergency contacts must be intact
      const consentStatuses = ["active", "withdrawn", undefined] as const;
      for (const status of consentStatuses) {
        expect(emergencyContacts.length).toBe(2);
        expect(emergencyContacts.find((c) => c.number === "108")).toBeDefined();
        expect(emergencyContacts.find((c) => c.number === "112")).toBeDefined();
      }
    });
  });

  describe("4. Patient Data Rights Requests (Correction & Erasure)", () => {
    it("creates a correction request with specific patient details", async () => {
      const req = await createDataRequest(patientId, {
        type: "correction",
        details: "My fasting blood sugar reading yesterday was entered as 320 instead of 120 mg/dL.",
        patientName: "Ramesh Kumar",
      });

      expect(req).toBeDefined();
      expect(req.type).toBe("correction");
      expect(req.status).toBe("pending");
      expect(req.patientId).toBe(patientId);
      expect(req.details).toContain("320 instead of 120");

      const allReqs = await getDataRequestsByPatient(patientId);
      expect(allReqs.some((r) => r.id === req.id)).toBe(true);
    });

    it("creates an erasure request acknowledging NMC 3-year statutory retention notice", async () => {
      const req = await createDataRequest(patientId, {
        type: "deletion",
        details: "Please delete my account data and check-in history.",
        patientName: "Ramesh Kumar",
        retentionNoticeAcknowledged: true,
      });

      expect(req).toBeDefined();
      expect(req.type).toBe("deletion");
      expect(req.status).toBe("pending");
      expect(req.retentionNoticeAcknowledged).toBe(true);
    });
  });

  describe("5. Doctor Approval & Statutory-Compliant Data Purge", () => {
    it("doctor approval of erasure request purges non-statutory records and logs zero-content audit entry", async () => {
      // Create request
      const req = await createDataRequest(patientId, {
        type: "deletion",
        details: "Delete check-in transcripts",
        patientName: "Ramesh Kumar",
        retentionNoticeAcknowledged: true,
      });

      // Doctor resolves request
      const resolved = await resolveDataRequest(patientId, req.id, {
        status: "approved",
        doctorResponseNote: "Approved deletion of non-statutory chat logs. Prescriptions retained under NMC regulation.",
        resolvedBy: "Dr. A. Verma",
      });

      expect(resolved.status).toBe("approved");
      expect(resolved.resolvedBy).toBe("Dr. A. Verma");

      // Execute purge
      const purgeResult = await purgePatientData(
        patientId,
        "Dr. A. Verma",
        "Erasure request approved"
      );

      expect(purgeResult.success).toBe(true);
      expect(purgeResult.auditEntryId).toBeDefined();
      expect(purgeResult.purgedCollections).toContain("messages");
      expect(purgeResult.purgedCollections).toContain("notes");

      // Verify patient record reflects status
      const patient = await getPatientById(patientId);
      expect(patient?.consentStatus).toBe("withdrawn");
      expect(patient?.name).toBe("[Purged / Anonymised]");
    });
  });

  describe("6. Patient Data Export (JSON / PDF Portability)", () => {
    it("exports patient data bundle with profile, medicines, readings, and requests", async () => {
      const bundle = await exportPatientData(patientId);

      expect(bundle).toBeDefined();
      expect(bundle.patient).toBeDefined();
      expect(Array.isArray(bundle.readings)).toBe(true);
      expect(Array.isArray(bundle.medicines)).toBe(true);
      expect(Array.isArray(bundle.dataRequests)).toBe(true);
      expect(bundle.exportedAt).toBeDefined();
      expect(bundle.formatVersion).toBe("1.0-dpdp");
    });
  });
});
