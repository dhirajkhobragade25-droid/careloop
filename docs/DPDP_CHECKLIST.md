# DPDP Compliance Checklist & Legal Review Guide

**Project:** CareLoop Chronic Care Platform  
**Target Statute:** Digital Personal Data Protection Act, 2023 (DPDP Act 2023, Act No. 22 of 2023)  
**Complementary Statutes:** National Medical Commission (NMC) Act 2019, Indian Medical Council (Professional Conduct, Etiquette and Ethics) Regulations 2002, Clinical Establishments (Registration and Regulation) Act 2010, Information Technology Act 2000 & SPDI Rules 2011.  
**Review Date:** November 2026  
**Status:** Technical Implementation Complete — **Ready for Formal Healthcare Legal Counsel Review**

---

> [!CAUTION]
> **Notice to Reviewing Attorney:** This document classifies features into **DONE (Implemented in Code)** versus **NEEDS LAWYER REVIEW (Policy / Legal Decisions)**. It serves as an audit bridge between engineering architecture and Indian statutory health law.

---

## Executive Summary Matrix

| Section / Principle | DPDP Mandate | CareLoop Technical Status | Review Urgency |
| :--- | :--- | :--- | :--- |
| **Section 5: Notice** | Clear notice in English + 8th Schedule languages before or at consent request | **DONE** (Bilingual English + Hindi/Bengali/Marathi, versioned notice) | Medium |
| **Section 6: Consent** | Free, specific, informed, unconditional, unambiguous; clear affirmative action | **DONE** (Explicit accept button, append-only consent ledger) | Low |
| **Section 6(1): Granular Choices** | Optional purposes must not be tied to core service; default OFF | **DONE** (Research & Family contact checkboxes default OFF) | Low |
| **Section 6(4): Withdrawal** | Easy withdrawal with comparable ease; cessation of processing | **DONE** (1-click withdrawal in "My Data", check-in stopped, emergency 108/112 kept) | Low |
| **Section 9: Children's Data** | Verifiable consent from parent/guardian for age < 18 | **DONE** (Age >= 18 checkbox or Guardian consent toggle) | **High** |
| **Section 11: Right to Access** | Summary of personal data processed, identities of third-party fiduciaries | **DONE** (Download JSON/PDF export route, transparent Gemini disclosure) | Low |
| **Section 12: Correction & Erasure** | Right to correct inaccurate data; right to erasure of obsolete data | **DONE** (Patient request workflow + Doctor approval interface + purge route) | **Critical** |
| **Retention Conflict** | DPDP Erasure vs. NMC 3-Year Medical Record Retention Mandate | **DONE** (Doctor review gate + statutory notice banner + audit logging) | **Critical** |
| **Section 8(5): Data Security** | Reasonable security safeguards to prevent personal data breach | **DONE** (Firestore security rules, TLS 1.3, CSP, per-user rate limiting) | Low |
| **Section 13: Grievance Officer** | Publish contact details of Grievance Redressal Officer | **DONE** (Placeholder `grievance@careloop.in` published in notice and modal) | Medium |

---

## Detailed Section-by-Section Legal Audit

### 1. Notice & Consent Architecture (Sections 5 & 6)
- [x] **DONE (Code):** `src/components/patient/ConsentModal.tsx` intercepts patients upon first login if no active consent record exists in `/patients/{patientId}/consents`.
- [x] **DONE (Code):** Notice presented bilingually in English alongside the patient's registered language (Hindi, Bengali, Marathi).
- [x] **DONE (Code):** Explicit breakdown of:
  1. What data is collected (readings, medications, chat messages, voice check-in transcripts, reports).
  2. Why it is collected (care by treating doctor only).
  3. Who sees it (treating physician; Google Gemini API as cloud AI processor).
  4. How long it is kept (3-year statutory medical record retention).
  5. Patient rights (access, correction, erasure, withdrawal, grievance).
- [x] **DONE (Code):** Optional purposes (anonymised research and family notifications) are configured with `defaultChecked={false}`. Core service functions without these options.
- [x] **DONE (Code):** Append-only consent ledger: Every consent grant creates an immutable record in `/patients/{patientId}/consents/{consentId}` with fields `{ version, timestamp, language, choices, ageVerified, status: "active" }`.
- [ ] **NEEDS LAWYER REVIEW:**
  - *Does the summary notice satisfy the requirement of "concise and easily comprehensible" under final DPDP notified rules?*
  - *Should additional 8th Schedule languages (e.g., Tamil, Telugu, Gujarati) be added to the pre-consent notice selector?*

---

### 2. Processing of Children's Data & Guardian Consent (Section 9)
- [x] **DONE (Code):** Patient modal includes an explicit age verification toggle:
  - Radio/Checkbox: "I am 18 years of age or older" OR "I am consenting as the parent or lawful guardian of the patient".
  - If guardian consents, flag `guardianConsented: true` is saved in the consent record.
- [ ] **NEEDS LAWYER REVIEW:**
  - *DPDP Section 9(1) mandates "verifiable consent" of the parent. The Central Government has not yet notified the exact technical verification mechanism (e.g., Aadhaar OTP, DigiLocker token, or signed affidavit). Counsel must advise when the Government notifies verification rules under Section 9.*

---

### 3. Cross-Regulatory Conflict: Erasure vs. Statutory Retention (Section 12 vs. NMC Regulations)
- **The Conflict:** Under Section 12(3) of the DPDP Act 2023, a data principal may demand erasure of personal data. However, under Regulation 1.3.1 of the Indian Medical Council (Professional Conduct, Etiquette and Ethics) Regulations, 2002 (upheld under NMC Act 2019) and State Clinical Establishments Acts *(Note: 3-year statutory medical record retention rule to be confirmed by a lawyer; Source: Regulation 1.3.1 of the Indian Medical Council (Professional Conduct, Etiquette and Ethics) Regulations, 2002 read with the National Medical Commission Act, 2019 and the Clinical Establishments (Registration and Regulation) Act, 2010)*:
  > *"Every registered medical practitioner shall maintain the medical records pertaining to his / her indoor, outdoor and emergency patients for a minimum period of 3 years from the date of commencement of the treatment."*
- [x] **DONE (Code):** CareLoop enforces a **Doctor-Mediated Erasure Review**:
  1. The patient cannot unilaterally wipe clinical databases with a single click.
  2. The patient files an Erasure Request via `src/components/patient/MyDataModal.tsx`, explicitly acknowledging the 3-year statutory retention advisory.
  3. The request enters the doctor's queue (`PatientProfileModal.tsx` under "DPDP & Requests").
  4. The doctor reviews what is clinical history vs. transient data.
  5. Upon doctor approval, `/api/patient/data-request` calls `purgePatientData()`, which purges non-statutory communication and audio logs, anonymises identifying metadata, and writes an operational audit record to root collection `/privacy_audit` containing **zero patient text or clinical metrics**.
- [ ] **NEEDS LAWYER REVIEW:**
  - *Confirm whether our technical distinction between statutory records (vital trends, prescriptions, formal test reports) and non-statutory telemetry (chat messages, voice audio, adherence nudges) complies with medical board indemnity guidelines in India.*

---

### 4. Right to Withdraw Consent & Uninterrupted Emergency Care (Section 6(4))
- [x] **DONE (Code):** Patients can withdraw consent at any time from "My Data" modal.
- [x] **DONE (Code):** Withdrawing consent creates a new append-only ledger entry with `status: "withdrawn"` and updates `patient.consentStatus = "withdrawn"`.
- [x] **DONE (Code):** When consent is withdrawn:
  - Routine check-in forms and AI processing are disabled.
  - A persistent banner alerts the patient that active monitoring is paused.
  - **CRITICAL CLINICAL SAFETY:** Emergency hotlines (**108 Ambulance** and **112 National Emergency Hotline**) remain **PERMANENTLY VISIBLE AND CLICKABLE** at the top of the interface. CareLoop will never block emergency access due to consent status.
- [ ] **NEEDS LAWYER REVIEW:**
  - *Confirm whether doctor's duty of care (Good Samaritan / Emergency Medical Treatment doctrine under Supreme Court Parmanand Katara precedent) is fully protected when monitoring is paused after consent withdrawal.*

---

### 5. Third-Party Data Processor Agreements (Section 8)
- [x] **DONE (Code):** AI processing via Google Gemini is strictly server-to-server:
  - API keys and tokens never touch the client browser.
  - System prompts enforce strict clinical bounds (plain-code triage only, no unapproved drug changes).
  - No patient data is shared with public analytics, ads, or third-party brokers.
- [ ] **NEEDS LAWYER REVIEW:**
  - *Execute Google Cloud Business Associate Agreement (BAA) / Indian DPDP Data Processor Addendum with Google Cloud India Private Limited.*
  - *Verify cross-border transfer compliance: Confirm GCP datacenter region (`asia-south1` Mumbai / `asia-south2` Delhi) meets Central Government's data localization / transfer restriction rules when notified under Section 16.*

---

### 6. Grievance Redressal Officer (Section 13)
- [x] **DONE (Code):** Published placeholder grievance desk: `grievance@careloop.in`.
- [ ] **NEEDS LAWYER REVIEW:**
  - *Appoint a designated individual as Grievance Officer in India with official phone number and postal address prior to commercial go-live.*
  - *Draft internal Standard Operating Procedure (SOP) to respond to grievances within the statutory 30-day window.*

---

## Action Items for Legal Counsel Prior to Production Launch

1. **Review Notice Copy:** Review bilingual text in `src/components/patient/ConsentModal.tsx` and `docs/PRIVACY.md`.
2. **Execute Vendor Terms:** Review Google Cloud Platform Data Processing and Security Terms (DPST).
3. **Draft Doctor-Patient Terms of Service (ToS):** Formalise the Doctor as Data Fiduciary and Patient as Data Principal agreement.
4. **Appoint Grievance Officer:** Register Grievance Redressal Officer with physical office address in India.
5. **Monitor Rules Notification:** Track publication of DPDP Rules by Ministry of Electronics and Information Technology (MeitY) for child consent verification guidelines and Data Protection Board procedural forms.
