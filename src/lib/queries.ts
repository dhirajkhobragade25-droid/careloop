/**
 * src/lib/queries.ts
 *
 * Fixed server-side Firestore queries Q1–Q7.
 * The AI agent uses ONLY these queries, never Firestore directly.
 * All queries read from the Firestore collections under patients/{patientId}/...
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  Timestamp,
} from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import {
  Patient,
  Reading,
  DoseRecord,
  PatientNote,
  ChatMessage,
  ApprovalCard,
} from "@/types/careloop";

function getDb() {
  return getFirebaseDb();
}

function daysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split("T")[0];
}

// ─── Q1: Readings of one patient, last 14 days (BP, sugar, weight) ──────────

export interface Q1Result {
  readings: Reading[];
}

export async function queryReadings14Days(patientId: string): Promise<Q1Result> {
  const db = getDb();
  const cutoff = daysAgoISO(14);
  const snap = await getDocs(collection(db, "patients", patientId, "readings"));
  const readings: Reading[] = [];
  snap.forEach((d) => {
    const r = d.data() as Reading;
    if (r.date >= cutoff) readings.push(r);
  });
  readings.sort((a, b) => a.date.localeCompare(b.date));
  return { readings };
}

// ─── Q2: Medicine ticks, last 7 days (taken/missed per medicine) ────────────

export interface Q2Result {
  doses: DoseRecord[];
  /** Map of medicine name → { taken: number, missed: number } */
  summary: Record<string, { taken: number; missed: number }>;
}

export async function queryDoses7Days(patientId: string): Promise<Q2Result> {
  const db = getDb();
  const cutoff = daysAgoISO(7);
  const snap = await getDocs(collection(db, "patients", patientId, "doses"));
  const doses: DoseRecord[] = [];
  snap.forEach((d) => {
    const dose = d.data() as DoseRecord;
    if (dose.date >= cutoff) doses.push(dose);
  });

  const summary: Record<string, { taken: number; missed: number }> = {};
  for (const d of doses) {
    const med = d.medicine || d.rawText || "Unknown";
    if (!summary[med]) summary[med] = { taken: 0, missed: 0 };
    if (d.taken === true) summary[med].taken++;
    else if (d.taken === false) summary[med].missed++;
  }

  return { doses, summary };
}

// ─── Q3: Patient notes and chat extractions, last 7 days ────────────────────

export interface Q3Result {
  notes: PatientNote[];
  chatMessages: ChatMessage[];
  medicineNotWorking: boolean;
  sideEffects: string[];
  symptoms: string[];
}

export async function queryNotesAndChat7Days(patientId: string): Promise<Q3Result> {
  const db = getDb();
  const cutoffDate = daysAgoISO(7);
  const cutoffTS = new Date(cutoffDate).toISOString();

  // Notes
  const notesSnap = await getDocs(collection(db, "patients", patientId, "notes"));
  const notes: PatientNote[] = [];
  notesSnap.forEach((d) => {
    const n = d.data() as PatientNote;
    if ((n.timestamp || n.date) >= cutoffTS) notes.push(n);
  });

  // Chat messages
  const chatSnap = await getDocs(collection(db, "patients", patientId, "messages"));
  const chatMessages: ChatMessage[] = [];
  chatSnap.forEach((d) => {
    const m = d.data() as ChatMessage;
    if (m.timestamp >= cutoffTS && m.sender === "patient") chatMessages.push(m);
  });

  let medicineNotWorking = false;
  const sideEffects: string[] = [];
  const symptoms: string[] = [];

  for (const n of notes) {
    if (n.extracted?.medicine_not_working) medicineNotWorking = true;
    if (n.extracted?.side_effects) sideEffects.push(...n.extracted.side_effects);
    if (n.extracted?.symptoms) symptoms.push(...n.extracted.symptoms);
  }

  return { notes, chatMessages, medicineNotWorking, sideEffects, symptoms };
}

// ─── Q4: Open patient questions not yet answered by the doctor ──────────────

export interface OpenQuestionItem {
  id: string;
  patientId: string;
  text: string;
  englishText?: string | null;
  originalLanguage?: string | null;
  timestamp: string;
  source: "note" | "chat" | "approval";
  approvalStatus?: string;
}

export interface Q4Result {
  unansweredNotes: PatientNote[];
  pendingApprovals: ApprovalCard[];
  openQuestions: OpenQuestionItem[];
}

export async function queryOpenQuestions(patientId: string): Promise<Q4Result> {
  const db = getDb();

  // 1. Unanswered notes (status sent_to_doctor or question_about_medicine without doctorReply)
  const notesSnap = await getDocs(collection(db, "patients", patientId, "notes"));
  const unansweredNotes: PatientNote[] = [];
  const openQuestions: OpenQuestionItem[] = [];

  notesSnap.forEach((d) => {
    const n = d.data() as PatientNote;
    if (n.status === "sent_to_doctor" || (!n.doctorReply && n.extracted?.question_about_medicine)) {
      unansweredNotes.push(n);
      openQuestions.push({
        id: n.id,
        patientId,
        text: n.text,
        englishText: n.englishText,
        originalLanguage: n.originalLanguage as string | undefined,
        timestamp: n.timestamp || n.date,
        source: "note",
      });
    }
  });

  // 2. Pending doctor approvals for this patient
  const appSnap = await getDocs(collection(db, "approvals"));
  const pendingApprovals: ApprovalCard[] = [];
  appSnap.forEach((d) => {
    const a = d.data() as ApprovalCard;
    if (a.patientId === patientId && a.status === "pending") {
      pendingApprovals.push(a);
      openQuestions.push({
        id: a.id,
        patientId,
        text: a.patientWords,
        englishText: a.englishText,
        originalLanguage: a.originalLanguage as string | undefined,
        timestamp: new Date(a.createdAt).toISOString(),
        source: "approval",
        approvalStatus: a.status,
      });
    }
  });

  // 3. Open patient chat messages asking questions without subsequent doctor reply
  const mSnap = await getDocs(collection(db, "patients", patientId, "messages"));
  const msgs: ChatMessage[] = [];
  mSnap.forEach((d) => msgs.push(d.data() as ChatMessage));
  msgs.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  let lastDoctorReplyTime = "";
  for (const m of msgs) {
    if (m.sender === "doctor") {
      lastDoctorReplyTime = m.timestamp;
    }
  }

  for (const m of msgs) {
    if (m.sender === "patient" && !m.id.includes("init")) {
      const isQuestion =
        m.text.includes("?") ||
        (m.englishText && m.englishText.includes("?")) ||
        /\b(kya|kaise|kyun|can i|should i|why|when|dose)\b/i.test(m.text);

      if (isQuestion && (!lastDoctorReplyTime || m.timestamp > lastDoctorReplyTime)) {
        // avoid duplicate if already in notes/approvals
        if (!openQuestions.some((q) => q.id === m.id)) {
          openQuestions.push({
            id: m.id,
            patientId,
            text: m.text,
            englishText: m.englishText,
            originalLanguage: m.originalLanguage,
            timestamp: m.timestamp,
            source: "chat",
          });
        }
      }
    }
  }

  openQuestions.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return { unansweredNotes, pendingApprovals, openQuestions };
}

// ─── Q5: Last check-in date, last doctor reply, last clinic visit ───────────

export interface Q5Result {
  lastCheckInDate: string | null;      // ISO date
  lastCheckInSource: string | null;    // "reading" | "dose" | "note" | "chat"
  lastDoctorReply: string | null;      // ISO timestamp
  lastClinicVisit: string | null;      // ISO date
}

export async function queryTimestamps(patientId: string): Promise<Q5Result> {
  const db = getDb();

  let latestTS = "";
  let latestSource = "";

  // Check readings
  const rSnap = await getDocs(collection(db, "patients", patientId, "readings"));
  rSnap.forEach((d) => {
    const r = d.data() as Reading;
    if (r.timestamp > latestTS) { latestTS = r.timestamp; latestSource = "reading"; }
  });

  // Check doses
  const dSnap = await getDocs(collection(db, "patients", patientId, "doses"));
  dSnap.forEach((d) => {
    const dose = d.data() as DoseRecord;
    if (dose.timestamp > latestTS) { latestTS = dose.timestamp; latestSource = "dose"; }
  });

  // Check notes
  const nSnap = await getDocs(collection(db, "patients", patientId, "notes"));
  nSnap.forEach((d) => {
    const n = d.data() as PatientNote;
    if (n.timestamp > latestTS) { latestTS = n.timestamp; latestSource = "note"; }
  });

  // Check chat messages (patient only)
  const mSnap = await getDocs(collection(db, "patients", patientId, "messages"));
  let lastDocReply = "";
  mSnap.forEach((d) => {
    const m = d.data() as ChatMessage;
    if (m.sender === "patient" && m.timestamp > latestTS) {
      latestTS = m.timestamp; latestSource = "chat";
    }
    if (m.sender === "doctor" && m.timestamp > lastDocReply) {
      lastDocReply = m.timestamp;
    }
  });

  // Last clinic visit from patient doc
  const pDoc = await getDoc(doc(db, "patients", patientId));
  const lastClinicVisit = pDoc.exists() ? (pDoc.data() as Patient).lastVisitDate || null : null;

  return {
    lastCheckInDate: latestTS ? latestTS.split("T")[0] : null,
    lastCheckInSource: latestSource || null,
    lastDoctorReply: lastDocReply || null,
    lastClinicVisit,
  };
}

// ─── Q6: Latest reports of the patient ──────────────────────────────────────

export interface ReportItem {
  id: string;
  name: string;
  date: string;
  value?: string;
  unit?: string;
  normalRange?: string;
  type?: string;
  fileName?: string;
  source: "lab" | "medicalHistory";
}

export interface Q6Result {
  reports: ReportItem[];
}

export async function queryReports(patientId: string): Promise<Q6Result> {
  const db = getDb();
  const reports: ReportItem[] = [];

  // 1. Lab tests subcollection
  try {
    const snap = await getDocs(collection(db, "patients", patientId, "tests"));
    snap.forEach((d) => {
      const data = d.data();
      reports.push({
        id: data.id || d.id,
        name: data.name || "Lab Test",
        date: data.date || "",
        value: data.value,
        unit: data.unit,
        normalRange: data.normalRange,
        source: "lab",
      });
    });
  } catch (err) {
    console.warn("[CareLoop Q6] Error fetching tests subcollection:", err);
  }

  // 2. Uploaded old reports / records in medicalHistory
  try {
    const histSnap = await getDocs(collection(db, "patients", patientId, "medicalHistory"));
    histSnap.forEach((d) => {
      const data = d.data();
      if (data.type === "old report" || data.fileName) {
        reports.push({
          id: data.id || d.id,
          name: data.fileName || data.text || "Medical Report",
          date: data.date || (data.timestamp ? data.timestamp.slice(0, 10) : ""),
          type: data.type,
          fileName: data.fileName,
          source: "medicalHistory",
        });
      }
    });
  } catch (err) {
    console.warn("[CareLoop Q6] Error fetching medicalHistory subcollection:", err);
  }

  // 3. Structured uploaded medical reports
  try {
    const repSnap = await getDocs(collection(db, "patients", patientId, "reports"));
    repSnap.forEach((d) => {
      const data = d.data();
      reports.push({
        id: data.id || d.id,
        name: data.title || data.fileName || "Medical Report",
        date: data.date || (data.createdAt ? data.createdAt.slice(0, 10) : ""),
        type: data.type,
        fileName: data.fileName,
        source: "medicalHistory",
      });
    });
  } catch (err) {
    console.warn("[CareLoop Q6] Error fetching reports subcollection:", err);
  }

  reports.sort((a, b) => b.date.localeCompare(a.date));
  return { reports };
}

// ─── Q7: Clinic summary ────────────────────────────────────────────────────

export interface Q7Result {
  redCount: number;
  amberCount: number;
  greenCount: number;
  newRedFlags: Array<{ patientId: string; patientName: string; reason: string }>;
  openApprovals: number;
  silentPatients: Array<{ patientId: string; patientName: string; daysSilent: number }>;
}

export async function queryClinicSummary(): Promise<Q7Result> {
  const db = getDb();

  const pSnap = await getDocs(collection(db, "patients"));
  let redCount = 0;
  let amberCount = 0;
  let greenCount = 0;
  const newRedFlags: Q7Result["newRedFlags"] = [];

  pSnap.forEach((d) => {
    const p = d.data() as Patient;
    if (p.triageColor === "red") {
      redCount++;
      if (!p.reviewed) {
        newRedFlags.push({ patientId: p.id, patientName: p.name, reason: p.triageReason });
      }
    }
    else if (p.triageColor === "amber") amberCount++;
    else greenCount++;
  });

  const aSnap = await getDocs(collection(db, "approvals"));
  let openApprovals = 0;
  aSnap.forEach((d) => {
    const a = d.data() as ApprovalCard;
    if (a.status === "pending") openApprovals++;
  });

  // Silent patients: iterate patients and check for recent activity
  const silentPatients: Q7Result["silentPatients"] = [];
  const threeDaysAgo = new Date();
  threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
  const cutoff = threeDaysAgo.toISOString();

  for (const pDoc of pSnap.docs) {
    const p = pDoc.data() as Patient;
    let latestActivity = "";

    // Quick scan of readings and messages for this patient
    const rSnap = await getDocs(collection(db, "patients", p.id, "readings"));
    rSnap.forEach((d) => {
      const r = d.data() as Reading;
      if (r.timestamp > latestActivity) latestActivity = r.timestamp;
    });
    const mSnap = await getDocs(collection(db, "patients", p.id, "messages"));
    mSnap.forEach((d) => {
      const m = d.data() as ChatMessage;
      if (m.sender === "patient" && m.timestamp > latestActivity) latestActivity = m.timestamp;
    });
    const nSnap = await getDocs(collection(db, "patients", p.id, "notes"));
    nSnap.forEach((d) => {
      const n = d.data() as PatientNote;
      if (n.timestamp > latestActivity) latestActivity = n.timestamp;
    });
    const dSnap = await getDocs(collection(db, "patients", p.id, "doses"));
    dSnap.forEach((d) => {
      const dose = d.data() as DoseRecord;
      if (dose.timestamp > latestActivity) latestActivity = dose.timestamp;
    });

    if (!latestActivity || latestActivity < cutoff) {
      const daysSilent = latestActivity
        ? Math.floor((Date.now() - new Date(latestActivity).getTime()) / 86400000)
        : 999;
      silentPatients.push({ patientId: p.id, patientName: p.name, daysSilent });
    }
  }

  return { redCount, amberCount, greenCount, newRedFlags, openApprovals, silentPatients };
}
