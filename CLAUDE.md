# Claude Development Guidelines for CareLoop

@AGENTS.md
@CARELOOP_RULES.md

## Core Safety & Operating Directives

1. **Security & Secrets:**
   - **NEVER** read, print, output, commit, or copy any `.env` file (`.env.local`, `.env.production`), `env.yaml`, or private keys.
   - Reference environment variables by **NAME ONLY** (e.g., `GEMINI_API_KEY`, `FIREBASE_SERVICE_ACCOUNT`).

2. **Deployment Protection:**
   - **NEVER deploy** (neither `vercel --prod`, nor `vercel`, nor `firebase deploy`) unless the user explicitly commands: `"deploy"`.

3. **Data Loss Prevention:**
   - **NEVER delete** files, database records, or collections without asking for explicit user confirmation.

4. **Patient Privacy & Demo Data:**
   - All patient data in this repository is strictly fictional and generated for safety evaluation purposes only.

5. **Clinical Triage Guardrails:**
   - Clinical triage rules are implemented in **plain deterministic code** (`src/lib/triage-rules.ts`).
   - The AI/LLM can **only escalate** risk levels to the treating physician; it can **never downgrade** triage colors or modify medication regimens.
   - All medication changes, dose alterations, and lab test suggestions require human-in-the-loop doctor approval.

6. **Post-Change Verification Protocol:**
   - After **every code change**, you must execute:
     1. Unit and integration tests: `npm test -- --run`
     2. Playwright E2E tests: `npx playwright test`
     3. Production build: `npm run build`
   - Conclude every response with a concise **5-line summary**.
