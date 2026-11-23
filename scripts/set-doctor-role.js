/**
 * CareLoop — Set Doctor Custom Claim Script
 * 
 * Usage:
 *   node scripts/set-doctor-role.js <doctor-email-or-uid>
 * 
 * Example:
 *   node scripts/set-doctor-role.js doctor@clinic.com
 *   node scripts/set-doctor-role.js wqK2l9dZ80Px4mN...
 */

const fs = require("fs");
const path = require("path");
const admin = require("firebase-admin");

// 1. Load .env.local if present
const envPath = path.resolve(__dirname, "../.env.local");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  envContent.split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#")) {
      const idx = trimmed.indexOf("=");
      if (idx !== -1) {
        const k = trimmed.slice(0, idx).trim();
        const v = trimmed.slice(idx + 1).trim();
        if (!process.env[k]) {
          process.env[k] = v;
        }
      }
    }
  });
}

// 2. Initialize Firebase Admin SDK
function initAdmin() {
  if (admin.apps.length > 0) return admin.apps[0];

  const saEnv = process.env.FIREBASE_SERVICE_ACCOUNT;
  let credentials = null;

  if (saEnv) {
    try {
      const decoded = Buffer.from(saEnv, "base64").toString("utf-8");
      if (decoded.trim().startsWith("{")) {
        credentials = JSON.parse(decoded);
      }
    } catch {
      try {
        if (saEnv.trim().startsWith("{")) {
          credentials = JSON.parse(saEnv);
        }
      } catch (e) {
        console.error("Error parsing FIREBASE_SERVICE_ACCOUNT:", e.message);
      }
    }
  }

  const projectId = credentials?.project_id || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  if (credentials) {
    return admin.initializeApp({
      credential: admin.credential.cert(credentials),
      projectId,
    });
  } else {
    return admin.initializeApp({
      projectId,
    });
  }
}

async function main() {
  const target = process.argv[2];
  if (!target) {
    console.error("Error: Please provide a doctor email address or UID.");
    console.error("Usage: node scripts/set-doctor-role.js <doctor-email-or-uid>");
    process.exit(1);
  }

  initAdmin();
  const auth = admin.auth();

  let user = null;
  try {
    if (target.includes("@")) {
      user = await auth.getUserByEmail(target);
    } else {
      user = await auth.getUser(target);
    }
  } catch (err) {
    console.error(`User not found for "${target}":`, err.message);
    process.exit(1);
  }

  // Preserve existing claims if any, and set role: "doctor"
  const existingClaims = user.customClaims || {};
  const updatedClaims = {
    ...existingClaims,
    role: "doctor",
  };

  await auth.setCustomUserClaims(user.uid, updatedClaims);

  console.log("=================================================");
  console.log("SUCCESS: Doctor custom claim assigned!");
  console.log(`User UID:   ${user.uid}`);
  console.log(`User Email: ${user.email}`);
  console.log(`Claims Set: ${JSON.stringify(updatedClaims)}`);
  console.log("=================================================");
  console.log("NOTE: If the doctor is currently logged in, they must");
  console.log("sign out and sign back in (or refresh their ID token)");
  console.log("for the new custom claim to take effect in Firestore.");
}

main().catch((err) => {
  console.error("Failed to set doctor role:", err);
  process.exit(1);
});
