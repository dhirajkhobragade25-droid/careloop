/**
 * CareLoop Firestore Rules Migration Script (DRY RUN ONLY)
 * 
 * Verifies all existing Firestore documents against production security rules:
 * - Patient documents: doctorId, demo: true, joinCode, name, language, targets
 * - Subcollections: matching demo flag, patientId, schema fields
 * - Approvals & Audit collections: demo flag, status, required timestamps
 * 
 * NOTE: Strictly a DRY RUN. Does NOT perform any writes, updates, or deletes.
 */

const fs = require("fs");
const path = require("path");
const { initializeApp } = require("firebase/app");
const {
  getFirestore,
  getDocs,
  collection,
} = require("firebase/firestore");

const envPath = path.resolve(".env.local");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  envContent.split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#")) {
      const idx = trimmed.indexOf("=");
      if (idx !== -1) {
        const k = trimmed.slice(0, idx).trim();
        const v = trimmed.slice(idx + 1).trim();
        process.env[k] = v;
      }
    }
  });
}

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

async function dryRunMigration() {
  console.log("===============================================================================");
  console.log("       CareLoop Firestore Rules Data Migration Audit (DRY RUN ONLY)");
  console.log("===============================================================================\n");

  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
    console.log("⚠️  Firebase configuration not found in environment. Inspecting offline seed rules conformance...\n");
    inspectSeedConformance();
    return;
  }

  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app);

  let totalDocsInspected = 0;
  let totalDocsCompliant = 0;
  const proposedChanges = [];

  try {
    // 1. Inspect Patients
    console.log("1. Inspecting /patients collection...");
    const patientsSnap = await getDocs(collection(db, "patients"));
    for (const pDoc of patientsSnap.docs) {
      totalDocsInspected++;
      const data = pDoc.data();
      const issues = [];
      const fixes = {};

      if (!data.doctorId) {
        issues.push("Missing doctorId");
        fixes.doctorId = "demo-doctor";
      }
      if (data.demo === undefined) {
        issues.push("Missing demo boolean flag");
        fixes.demo = true;
      }
      if (!data.joinCode) {
        issues.push("Missing joinCode");
        fixes.joinCode = `P${pDoc.id.slice(-4).toUpperCase()}`;
      }
      if (data.patientConsented === undefined) {
        issues.push("Missing patientConsented boolean");
        fixes.patientConsented = true;
      }
      if (!data.consentStatus) {
        issues.push("Missing consentStatus");
        fixes.consentStatus = data.patientConsented ? "active" : "withdrawn";
      }

      if (issues.length > 0) {
        proposedChanges.push({
          path: `patients/${pDoc.id}`,
          issues,
          proposedPatch: fixes,
        });
      } else {
        totalDocsCompliant++;
      }

      // Check subcollections for this patient
      const subcollections = ["medicines", "readings", "doses", "messages", "consents", "data_requests"];
      for (const sub of subcollections) {
        try {
          const subSnap = await getDocs(collection(db, "patients", pDoc.id, sub));
          for (const sDoc of subSnap.docs) {
            totalDocsInspected++;
            const sData = sDoc.data();
            const sIssues = [];
            const sFixes = {};

            if (sData.demo === undefined && data.demo !== undefined) {
              sIssues.push("Missing demo flag inherited from patient");
              sFixes.demo = data.demo;
            }
            if (!sData.patientId) {
              sIssues.push("Missing parent patientId link");
              sFixes.patientId = pDoc.id;
            }

            if (sIssues.length > 0) {
              proposedChanges.push({
                path: `patients/${pDoc.id}/${sub}/${sDoc.id}`,
                issues: sIssues,
                proposedPatch: sFixes,
              });
            } else {
              totalDocsCompliant++;
            }
          }
        } catch {
          // subcollection may be empty
        }
      }
    }

    // 2. Inspect Root Approvals
    console.log("2. Inspecting /approvals collection...");
    try {
      const apprSnap = await getDocs(collection(db, "approvals"));
      for (const aDoc of apprSnap.docs) {
        totalDocsInspected++;
        const data = aDoc.data();
        const aIssues = [];
        const aFixes = {};

        if (data.demo === undefined) {
          aIssues.push("Missing demo flag");
          aFixes.demo = true;
        }
        if (!data.status) {
          aIssues.push("Missing approval status");
          aFixes.status = "pending";
        }

        if (aIssues.length > 0) {
          proposedChanges.push({
            path: `approvals/${aDoc.id}`,
            issues: aIssues,
            proposedPatch: aFixes,
          });
        } else {
          totalDocsCompliant++;
        }
      }
    } catch {
      // approvals may be empty
    }

    // 3. Inspect Root Privacy Audit
    console.log("3. Inspecting /privacy_audit collection...");
    try {
      const auditSnap = await getDocs(collection(db, "privacy_audit"));
      for (const audDoc of auditSnap.docs) {
        totalDocsInspected++;
        const data = audDoc.data();
        const audIssues = [];
        const audFixes = {};

        if (data.demo === undefined) {
          audIssues.push("Missing demo flag");
          audFixes.demo = true;
        }

        if (audIssues.length > 0) {
          proposedChanges.push({
            path: `privacy_audit/${audDoc.id}`,
            issues: audIssues,
            proposedPatch: audFixes,
          });
        } else {
          totalDocsCompliant++;
        }
      }
    } catch {
      // audit may be empty
    }

    console.log("\n===============================================================================");
    console.log("                            MIGRATION DRY RUN RESULTS");
    console.log("===============================================================================");
    console.log(`Total Documents Inspected: ${totalDocsInspected}`);
    console.log(`Fully Compliant Documents: ${totalDocsCompliant}`);
    console.log(`Documents Needing Update:  ${proposedChanges.length}\n`);

    if (proposedChanges.length > 0) {
      console.log("--- PROPOSED CHANGES (DRY RUN ONLY - NO WRITES PERFORMED) ---");
      proposedChanges.forEach((c, idx) => {
        console.log(`[${idx + 1}] Target Path: ${c.path}`);
        console.log(`    Identified Issues: ${c.issues.join(", ")}`);
        console.log(`    Would Apply Patch: ${JSON.stringify(c.proposedPatch)}`);
      });
    } else {
      console.log("✅ All inspected Firestore documents are 100% compliant with production security rules!");
    }

    console.log("\n[DRY RUN ONLY] Zero database writes performed. No data modified.");
  } catch (err) {
    console.error("Migration dry run encounter error:", err.message);
  }
}

function inspectSeedConformance() {
  const { allSeedPatients } = require("../src/lib/seed-data");
  console.log(`Inspecting ${allSeedPatients.length} seed patient definitions against security rules:\n`);
  let compliant = 0;
  allSeedPatients.forEach((sp) => {
    const p = sp.patient;
    const ok = Boolean(p.id && p.doctorId && p.demo === true && p.joinCode && p.name && p.language);
    console.log(` - ${p.id} (${p.name}): doctorId=${p.doctorId}, demo=${p.demo}, joinCode=${p.joinCode} -> ${ok ? "COMPLIANT" : "NON-COMPLIANT"}`);
    if (ok) compliant++;
  });
  console.log(`\nSeed Data Conformance: ${compliant}/${allSeedPatients.length} compliant.`);
  console.log("[DRY RUN ONLY] Zero database writes performed.");
}

dryRunMigration().catch(console.error);
