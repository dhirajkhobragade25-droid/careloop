# CareLoop Production Security Deployment & Verification Plan

> **CRITICAL EXECUTION NOTICE (DO NOT RUN NOW)**  
> **Order matters strictly.** You must deploy the application to Vercel **BEFORE** deploying the updated Firestore security rules.  
> **Deploying the security rules before the app WILL BREAK the live demo**, because existing clients run unauthenticated queries which default-deny rules block immediately.

---

## 1. Prerequisites: Generating Firebase Admin Service Account

The Firebase Admin SDK requires administrative credentials to mint patient custom tokens and verify caller identity on server routes.

### How to Create & Base64 Encode the Service Account:
1. Open the [Firebase Console](https://console.firebase.google.com).
2. Select your CareLoop Firebase project.
3. Click the gear icon next to **Project Overview** $\rightarrow$ **Project Settings**.
4. Navigate to the **Service accounts** tab.
5. Click **Generate new private key**, then confirm by clicking **Generate key**.
6. A JSON file will download to your computer (e.g. `careloop-firebase-adminsdk-xyz.json`).
7. **Base64 encode the JSON file** (do NOT paste raw JSON into Vercel):
   - **On Windows (PowerShell):**
     ```powershell
     [Convert]::ToBase64String([System.IO.File]::ReadAllBytes("path\to\careloop-firebase-adminsdk-xyz.json")) | Set-Clipboard
     ```
   - **On macOS / Linux (Terminal):**
     ```bash
     base64 -w 0 path/to/careloop-firebase-adminsdk-xyz.json | pbcopy
     ```
8. The encoded string is now in your clipboard.

---

## 2. Strict Deployment Sequence

Follow these 4 steps in exact chronological order:

```
[Step 1: Set Vercel Env Vars]
            │
            ▼
[Step 2: Deploy App to Vercel]
            │
            ▼
[Step 3: Deploy Firestore Rules]
            │
            ▼
[Step 4: End-to-End Smoke Test]
```

### STEP 1: Set Vercel Environment Variables
1. Go to your project on the [Vercel Dashboard](https://vercel.com).
2. Navigate to **Settings** $\rightarrow$ **Environment Variables**.
3. Confirm all required environment variable NAMES are present (configure for **Production**, **Preview**, and **Development**):
   - `FIREBASE_SERVICE_ACCOUNT` (base64-encoded Firebase Admin service account JSON)
   - `GEMINI_API_KEY` (Gemini API key for triage explanations, translations, live voice)
   - `CRON_SECRET` (Shared secret header for automated 8 AM daily round triggers via Cloud Scheduler / Vercel Cron)
   - `NEXT_PUBLIC_FIREBASE_API_KEY` (Firebase client API key)
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` (Firebase client Auth domain)
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID` (Firebase project ID)
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` (Firebase storage bucket)
   - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` (Firebase messaging sender ID)
   - `NEXT_PUBLIC_FIREBASE_APP_ID` (Firebase client App ID)
   - `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` (Optional Firebase measurement ID)
   - `NEXT_PUBLIC_DEMO_MODE` (Set to `"false"` in production, or `"true"` for demo sandbox)
4. Save the configuration.

* **Rollback for Step 1:** If the variable causes syntax or startup errors, remove the `FIREBASE_SERVICE_ACCOUNT` variable in Vercel settings and save.

---

### STEP 2: Deploy the Application to Vercel
Deploy the updated codebase containing the authenticated custom token sign-in and token-passing client listeners:

```bash
# Push to main branch to trigger Vercel CI/CD
git add .
git commit -m "feat(security): implement real authentication, custom tokens, and caller token verification"
git push origin main
```
*Or via Vercel CLI:*
```bash
vercel --prod
```

Wait until the deployment status shows **Ready** (Green).

* **Rollback for Step 2:** If the app build fails or crashes in production:
  1. Open the Vercel Deployments dashboard.
  2. Locate the previous working production deployment.
  3. Click the three dots $\rightarrow$ **Instant Rollback**.

---

### STEP 3: Deploy Firestore Security Rules
Now that the production client and server routes authenticate requests, deploy the default-deny security rules to Cloud Firestore:

```bash
# Deploy strict production security rules
firebase deploy --only firestore:rules
```

* **Rollback for Step 3:** If genuine user flows report `permission-denied`:
  1. Revert to the relaxed test rules:
     ```bash
     git checkout HEAD~1 -- firestore.rules
     firebase deploy --only firestore:rules
     ```
  2. Verify that `firestore.rules` is restored and active in the Firebase Console.

---

### STEP 4: Post-Deployment Smoke Test Checklist

Execute these 5 verification checks immediately following deployment:

| # | Check Description | Action | Expected Result | Pass/Fail |
| :-: | :--- | :--- | :--- | :-: |
| **1** | **Unauthenticated Block** | Run curl to read patient data via Firestore REST API without token:<br>`curl https://firestore.googleapis.com/v1/projects/[PROJECT_ID]/databases/(default)/documents/patients/pat-ramesh-kumar` | HTTP 403 Forbidden / `PERMISSION_DENIED` | `[ ]` |
| **2** | **Doctor Google Auth & Claim** | Open app, click **I am a Doctor**, sign in via Google account with doctor claim | Doctor dashboard opens, loads only doctor's patients | `[ ]` |
| **3** | **Patient Custom Token Auth** | Enter Join Code `RK6281` + `Ramesh` on patient login | Server mints custom token, browser authenticates, displays Ramesh's data only | `[ ]` |
| **4** | **Data Isolation & Write Boundary** | In DevTools console as logged-in patient, attempt to read `/patients/pat-anjali-das` or write `triageColor` | Request rejected with `Missing or insufficient permissions` | `[ ]` |
| **5** | **Real-Time `onSnapshot` Sync** | Open doctor view in Window 1 and patient view in Window 2; send chat message from patient | Message appears in doctor queue under 500 ms without page refresh | `[ ]` |

---

## 3. One-Time Doctor Role Setup Command

To assign a new doctor their authorized custom claim, run the admin script once from your secure terminal:

```bash
node scripts/set-doctor-role.js doctor@yourclinic.com
```
*Output:*
```text
SUCCESS: Doctor custom claim assigned!
User UID:   wqK2l9dZ80Px4mN...
User Email: doctor@yourclinic.com
Claims Set: {"role":"doctor"}
```
*(Doctor must sign out and sign back in for the new token claim to activate).*
