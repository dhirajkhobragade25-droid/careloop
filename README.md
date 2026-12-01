# CareLoop: voice-first follow-up for chronic disease

CareLoop keeps a patient with high blood pressure, diabetes, heart or kidney disease connected to their own treating doctor between clinic visits. The patient simply **speaks** in their own language (Hindi, Bengali, Marathi or English): today's BP and sugar, missed doses, symptoms. CareLoop turns that into a structured daily check-in, sorts every patient into Red, Amber or Green with fixed clinical rules, and gives the doctor a ready summary with graphs before the next visit.

Live prototype: https://careloop-plum.vercel.app (demo mode, fictional patients)

## Run it with one command

```bash
docker compose up --build
```

Open http://localhost:3000. No `.env` file and no keys are needed: the app starts in demo mode with fictional patients and in-memory data. Tap **Demo Patient** or **Demo Doctor** on the first screen.

Without a key, the voice check-in opens in a preview mode, and replies and translation use built-in rule-based fallbacks. For live voice and AI replies, copy `.env.example` to `.env`, add your own `GEMINI_API_KEY`, and run `docker compose up --build` again. Never commit a real key.

Without Docker: `npm ci`, then `npm run build && npm run start` (Node 24.12 or newer).

## Why voice first

Most people with chronic disease in India are older, many read little, and few will type numbers into an app every day. Speaking is the natural way for them to report. CareLoop is built around that:

| Voice feature | Where in the code |
|---|---|
| Live voice check-in: the patient talks, the agent asks follow-up questions and records BP, sugar, doses and symptoms | `src/lib/use-gemini-live.ts`, `src/components/patient/LiveVoiceModal.tsx`, `src/app/api/live-token`, `src/app/api/live-tool`, `src/app/api/live-turn` |
| Voice typing in any message box (speak, it writes) | `src/lib/use-dictation.ts`, `src/components/DictationButton.tsx`, `src/app/api/transcribe` |
| Replies read back in the patient's language | `src/lib/translation.ts`, `src/lib/translation-offline.ts`, `src/lib/pcm-player.ts` |
| Doctor sees each voice check-in as structured data | `src/components/doctor/VoiceCheckInCard.tsx` |

## How it works

```
Patient speaks ─► Gemini Live (voice) ─► tool call: save check-in ─► data store
                                                                      │
                     fixed triage rules (src/lib/triage-rules.ts) ◄───┘
                                     │
          Red / Amber / Green queue ─► doctor dashboard, weekly graphs, approvals
```

- **Clinical safety:** triage is plain deterministic code. The AI can only raise a concern to the doctor; it never lowers a triage colour and never changes a medicine. Dose changes and test suggestions wait for the doctor's approval.
- **Doctor in charge:** the patient sees only their own data; only the doctor edits the medicine list.
- **Privacy:** consent screen, "My data" (download, correct, delete) in line with India's DPDP Act 2023. See `docs/PRIVACY.md` and `docs/DPDP_CHECKLIST.md`.

## Tech

Next.js 16, React 19, TypeScript, Tailwind CSS 4, Google Gemini (text and Live audio) through `@google/genai` on the server only, Firebase Auth and Firestore for real accounts, in-memory store in demo mode. Docker Compose for local runs, Vercel for the live link.

## Tests

```bash
npm test                 # unit and integration tests (Vitest)
npx playwright test      # browser tests, needs the app running on port 3000
```

GitHub Actions runs the unit tests, Firestore security-rules tests, the production build, a `docker compose up` start check with no `.env`, and the browser tests on every push.

## Environment variables

All optional. See `.env.example` for the full list with placeholder values.

| Name | Used for |
|---|---|
| `NEXT_PUBLIC_DEMO_MODE` | `true` (default): fictional patients, demo sign-in, in-memory data |
| `GEMINI_API_KEY` | AI replies, translation, live voice |
| `GEMINI_LIVE_MODEL` | Optional override of the live voice model |
| `NEXT_PUBLIC_FIREBASE_*`, `FIREBASE_SERVICE_ACCOUNT` | Real accounts outside demo mode |
| `CRON_SECRET` | Scheduled daily round endpoint |

All patient data in this repository is fictional.
