# CareLoop Privacy Notice (DPDP Act, 2023)

**Notice Version:** 1.0 (DPDPA 2023)  
**Effective Date:** November 2026  
**Jurisdiction:** Republic of India  

---

> [!IMPORTANT]
> **Legal Disclaimer:** This document reflects the technical and operational privacy architecture implemented in CareLoop in accordance with India's Digital Personal Data Protection Act, 2023 (DPDP Act 2023). It is provided for informational and operational governance purposes and does not constitute formal legal counsel. For clinical practice and institutional deployment, consulting a qualified Indian healthcare data protection attorney is required.

---

## 1. Data Fiduciary & Data Processor Roles

Under the DPDP Act 2023:
- **Data Fiduciary:** Your treating physician / clinic registered on CareLoop. Your doctor determines the purpose and means of clinical monitoring and care management.
- **Technical Platform Provider:** CareLoop, providing secure software infrastructure and encrypted communication between patient and doctor.
- **Data Processor (Cloud & AI):** 
  - **Firebase / Google Cloud Platform (GCP):** Encrypted database storage, user authentication, and audit logging.
  - **Google Gemini API:** Cloud-based artificial intelligence processor assisting the doctor with medical report summarisation, multi-lingual translation, and medication schedule reminders. Gemini processes requests via server-to-server zero-retention enterprise API endpoints. Your personal data is **never** used to train public machine learning models.

---

## 2. Categories of Personal Data Processed

CareLoop collects and processes only data strictly required for remote chronic care management:

| Category | Specific Data Points | Purpose |
| :--- | :--- | :--- |
| **Vital Readings** | Blood Pressure (Systolic/Diastolic), Blood Glucose (Fasting/Post-meal), Weight (kg), Pulse, Reported Symptoms | Triage evaluation via plain-code clinical rules; vital trend tracking |
| **Medications** | Prescribed drugs, dosages, timing, daily dose taken/missed adherence logs | Generating daily adherence schedules, reminders, and compliance reports |
| **Direct Messages** | Patient check-in messages, doctor instructions, translations (Hindi, Bengali, Marathi, English) | Doctor-patient consultation and care instructions |
| **Voice Transcripts** | Real-time speech-to-text transcripts generated during voluntary voice check-ins | Real-time clinical transcription for doctor review. Audio is processed ephemerally and discarded immediately after transcription. |
| **Medical Reports & Tests**| Lab results, lipid profiles, HbA1c, prescription uploads | Clinical record keeping and AI report summarisation for treating doctor |
| **Consent & Audit Records**| Notice version, timestamp, language, consent choices, deletion/correction requests | Statutory compliance with DPDP consent ledger and NMC audit obligations |

---

## 3. Purpose of Processing

Your personal and health data is processed solely for:
1. **Clinical Care & Monitoring:** Assisting your treating doctor in monitoring chronic conditions (e.g., Hypertension, Type-2 Diabetes).
2. **Deterministic Safety Triage:** Running plain-code deterministic triage rules (e.g., Q1-Q7 algorithms based on Indian Hypertension / RSSDI Diabetes guidelines) to alert your doctor when readings cross critical thresholds.
3. **Multi-lingual Translation:** Translating doctor instructions into your preferred vernacular language (Hindi, Bengali, Marathi) and patient messages into English for your doctor.

### What We NEVER Do:
- **We NEVER sell, rent, or commercialise** your health or personal data.
- **We NEVER allow third-party marketing or advertising trackers.**
- **We NEVER use patient health data to train public foundation models.**
- **We NEVER alter prescriptions or suggest new medicines via AI.** Only your licensed doctor can prescribe or change medications.

---

## 4. Age Verification & Guardian Consent (Section 9)

In compliance with Section 9 of the DPDP Act 2023 regarding children's data:
- Patients must be **18 years of age or older** to independently consent to data processing.
- For patients under 18 years, explicit consent must be provided by a verifiable **parent or legal guardian**.

---

## 5. Granular Choices (Default OFF)

In addition to core clinical care consent, patients are presented with separate, optional checkboxes that are **strictly default OFF**:
1. **Anonymised Research & Quality Improvement:** Optional permission to use fully de-identified, aggregated vital trends for clinical audit and public health research. Default: **OFF**.
2. **Family / Caregiver Notifications:** Optional permission to send SMS/WhatsApp notifications to designated family members in case of urgent missed medications or red triage alerts. Default: **OFF**.

---

## 6. Data Retention vs. Medical Record Retention Mandates

A critical distinction exists between generic data retention and statutory medical records:

1. **Statutory Medical Record Retention (NMC & Clinical Establishments Act):**
   *(Note: 3-year retention requirement to be confirmed by a lawyer; Source: Regulation 1.3.1 of the Indian Medical Council (Professional Conduct, Etiquette and Ethics) Regulations, 2002 read with the National Medical Commission Act, 2019 and the Clinical Establishments (Registration and Regulation) Act, 2010).*
   Under National Medical Commission (NMC) regulations and State Clinical Establishments Acts in India, registered medical practitioners are legally obligated to preserve patient medical records (clinical charts, prescriptions, diagnostic test results) for a **minimum statutory period of 3 years** from the date of treatment.
2. **Operational & Telemetry Data:**
   Chat session logs, ephemeral voice streams, and temporary notification tokens are purged when no longer required or upon doctor-approved erasure.
3. **Consent Ledger:**
   Consent grants and withdrawals are maintained in an immutable, append-only ledger to prove compliance over time.

---

## 7. Your Rights under DPDP Act 2023

You have full control over your personal data through the **"My Data"** screen in your patient portal:

1. **Right to Access & Data Portability:**
   You can view all stored data at any time and download your complete medical and telemetry bundle in portable JSON or printable PDF format.
2. **Right to Correction & Updating:**
   If any vital reading, name, or health detail is recorded inaccurately, you can submit a correction request directly to your doctor.
3. **Right to Withdraw Consent:**
   You may withdraw your consent at any time. When consent is withdrawn:
   - Routine check-in processing and AI assistance are immediately halted.
   - **Emergency Services (108 Ambulance / 112 National Emergency) ALWAYS remain accessible** on your screen regardless of consent status.
4. **Right to Erasure / Deletion:**
   You can request deletion of your personal data. Erasure requests are reviewed by your treating doctor to ensure non-statutory records are purged while legally mandated clinical records are preserved in accordance with NMC 3-year retention requirements. When approved, a server-side purge deletes non-statutory records and creates an operational audit record without clinical content.

---

## 8. Grievance Redressal

If you have questions, concerns, or complaints regarding how your personal data is handled:

- **Grievance Officer:** CareLoop Data Protection & Grievance Desk  
- **Email:** `grievance@careloop.in`  
- **Escalation:** In accordance with the DPDP Act 2023, if your grievance is not resolved to your satisfaction within statutory timeframes, you have the right to lodge a complaint with the **Data Protection Board of India**.
