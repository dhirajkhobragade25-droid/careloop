export type Language = "Hindi" | "Bengali" | "Marathi" | "English" | string;

export type TriageColor = "red" | "amber" | "green";

export interface FamilyContact {
  name: string;
  relation: string;
  phone: string;
}

export interface Targets {
  bp_systolic?: number;
  bp_diastolic?: number;
  sugar_fasting?: number;
  sugar_after_meal?: number;
  weight_kg?: number;
}

export interface Medicine {
  id: string;
  name: string;
  dose: string;
  frequency: string;
  timing: string;
  rawText: string;
  startDate: string;
  prescribedBy: string;
}

export interface DoseRecord {
  id: string;
  medicine: string;
  rawText: string;
  date: string; // YYYY-MM-DD
  timeOfDay: string; // "morning" | "afternoon" | "evening" | "dinner" | "bedtime" | exact time
  taken: boolean | null; // true = taken, false = not taken, null = no report
  status: "taken" | "not_taken" | "no_report";
  timestamp: string;
}

export interface Reading {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string;
  bp_systolic?: number | null;
  bp_diastolic?: number | null;
  sugar_fasting?: number | null;
  sugar_after_meal?: number | null;
  weight_kg?: number | null;
  pulse?: number | null;
  spo2?: number | null;
  symptoms?: string[];
  source?: "chat" | "manual" | "device";
  notes?: string;
}

export type HistoryEntryType =
  | "past illness"
  | "surgery"
  | "allergy"
  | "family history"
  | "old report"
  | "other";

export interface MedicalHistoryEntry {
  id: string;
  patientId: string;
  type: HistoryEntryType;
  text: string;
  date: string;
  addedBy: "patient" | "doctor";
  doctorVerified: boolean;
  fileName?: string;
  fileDataUrl?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  timestamp: string;
}

export interface MedChange {
  id: string;
  date: string;
  oldPlan: string;
  newPlan: string;
  doctorNote: string;
  changedBy: string;
}

export interface LabTest {
  id: string;
  name: string;
  date: string;
  value: string;
  unit: string;
  normalRange: string;
}

export interface PatientNote {
  id: string;
  date: string;
  timestamp: string;
  text: string;
  originalText?: string;
  originalLanguage?: Language | string;
  englishText?: string;
  translationError?: boolean;
  extracted?: {
    missed_doses?: Array<{ medicine: string; time: string }>;
    medicine_not_working?: boolean;
    medicine_not_working_details?: string | null;
    side_effects?: string[];
    symptoms?: string[];
    question_about_medicine?: boolean;
    language?: Language;
  };
  status: "sent_to_doctor" | "doctor_replied";
  doctorReply?: string;
  doctorReplyTranslated?: string;
  doctorRepliedAt?: string;
  doctorName?: string;
}

export interface AgentLogEntry {
  id: string;
  date: string;
  timestamp: string;
  model?: string;
  whatSaw: string;
  plan: string;
  selfCheck?: string;
  why: string;
  whatDid: string;
  toolCalls?: Array<{ tool: string; result: any }>;
  agentSkipped?: boolean;
}

export interface ScheduledCheck {
  id: string;
  patientId: string;
  when: string;
  what: string;
  status: "pending" | "completed" | "cancelled";
  createdAt: string;
  completedAt?: string;
}

export interface ApprovalCard {
  id: string;
  patientId: string;
  patientName: string;
  tool: "alert_doctor" | "propose_to_doctor" | "patient_note";
  details: {
    reason?: string;
    severity?: "urgent" | "moderate" | "routine";
    action?: string;
    extractedNote?: any;
    medicationChangeProposal?: string;
  };
  patientWords: string;
  patientWordsOriginal?: string | null;
  originalLanguage?: Language | string | null;
  englishText?: string | null;
  translationError?: boolean;
  status: "pending" | "approved" | "rejected";
  createdAt: number; // epoch ms
  repliedAt?: number;
  doctorReply?: string;
  doctorReplyTranslated?: string;
  doctorName?: string;
  medicationChange?: string;
}

export interface Patient {
  id: string;
  name: string;
  age: number;
  gender?: string;
  language: Language;
  conditions: string[];
  targets: Targets;
  familyContact: FamilyContact;
  patientConsented: boolean;
  joinCode: string;
  triageColor: TriageColor;
  triageReason: string;
  reviewed: boolean;
  lastVisitDate?: string;
  updatedAt: string;
  checkinFrequency?: "daily" | "every_2_days" | "weekly" | "twice_daily";
  checkinFrequencyReason?: string | null;
  lastLanguage?: string;
  lastAgentRun?: {
    time: string;
    actionsCount: number;
    skipped?: boolean;
    note?: string;
  };
  triage?: {
    colour: "RED" | "AMBER" | "GREEN";
    reasons: Array<{
      ruleId: string;
      text: string;
      source: string;
    }>;
    updatedAt: string;
  };
}

export type MessageSender = "patient" | "doctor" | "assistant" | "system" | "agent";

export interface CareLoopMessage {
  id: string;
  patientId: string;
  sender: MessageSender;
  originalText: string;
  englishText: string;
  patientText: string;
  detectedLanguage?: string;
  script?: "native" | "romanized";
  createdAt: string; // ISO string
  timestamp?: string; // ISO string (for backward compatibility)
  text?: string; // fallback field
  originalLanguage?: Language | string;
  translationError?: boolean;
  translationPending?: boolean;
  isFixedMessage?: boolean;
  isEmergency?: boolean;
  type?: "chat" | "note" | "safety" | "approval" | "doctor_reply";
  sourceId?: string;
}

export interface ChatMessage {
  id: string;
  patientId?: string;
  sender: "patient" | "agent" | "doctor" | "assistant" | "system";
  text: string;
  originalText?: string;
  originalLanguage?: Language | string;
  englishText?: string;
  patientText?: string;
  detectedLanguage?: string;
  script?: "native" | "romanized";
  createdAt?: string;
  translationError?: boolean;
  translationPending?: boolean;
  timestamp: string;
  language?: Language;
  extractedData?: Partial<Reading>;
  isFixedMessage?: boolean;
  isEmergency?: boolean;
  type?: string;
}
