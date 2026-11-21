import { initializeApp, getApps, getApp } from "firebase/app";
import { getFirestore, doc, setDoc, getDocs, collection, writeBatch } from "firebase/firestore";
import { allSeedPatients, seedApprovals } from "./seed-data";

export async function seedFirestore(force = false) {
  try {
    const firebaseConfig = {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
      measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
    };

    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    const db = getFirestore(app);

    const existingPts = await getDocs(collection(db, "patients"));
    if (existingPts.docs.length > 0 && !force) {
      console.log(`Firestore already contains ${existingPts.docs.length} patients. Skipping seed.`);
      return;
    }

    console.log("Seeding Firestore with 5 fictional demo patients and 14-day history...");

    for (const item of allSeedPatients) {
      const pDoc = doc(db, "patients", item.patient.id);
      await setDoc(pDoc, item.patient);

      // Subcollection: medicines
      for (const m of item.medicines) {
        await setDoc(doc(db, "patients", item.patient.id, "medicines", m.id), {
          ...m,
          patientId: item.patient.id,
        });
      }

      // Subcollection: doses
      for (const d of item.doses) {
        await setDoc(doc(db, "patients", item.patient.id, "doses", d.id), {
          ...d,
          patientId: item.patient.id,
        });
      }

      // Subcollection: readings
      for (const r of item.readings) {
        await setDoc(doc(db, "patients", item.patient.id, "readings", r.id), {
          ...r,
          patientId: item.patient.id,
        });
      }

      // Subcollection: notes + shared messages collection
      for (const n of item.notes) {
        await setDoc(doc(db, "patients", item.patient.id, "notes", n.id), {
          ...n,
          patientId: item.patient.id,
        });

        // Also save to shared messages collection
        const noteMsgId = `msg-note-${n.id}`;
        await setDoc(doc(db, "messages", noteMsgId), {
          id: noteMsgId,
          patientId: item.patient.id,
          sender: "patient",
          originalText: n.originalText || n.text || "",
          englishText: n.englishText || n.text || "",
          patientText: n.originalText || n.text || "",
          detectedLanguage: n.originalLanguage || item.patient.language || "English",
          script: /[\u0900-\u09FF]/.test(n.originalText || n.text || "") ? "native" : "romanized",
          createdAt: n.timestamp || new Date().toISOString(),
          timestamp: n.timestamp || new Date().toISOString(),
          text: n.text || "",
          type: "note",
        });
      }

      // Subcollection: agentLog
      for (const l of item.agentLogs) {
        await setDoc(doc(db, "patients", item.patient.id, "agentLog", l.id), {
          ...l,
          patientId: item.patient.id,
        });
      }

      // Initial welcome message in shared messages collection & subcollection
      const initMsgId = `msg-${item.patient.id}-welcome`;
      let welcomeText = "Hello! How are you feeling today? You can share your blood pressure or sugar readings here.";
      if (item.patient.language === "Hindi") {
        welcomeText = "नमस्ते! आज आप कैसा महसूस कर रहे हैं? आप यहाँ अपना ब्लड प्रेशर या शुगर का माप साझा कर सकते हैं।";
      } else if (item.patient.language === "Bengali") {
        welcomeText = "নমস্কার! আজ আপনার কেমন লাগছে? আপনি এখানে আপনার রক্তচাপ বা সুগারের মাপ জানাতে পারেন।";
      }

      const welcomeRecord = {
        id: initMsgId,
        patientId: item.patient.id,
        sender: "assistant",
        originalText: welcomeText,
        englishText: "Hello! How are you feeling today? You can share your blood pressure or sugar readings here.",
        patientText: welcomeText,
        detectedLanguage: item.patient.language,
        script: "native",
        createdAt: new Date().toISOString(),
        timestamp: new Date().toISOString(),
        text: welcomeText,
        type: "chat",
      };

      await setDoc(doc(db, "messages", initMsgId), welcomeRecord);
      await setDoc(doc(db, "patients", item.patient.id, "messages", initMsgId), welcomeRecord);
    }

    // Top-level approvals
    for (const a of seedApprovals) {
      await setDoc(doc(db, "approvals", a.id), a);
    }

    console.log("Firestore seeding completed successfully!");
  } catch (error) {
    console.error("Error seeding Firestore:", error);
  }
}
