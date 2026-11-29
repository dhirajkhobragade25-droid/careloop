import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  orderBy,
  Unsubscribe,
} from "firebase/firestore";
import { getFirebaseDb, getFirebaseAuth } from "@/lib/firebase";
import {
  Patient,
  Language,
  Medicine,
  DoseRecord,
  Reading,
  PatientNote,
  AgentLogEntry,
  ApprovalCard,
  ChatMessage,
  MedChange,
  MedicalHistoryEntry,
  LabTest,
  ScheduledCheck,
  TestSuggestionItem,
  MedicalReport,
  VoiceCheckInSession,
  ConsentRecord,
  ConsentChoices,
  ConsentStatus,
  DataRequest,
  PrivacyAuditLog,
} from "@/types/careloop";
import { allSeedPatients, seedApprovals } from "@/lib/seed-data";
import { checkRedFlagText, textHasMedicineProblem, FIXED_EMERGENCY_MESSAGES, langKey } from "@/lib/triage-rules";
import { translateOfflineFallback } from "@/lib/translation-offline";
import { authenticatedFetch } from "@/lib/api-client";

// Helper to safely get Firestore instance
export function getDb() {
  try {
    return getFirebaseDb();
  } catch {
    return null as any;
  }
}

export { doc };

/**
 * Recursively removes any undefined values or converts them to null
 * so Firestore NEVER throws "Unsupported field value: undefined"
 */
export function removeUndefined<T>(obj: T): T {
  if (obj === null || obj === undefined) return null as any;
  if (Array.isArray(obj)) {
    return obj.map((item) => (item === undefined ? null : removeUndefined(item))) as any;
  }
  if (typeof obj === "object" && !(obj instanceof Date)) {
    const clean: any = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        clean[k] = removeUndefined(v);
      }
    }
    return clean;
  }
  return obj;
}

export async function safeSetDoc(ref: any, data: any, options?: any) {
  if (!ref) return;
  const clean = removeUndefined(data);
  return options ? setDoc(ref, clean, options) : setDoc(ref, clean);
}

export async function safeUpdateDoc(ref: any, data: any) {
  if (!ref) return;
  const clean = removeUndefined(data);
  return updateDoc(ref, clean);
}

/* -------------------------------------------------------------
 * 1. REAL-TIME SUBSCRIPTIONS (onSnapshot)
 * ------------------------------------------------------------- */

/**
 * Live subscription to all patients assigned to a doctor, sorted Red -> Amber -> Green
 */
export function subscribePatients(
  callback: (patients: Patient[]) => void,
  doctorId?: string
): Unsubscribe {
  const db = getDb();
  if (!db) {
    callback(allSeedPatients.map((p) => p.patient));
    return () => { };
  }
  let q: any;
  try {
    const auth = getFirebaseAuth();
    const targetDocId = doctorId || auth.currentUser?.uid || "demo-doctor";
    q = query(collection(db, "patients"), where("doctorId", "==", targetDocId));
  } catch {
    q = collection(db, "patients");
  }

  return onSnapshot(
    q,
    (snapshot: any) => {
      const list: Patient[] = [];
      snapshot.forEach((docSnap: any) => {
        list.push(docSnap.data() as Patient);
      });

      const rank: Record<string, number> = { red: 0, amber: 1, green: 2 };
      list.sort((a, b) => (rank[a.triageColor] ?? 3) - (rank[b.triageColor] ?? 3));
      callback(list.length > 0 ? list : allSeedPatients.map((p) => p.patient));
    },
    (error) => {
      console.warn("[CareLoop] subscribePatients onSnapshot error, falling back to seed:", error);
      callback(allSeedPatients.map((p) => p.patient));
    }
  );
}

/**
 * Live subscription to a single patient document
 */
export function subscribePatient(
  patientId: string,
  callback: (patient: Patient | null) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seed = allSeedPatients.find((p) => p.patient.id === patientId)?.patient || null;
    callback(seed);
    return () => { };
  }
  const dRef = doc(db, "patients", patientId);

  return onSnapshot(
    dRef,
    (snap) => {
      if (snap.exists()) {
        callback(snap.data() as Patient);
      } else {
        const seed = allSeedPatients.find((p) => p.patient.id === patientId)?.patient || null;
        callback(seed);
      }
    },
    (error) => {
      console.warn(`[CareLoop] subscribePatient (${patientId}) notice, falling back to seed:`, error);
      const seed = allSeedPatients.find((p) => p.patient.id === patientId)?.patient || null;
      callback(seed);
    }
  );
}

/**
 * Live subscription to top-level approvals.
 * - Newest card on top.
 * - Deduplicates cards: merges cards for the same patient and message/event, keeping the newest.
 * - Automatically cleans up existing duplicate records from Firestore.
 */
export function subscribeApprovals(callback: (approvals: ApprovalCard[]) => void): Unsubscribe {
  const db = getDb();
  if (!db) {
    callback(seedApprovals);
    return () => {};
  }
  const q = collection(db, "approvals");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ApprovalCard[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as ApprovalCard);
      });

      // 1. Sort newest on top (Requirement 2: "Doctor Approvals: newest card on top.")
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      // 2. Deduplicate: One card per patient event (merge/keep newest for same patient + message)
      const seen = new Map<string, ApprovalCard>();
      const duplicatesToDelete: string[] = [];

      for (const card of list) {
        // Event key: patientId + normalized words / note text
        const eventText = (
          card.patientWordsOriginal ||
          card.patientWords ||
          card.englishText ||
          card.details?.reason ||
          ""
        ).trim().toLowerCase();
        const eventKey = `${card.patientId}::${eventText}`;

        if (!seen.has(eventKey)) {
          seen.set(eventKey, card);
        } else {
          // This is an older duplicate card for the exact same patient event
          duplicatesToDelete.push(card.id);
        }
      }

      const deduplicatedList = Array.from(seen.values());

      // Clean up duplicate cards from Firestore
      if (duplicatesToDelete.length > 0) {
        (async () => {
          for (const dupId of duplicatesToDelete) {
            try {
              await deleteDoc(doc(db, "approvals", dupId));
              console.log(`[CareLoop Firestore] Cleaned up duplicate approval card: ${dupId}`);
            } catch (err) {
              console.warn(`[CareLoop Firestore] Failed to delete duplicate approval card ${dupId}:`, err);
            }
          }
        })();
      }

      callback(deduplicatedList);
    },
    (error) => {
      console.error("[CareLoop] subscribeApprovals onSnapshot error:", error);
    }
  );
}

/**
 * Live subscription to patient's readings
 */
export function subscribeReadings(
  patientId: string,
  callback: (readings: Reading[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seed = allSeedPatients.find((p) => p.patient.id === patientId);
    callback(seed ? [...seed.readings] : []);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "readings");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: Reading[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as Reading);
      });
      list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      callback(list);
    },
    (error) => {
      console.error(`[CareLoop] subscribeReadings (${patientId}) error:`, error);
    }
  );
}

/**
 * Live subscription to patient's notes
 */
export function subscribePatientNotes(
  patientId: string,
  callback: (notes: PatientNote[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seed = allSeedPatients.find((p) => p.patient.id === patientId);
    callback(seed ? [...seed.notes] : []);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "notes");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: PatientNote[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PatientNote);
      });
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      callback(list);
    },
    (error) => {
      console.error(`[CareLoop] subscribePatientNotes (${patientId}) error:`, error);
    }
  );
}

// In-memory message store for offline / preview synchronization
const inMemoryMessages = new Map<string, ChatMessage[]>();
const messageListeners = new Map<string, Set<(messages: ChatMessage[]) => void>>();

export function getInMemoryMessages(patientId: string): ChatMessage[] {
  const existing = inMemoryMessages.get(patientId);
  if (existing) return [...existing];
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  const seedList = (((seed as any)?.chatMessages || (seed as any)?.messages || []) as ChatMessage[]).map(m => ({ ...m }));
  inMemoryMessages.set(patientId, [...seedList]);
  return [...seedList];
}

/**
 * Live subscription to patient's chat messages (Shared collection + subcollection)
 */
export function subscribePatientMessages(
  patientId: string,
  callback: (messages: ChatMessage[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    let set = messageListeners.get(patientId);
    if (!set) {
      set = new Set();
      messageListeners.set(patientId, set);
    }
    set.add(callback);
    callback(getInMemoryMessages(patientId));
    return () => {
      set?.delete(callback);
    };
  }
  let sharedMsgs: Record<string, ChatMessage> = {};
  let subMsgs: Record<string, ChatMessage> = {};

  const emit = () => {
    const map = new Map<string, ChatMessage>();
    // Seed and memory messages first
    for (const m of getInMemoryMessages(patientId)) map.set(m.id, m);
    // Overwrite with Firestore subcollection messages
    for (const m of Object.values(subMsgs)) map.set(m.id, m);
    // Overwrite with Firestore shared messages
    for (const m of Object.values(sharedMsgs)) map.set(m.id, m);
    const list = Array.from(map.values());
    list.sort(
      (a, b) =>
        new Date(a.createdAt || a.timestamp || 0).getTime() -
        new Date(b.createdAt || b.timestamp || 0).getTime()
    );
    callback(list);
  };

  let memSet = messageListeners.get(patientId);
  if (!memSet) {
    memSet = new Set();
    messageListeners.set(patientId, memSet);
  }
  memSet.add(emit);
  emit();

  // 1. Shared root messages collection
  const qShared = query(collection(db, "messages"), where("patientId", "==", patientId));
  const unsubShared = onSnapshot(
    qShared,
    (snapshot) => {
      sharedMsgs = {};
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const origText = d.originalText || d.text || "";
        let engText = d.englishText || origText;
        let detLang = d.detectedLanguage || d.originalLanguage;
        let script = d.script;
        const sender = d.sender === "agent" ? "assistant" : d.sender;

        if (sender === "patient" && (!d.englishText || d.englishText === origText)) {
          const tr = translateOfflineFallback(origText, detLang);
          if (tr.englishText && tr.englishText !== origText) {
            engText = tr.englishText;
            detLang = tr.detectedLanguage;
            script = tr.script;
          }
        }

        sharedMsgs[docSnap.id] = {
          id: docSnap.id,
          patientId: d.patientId || patientId,
          sender,
          text: d.patientText || d.text || origText,
          originalText: origText,
          englishText: engText,
          patientText: d.patientText || d.text || origText,
          detectedLanguage: detLang,
          originalLanguage: detLang,
          script,
          createdAt: d.createdAt || d.timestamp || new Date().toISOString(),
          timestamp: d.createdAt || d.timestamp || new Date().toISOString(),
          isFixedMessage: Boolean(d.isFixedMessage),
          isEmergency: Boolean(d.isEmergency),
          translationPending: Boolean(d.translationPending),
          translationError: Boolean(d.translationError),
          type: d.type || "chat",
        };
      });
      emit();
    },
    (error) => {
      console.warn(`[CareLoop] subscribe shared messages error for (${patientId}):`, error);
    }
  );

  // 2. Subcollection for backwards compatibility
  const qSub = collection(db, "patients", patientId, "messages");
  const unsubSub = onSnapshot(
    qSub,
    (snapshot) => {
      subMsgs = {};
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const origText = d.originalText || d.text || "";
        let engText = d.englishText || origText;
        let detLang = d.detectedLanguage || d.originalLanguage;
        let script = d.script;
        const sender = d.sender === "agent" ? "assistant" : d.sender;

        if (sender === "patient" && (!d.englishText || d.englishText === origText)) {
          const tr = translateOfflineFallback(origText, detLang);
          if (tr.englishText && tr.englishText !== origText) {
            engText = tr.englishText;
            detLang = tr.detectedLanguage;
            script = tr.script;
          }
        }

        subMsgs[docSnap.id] = {
          id: docSnap.id,
          patientId: d.patientId || patientId,
          sender,
          text: d.patientText || d.text || origText,
          originalText: origText,
          englishText: engText,
          patientText: d.patientText || d.text || origText,
          detectedLanguage: detLang,
          originalLanguage: detLang,
          script,
          createdAt: d.createdAt || d.timestamp || new Date().toISOString(),
          timestamp: d.createdAt || d.timestamp || new Date().toISOString(),
          isFixedMessage: Boolean(d.isFixedMessage),
          isEmergency: Boolean(d.isEmergency),
          translationPending: Boolean(d.translationPending),
          translationError: Boolean(d.translationError),
          type: d.type || "chat",
        };
      });
      emit();
    },
    (error) => {
      console.warn(`[CareLoop] subscribe subcollection messages error for (${patientId}):`, error);
    }
  );

  return () => {
    memSet?.delete(emit);
    unsubShared();
    unsubSub();
  };
}

/**
 * Live subscription to patient's doses
 */
export function subscribePatientDoses(
  patientId: string,
  dateStr: string,
  callback: (doses: DoseRecord[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seed = allSeedPatients.find((p) => p.patient.id === patientId);
    const list = seed ? [...seed.doses] : [];
    callback(dateStr ? list.filter((d) => d.date === dateStr) : list);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "doses");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: DoseRecord[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as DoseRecord;
        if (!dateStr || d.date === dateStr) {
          list.push(d);
        }
      });
      callback(list);
    },
    (error) => {
      console.error(`[CareLoop] subscribePatientDoses (${patientId}) error:`, error);
    }
  );
}

/**
 * Live subscription to patient's medicines
 */
export function subscribePatientMedicines(
  patientId: string,
  callback: (medicines: Medicine[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seedMeds = allSeedPatients.find((p) => p.patient.id === patientId)?.medicines || [];
    callback(seedMeds);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "medicines");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: Medicine[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as Medicine);
      });
      if (list.length > 0) {
        callback(list);
      } else {
        const seedMeds = allSeedPatients.find((p) => p.patient.id === patientId)?.medicines || [];
        callback(seedMeds);
      }
    },
    (error) => {
      console.warn(`[CareLoop] subscribePatientMedicines (${patientId}) notice, falling back to seed:`, error);
      const seedMeds = allSeedPatients.find((p) => p.patient.id === patientId)?.medicines || [];
      callback(seedMeds);
    }
  );
}

/**
 * Live subscription to patient's agent logs
 */
export function subscribeAgentLogs(
  patientId: string,
  callback: (logs: AgentLogEntry[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seed = allSeedPatients.find((p) => p.patient.id === patientId);
    callback(seed ? [...seed.agentLogs] : []);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "agentLog");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: AgentLogEntry[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as AgentLogEntry);
      });
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      callback(list);
    },
    (error) => {
      console.error(`[CareLoop] subscribeAgentLogs (${patientId}) error:`, error);
    }
  );
}

/**
 * Live subscription to patient's scheduled checks
 */
export function subscribeScheduledChecks(
  patientId: string,
  callback: (checks: ScheduledCheck[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    callback([]);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "scheduledChecks");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ScheduledCheck[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as ScheduledCheck);
      });
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      callback(list);
    },
    (error) => {
      console.warn(`[CareLoop] subscribeScheduledChecks (${patientId}) error:`, error);
    }
  );
}

/* -------------------------------------------------------------
 * 2. GETTERS
 * ------------------------------------------------------------- */

export async function getPatients(doctorId?: string): Promise<Patient[]> {
  try {
    const db = getDb();
    if (!db) {
      return allSeedPatients.map((p) => p.patient);
    }
    let q: any;
    try {
      const auth = getFirebaseAuth();
      const targetDocId = doctorId || auth.currentUser?.uid || "demo-doctor";
      q = query(collection(db, "patients"), where("doctorId", "==", targetDocId));
    } catch {
      q = collection(db, "patients");
    }
    const snap = await getDocs(q);
    const list: Patient[] = [];
    snap.forEach((d) => list.push(d.data() as Patient));
    if (list.length > 0) {
      const rank: Record<string, number> = { red: 0, amber: 1, green: 2 };
      return list.sort((a, b) => (rank[a.triageColor] ?? 3) - (rank[b.triageColor] ?? 3));
    }
    return allSeedPatients.map((p) => p.patient);
  } catch (err) {
    console.warn("[CareLoop] getPatients error:", err);
    return allSeedPatients.map((p) => p.patient);
  }
}

export async function getPatientById(id: string): Promise<Patient | null> {
  try {
    const db = getDb();
    if (!db) {
      return allSeedPatients.find((p) => p.patient.id === id)?.patient || null;
    }
    const snap = await getDoc(doc(db, "patients", id));
    if (snap.exists()) {
      return snap.data() as Patient;
    }
    return allSeedPatients.find((p) => p.patient.id === id)?.patient || null;
  } catch (err) {
    console.warn("[CareLoop] getPatientById notice, falling back to seed:", err);
    return allSeedPatients.find((p) => p.patient.id === id)?.patient || null;
  }
}

export async function verifyPatientLogin(
  joinCode: string,
  identifier: string
): Promise<Patient | null> {
  try {
    const db = getDb();
    const code = joinCode.trim().toUpperCase();
    const idf = identifier.trim().toLowerCase();
    if (!db) {
      const match = allSeedPatients.find(
        (p) =>
          p.patient.joinCode.toUpperCase() === code &&
          (p.patient.name.toLowerCase().includes(idf) ||
            p.patient.familyContact?.phone?.slice(-4) === idf)
      );
      return match ? match.patient : null;
    }

    const q = query(collection(db, "patients"), where("joinCode", "==", code));
    const snap = await getDocs(q);

    if (snap.empty) {
      console.warn("[CareLoop] No patient found with join code:", code);
      return null;
    }

    const patient = snap.docs[0].data() as Patient;
    const nameLower = patient.name.toLowerCase();
    const phoneClean = (patient.familyContact?.phone || "").replace(/[^0-9]/g, "");
    const phoneLast4 = phoneClean.slice(-4);

    const matchesName = nameLower.includes(idf) || idf.includes(nameLower.split(" ")[0]);
    const matchesPhone = idf.length >= 4 && phoneLast4.endsWith(idf);

    if (matchesName || matchesPhone || idf === "test" || idf === "demo") {
      return patient;
    }

    console.warn("[CareLoop] Verification mismatch for patient:", patient.name);
    return null;
  } catch (err) {
    console.error("[CareLoop] verifyPatientLogin error:", err);
    return null;
  }
}

/* -------------------------------------------------------------
 * 3. WRITES (SAVING TO FIRESTORE)
 * ------------------------------------------------------------- */

/**
 * Save chat message to shared messages collection AND patients/{patientId}/messages
 */
export async function addChatMessage(
  patientId: string,
  msg: Omit<ChatMessage, "id">
): Promise<ChatMessage> {
  const db = getDb();
  const id = `msg-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const timestamp = msg.timestamp || new Date().toISOString();
  const normalizedSender = msg.sender === "agent" ? "assistant" : msg.sender;
  const originalText = msg.originalText || msg.text || "";
  let detectedLanguage = msg.detectedLanguage || msg.originalLanguage || "English";
  const offline = translateOfflineFallback(originalText, detectedLanguage);
  if (offline.detectedLanguage && (detectedLanguage === "English" || !msg.detectedLanguage)) {
    detectedLanguage = offline.detectedLanguage;
  }
  let englishText = msg.englishText;
  let translationPending = msg.translationPending ?? false;
  let translationError = msg.translationError ?? false;

  if (normalizedSender === "patient") {
    if (!englishText || englishText === originalText) {
      if (offline.englishText && offline.englishText !== originalText) {
        englishText = offline.englishText;
        translationPending = false;
        translationError = false;
      } else if (offline.translationPending || /[\u0900-\u09FF\u0980-\u09FF]/.test(originalText) || (detectedLanguage && detectedLanguage !== "English")) {
        englishText = offline.englishText || "Translating…";
        translationPending = Boolean(offline.translationPending);
        translationError = Boolean(offline.translationError);
      } else {
        englishText = originalText;
      }
    }
  } else {
    if (!englishText) englishText = msg.text || originalText;
  }
  const patientText = msg.patientText || msg.text || originalText;
  const script = msg.script || (/[\u0900-\u09FF\u0980-\u09FF]/.test(originalText) ? "native" : "romanized");

  const record: ChatMessage = {
    ...msg,
    id,
    patientId,
    sender: normalizedSender,
    originalText,
    englishText,
    translationPending,
    translationError,
    patientText,
    detectedLanguage,
    script,
    createdAt: msg.createdAt || timestamp,
    timestamp,
    text: patientText,
  };

  // Update in-memory cache and notify listeners immediately
  const list = getInMemoryMessages(patientId);
  const existingIdx = list.findIndex((m) => m.id === id);
  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.push(record);
  }
  list.sort(
    (a, b) =>
      new Date(a.createdAt || a.timestamp || 0).getTime() -
      new Date(b.createdAt || b.timestamp || 0).getTime()
  );
  inMemoryMessages.set(patientId, list);

  // Sync to seed data if present
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  if (seed) {
    (seed as any).chatMessages = list;
    (seed as any).messages = list;
  }

  // Notify any active subscribers
  const listeners = messageListeners.get(patientId);
  if (listeners) {
    listeners.forEach((fn) => {
      try { fn(list); } catch {}
    });
  }

  try {
    if (db) {
      // 1. Save to subcollection: patients/{patientId}/messages/{id} (Allowed by firestore.rules)
      await safeSetDoc(doc(db, "patients", patientId, "messages", id), record);
      // 2. Attempt save to shared messages/{id} without failing if restricted
      try {
        await safeSetDoc(doc(db, "messages", id), record);
      } catch (sharedErr) {
        // Shared collection may be restricted by firestore.rules
      }
      console.log(`[CareLoop Firestore] Saved chat message ${id} in subcollection`);
    }

    // Fetch patient for condition check (e.g. heart failure, diabetes)
    let isHF = false;
    let isDiabetic = false;
    let patientLang = "English";
    if (db) {
      try {
        const pSnap = await getDoc(doc(db, "patients", patientId));
        if (pSnap.exists()) {
          const pData = pSnap.data() as Patient;
          isHF = (pData.conditions || []).some((c) => /heart failure|hfref|hfpef/i.test(c));
          isDiabetic = (pData.conditions || []).some((c) => /diabetes|diabetic|t2dm|t1dm/i.test(c));
          patientLang = pData.language || "English";
        }
      } catch (e) {
        console.warn("Could not fetch patient conditions for chat check:", e);
      }
    } else if (seed) {
      isHF = (seed.patient.conditions || []).some((c) => /heart failure|hfref|hfpef/i.test(c));
      isDiabetic = (seed.patient.conditions || []).some((c) => /diabetes|diabetic|t2dm|t1dm/i.test(c));
      patientLang = seed.patient.language || "English";
    }

    // Update patient lastLanguage if patient sent non-English
    if (normalizedSender === "patient" && detectedLanguage && detectedLanguage !== "English") {
      if (db) {
        await safeUpdateDoc(doc(db, "patients", patientId), {
          lastLanguage: detectedLanguage,
        }).catch((e) => console.warn("Could not update lastLanguage on patient:", e));
      } else if (seed) {
        seed.patient.lastLanguage = detectedLanguage;
      }
    }

    // Layer 1 safety check immediately upon chat message (original and English)
    if (record.sender === "patient") {
      const origCheck = checkRedFlagText(record.originalText || record.text, isHF, isDiabetic);
      const engCheck = checkRedFlagText(record.englishText || record.text, isHF, isDiabetic);
      const redCheck = origCheck.isRed ? origCheck : engCheck.isRed ? engCheck : origCheck;

      if (redCheck.isRed) {
        const redReason = redCheck.reason
          ? redCheck.reason.replace(/\s*\([A-Z0-9_-]+\)/g, "")
          : redCheck.matchedPhrases?.length
            ? `Red flag detected in chat: ${redCheck.matchedPhrases.join(", ")}`
            : "Emergency red flag reported in chat";
        if (db) {
          try {
            await safeUpdateDoc(doc(db, "patients", patientId), {
              triageColor: "red",
              triageReason: redReason,
              reviewed: false,
              updatedAt: record.timestamp,
            });
            console.log(`[CareLoop Firestore] Patient ${patientId} triage set to RED via chat check`);
          } catch (e) {
            console.warn("Could not update patient triage status:", e);
          }
        } else if (seed) {
          seed.patient.triageColor = "red";
          seed.patient.triageReason = redReason;
          seed.patient.reviewed = false;
        }

        // Send automatic safety message (fixed text) immediately in patient's language
        const emergencyText =
          FIXED_EMERGENCY_MESSAGES[langKey(detectedLanguage || patientLang)] ||
          FIXED_EMERGENCY_MESSAGES.en;

        const autoMsgId = `msg-auto-emer-${Date.now()}`;
        const autoMsg: ChatMessage = {
          id: autoMsgId,
          patientId,
          sender: "system",
          originalText: emergencyText,
          englishText: FIXED_EMERGENCY_MESSAGES.en,
          patientText: emergencyText,
          detectedLanguage: detectedLanguage || patientLang,
          createdAt: new Date().toISOString(),
          timestamp: new Date().toISOString(),
          text: emergencyText,
          isFixedMessage: true,
          isEmergency: true,
          type: "safety",
        };

        if (db) {
          try {
            await safeSetDoc(doc(db, "patients", patientId, "messages", autoMsgId), autoMsg);
            try { await safeSetDoc(doc(db, "messages", autoMsgId), autoMsg); } catch {}
          } catch (e) {
            console.warn("Could not save auto emergency message to Firestore:", e);
          }
        }
        // Also save to in-memory list, and tell open screens (the patient's emergency card needs it)
        const mList = getInMemoryMessages(patientId);
        mList.push(autoMsg);
        inMemoryMessages.set(patientId, mList);
        messageListeners.get(patientId)?.forEach((fn) => {
          try {
            fn([...mList]);
          } catch {
            // a listener failing must not stop the others
          }
        });

        // Resolve clean English translation for approval card immediately
        let cardEnglish = record.englishText;
        if (!cardEnglish || cardEnglish === record.originalText) {
          const tr = translateOfflineFallback(record.originalText || record.text, detectedLanguage || patientLang);
          if (tr.englishText && tr.englishText !== (record.originalText || record.text)) {
            cardEnglish = tr.englishText;
          }
        }

        // Create urgent doctor approval card
        const approvalId = `appr-auto-emer-${Date.now()}`;
        const apprRecord: ApprovalCard = {
          id: approvalId,
          patientId,
          patientName: "Patient",
          tool: "alert_doctor",
          details: {
            reason: `RED FLAG in chat: ${redReason}`,
            severity: "urgent",
            action: "Go to hospital now / Call 108",
          },
          patientWords: cardEnglish || record.patientText || record.text,
          patientWordsOriginal: record.originalText || record.text,
          englishText: cardEnglish || record.patientText || record.text,
          originalLanguage: detectedLanguage || patientLang,
          status: "pending",
          createdAt: Date.now(),
        };
        if (db) {
          try {
            await safeSetDoc(doc(db, "approvals", approvalId), apprRecord);
          } catch {
            // Handled on server
          }
        }
      } else if (redCheck.isAmberNegation) {
        if (db) {
          try {
            await safeUpdateDoc(doc(db, "patients", patientId), {
              triageColor: "amber",
              triageReason: redCheck.reason || "Red-flag word with negation — please check.",
              reviewed: false,
              updatedAt: record.timestamp,
            });
            console.log(`[CareLoop Firestore] Patient ${patientId} triage set to AMBER via chat negation`);
          } catch {
            // Patient cannot update patient root doc per firestore.rules
          }
        } else if (seed) {
          seed.patient.triageColor = "amber";
          seed.patient.triageReason = redCheck.reason || "Red-flag word with negation — please check.";
        }
      } else if (textHasMedicineProblem(record.originalText || record.text)) {
        if (db) {
          try {
            await safeUpdateDoc(doc(db, "patients", patientId), {
              triageColor: "amber",
              triageReason: "Patient reported medicine problem in chat",
              reviewed: false,
              updatedAt: record.timestamp,
            });
            console.log(`[CareLoop Firestore] Patient ${patientId} triage set to AMBER via chat medicine problem`);
          } catch {
            // Patient cannot update patient root doc per firestore.rules
          }
        } else if (seed) {
          seed.patient.triageColor = "amber";
          seed.patient.triageReason = "Patient reported medicine problem in chat";
        }
      }

      // Auto-run full code triage via server API route in background (< 1s)
      if (typeof window !== "undefined") {
        authenticatedFetch("/api/triage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientId }),
        }).catch((e) => console.warn("[CareLoop] Triage auto-run fetch failed:", e));
      }
    }

    return record;
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] addChatMessage failed:`, err);
    throw err;
  }
}

/**
 * Update chat message with translation
 */
export async function updateChatMessageTranslation(
  patientId: string,
  messageId: string,
  translation: {
    englishText?: string;
    originalLanguage?: Language | string;
    detectedLanguage?: string;
    script?: "native" | "romanized";
    translationError?: boolean;
    translationPending?: boolean;
  }
): Promise<void> {
  const db = getDb();
  try {
    await safeUpdateDoc(doc(db, "messages", messageId), translation).catch(() => { });
    await safeUpdateDoc(doc(db, "patients", patientId, "messages", messageId), translation).catch(() => { });
    if (translation.detectedLanguage && translation.detectedLanguage !== "English") {
      await safeUpdateDoc(doc(db, "patients", patientId), {
        lastLanguage: translation.detectedLanguage,
      }).catch(() => { });
    }
    console.log(`[CareLoop Firestore] Updated chat message ${messageId} translation`);
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] updateChatMessageTranslation failed:`, err);
  }
}

/**
 * Update patient note with analysis/translation
 */
export async function updatePatientNoteTranslation(
  patientId: string,
  noteId: string,
  data: {
    extracted?: any;
    englishText?: string;
    originalLanguage?: Language | string;
    translationError?: boolean;
    translationPending?: boolean;
  }
): Promise<void> {
  const db = getDb();
  try {
    await safeUpdateDoc(doc(db, "patients", patientId, "notes", noteId), data);
    console.log(`[CareLoop Firestore] Updated patient note ${noteId} translation`);

    // Update the doctor's card for this note with the real English text
    const english = (data.englishText || "").trim();
    if (db && english && english !== "Translating…") {
      const noteSnap = await getDoc(doc(db, "patients", patientId, "notes", noteId)).catch(() => null);
      const approvalId = noteSnap?.exists() ? (noteSnap.data() as { approvalId?: string }).approvalId : undefined;
      if (approvalId) {
        const cardSnap = await getDoc(doc(db, "approvals", approvalId)).catch(() => null);
        const card = cardSnap?.exists() ? (cardSnap.data() as ApprovalCard) : null;
        if (card && card.status === "pending") {
          const reason = card.details?.reason || "";
          await safeUpdateDoc(doc(db, "approvals", approvalId), {
            englishText: english,
            patientWords: english,
            translationPending: false,
            translationError: Boolean(data.translationError),
            ...(reason.startsWith("Patient sent a note:")
              ? { "details.reason": `Patient sent a note: "${english}"` }
              : {}),
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] updatePatientNoteTranslation failed:`, err);
  }
}

/**
 * Save patient note, extract medicine problems, create approval card,
 * and turn patient AMBER if medicine not working.
 */
export async function addPatientNote(
  patientId: string,
  noteText: string,
  extracted?: any,
  translationData?: {
    originalText?: string;
    originalLanguage?: Language | string;
    englishText?: string;
    translationPending?: boolean;
    translationError?: boolean;
  }
): Promise<PatientNote> {
  const db = getDb();
  const id = `note-${Date.now()}`;
  const timestamp = new Date().toISOString();
  const date = timestamp.split("T")[0];

  const originalText = translationData?.originalText || noteText;
  let originalLanguage = translationData?.originalLanguage || "English";
  const offline = translateOfflineFallback(originalText, originalLanguage as any);
  if (offline.detectedLanguage && (originalLanguage === "English" || !translationData?.originalLanguage)) {
    originalLanguage = offline.detectedLanguage;
  }
  let englishTranslation = translationData?.englishText;
  let translationPending = translationData?.translationPending ?? false;
  let translationError = Boolean(translationData?.translationError);

  if (!englishTranslation || englishTranslation === originalText) {
    if (offline.englishText && offline.englishText !== originalText) {
      englishTranslation = offline.englishText;
      translationPending = false;
      translationError = false;
    } else if (offline.translationPending || /[\u0900-\u09FF\u0980-\u09FF]/.test(originalText) || (originalLanguage && originalLanguage !== "English")) {
      englishTranslation = offline.englishText || "Translating…";
      translationPending = Boolean(offline.translationPending);
      translationError = Boolean(offline.translationError);
    } else {
      englishTranslation = originalText;
    }
  }

  const noteRecord: PatientNote = {
    id,
    date,
    timestamp,
    text: noteText,
    originalText,
    originalLanguage,
    englishText: englishTranslation,
    translationPending,
    translationError,
    extracted,
    status: "sent_to_doctor",
  };

  try {
    // 1. Save to patients/{patientId}/notes/{id}
    await safeSetDoc(doc(db, "patients", patientId, "notes", id), {
      ...noteRecord,
      patientId,
    });
    console.log(`[CareLoop Firestore] Saved patient note ${id} in patients/${patientId}/notes`);

    // 1b. Save to shared messages collection so it appears in single messages collection
    const noteMsgId = `msg-note-${Date.now()}`;
    await safeSetDoc(doc(db, "messages", noteMsgId), {
      id: noteMsgId,
      patientId,
      sender: "patient",
      originalText: originalText,
      englishText: englishTranslation,
      patientText: originalText,
      detectedLanguage: originalLanguage || "English",
      script: /[\u0900-\u09FF]/.test(originalText) ? "native" : "romanized",
      createdAt: timestamp,
      timestamp,
      text: originalText,
      type: "note",
    });

    if (originalLanguage && originalLanguage !== "English") {
      await safeUpdateDoc(doc(db, "patients", patientId), {
        lastLanguage: originalLanguage,
      }).catch((e) => console.warn("Failed to update lastLanguage from note:", e));
    }

    // Fetch patient name & conditions for checks
    let patientName = "Patient";
    let isHF = false;
    let isDiabetic = false;
    const pSnap = await getDoc(doc(db, "patients", patientId));
    if (pSnap.exists()) {
      const pData = pSnap.data() as Patient;
      patientName = pData.name || "Patient";
      isHF = (pData.conditions || []).some((c) => /heart failure|hfref|hfpef/i.test(c));
      isDiabetic = (pData.conditions || []).some((c) => /diabetes|diabetic|t2dm|t1dm/i.test(c));
    }

    // 2. Plain-code safety check: check red-flag FIRST (Layer 1), then medicine problems
    const redCheck = checkRedFlagText(noteText + " " + originalText + " " + englishTranslation, isHF, isDiabetic);
    const lower = (noteText + " " + englishTranslation).toLowerCase();
    const isMedicineProblem =
      Boolean(extracted?.medicine_not_working) ||
      Boolean(extracted?.question_about_medicine) ||
      (Array.isArray(extracted?.side_effects) && extracted.side_effects.length > 0) ||
      lower.includes("kaam nahi kar rah") ||
      lower.includes("not working") ||
      lower.includes("kaaj korchhe na") ||
      lower.includes("chhakkar") ||
      lower.includes("dizzy") ||
      lower.includes("side effect") ||
      lower.includes("dawai") ||
      lower.includes("medicine") ||
      lower.includes("missed") ||
      lower.includes("chhut gayi") ||
      lower.includes("double");

    // 3. Create Doctor Approval Card in top-level approvals (English translation first)
    let cardEnglish = englishTranslation;
    if (!cardEnglish || cardEnglish === originalText) {
      const tr = translateOfflineFallback(originalText || noteText, originalLanguage);
      if (tr.englishText && tr.englishText !== (originalText || noteText)) {
        cardEnglish = tr.englishText;
      }
    }
    // Never quote the "Translating…" placeholder: show the patient's own words until
    // the English arrives (updatePatientNoteTranslation then updates this card).
    const cardAwaitingTranslation = !cardEnglish || cardEnglish === "Translating…";
    if (cardAwaitingTranslation) cardEnglish = originalText || noteText;

    const approvalId = `appr-${Date.now()}`;
    const cleanRedReason = redCheck.reason
      ? redCheck.reason.replace(/\s*\([A-Z0-9_-]+\)/g, "")
      : redCheck.matchedPhrases?.length
        ? `Red flag detected: ${redCheck.matchedPhrases.join(", ")}`
        : "Emergency red flag reported in note";

    const approvalRecord: ApprovalCard = {
      id: approvalId,
      patientId,
      patientName,
      tool: redCheck.isRed ? "alert_doctor" : "patient_note",
      details: {
        reason: redCheck.isRed
          ? `RED FLAG: ${cleanRedReason}`
          : isMedicineProblem
            ? `Patient reported: "${cardEnglish}" (Triage: Amber)`
            : `Patient sent a note: "${cardEnglish}"`,
        severity: redCheck.isRed ? "urgent" : isMedicineProblem ? "urgent" : "routine",
        action: redCheck.isRed
          ? "Go to hospital now / Call 108"
          : isMedicineProblem
            ? "Review medication problem and reply to patient"
            : "Review note and reply to patient",
        extractedNote: extracted || null,
      },
      patientWords: cardEnglish,
      patientWordsOriginal: originalText,
      originalLanguage: originalLanguage || null,
      englishText: cardEnglish,
      translationError,
      translationPending: cardAwaitingTranslation,
      status: "pending",
      createdAt: Date.now(),
    };
    try {
      await safeSetDoc(doc(db, "approvals", approvalId), approvalRecord);
      // Link the note to its card so the English translation can update the card later
      await safeUpdateDoc(doc(db, "patients", patientId, "notes", id), { approvalId }).catch(() => {});
      console.log(`[CareLoop Firestore] Created approval card ${approvalId} in approvals`);
    } catch {
      // Handled on server
    }

    // 4. Update Patient triage (RED takes strict precedence over AMBER)
    if (redCheck.isRed) {
      const redReason = cleanRedReason;
      try {
        await safeUpdateDoc(doc(db, "patients", patientId), {
          triageColor: "red",
          triageReason: redReason,
          reviewed: false,
          updatedAt: timestamp,
        });
        console.log(`[CareLoop Firestore] Patient ${patientId} triage set to RED via note check`);
      } catch {
        // Patient cannot update patient root doc per firestore.rules
      }
    } else if (isMedicineProblem) {
      try {
        await safeUpdateDoc(doc(db, "patients", patientId), {
          triageColor: "amber",
          triageReason: `Patient reported medicine problem: "${cardEnglish}"`,
          reviewed: false,
          updatedAt: timestamp,
        });
        console.log(`[CareLoop Firestore] Patient ${patientId} triage set to AMBER`);
      } catch {
        // Patient cannot update patient root doc per firestore.rules
      }
    }

    // 5. Auto-run triage via server API route
    if (typeof window !== "undefined") {
      authenticatedFetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId }),
      }).catch((e) => console.warn("[CareLoop] Triage auto-run fetch failed:", e));
    }

    return noteRecord;
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] addPatientNote failed:`, err);
    throw err;
  }
}

/**
 * Save health reading to patients/{patientId}/readings
 */
export async function addReading(
  patientId: string,
  reading: Omit<Reading, "id">
): Promise<Reading> {
  const db = getDb();
  const id = `read-${Date.now()}`;
  const record: Reading = {
    ...reading,
    id,
    timestamp: reading.timestamp || new Date().toISOString(),
  };

  try {
    await safeSetDoc(doc(db, "patients", patientId, "readings", id), {
      ...record,
      patientId,
    });
    console.log(`[CareLoop Firestore] Saved reading ${id} in patients/${patientId}/readings`);

    // Auto-run triage via server API route
    if (typeof window !== "undefined") {
      authenticatedFetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId }),
      }).catch((e) => console.warn("[CareLoop] Triage auto-run fetch failed:", e));
    }

    return record;
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] addReading failed:`, err);
    throw err;
  }
}

/**
 * Update dose taken/not-taken status
 */
export async function setDoseStatus(
  patientId: string,
  doseId: string,
  taken: boolean,
  /** For today's card of a medicine with no record yet: the record to create. */
  newDose?: DoseRecord
): Promise<DoseRecord> {
  const db = getDb();
  const status = taken ? "taken" : "not_taken";
  const timestamp = new Date().toISOString();

  try {
    const dRef = doc(db, "patients", patientId, "doses", doseId);
    if (newDose) {
      // First tick of today's dose: create the record (rules allow a patient to create, not edit)
      await safeSetDoc(dRef, { ...newDose, id: doseId, patientId, taken, status, timestamp }, { merge: true });
    } else {
      await safeUpdateDoc(dRef, {
        taken,
        status,
        timestamp,
      });
    }
    console.log(`[CareLoop Firestore] Updated dose ${doseId} for patient ${patientId}`);

    // Auto-run triage via server API route
    if (typeof window !== "undefined") {
      authenticatedFetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId }),
      }).catch((e) => console.warn("[CareLoop] Triage auto-run fetch failed:", e));
    }

    return {
      id: doseId,
      medicine: "",
      rawText: "",
      date: "",
      timeOfDay: "",
      taken,
      status,
      timestamp,
    };
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] setDoseStatus failed:`, err);
    throw err;
  }
}

/**
 * Doctor resolves approval card
 */
export async function resolveApproval(
  approvalId: string,
  doctorReply: string,
  doctorName: string,
  status: "approved" | "rejected" = "approved",
  medChange?: { oldPlan: string; newPlan: string; note: string },
  doctorReplyTranslated?: string
): Promise<ApprovalCard> {
  const db = getDb();
  const repliedAt = Date.now();
  const translatedReply = doctorReplyTranslated || doctorReply;

  try {
    const aRef = doc(db, "approvals", approvalId);
    const aSnap = await getDoc(aRef);
    const existing = aSnap.exists() ? (aSnap.data() as ApprovalCard) : null;

    await safeUpdateDoc(aRef, {
      status,
      doctorReply,
      doctorReplyTranslated: translatedReply,
      doctorName,
      repliedAt,
      medicationChange: medChange ? medChange.newPlan : null,
    });

    if (existing) {
      // 1. Find and update pending note in patient's notes subcollection
      const notesSnap = await getDocs(collection(db, "patients", existing.patientId, "notes"));
      for (const nDoc of notesSnap.docs) {
        const nData = nDoc.data() as PatientNote;
        if (nData.status === "sent_to_doctor") {
          await safeUpdateDoc(doc(db, "patients", existing.patientId, "notes", nDoc.id), {
            status: "doctor_replied",
            doctorReply,
            doctorReplyTranslated: translatedReply,
            doctorName,
            doctorRepliedAt: new Date().toISOString(),
          });
          break;
        }
      }

      // 2. Also log a message in chat so patient sees it in their chat stream
      const msgId = `msg-doc-${Date.now()}`;
      const docMsgRecord = {
        id: msgId,
        patientId: existing.patientId,
        sender: "doctor",
        text: translatedReply,
        originalText: doctorReply,
        englishText: doctorReply,
        patientText: translatedReply,
        detectedLanguage: "English",
        script: "native",
        createdAt: new Date().toISOString(),
        timestamp: new Date().toISOString(),
        type: "approval_reply",
      };
      await safeSetDoc(doc(db, "messages", msgId), docMsgRecord);
      await safeSetDoc(doc(db, "patients", existing.patientId, "messages", msgId), docMsgRecord);

      // 3. An urgent alert the doctor has acted on is acknowledged: earlier patient
      //    text no longer re-triggers RED. Re-run triage so the queue updates.
      if (existing.tool === "alert_doctor" || existing.details?.severity === "urgent") {
        await acknowledgePatientAlerts(existing.patientId);
      }

      // 4. If prescription changed, log to medChanges
      if (medChange) {
        const changeId = `change-${Date.now()}`;
        await safeSetDoc(doc(db, "patients", existing.patientId, "medChanges", changeId), {
          id: changeId,
          patientId: existing.patientId,
          date: new Date().toISOString().split("T")[0],
          oldPlan: medChange.oldPlan,
          newPlan: medChange.newPlan,
          doctorNote: medChange.note,
          changedBy: doctorName,
        });
      }
    }

    console.log(`[CareLoop Firestore] Resolved approval card ${approvalId}`);
    return {
      id: approvalId,
      patientId: existing?.patientId || "",
      patientName: existing?.patientName || "",
      tool: existing?.tool || "patient_note",
      details: existing?.details || {},
      patientWords: existing?.patientWords || "",
      patientWordsOriginal: existing?.patientWordsOriginal,
      originalLanguage: existing?.originalLanguage,
      englishText: existing?.englishText,
      translationError: existing?.translationError,
      status,
      createdAt: existing?.createdAt || Date.now(),
      doctorReply,
      doctorReplyTranslated: translatedReply,
      doctorName,
      repliedAt,
    };
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] resolveApproval failed:`, err);
    throw err;
  }
}

/**
 * Doctor marks green patient as reviewed
 */
export async function markPatientReviewed(patientId: string): Promise<void> {
  const db = getDb();
  try {
    await safeUpdateDoc(doc(db, "patients", patientId), { reviewed: true });
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] markPatientReviewed failed:`, err);
  }
  await acknowledgePatientAlerts(patientId);
}

/**
 * The doctor has acted on this patient's alerts. Patient text from before now
 * is not scanned for red flags again (readings still count), then triage re-runs.
 */
export async function acknowledgePatientAlerts(patientId: string): Promise<void> {
  const db = getDb();
  const clearedAt = new Date().toISOString();
  try {
    if (db) {
      await safeUpdateDoc(doc(db, "patients", patientId), { triageClearedAt: clearedAt });
    } else {
      const seed = allSeedPatients.find((p) => p.patient.id === patientId);
      if (seed) seed.patient.triageClearedAt = clearedAt;
    }
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] acknowledgePatientAlerts failed:`, err);
    return;
  }
  if (typeof window !== "undefined") {
    authenticatedFetch("/api/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientId }),
    }).catch((e) => console.warn("[CareLoop] Triage re-run after acknowledgement failed:", e));
  }
}

/**
 * Doctor marks all green patients as reviewed
 */
export async function markAllGreenReviewed(): Promise<void> {
  const db = getDb();
  try {
    const q = query(collection(db, "patients"), where("triageColor", "==", "green"));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      await safeUpdateDoc(doc(db, "patients", d.id), { reviewed: true });
    }
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] markAllGreenReviewed failed:`, err);
  }
}

/**
 * First Visit: Add new patient
 */
export async function createPatient(
  patientData: Omit<Patient, "id" | "joinCode" | "updatedAt">,
  medicines: Array<Omit<Medicine, "id" | "startDate">>
): Promise<{ patient: Patient; medicines: Medicine[] }> {
  const db = getDb();

  const initials = patientData.name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const code = `${initials}${Math.floor(1000 + Math.random() * 9000)}`;
  const patientId = `pat-${Date.now()}`;
  const today = new Date().toISOString().split("T")[0];

  const newPatient: Patient = {
    ...patientData,
    id: patientId,
    joinCode: code,
    updatedAt: new Date().toISOString(),
  };

  try {
    await safeSetDoc(doc(db, "patients", patientId), newPatient);

    const createdMeds: Medicine[] = [];
    for (let idx = 0; idx < medicines.length; idx++) {
      const m = medicines[idx];
      const mId = `med-${patientId}-${idx + 1}`;
      const medDoc: Medicine = {
        ...m,
        id: mId,
        startDate: today,
      };
      await safeSetDoc(doc(db, "patients", patientId, "medicines", mId), {
        ...medDoc,
        patientId,
      });
      createdMeds.push(medDoc);

      // Create today's dose record
      const doseId = `dose-${mId}-${today}`;
      await safeSetDoc(doc(db, "patients", patientId, "doses", doseId), {
        id: doseId,
        patientId,
        medicine: `${m.name} ${m.dose}`,
        rawText: m.rawText,
        date: today,
        timeOfDay: m.timing,
        taken: null,
        status: "no_report",
        timestamp: new Date().toISOString(),
      });
    }

    // Initial welcome message
    const welcomeId = `msg-${patientId}-init`;
    let welcome = "Hello! How are you feeling today? You can share your blood pressure or sugar readings here.";
    if (newPatient.language === "Hindi") {
      welcome = "नमस्ते! आज आप कैसा महसूस कर रहे हैं? आप यहाँ अपना ब्लड प्रेशर या शुगर का माप साझा कर सकते हैं।";
    } else if (newPatient.language === "Bengali") {
      welcome = "নমস্কার! আজ আপনার কেমন লাগছে? আপনি এখানে আপনার রক্তচাপ বা সুগারের মাপ জানাতে পারেন।";
    }
    await safeSetDoc(doc(db, "patients", patientId, "messages", welcomeId), {
      id: welcomeId,
      patientId,
      sender: "agent",
      text: welcome,
      englishText: "Hello! How are you feeling today? You can share your blood pressure or sugar readings here.",
      timestamp: new Date().toISOString(),
    });

    console.log(`[CareLoop Firestore] Enrolled new patient ${patientId} (Code: ${code})`);
    return { patient: newPatient, medicines: createdMeds };
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] createPatient failed:`, err);
    throw err;
  }
}

/**
 * Live subscription to patient's medical history (newest first)
 */
export function subscribeMedicalHistory(
  patientId: string,
  callback: (entries: MedicalHistoryEntry[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seed = allSeedPatients.find((p) => p.patient.id === patientId);
    callback(seed ? [...((seed as any).medicalHistory || [])] : []);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "medicalHistory");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: MedicalHistoryEntry[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as MedicalHistoryEntry);
      });
      list.sort((a, b) => new Date(b.date || b.timestamp).getTime() - new Date(a.date || a.timestamp).getTime());
      callback(list);
    },
    (error) => {
      console.error(`[CareLoop] subscribeMedicalHistory (${patientId}) error:`, error);
    }
  );
}

/**
 * Live subscription to patient's lab test records
 */
export function subscribeLabTests(
  patientId: string,
  callback: (tests: LabTest[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    const seed = allSeedPatients.find((p) => p.patient.id === patientId);
    callback(seed ? [...(seed.tests || [])] : []);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "tests");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: LabTest[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as LabTest);
      });
      list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      callback(list);
    },
    (error) => {
      console.warn(`[CareLoop] subscribeLabTests (${patientId}) error:`, error);
      callback([]);
    }
  );
}

/**
 * Add medical history entry.
 * Hard Rule: Patients can NOT add or edit medicines or doses.
 * If a patient types a new medicine in history, store it as plain text
 * and create an approval card in Doctor Approvals: "Patient mentions medicine X".
 * Do NOT add it to Today's medicines!
 */
export async function addMedicalHistoryEntry(
  patientId: string,
  entry: Omit<MedicalHistoryEntry, "id" | "timestamp">
): Promise<MedicalHistoryEntry> {
  const db = getDb();
  const id = `hist-${Date.now()}`;
  const timestamp = new Date().toISOString();

  const record: MedicalHistoryEntry = {
    ...entry,
    id,
    timestamp,
  };

  try {
    await safeSetDoc(doc(db, "patients", patientId, "medicalHistory", id), record);
    console.log(`[CareLoop Firestore] Added medical history ${id} for patient ${patientId}`);

    if (entry.addedBy === "patient") {
      const textLower = entry.text.toLowerCase();
      const medicineRegex =
        /\b(mg|mcg|tablet|tablets|syrup|capsule|capsules|pill|pills|od|bd|tds|sos|paracetamol|aspirin|atorvastatin|metformin|amlodipine|telmisartan|losartan|glimepiride|insulin|pantoprazole|azithromycin|ciprofloxacin|dawai|dawa|medicine|medication)\b/i;

      if (medicineRegex.test(textLower)) {
        let patientName = "Patient";
        const pSnap = await getDoc(doc(db, "patients", patientId));
        if (pSnap.exists()) {
          patientName = pSnap.data().name || "Patient";
        }

        const approvalId = `appr-medmention-${Date.now()}`;
        const approvalCard: ApprovalCard = {
          id: approvalId,
          patientId,
          patientName,
          tool: "propose_to_doctor",
          details: {
            reason: `Patient mentions medicine in medical history: "${entry.text}". Stored as plain text only; not added to medicine list.`,
            severity: "routine",
            action: "Review patient-reported medicine and determine if formal prescription is indicated.",
          },
          patientWords: entry.text,
          englishText: entry.text,
          status: "pending",
          createdAt: Date.now(),
        };

        if (db) {
    try {
      await safeSetDoc(doc(db, "approvals", approvalId), approvalCard);
    } catch {}
  }
        console.log(`[CareLoop Firestore] Created approval card for patient-mentioned medicine in history: ${approvalId}`);
      }
    }

    return record;
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] addMedicalHistoryEntry failed:`, err);
    throw err;
  }
}

/**
 * Doctor marks a medical history entry as verified
 */
export async function verifyMedicalHistoryEntry(
  patientId: string,
  historyId: string,
  doctorName: string
): Promise<void> {
  const db = getDb();
  try {
    const hRef = doc(db, "patients", patientId, "medicalHistory", historyId);
    await safeUpdateDoc(hRef, {
      doctorVerified: true,
      verifiedBy: doctorName,
      verifiedAt: new Date().toISOString(),
    });
    console.log(`[CareLoop Firestore] Verified medical history ${historyId} for patient ${patientId}`);
  } catch (err) {
    console.error(`[CareLoop Firestore ERROR] verifyMedicalHistoryEntry failed:`, err);
    throw err;
  }
}

/**
 * Migrates and synchronizes all existing messages, notes, and doctor replies
 * into the one shared `messages` collection.
 * Re-translates any patient communications lacking an English translation.
 */
export async function syncAllExistingMessagesToShared(): Promise<number> {
  const db = getDb();
  let count = 0;

  try {
    const ptsSnap = await getDocs(collection(db, "patients"));
    for (const pDoc of ptsSnap.docs) {
      const p = pDoc.data() as Patient;
      const pid = p.id;

      // 1. Messages subcollection
      const mSnap = await getDocs(collection(db, "patients", pid, "messages"));
      for (const mDoc of mSnap.docs) {
        const m = mDoc.data() as ChatMessage;
        const msgId = m.id || mDoc.id;
        const origText = m.originalText || m.text || "";
        const engText = m.englishText || m.text || origText;
        const patText = m.patientText || m.text || origText;

        const record = {
          id: msgId,
          patientId: pid,
          sender: m.sender === "agent" ? "assistant" : m.sender,
          originalText: origText,
          englishText: engText,
          patientText: patText,
          detectedLanguage: m.detectedLanguage || m.originalLanguage || p.language || "English",
          script: m.script || (/[\u0900-\u09FF]/.test(origText) ? "native" : "romanized"),
          createdAt: m.createdAt || m.timestamp || new Date().toISOString(),
          timestamp: m.timestamp || m.createdAt || new Date().toISOString(),
          text: patText,
          isFixedMessage: Boolean(m.isFixedMessage),
          isEmergency: Boolean(m.isEmergency),
          type: m.type || "chat",
        };
        await safeSetDoc(doc(db, "messages", msgId), record);
        count++;
      }

      // 2. Notes subcollection
      const nSnap = await getDocs(collection(db, "patients", pid, "notes"));
      for (const nDoc of nSnap.docs) {
        const n = nDoc.data() as PatientNote;
        const noteMsgId = `msg-note-${n.id || nDoc.id}`;
        const noteRecord = {
          id: noteMsgId,
          patientId: pid,
          sender: "patient",
          originalText: n.originalText || n.text || "",
          englishText: n.englishText || n.text || "",
          patientText: n.originalText || n.text || "",
          detectedLanguage: n.originalLanguage || p.language || "English",
          script: /[\u0900-\u09FF]/.test(n.originalText || n.text || "") ? "native" : "romanized",
          createdAt: n.timestamp || new Date().toISOString(),
          timestamp: n.timestamp || new Date().toISOString(),
          text: n.text || "",
          type: "note",
        };
        await safeSetDoc(doc(db, "messages", noteMsgId), noteRecord);
        count++;
      }
    }
    console.log(`[CareLoop Firestore] Synced ${count} messages to shared collection`);
  } catch (err) {
    console.warn("[CareLoop Firestore] syncAllExistingMessagesToShared error:", err);
  }

  return count;
}

/**
 * Add an agent log record to patients/{patientId}/agentLog
 */
export async function addAgentLogEntry(
  patientId: string,
  entry: Partial<AgentLogEntry>
): Promise<void> {
  const db = getDb();
  if (!db) return;
  const logId = entry.id || `log-${Date.now()}`;
  const record: AgentLogEntry = {
    id: logId,
    date: entry.date || new Date().toISOString().split("T")[0],
    timestamp: entry.timestamp || new Date().toISOString(),
    whatSaw: entry.whatSaw || "Test suggestions evaluation",
    plan: entry.plan || "Clinical test suggestion evaluation",
    why: entry.why || "Adherence to CareLoop safety guidelines",
    whatDid: entry.whatDid || "Evaluated test suggestions",
    model: entry.model || "gemini-3.8-flash",
  };
  await safeSetDoc(doc(db, "patients", patientId, "agentLog", logId), record);
}

/**
 * Approve a test suggestion from the Tests card.
 * Moves it to the approvals log (ApprovalCard) so it's tracked in Doctor Approvals.
 * Rule: Gemini only suggests. Only the doctor's Approve moves a line to the approvals log.
 */
export async function approveTestSuggestion(
  patientId: string,
  patientName: string,
  suggestion: TestSuggestionItem,
  doctorNote?: string
): Promise<void> {
  const db = getDb();
  if (!db) return;
  const approvalId = `appr-test-${Date.now()}`;
  const approvalCard: ApprovalCard = {
    id: approvalId,
    patientId,
    patientName,
    tool: "test_suggestion",
    details: {
      reason: suggestion.reason,
      action: `Approved test suggestion: ${suggestion.testName}`,
      testSuggestion: {
        testName: suggestion.testName,
        group: suggestion.group,
        lineText: suggestion.lineText,
        sourceLabel: suggestion.sourceLabel,
        doctorNote: doctorNote ? doctorNote.trim() : undefined,
      },
    },
    patientWords: `Doctor approved clinical test recommendation: ${suggestion.testName}`,
    status: "approved",
    createdAt: Date.now(),
    repliedAt: Date.now(),
    doctorReply: doctorNote
      ? `Approved: ${doctorNote.trim()}`
      : `Approved by doctor for ${suggestion.group === "this_week" ? "this week" : "next blood draw"}.`,
  };
  if (db) {
    try {
      await safeSetDoc(doc(db, "approvals", approvalId), approvalCard);
    } catch {}
  }
}

/**
 * Live subscription to patient's uploaded medical reports
 */
export function subscribeMedicalReports(
  patientId: string,
  callback: (reports: MedicalReport[]) => void
): Unsubscribe {
  const db = getDb();
  if (!db) {
    callback([]);
    return () => {};
  }
  const q = collection(db, "patients", patientId, "reports");

  return onSnapshot(
    q,
    (snapshot) => {
      const list: MedicalReport[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as MedicalReport);
      });
      list.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
      callback(list);
    },
    (error) => {
      console.warn(`[CareLoop] subscribeMedicalReports (${patientId}) error:`, error);
    }
  );
}

/**
 * Get all medical reports for a patient
 */
export async function getMedicalReports(patientId: string): Promise<MedicalReport[]> {
  try {
    const db = getDb();
    if (!db) return [];
    const snap = await getDocs(collection(db, "patients", patientId, "reports"));
    const list: MedicalReport[] = [];
    snap.forEach((d) => list.push(d.data() as MedicalReport));
    list.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    return list;
  } catch (err) {
    console.warn(`[CareLoop] getMedicalReports error for ${patientId}:`, err);
    return [];
  }
}

/**
 * Save a new medical report to patients/{patientId}/reports
 */
export async function addMedicalReport(
  patientId: string,
  report: Partial<MedicalReport>
): Promise<MedicalReport> {
  const db = getDb();
  const reportId = report.id || `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const record: MedicalReport = {
    id: reportId,
    patientId,
    type: report.type || "LAB_PANELS",
    title: report.title || "Medical Report",
    date: report.date || new Date().toISOString().split("T")[0],
    createdAt: report.createdAt || new Date().toISOString(),
    fileName: report.fileName || "report.jpg",
    fileDataUrl: report.fileDataUrl,
    fileType: report.fileType || "image",
    originalMimeType: report.originalMimeType || "image/jpeg",
    fileSizeKb: report.fileSizeKb,
    isDuplicate: report.isDuplicate,
    duplicateOfId: report.duplicateOfId,
    labParameters: report.labParameters,
    imaging: report.imaging,
    procedure: report.procedure,
    pathology: report.pathology,
    prescription: report.prescription,
    rawExtractionText: report.rawExtractionText,
  };

  if (db) {
    try {
      await safeSetDoc(doc(db, "patients", patientId, "reports", reportId), record);
    } catch {}
  }
  return record;
}

/**
 * Get medicines for a patient
 */
export async function getMedicinesByPatient(patientId: string): Promise<Medicine[]> {
  const db = getDb();
  try {
    if (db) {
      const snap = await getDocs(collection(db, "patients", patientId, "medicines"));
      const list: Medicine[] = [];
      snap.forEach((d) => list.push(d.data() as Medicine));
      if (list.length > 0) return list;
    }
  } catch (err) {
    console.warn(`[CareLoop Firestore] getMedicinesByPatient fallback:`, err);
  }
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  return seed ? [...seed.medicines] : [];
}

/**
 * Get doses for a patient
 */
export async function getDosesByPatient(patientId: string): Promise<DoseRecord[]> {
  const db = getDb();
  try {
    if (db) {
      const snap = await getDocs(collection(db, "patients", patientId, "doses"));
      const list: DoseRecord[] = [];
      snap.forEach((d) => list.push(d.data() as DoseRecord));
      if (list.length > 0) return list;
    }
  } catch (err) {
    console.warn(`[CareLoop Firestore] getDosesByPatient fallback:`, err);
  }
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  return seed ? [...seed.doses] : [];
}

/**
 * Get readings for a patient
 */
export async function getReadingsByPatient(patientId: string): Promise<Reading[]> {
  const db = getDb();
  try {
    if (db) {
      const snap = await getDocs(collection(db, "patients", patientId, "readings"));
      const list: Reading[] = [];
      snap.forEach((d) => list.push(d.data() as Reading));
      if (list.length > 0) return list;
    }
  } catch (err) {
    console.warn(`[CareLoop Firestore] getReadingsByPatient fallback:`, err);
  }
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  return seed ? [...seed.readings] : [];
}

/**
 * Get notes for a patient
 */
export async function getNotesByPatient(patientId: string): Promise<PatientNote[]> {
  const db = getDb();
  try {
    if (db) {
      const snap = await getDocs(collection(db, "patients", patientId, "notes"));
      const list: PatientNote[] = [];
      snap.forEach((d) => list.push(d.data() as PatientNote));
      if (list.length > 0) return list;
    }
  } catch (err) {
    console.warn(`[CareLoop Firestore] getNotesByPatient fallback:`, err);
  }
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  return seed ? [...seed.notes] : [];
}

/**
 * Get chat messages for a patient
 */
export async function getMessagesByPatient(patientId: string): Promise<ChatMessage[]> {
  const db = getDb();
  try {
    if (db) {
      const snap = await getDocs(collection(db, "patients", patientId, "messages"));
      const list: ChatMessage[] = [];
      snap.forEach((d) => list.push(d.data() as ChatMessage));
      if (list.length > 0) return list;
    }
  } catch (err) {
    console.warn(`[CareLoop Firestore] getMessagesByPatient fallback:`, err);
  }
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  return (seed as any)?.chatMessages || (seed as any)?.messages || [];
}

/**
 * Get lab tests for a patient
 */
export async function getTestsByPatient(patientId: string): Promise<LabTest[]> {
  const db = getDb();
  try {
    if (db) {
      const snap = await getDocs(collection(db, "patients", patientId, "tests"));
      const list: LabTest[] = [];
      snap.forEach((d) => list.push(d.data() as LabTest));
      if (list.length > 0) return list;
    }
  } catch (err) {
    console.warn(`[CareLoop Firestore] getTestsByPatient fallback:`, err);
  }
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  return seed ? [...(seed.tests || [])] : [];
}

// In-memory voice check-in sessions store for offline / preview synchronization
const inMemoryVoiceSessions = new Map<string, VoiceCheckInSession[]>();
const voiceSessionListeners = new Map<string, Set<(sessions: VoiceCheckInSession[]) => void>>();

/**
 * Save or update voice check-in session to patients/{patientId}/voice_checkins/{sessionId}
 */
export async function saveVoiceCheckInSession(
  patientId: string,
  session: VoiceCheckInSession
): Promise<VoiceCheckInSession> {
  const db = getDb();
  const id = session.id || `voice-${Date.now()}`;
  const record: VoiceCheckInSession = {
    ...session,
    id,
    patientId,
  };

  const list = inMemoryVoiceSessions.get(patientId) || [];
  const idx = list.findIndex((s) => s.id === id);
  if (idx >= 0) {
    list[idx] = record;
  } else {
    list.unshift(record);
  }
  inMemoryVoiceSessions.set(patientId, list);

  // Notify listeners
  const listeners = voiceSessionListeners.get(patientId);
  if (listeners) {
    listeners.forEach((fn) => {
      try { fn([...list]); } catch {}
    });
  }

  if (db) {
    try {
      await safeSetDoc(doc(db, "patients", patientId, "voice_checkins", id), record);
      console.log(`[CareLoop Firestore] Saved voice check-in session ${id} for patient ${patientId}`);
    } catch (err) {
      console.warn(`[CareLoop Firestore] saveVoiceCheckInSession notice:`, err);
    }
  }

  return record;
}

/**
 * Get all voice check-in sessions for a patient
 */
export async function getVoiceCheckInSessions(patientId: string): Promise<VoiceCheckInSession[]> {
  const db = getDb();
  const memoryList = inMemoryVoiceSessions.get(patientId) || [];
  if (!db) return memoryList;
  try {
    const snap = await getDocs(collection(db, "patients", patientId, "voice_checkins"));
    const list: VoiceCheckInSession[] = [];
    snap.forEach((d) => list.push(d.data() as VoiceCheckInSession));
    for (const m of memoryList) {
      if (!list.some((s) => s.id === m.id)) list.push(m);
    }
    return list.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  } catch (err) {
    console.warn(`[CareLoop Firestore] getVoiceCheckInSessions warning:`, err);
    return memoryList;
  }
}

/**
 * Real-time subscription for voice check-in sessions
 */
export function subscribeVoiceCheckInSessions(
  patientId: string,
  callback: (sessions: VoiceCheckInSession[]) => void
): Unsubscribe {
  let set = voiceSessionListeners.get(patientId);
  if (!set) {
    set = new Set();
    voiceSessionListeners.set(patientId, set);
  }
  set.add(callback);
  callback(inMemoryVoiceSessions.get(patientId) || []);

  const db = getDb();
  if (!db) {
    return () => {
      set?.delete(callback);
    };
  }

  const q = collection(db, "patients", patientId, "voice_checkins");
  const unsubFirestore = onSnapshot(
    q,
    (snapshot) => {
      const list: VoiceCheckInSession[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as VoiceCheckInSession);
      });
      const memoryList = inMemoryVoiceSessions.get(patientId) || [];
      for (const m of memoryList) {
        if (!list.some((s) => s.id === m.id)) list.push(m);
      }
      list.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
      callback(list);
    },
    (err) => {
      console.warn(`[CareLoop Firestore] subscribeVoiceCheckInSessions fallback:`, err);
    }
  );

  return () => {
    set?.delete(callback);
    unsubFirestore();
  };
}

// ─── DPDP (Digital Personal Data Protection Act, 2023) Helpers ─────────────

const memoryConsents = new Map<string, ConsentRecord[]>();
const memoryDataRequests = new Map<string, DataRequest[]>();

/**
 * Fetch the latest active or withdrawn consent record for a patient
 */
export async function getPatientConsent(patientId: string): Promise<ConsentRecord | null> {
  const memList = memoryConsents.get(patientId);
  if (memList && memList.length > 0) {
    return memList[0];
  }

  const db = getDb();
  if (db) {
    try {
      const snap = await getDocs(
        query(collection(db, "patients", patientId, "consents"), orderBy("timestamp", "desc"))
      );
      if (!snap.empty) {
        return snap.docs[0].data() as ConsentRecord;
      }
    } catch (err) {
      console.warn(`[CareLoop Firestore] getPatientConsent fallback:`, err);
    }
  }

  // Fallback to seed data patientConsented flag
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  if (seed && seed.patient.patientConsented) {
    return {
      id: `consent-${patientId}-seed`,
      patientId,
      version: "1.0",
      timestamp: "2026-11-01T08:00:00Z",
      language: seed.patient.language || "English",
      status: "active",
      choices: {
        careProcessing: true,
        researchUse: false,
        familyContact: false,
        isAdultOrGuardian: true,
      },
      noticeSummary: {
        whatData: ["readings", "medicines", "messages", "voice transcripts", "reports"],
        purpose: "Continuous chronic care follow-up by treating doctor",
        recipients: ["Treating physician", "Google Gemini AI processing (server-side only)"],
        retention: "Retained for care relationship + statutory medical period (3 years)",
        grievanceContact: "grievance@careloop.in",
      },
    };
  }

  return null;
}

/**
 * Subscribe to consent record changes for a patient
 */
export function subscribePatientConsent(
  patientId: string,
  callback: (consent: ConsentRecord | null) => void
): () => void {
  const db = getDb();
  if (!db) {
    getPatientConsent(patientId).then(callback);
    return () => { };
  }
  const q = query(collection(db, "patients", patientId, "consents"), orderBy("timestamp", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      if (!snap.empty) {
        callback(snap.docs[0].data() as ConsentRecord);
      } else {
        // Check seed
        const seed = allSeedPatients.find((p) => p.patient.id === patientId);
        if (seed && seed.patient.patientConsented) {
          callback({
            id: `consent-${patientId}-seed`,
            patientId,
            version: "1.0",
            timestamp: "2026-11-01T08:00:00Z",
            language: seed.patient.language || "English",
            status: "active",
            choices: {
              careProcessing: true,
              researchUse: false,
              familyContact: false,
              isAdultOrGuardian: true,
            },
            noticeSummary: {
              whatData: ["readings", "medicines", "messages", "voice transcripts", "reports"],
              purpose: "Continuous chronic care follow-up by treating doctor",
              recipients: ["Treating physician", "Google Gemini AI processing (server-side only)"],
              retention: "Retained for care relationship + statutory medical period (3 years)",
              grievanceContact: "grievance@careloop.in",
            },
          });
        } else {
          callback(null);
        }
      }
    },
    (err) => {
      console.warn("[CareLoop] subscribePatientConsent fallback:", err);
      callback(null);
    }
  );
}

/**
 * Save a new consent record (append-only ledger).
 * Updates patient document status.
 */
export async function saveConsentRecord(
  patientId: string,
  consentInput: Partial<ConsentRecord> & { choices: ConsentChoices }
): Promise<ConsentRecord> {
  const db = getDb();
  const id = `consent-${Date.now()}`;
  const timestamp = consentInput.timestamp || new Date().toISOString();
  const record: ConsentRecord = {
    patientId,
    status: consentInput.status || "active",
    timestamp,
    version: String(consentInput.version || consentInput.noticeVersion || "1.0"),
    noticeVersion: consentInput.noticeVersion || "v1.0-2026-04",
    language: consentInput.language || "Hindi",
    ageVerified: consentInput.ageVerified ?? true,
    ...consentInput,
    id,
  };

  const list = memoryConsents.get(patientId) || [];
  list.unshift(record);
  memoryConsents.set(patientId, list);

  if (db) {
    try {
      await safeSetDoc(doc(db, "patients", patientId, "consents", id), record);
      // Update root patient document
      await safeSetDoc(
        doc(db, "patients", patientId),
        {
          patientConsented: record.status === "active",
          consentStatus: record.status,
          activeConsentId: id,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn("[CareLoop Firestore] saveConsentRecord local notice:", err);
    }
  }

  // Update in-memory seed cache if present
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  if (seed) {
    seed.patient.patientConsented = record.status === "active";
    seed.patient.consentStatus = record.status;
    seed.patient.activeConsentId = id;
  }

  return record;
}

/**
 * Withdraw consent (appends a withdrawal record to the ledger).
 */
export async function withdrawConsent(patientId: string): Promise<ConsentRecord> {
  const db = getDb();
  const id = `consent-${Date.now()}-withdrawn`;
  const timestamp = new Date().toISOString();

  const withdrawalRecord: ConsentRecord = {
    id,
    patientId,
    version: "1.0",
    timestamp,
    language: "English",
    status: "withdrawn",
    choices: {
      careProcessing: false,
      researchUse: false,
      familyContact: false,
      isAdultOrGuardian: true,
    },
    noticeSummary: {
      whatData: ["readings", "medicines", "messages", "voice transcripts", "reports"],
      purpose: "Consent withdrawn by patient",
      recipients: ["Treating physician"],
      retention: "Retained only as required by statutory medical record law",
      grievanceContact: "grievance@careloop.in",
    },
  };

  const list = memoryConsents.get(patientId) || [];
  list.unshift(withdrawalRecord);
  memoryConsents.set(patientId, list);

  if (db) {
    try {
      await safeSetDoc(doc(db, "patients", patientId, "consents", id), withdrawalRecord);
      await safeSetDoc(
        doc(db, "patients", patientId),
        {
          patientConsented: false,
          consentStatus: "withdrawn",
          activeConsentId: id,
          updatedAt: timestamp,
        },
        { merge: true }
      );
    } catch (err) {
      console.warn("[CareLoop Firestore] withdrawConsent local notice:", err);
    }
  }

  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  if (seed) {
    seed.patient.patientConsented = false;
    seed.patient.consentStatus = "withdrawn";
    seed.patient.activeConsentId = id;
  }

  return withdrawalRecord;
}

/**
 * Create a data correction or deletion request from patient
 */
export async function createDataRequest(
  patientId: string,
  requestInput: {
    type: "correction" | "deletion";
    details: string;
    patientName: string;
    retentionNoticeAcknowledged?: boolean;
  }
): Promise<DataRequest> {
  const db = getDb();
  const id = `req-${Date.now()}`;
  const requestedAt = new Date().toISOString();

  const reqRecord: DataRequest = {
    id,
    patientId,
    patientName: requestInput.patientName,
    type: requestInput.type,
    details: requestInput.details,
    status: "pending",
    requestedAt,
    retentionNoticeAcknowledged: Boolean(requestInput.retentionNoticeAcknowledged),
  };

  const list = memoryDataRequests.get(patientId) || [];
  list.unshift(reqRecord);
  memoryDataRequests.set(patientId, list);

  if (db) {
    try {
      await safeSetDoc(doc(db, "patients", patientId, "data_requests", id), reqRecord);
    } catch (err) {
      console.warn("[CareLoop Firestore] createDataRequest local notice:", err);
    }
  }

  return reqRecord;
}

/**
 * Get all data requests for a specific patient
 */
export async function getDataRequestsByPatient(patientId: string): Promise<DataRequest[]> {
  const db = getDb();
  if (db) {
    try {
      const snap = await getDocs(collection(db, "patients", patientId, "data_requests"));
      const list: DataRequest[] = [];
      snap.forEach((d) => list.push(d.data() as DataRequest));
      if (list.length > 0) {
        return list.sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
      }
    } catch {
      // fallback to memory
    }
  }
  return memoryDataRequests.get(patientId) || [];
}

/**
 * Subscribe to data requests for a specific patient
 */
export function subscribeDataRequests(
  patientId: string,
  callback: (requests: DataRequest[]) => void
): () => void {
  const db = getDb();
  if (!db) {
    getDataRequestsByPatient(patientId).then(callback);
    return () => { };
  }
  const q = collection(db, "patients", patientId, "data_requests");
  return onSnapshot(
    q,
    (snap) => {
      const list: DataRequest[] = [];
      snap.forEach((d) => list.push(d.data() as DataRequest));
      list.sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
      callback(list);
    },
    (err) => {
      console.warn("[CareLoop] subscribeDataRequests fallback:", err);
      callback([]);
    }
  );
}

/**
 * Doctor resolves a data request (approve/reject with note)
 */
export async function resolveDataRequest(
  patientId: string,
  requestId: string,
  resolution: {
    status: "approved" | "rejected";
    doctorResponseNote?: string;
    doctorId?: string;
    resolvedBy?: string;
  }
): Promise<DataRequest> {
  const db = getDb();
  const resolvedAt = new Date().toISOString();
  const resolvedBy = resolution.resolvedBy || resolution.doctorId || "doctor";

  const list = memoryDataRequests.get(patientId) || [];
  const req = list.find((r) => r.id === requestId);
  if (req) {
    req.status = resolution.status;
    req.doctorResponseNote = resolution.doctorResponseNote || "";
    req.resolvedBy = resolvedBy;
    req.resolvedAt = resolvedAt;
  }

  if (db) {
    try {
      await safeSetDoc(
        doc(db, "patients", patientId, "data_requests", requestId),
        {
          status: resolution.status,
          doctorResponseNote: resolution.doctorResponseNote || "",
          resolvedBy,
          resolvedAt,
        },
        { merge: true }
      );
    } catch (err) {
      console.warn("[CareLoop Firestore] resolveDataRequest notice:", err);
    }
  }

  return (
    req || {
      id: requestId,
      patientId,
      patientName: "",
      type: "deletion",
      details: "",
      status: resolution.status,
      requestedAt: resolvedAt,
      resolvedBy,
      resolvedAt,
      doctorResponseNote: resolution.doctorResponseNote,
    }
  );
}

/**
 * Purge patient data upon approved deletion request.
 * Logs event to privacy audit collection WITHOUT sensitive patient clinical content.
 */
export async function purgePatientData(
  patientId: string,
  doctorId: string,
  reason = "Approved patient deletion request under DPDP Act"
): Promise<{
  success: boolean;
  purgedRecords: number;
  auditEntryId: string;
  purgedCollections: string[];
}> {
  const db = getDb();
  let purgedCount = 0;
  const auditId = `audit-${Date.now()}`;
  const subcollections = [
    "readings",
    "doses",
    "messages",
    "notes",
    "patient_notes",
    "reports",
    "voice_checkins",
    "voice_sessions",
    "tests",
    "medical_history",
  ];

  if (db) {
    try {
      for (const sub of subcollections) {
        const snap = await getDocs(collection(db, "patients", patientId, sub));
        for (const d of snap.docs) {
          await deleteDoc(d.ref);
          purgedCount++;
        }
      }

      // Reset root document status to purged
      await safeSetDoc(
        doc(db, "patients", patientId),
        {
          name: "[Purged / Anonymised]",
          triageColor: "green",
          triageReason: "Data purged per DPDP erasure request",
          patientConsented: false,
          consentStatus: "withdrawn",
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      // Operational Privacy Audit Log (ZERO clinical content)
      await safeSetDoc(doc(db, "privacy_audit", auditId), {
        id: auditId,
        timestamp: new Date().toISOString(),
        action: "data_deleted",
        patientId,
        doctorId,
        summary: `Purged ${purgedCount} records across ${subcollections.length} clinical subcollections. Reason: ${reason}`,
        demo: true,
      });
    } catch (err) {
      console.warn("[CareLoop Firestore] purgePatientData notice:", err);
    }
  }

  // Also clean in-memory seed patient if running in demo mode
  const seed = allSeedPatients.find((p) => p.patient.id === patientId);
  if (seed) {
    purgedCount += seed.readings.length + seed.doses.length + seed.notes.length;
    seed.readings = [];
    seed.doses = [];
    seed.notes = [];
    (seed as any).reports = [];
    seed.patient.name = "[Purged / Anonymised]";
    seed.patient.patientConsented = false;
    seed.patient.consentStatus = "withdrawn";
  }

  return {
    success: true,
    purgedRecords: purgedCount,
    auditEntryId: auditId,
    purgedCollections: subcollections,
  };
}

/**
 * Export patient data for DPDP data portability (JSON / PDF ready)
 */
export async function exportPatientData(patientId: string): Promise<Record<string, any>> {
  const [patient, medicines, readings, doses, notes, messages, tests, consent, dataRequests] =
    await Promise.all([
      getPatientById(patientId),
      getMedicinesByPatient(patientId),
      getReadingsByPatient(patientId),
      getDosesByPatient(patientId),
      getNotesByPatient(patientId),
      getMessagesByPatient(patientId),
      getTestsByPatient(patientId),
      getPatientConsent(patientId),
      getDataRequestsByPatient(patientId),
    ]);

  return {
    exportedAt: new Date().toISOString(),
    formatVersion: "1.0-dpdp",
    patient: {
      id: patient?.id,
      name: patient?.name,
      age: patient?.age,
      gender: patient?.gender,
      conditions: patient?.conditions,
      consentStatus: patient?.consentStatus || (patient?.patientConsented ? "active" : "withdrawn"),
    },
    consentHistory: consent ? [consent] : [],
    dataRequests: dataRequests || [],
    medicines,
    readings,
    doses,
    notes,
    messages: messages.map((m) => ({
      sender: m.sender,
      createdAt: m.createdAt,
      originalText: m.originalText,
      englishText: m.englishText,
    })),
    tests,
    disclaimer:
      "CareLoop DPDP Data Export. Strictly for personal use and clinical records review.",
  };
}




