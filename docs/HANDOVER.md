# CareLoop Project Handover Document

**Last Updated:** November 24, 2026  
**Live Production URL:** [https://careloop-plum.vercel.app](https://careloop-plum.vercel.app)  
**Latest Preview URL:** [https://careloop-h0kahefix-dhirajkhobragade25-2622.vercel.app](https://careloop-h0kahefix-dhirajkhobragade25-2622.vercel.app)  

---

## 1. What CareLoop Does

CareLoop is an AI-assisted post-discharge and chronic disease monitoring platform tailored for clinics and hospitals in India. It bridges the critical 30-day window between hospital discharge and outpatient follow-up for patients with Hypertension, Type 2 Diabetes, and Heart Failure.

### Key Capabilities
1. **Doctor Dashboard:**
   - **Triage Queue:** Automatically organizes patients into **RED (Urgent/Emergency)**, **AMBER (Needs Review)**, and **GREEN (Stable)** queues.
   - **Human-in-the-Loop Approvals:** AI never alters prescriptions or diagnoses autonomously. AI proposals (such as medication dose adjustments or lab tests) appear as pending approval cards requiring the treating doctor's explicit confirmation.
   - **Clinical Summaries:** Generates weekly reviews, lab test suggestions, and reports summaries based on verified physiological facts.

2. **Patient Portal (Elderly-Friendly & Multilingual):**
   - **Languages:** Works in Hindi, Bengali, Marathi, and English.
   - **Simple Check-ins:** Patients log daily blood pressure, blood glucose, weight, and missed doses via text, voice, or quick-suggestion chips.
   - **Voice Check-in (Gemini Live API):** Real-time conversational voice assistant where patients can speak naturally in their native language to report vitals.
   - **Family Visit & Adherence Sheets:** Printable and shareable summary sheets for family caregivers.

3. **Clinical Safety & Legal Compliance:**
   - **Plain Code Deterministic Rules:** Triage levels are determined by strict TypeScript rules (`triage-rules.ts`). The LLM is restricted to drafting text and cannot downgrade clinical risk.
   - **DPDP Act (2023) Privacy Compliance:** Explicit bilingual consent capture, append-only consent ledger, patient "My Data" portal (download records, request correction, request deletion), and zero-clinical-data privacy audit logging.

---

## 2. Project Folder Structure

```
careloop/
├── docs/                      # Documentation, security guides, and handover notes
│   ├── EVALUATION_REPORT.md   # Comprehensive hackathon/clinical audit report
│   ├── DEPLOY_SECURITY.md     # Production deployment and security checklist
│   ├── PRIVACY.md             # DPDP privacy notice text and legal considerations
│   ├── DPDP_CHECKLIST.md      # Lawyer review checklist for Indian DPDP Act
│   └── HANDOVER.md            # This handover guide
├── src/
│   ├── app/                   # Next.js App Router
│   │   ├── api/               # Server API routes
│   │   │   ├── chat/          # Patient chat with Gemini & offline fallback
│   │   │   ├── live-token/    # Ephemeral WebSocket token for Gemini Live Voice
│   │   │   ├── live-tool/     # Tool execution for live voice session logging
│   │   │   ├── auth/          # Demo sign-in & custom token minting
│   │   │   ├── translate/     # Doctor message translation endpoint
│   │   │   ├── patient/       # DPDP consent and data export endpoints
│   │   │   ├── demo/reset/    # Demo environment reset endpoint
│   │   │   └── daily-round/   # Automated 8 AM clinic round trigger
│   │   ├── globals.css        # Tailwind styling & accessible contrast settings
│   │   ├── layout.tsx         # Root layout with CSP security headers
│   │   └── page.tsx           # Main application entry point (Doctor / Patient / Demo)
│   ├── components/
│   │   ├── doctor/            # Doctor Dashboard, Approvals, Profile, Weekly Review
│   │   └── patient/           # Patient Portal, LiveVoiceModal, ConsentModal, MyData
│   ├── lib/
│   │   ├── triage-rules.ts    # Deterministic plain-code clinical triage rules
│   │   ├── data-store.ts      # Data store supporting Firestore & instant in-memory sync
│   │   ├── firebase.ts        # Firebase Client SDK initialization
│   │   ├── firebase-admin.ts  # Firebase Admin SDK & token verification
│   │   ├── api-security.ts    # Zod input validation, rate limiting & auth guards
│   │   ├── translation.ts     # Multilingual translation with offline fallback
│   │   ├── use-gemini-live.ts # Web Audio & Gemini Live WebSocket hook
│   │   └── seed-data.ts       # 5 representative demo patients for evaluation
│   ├── types/
│   │   └── careloop.ts        # TypeScript interfaces and contracts
│   └── __tests__/             # Vitest test suite (291 passing tests)
├── tests/                     # Playwright E2E and Firestore emulator test suite
├── scripts/                   # Verification and debugging automation scripts
├── firestore.rules            # Default-deny Firestore security rules
├── next.config.ts             # Content-Security-Policy & production headers
└── CLAUDE.md                  # Instructions for continuing development with Claude
```

---

## 3. How to Install, Run, Test, and Build

### Prerequisites
- Node.js v18+ (tested on Node v20/v26)
- Java 21 JDK (required only if running the local Firestore Emulator)

### Commands
```bash
# 1. Clean installation of dependencies
npm install

# 2. Run local development server (runs on http://localhost:3000)
npm run dev

# 3. TypeScript typecheck (must show 0 errors)
npx tsc --noEmit

# 4. Run full unit and integration test suite (291 tests)
npm test -- --run

# 5. Production build (Turbopack)
npm run build
```

---

## 4. Environment Variables Checklist

> [!IMPORTANT]
> **NEVER** commit or print secret values. Only reference variable **NAMES**.

The application requires the following environment variables:

| Variable Name | Required Where | Current State in Vercel | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Server | **Production Only** (Missing in Preview) | Google Gemini API key for translation and medical report extraction |
| `NEXT_PUBLIC_DEMO_MODE` | Client & Server | **Production Only** (Missing in Preview) | Set to `"true"` to enable instant demo access buttons |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Client | **Production Only** (Missing in Preview) | Firebase client SDK authentication |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Client | **Production Only** (Missing in Preview) | Firebase authentication domain |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Client | **Production Only** (Missing in Preview) | Firebase project identifier |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Client | **Production Only** (Missing in Preview) | Cloud Storage bucket for report attachments |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Client | **Production Only** (Missing in Preview) | Firebase cloud messaging sender ID |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Client | **Production Only** (Missing in Preview) | Firebase application ID |
| `FIREBASE_SERVICE_ACCOUNT` | Server | **Missing in Both** | Base64-encoded Firebase Admin Service Account JSON for server token minting |
| `CRON_SECRET` | Server | **Missing in Both** | Secret bearer token protecting the `/api/daily-round` route |

### Action Required in Vercel:
In your **Vercel Project Settings > Environment Variables**:
1. Check the box for **Preview** on `GEMINI_API_KEY`, `NEXT_PUBLIC_DEMO_MODE`, and all 6 `NEXT_PUBLIC_FIREBASE_*` variables.
2. Add `FIREBASE_SERVICE_ACCOUNT` (base64) to Production and Preview.
3. Add `CRON_SECRET` (random string) to Production and Preview.

---

## 5. How to Deploy (with Rollback)

### Step 1: Deploy Web Application (Next.js)
```bash
# Deploy to Preview environment only (for testing)
npx vercel --yes

# Promote to Production (ONLY when user approves)
npx vercel --prod
```

### Step 2: Deploy Firestore Security Rules
```bash
# Deploy firestore.rules to Firebase
firebase deploy --only firestore:rules
```

### Rollback Strategy
1. **Web App Rollback:** In the Vercel Dashboard, go to **Deployments**, locate the last known working deployment, click the three dots (`...`), and select **Instant Rollback**.
2. **Firestore Rules Rollback:** Revert git changes to `firestore.rules` and run `firebase deploy --only firestore:rules`.

---

## 6. What Works Now

- **Zero-Error Production Build:** Verified with `next build` (Next.js 16.4.6 Turbopack).
- **100% Passing Tests:** All 291 unit/integration tests passing cleanly.
- **Doctor Triage Engine:** Plain code deterministic rules sort patients by physiological thresholds.
- **Approvals Workflow:** Medication changes and test suggestions require doctor sign-off.
- **DPDP Consent Ledger:** First sign-in consent modal, immutable records, data download, and withdrawal.
- **Robust Client Fallbacks:** If Firebase client variables are missing in preview, in-memory synchronizers prevent crashes and provide full functionality with seed data.
- **Security Headers:** Strict CSP, HSTS, X-Content-Type nosniff, and microphone permissions policies active.

---

## 7. Known Bugs and Investigation Summary

### BUG 1: Doctor > Patient Profile > Messages > "Send Message"
- **Symptom:** Doctor sends a message; message count remained `(0)` and message failed to display on screen.
- **Root Cause & Fix:**
  1. `addChatMessage` attempted writes to `doc(db, "messages", id)` without null-guarding `db`, crashing when preview lacked client env vars.
  2. Guarded with `safeDb` and wired in-memory sync (`inMemoryMessages`).
  3. Added an on-screen error banner in `PatientProfileModal.tsx`: `"Could not send, try again"`.
  4. Optimistically updates doctor message count and translates English to the patient's language.

### BUG 2: Microphone Does Nothing (Chat & Voice Check-in)
- **Symptom:** Mic button in chat input and hero banner didn't activate; "Talk to CareLoop" stayed stuck on "Voice Assistant Ready".
- **Root Cause & Fix:**
  1. In `useGeminiLive`, an unmount cleanup effect had inline callbacks in its dependency array, aborting the voice session on every render. Pinned cleanup to unmount only.
  2. In `PatientView.tsx`, the chat mic button now tests `getUserMedia` and displays a visible alert if unavailable: `"माइक उपलब्ध नहीं है, कृपया लिखकर संदेश भेजें (Microphone not available, please type)"`.
  3. In `LiveVoiceModal.tsx`, added a dedicated "Save & Send Check-in" action that logs the voice check-in under the doctor's Voice tab.
  4. Note: On Preview, `GEMINI_API_KEY` is missing in Vercel Preview settings, so the live WebSocket falls back to preview demo mode.

---

## 8. Next 5 Priority Tasks for Claude

1. **Add Missing Environment Variables to Vercel Preview:**
   - In Vercel Project Settings, copy `GEMINI_API_KEY` and all `NEXT_PUBLIC_FIREBASE_*` variables to the **Preview** environment.
2. **Verify End-to-End Roleplay with Playwright on Live Deployment:**
   - Run two browser contexts (Doctor in window 1, Patient in window 2) to confirm real-time bi-directional messaging and voice check-in cards on the live URL.
3. **Set Up Firebase Admin Service Account:**
   - Generate a service account private key in Google Cloud IAM, base64 encode it, and store it in `FIREBASE_SERVICE_ACCOUNT` in Vercel.
4. **Configure Daily 8 AM Automated Round:**
   - Hook up Vercel Cron or Google Cloud Scheduler targeting `/api/daily-round` with the `CRON_SECRET` bearer header.
5. **Medical Director Consent & Retention Review:**
   - Review `docs/DPDP_CHECKLIST.md` and `docs/PRIVACY.md` with legal/clinical counsel to finalize the 3-year statutory record retention policy.
