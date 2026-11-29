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
  medicineId?: string; // set on doses created from today's prescription cards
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
  status?: "normal" | "abnormal";
  isAbnormal?: boolean;
}

export type TestSuggestionGroupType =
  | "this_week"
  | "next_blood_draw"
  | "recently_done";

export interface TestSuggestionItem {
  id: string;
  testName: string;
  group: TestSuggestionGroupType;
  lineText: string;
  reason: string;
  sourceType: "rule" | "ai" | "disagreement";
  sourceLabel: string;
  dataUsed?: string;
  guideline?: string;
  aiReason?: string;
  codeReason?: string;
  isAbnormal?: boolean;
  approved?: boolean;
  dismissed?: boolean;
  doctorNote?: string;
}

export interface TestSuggestionGroup {
  group: TestSuggestionGroupType;
  title: string;
  description: string;
  items: TestSuggestionItem[];
}

export interface PatientNote {
  id: string;
  date: string;
  timestamp: string;
  text: string;
  originalText?: string;
  originalLanguage?: Language | string;
  englishText?: string;
  translationPending?: boolean;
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
  tool: "alert_doctor" | "propose_to_doctor" | "patient_note" | "weekly_review" | "test_suggestion";
  details: {
    reason?: string;
    severity?: "urgent" | "moderate" | "routine";
    action?: string;
    extractedNote?: any;
    medicationChangeProposal?: string;
    decisionAction?: "continue_as_is" | "change" | "ask_to_visit";
    weeklyStats?: any;
    testSuggestion?: any;
  };
  patientWords: string;
  patientWordsOriginal?: string | null;
  originalLanguage?: Language | string | null;
  englishText?: string | null;
  translationPending?: boolean;
  translationError?: boolean;
  status: "pending" | "approved" | "rejected";
  demo?: boolean;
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
  consentStatus?: ConsentStatus;
  activeConsentId?: string;
  joinCode: string;
  doctorId?: string;
  demo?: boolean;
  triageColor: TriageColor;
  triageReason: string;
  reviewed: boolean;
  /** When the doctor last acknowledged this patient's alerts; older patient text is not re-scanned. */
  triageClearedAt?: string;
  /** When server triage last ran; only flags newer than this send a new emergency message. */
  lastTriageRunAt?: string;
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
  fileDataUrl?: string;
  fileName?: string;
  fileType?: "image" | "pdf";
  reportId?: string;
  reportSummary?: string;
}

export type MedicalReportType =
  | "LAB_PANELS"
  | "IMAGING"
  | "PROCEDURES"
  | "PATHOLOGY"
  | "PRESCRIPTIONS";

export interface LabPanelParameter {
  parameter: string;
  value: string;
  unit: string;
  normalRange: string;
  status: "normal" | "abnormal" | "high" | "low";
  isAbnormal: boolean;
  date: string;
  panelName: string;
  titre?: string;
  pattern?: string;
}

export interface ImagingReportData {
  modality: string; // e.g. "USG", "CT", "CECT", "NCCT", "HRCT", "MRI", "MRCP", "X-ray", "2D Echo", "ECG"
  bodyPart: string;
  date: string;
  impression: string; // Copied word for word
  conclusion?: string;
  findings?: string;
}

export interface ProcedureReportData {
  procedureName: string; // e.g. "UGI Endoscopy", "Colonoscopy"
  date: string;
  findings: string; // Copied word for word
  impression: string; // Copied word for word
}

export interface PathologyReportData {
  testType: string; // e.g. "Biopsy", "HPE", "HP", "FNAC", "Cytology"
  date: string;
  specimen: string;
  finalDiagnosis: string; // Copied word for word
}

export interface PrescriptionMedicineItem {
  name: string;
  dose: string;
  frequency?: string;
  timing?: string;
  rawText?: string;
}

export interface PrescriptionReportData {
  date: string;
  doctorName?: string;
  medicines: PrescriptionMedicineItem[];
}

export interface MedicalReport {
  id: string;
  patientId: string;
  type: MedicalReportType;
  title: string;
  date: string;
  createdAt: string;
  fileName: string;
  fileDataUrl?: string; // Small compressed copy under 200 KB
  fileType: "image" | "pdf";
  originalMimeType?: string;
  fileSizeKb?: number;
  isDuplicate?: boolean;
  duplicateOfId?: string;
  labParameters?: LabPanelParameter[];
  imaging?: ImagingReportData;
  procedure?: ProcedureReportData;
  pathology?: PathologyReportData;
  prescription?: PrescriptionReportData;
  rawExtractionText?: string;
}

export interface FlaggedLabPanelItem {
  parameter: string;
  value: string;
  unit: string;
  normalRange: string;
  direction: "low" | "high" | "abnormal";
  previousValue?: string;
  previousDate?: string;
  trend?: "up" | "down" | "same";
}

export interface FlaggedLabPanelGroup {
  panelName: string;
  totalParameters: number;
  abnormalCount: number;
  abnormalItems: FlaggedLabPanelItem[];
  allWithinRange: boolean;
  lineText: string;
}

export interface ImagingProcedurePathologyBriefItem {
  id: string;
  reportName: string;
  date: string;
  bodyPartOrSpecimen?: string;
  quotedImpressionOrDiagnosis: string;
  type: "IMAGING" | "PROCEDURES" | "PATHOLOGY";
}

export interface RepeatedTestRun {
  date: string;
  value: string;
  unit?: string;
}

export interface RepeatedTestItem {
  testName: string;
  runs: RepeatedTestRun[];
  comparisonText: string;
}

export interface PrescriptionCheckItem {
  medicineName: string;
  reportedDose: string;
  reportedTiming?: string;
  status: "different_dose" | "new_medicine" | "discontinued" | "frequency_change";
  explanation: string;
  currentPrescription?: string;
  confirmedByDoctor?: boolean;
}

export interface TimelineReportItem {
  id: string;
  title: string;
  date: string;
  type: MedicalReportType;
  fileName: string;
  fileDataUrl?: string;
  fileType: "image" | "pdf";
  summary: string;
}

export interface ReportsBriefData {
  patientId: string;
  generatedDate: string;
  lastVisitDate?: string;
  atAGlance: string[];
  flaggedLabPanels: FlaggedLabPanelGroup[];
  imagingProceduresPathology: ImagingProcedurePathologyBriefItem[];
  repeatedTests: RepeatedTestItem[];
  hiddenDuplicatesCount: number;
  prescriptionCheck: PrescriptionCheckItem[];
  timeline: TimelineReportItem[];
}

export interface WeeklyReviewData {
  patientId: string;
  startDate: string;
  endDate: string;
  bp: {
    recordedDays: number;
    avgSystolic: number | null;
    avgDiastolic: number | null;
    minSystolic: number | null;
    maxSystolic: number | null;
    minDiastolic: number | null;
    maxDiastolic: number | null;
    daysAboveTarget: number;
    targetSystolic: number | null;
    targetDiastolic: number | null;
    hasTarget: boolean;
    baselineAvgSystolic: number | null;
    baselineAvgDiastolic: number | null;
  };
  sugar: {
    fastingDays: number;
    avgFasting: number | null;
    minFasting: number | null;
    maxFasting: number | null;
    fastingDaysAboveTarget: number;
    targetFasting: number | null;
    hasFastingTarget: boolean;
    postMealDays: number;
    avgPostMeal: number | null;
    minPostMeal: number | null;
    maxPostMeal: number | null;
    postMealDaysAboveTarget: number;
    targetPostMeal: number | null;
    hasPostMealTarget: boolean;
    baselineAvgFasting: number | null;
    baselineAvgPostMeal: number | null;
  };
  weight?: {
    isRelevant: boolean;
    recordedDays: number;
    latestWeight: number | null;
    avgWeight: number | null;
    minWeight: number | null;
    maxWeight: number | null;
    baselineAvgWeight: number | null;
    weightChangeKg: number | null;
  };
  adherence: {
    totalExpected: number;
    totalTaken: number;
    totalMissed: number;
    overallAdherencePct: number;
    byMedicine: Array<{
      medicineId: string;
      name: string;
      dose: string;
      taken: number;
      missed: number;
      pct: number;
    }>;
    longestMissedRun: {
      medicine: string;
      count: number;
    } | null;
  };
  notes: Array<{
    id: string;
    date: string;
    text: string;
    englishText?: string;
    doctorReply?: string;
    doctorReplyTranslated?: string;
  }>;
  computedFacts: string[];
  pointsToConsider: string[];
  decision?: {
    action: "continue_as_is" | "change" | "ask_to_visit";
    note: string;
    date: string;
    doctorName?: string;
    patientMessageDraftEn?: string;
    patientMessageDraftTranslated?: string;
  };
}

export interface VoiceCheckInSession {
  id: string;
  patientId: string;
  startedAt: string;
  endedAt?: string;
  durationSeconds?: number;
  status: "completed" | "incomplete" | "emergency";
  language: string;
  summaryEn: string;
  transcript: Array<{
    speaker: "patient" | "agent";
    text: string;
    timestamp: string;
  }>;
  readingsCaptured: Array<{
    type: string;
    values: Record<string, number>;
    time?: string;
  }>;
  dosesCaptured: Array<{
    medicineId: string;
    medicineName?: string;
    taken: boolean;
    time?: string;
  }>;
  symptomsReported: string[];
  triageColor: "GREEN" | "AMBER" | "RED";
  triageReason: string;
  ruleId?: string;
}

// ─── DPDP (Digital Personal Data Protection Act, 2023) Types ───────────────

export type ConsentStatus = "active" | "withdrawn" | "pending";

export interface ConsentChoices {
  careProcessing?: boolean;      // Required: Care by own treating doctor only
  researchUse?: boolean;         // Optional, default FALSE: Anonymised research use
  anonymisedResearch?: boolean; // Alias for researchUse
  familyContact: boolean;        // Optional, default FALSE: Notifications to family contact
  isAdultOrGuardian?: boolean;   // Required: 18+ or guardian consenting
  guardianName?: string;         // Required if guardian consented
}

export interface ConsentRecord {
  id: string;
  patientId: string;
  version: string;               // e.g. "1.0"
  noticeVersion?: string;        // Alias for version
  timestamp: string;             // ISO string
  language: string;              // "Hindi" | "Bengali" | "Marathi" | "English"
  status: "active" | "withdrawn";
  choices: ConsentChoices;
  ageVerified?: boolean;
  guardianConsented?: boolean;
  noticeSummary?: {
    whatData: string[];
    purpose: string;
    recipients: string[];
    retention: string;
    grievanceContact: string;
  };
}

export type DataRequestType = "correction" | "deletion";
export type DataRequestStatus = "pending" | "approved" | "rejected";

export interface DataRequest {
  id: string;
  patientId: string;
  patientName: string;
  type: DataRequestType;
  details: string;               // e.g. "Please correct BP reading on Monday" or "Requesting data deletion"
  status: DataRequestStatus;
  requestedAt: string;
  createdAt?: string;            // Alias for requestedAt
  resolvedAt?: string;
  resolvedByDoctorId?: string;
  resolvedBy?: string;
  doctorResponseNote?: string;
  retentionNoticeAcknowledged?: boolean; // Indicates understanding of statutory medical records retention
}

export interface PrivacyAuditLog {
  id: string;
  timestamp: string;
  action:
    | "consent_granted"
    | "consent_withdrawn"
    | "data_downloaded"
    | "correction_requested"
    | "deletion_requested"
    | "data_deleted"
    | "deletion_rejected";
  patientId: string;
  doctorId?: string;
  summary: string;               // Operational record with zero confidential clinical content
  ipOrOrigin?: string;
}


