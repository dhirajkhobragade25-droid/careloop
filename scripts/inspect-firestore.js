const fs = require("fs");
const path = require("path");
const { initializeApp } = require("firebase/app");
const { getFirestore, getDocs, collection, collectionGroup } = require("firebase/firestore");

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

async function check() {
  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app);

  console.log("--- PATIENTS ---");
  const pts = await getDocs(collection(db, "patients"));
  pts.forEach((p) => {
    const d = p.data();
    console.log(p.id, d.name, d.triageColor, JSON.stringify(d.triageReason || d.triage?.reasons));
  });

  console.log("\n--- MESSAGES ---");
  const msgs = await getDocs(collection(db, "messages"));
  console.log(`Found ${msgs.size} messages in /messages:`);
  msgs.forEach((m) => {
    const d = m.data();
    console.log(m.id, d.patientId, d.sender, "orig:", d.originalText || d.text, "eng:", d.englishText);
  });
}

check().catch(console.error);
