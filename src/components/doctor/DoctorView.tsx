"use client";

import React, { useState, useEffect } from "react";
import { Patient, ApprovalCard, ChatMessage, PatientNote, Reading, DoseRecord, Medicine } from "@/types/careloop";
import { authenticatedFetch } from "@/lib/api-client";
import { DictationButton } from "@/components/DictationButton";
import { cleanReasonList, isRuleTextNotPatientWords, isStillTranslating } from "@/lib/approval-display";
import {
  subscribePatients,
  subscribeApprovals,
  subscribePatientMessages,
  subscribePatientNotes,
  subscribeReadings,
  subscribePatientDoses,
  subscribePatientMedicines,
  resolveApproval,
  markPatientReviewed,
  markAllGreenReviewed,
  createPatient,
  addMedicalHistoryEntry,
} from "@/lib/data-store";
import { FIXED_EMERGENCY_MESSAGES, formatCleanReason } from "@/lib/triage-rules";
import { PatientProfileModal } from "./PatientProfileModal";
import { WeeklyReviewsList } from "./WeeklyReviewsList";
import { MorningSummaryModal, MorningSummaryData } from "./MorningSummaryModal";
import { AboutModal } from "@/components/AboutModal";
import {
  Stethoscope,
  AlertTriangle,
  CheckCircle,
  PlusCircle,
  UserCheck,
  Clock,
  Send,
  Calendar,
  Sparkles,
  QrCode,
  Check,
  X,
  ChevronRight,
  LogIn,
  LogOut,
  Pill,
  MessageSquare,
  MessageCircle,
  RefreshCw,
  PhoneCall,
  RotateCcw,
  Info,
  Loader2,
} from "lucide-react";
import QRCode from "qrcode";
import { signInWithGoogle, logOut } from "@/lib/firebase";

interface DoctorViewProps {
  onLogout?: () => void;
}

export function DoctorView({ onLogout }: DoctorViewProps) {
  const [activeTab, setActiveTab] = useState<"triage" | "weekly_reviews" | "approvals" | "new_patient">("triage");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [approvals, setApprovals] = useState<ApprovalCard[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [loading, setLoading] = useState(true);

  // Doctor Auth state
  const [doctorUser, setDoctorUser] = useState<{ name: string; email?: string } | null>({
    name: "Dr. A. Verma, MD",
  });

  // Approvals response state per card
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);
  // The card whose reply is being sent (translation + save), so the doctor sees progress
  const [sendingCardId, setSendingCardId] = useState<string | null>(null);
  // Opening a patient shows Messages first; the Weekly Reviews list opens their weekly review
  const [profileTab, setProfileTab] = useState<"messages" | "weekly_review">("messages");
  const [clinicDates, setClinicDates] = useState<Record<string, string>>({});
  const [medChangeInputs, setMedChangeInputs] = useState<
    Record<string, { show: boolean; oldPlan: string; newPlan: string; note: string }>
  >({});

  // First Visit New Patient state
  const [newPatientForm, setNewPatientForm] = useState({
    name: "",
    age: "",
    gender: "Male",
    language: "Hindi" as "Hindi" | "Bengali" | "English",
    conditions: [] as string[],
    bpSystolic: "130",
    bpDiastolic: "80",
    sugarFasting: "110",
    sugarAfterMeal: "140",
    familyName: "",
    familyRelation: "Spouse",
    familyPhone: "",
    patientConsented: false,
    medicalHistoryText: "",
    prescriptionText: "Telmisartan 40 mg OD 7 am\nAmlodipine 5 mg OD at dinner",
  });

  const [parsedMeds, setParsedMeds] = useState<
    Array<{ name: string; dose: string; frequency: string; timing: string; rawText: string }>
  >([]);
  const [isParsing, setIsParsing] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    patient: Patient;
    qrDataUrl: string;
  } | null>(null);

  // Show original toggle for approval cards
  const [showOriginalCards, setShowOriginalCards] = useState<Record<string, boolean>>({});
  const toggleShowOriginal = (id: string) => {
    setShowOriginalCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Live messages across patients for real-time queue badge & updates
  const [patientMessages, setPatientMessages] = useState<Record<string, ChatMessage[]>>({});

  // Live notes across patients for real-time queue & triage
  const [patientNotes, setPatientNotes] = useState<Record<string, PatientNote[]>>({});

  // Live readings, doses, medicines across patients for Weekly Reviews
  const [patientReadings, setPatientReadings] = useState<Record<string, Reading[]>>({});
  const [patientDoses, setPatientDoses] = useState<Record<string, DoseRecord[]>>({});
  const [patientMedicines, setPatientMedicines] = useState<Record<string, Medicine[]>>({});

  // Opened profiles tracking to show/clear "New" message badge
  const [openedProfiles, setOpenedProfiles] = useState<Record<string, number>>({});

  // Show original toggles for queue rows
  const [showOriginalQueueRows, setShowOriginalQueueRows] = useState<Record<string, boolean>>({});
  const toggleShowOriginalQueueRow = (id: string) => {
    setShowOriginalQueueRows((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Expand / collapse for triage reasons in queue row (> 2 reasons)
  const [expandedReasons, setExpandedReasons] = useState<Record<string, boolean>>({});
  const toggleExpandedReasons = (id: string) => {
    setExpandedReasons((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Load opened profiles from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("careloop_doctor_opened_profiles");
      if (saved) {
        setOpenedProfiles(JSON.parse(saved));
      }
    } catch {}
  }, []);

  const handleOpenPatientProfile = (p: Patient) => {
    const now = Date.now();
    setOpenedProfiles((prev) => {
      const next = { ...prev, [p.id]: now };
      try {
        localStorage.setItem("careloop_doctor_opened_profiles", JSON.stringify(next));
      } catch {}
      return next;
    });
    setSelectedPatient(p);
  };

  // Live onSnapshot subscriptions for Patients & Approvals
  useEffect(() => {
    setLoading(true);

    const unsubPatients = subscribePatients((pts) => {
      setPatients(pts);
      setLoading(false);
    });

    const unsubApprovals = subscribeApprovals((apps) => {
      setApprovals(apps);
    });

    return () => {
      unsubPatients();
      unsubApprovals();
    };
  }, []);

  // Live onSnapshot subscription for all patients' messages and notes
  useEffect(() => {
    if (patients.length === 0) return;

    const unsubsMsgs = patients.map((p) =>
      subscribePatientMessages(p.id, (msgs) => {
        setPatientMessages((prev) => ({ ...prev, [p.id]: msgs }));
      })
    );

    const unsubsNotes = patients.map((p) =>
      subscribePatientNotes(p.id, (notes) => {
        setPatientNotes((prev) => ({ ...prev, [p.id]: notes }));
      })
    );

    const unsubsReadings = patients.map((p) =>
      subscribeReadings(p.id, (reads) => {
        setPatientReadings((prev) => ({ ...prev, [p.id]: reads }));
      })
    );

    const unsubsDoses = patients.map((p) =>
      subscribePatientDoses(p.id, "", (doses) => {
        setPatientDoses((prev) => ({ ...prev, [p.id]: doses }));
      })
    );

    const unsubsMeds = patients.map((p) =>
      subscribePatientMedicines(p.id, (meds) => {
        setPatientMedicines((prev) => ({ ...prev, [p.id]: meds }));
      })
    );

    return () => {
      unsubsMsgs.forEach((u) => u());
      unsubsNotes.forEach((u) => u());
      unsubsReadings.forEach((u) => u());
      unsubsDoses.forEach((u) => u());
      unsubsMeds.forEach((u) => u());
    };
  }, [patients]);

  // Google sign in trigger
  const handleGoogleSignIn = async () => {
    try {
      const res = await signInWithGoogle();
      if (res?.user) {
        setDoctorUser({
          name: res.user.displayName || "Dr. Verma",
          email: res.user.email || undefined,
        });
      }
    } catch {
      setDoctorUser({ name: "Dr. A. Verma, MD" });
    }
  };

  const handleMarkReviewed = async (id: string) => {
    await markPatientReviewed(id);
  };

  const [isRerunningTriage, setIsRerunningTriage] = useState(false);
  const [isRunningAgent, setIsRunningAgent] = useState(false);

  // Daily Round & Morning Summary state (Scheduled at 8 AM IST via Cloud Scheduler)
  const [isRunningDailyRound, setIsRunningDailyRound] = useState(false);
  const [morningSummary, setMorningSummary] = useState<MorningSummaryData | null>(null);
  const [showDailyRoundModal, setShowDailyRoundModal] = useState(false);
  const [isResettingDemo, setIsResettingDemo] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);

  const handleRunDailyRound = async () => {
    setIsRunningDailyRound(true);
    try {
      const res = await authenticatedFetch("/api/daily-round", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Daily round failed");
      const data = await res.json();
      setMorningSummary(data.morningSummary || data);
      setShowDailyRoundModal(true);
    } catch (err) {
      console.error("Daily round failed:", err);
      alert("Daily round error. Please check server logs.");
    } finally {
      setIsRunningDailyRound(false);
    }
  };

  const handleResetDemo = async () => {
    if (!window.confirm("Reset all patients, vitals, doses, notes, and tests back to initial demo seed state?")) {
      return;
    }
    setIsResettingDemo(true);
    try {
      const res = await authenticatedFetch("/api/demo/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Reset failed");
      alert("Demo data has been successfully restored to initial seed state!");
      window.location.reload();
    } catch (err) {
      console.error("Demo reset failed:", err);
      alert("Failed to reset demo data.");
    } finally {
      setIsResettingDemo(false);
    }
  };

  const handleRunAgent = async () => {
    setIsRunningAgent(true);
    try {
      const res = await authenticatedFetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Agent run failed");
    } catch (err) {
      console.error("Failed to run agent loop:", err);
    } finally {
      setIsRunningAgent(false);
    }
  };

  const handleRerunTriage = async () => {
    setIsRerunningTriage(true);
    try {
      const res = await authenticatedFetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Triage rerun failed");
    } catch (err) {
      console.error("Failed to rerun triage:", err);
    } finally {
      setIsRerunningTriage(false);
    }
  };

  const handleMarkAllGreen = async () => {
    await markAllGreenReviewed();
  };

  // Approval card action
  const handleResolve = async (
    cardId: string,
    replyText: string,
    status: "approved" | "rejected" = "approved"
  ) => {
    if (sendingCardId) return;
    setSendingCardId(cardId);
    try {
      await resolveWithReply(cardId, replyText, status);
      setReplyInputs((prev) => ({ ...prev, [cardId]: "" }));
    } catch (err) {
      console.error("Doctor reply failed:", err);
      setApprovalNotice("Could not send your reply. Check the connection and try again.");
    } finally {
      setSendingCardId(null);
    }
  };

  const resolveWithReply = async (
    cardId: string,
    replyText: string,
    status: "approved" | "rejected"
  ) => {
    const card = approvals.find((a) => a.id === cardId);
    const patient = patients.find((p) => p.id === card?.patientId);
    const targetLang = patient?.language || card?.originalLanguage || "Hindi";

    let translatedReply = replyText;
    let translationFailed = false;
    if (targetLang && targetLang !== "English") {
      try {
        const res = await authenticatedFetch("/api/translate/doctor-reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: replyText, targetLanguage: targetLang }),
        });
        const data = await res.json();
        if (data.translatedText && !data.translationError) {
          translatedReply = data.translatedText;
        } else {
          translationFailed = true;
        }
      } catch (err) {
        console.warn("Doctor reply translation failed:", err);
        translationFailed = true;
      }
    }
    setApprovalNotice(
      translationFailed
        ? `Could not translate into ${targetLang}, so ${patient?.name || "the patient"} received your reply in English.`
        : null
    );

    const medChange = medChangeInputs[cardId]?.newPlan
      ? {
          oldPlan: medChangeInputs[cardId].oldPlan,
          newPlan: medChangeInputs[cardId].newPlan,
          note: medChangeInputs[cardId].note,
        }
      : undefined;

    await resolveApproval(
      cardId,
      replyText,
      doctorUser?.name || "Dr. Verma",
      status,
      medChange,
      translatedReply
    );
  };

  // Prescription parser
  const handleParsePrescription = async () => {
    if (!newPatientForm.prescriptionText.trim()) return;
    setIsParsing(true);
    try {
      const res = await authenticatedFetch("/api/prescription/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prescriptionText: newPatientForm.prescriptionText }),
      });
      const data = await res.json();
      setParsedMeds(data.medicines || []);
    } catch (e) {
      console.error(e);
    } finally {
      setIsParsing(false);
    }
  };

  // Save new patient
  const handleCreatePatientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatientForm.name || !newPatientForm.age || !newPatientForm.patientConsented) {
      alert("Please fill in the patient name, age, and confirm patient consent.");
      return;
    }

    if (parsedMeds.length === 0) {
      alert("Please click 'Parse Prescription Lines' to verify the medicine list before saving.");
      return;
    }

    const created = await createPatient(
      {
        name: newPatientForm.name,
        age: parseInt(newPatientForm.age, 10) || 50,
        gender: newPatientForm.gender,
        language: newPatientForm.language,
        conditions:
          newPatientForm.conditions.length > 0
            ? newPatientForm.conditions
            : ["Hypertension"],
        targets: {
          bp_systolic: parseInt(newPatientForm.bpSystolic, 10) || 130,
          bp_diastolic: parseInt(newPatientForm.bpDiastolic, 10) || 80,
          sugar_fasting: parseInt(newPatientForm.sugarFasting, 10) || 110,
          sugar_after_meal: parseInt(newPatientForm.sugarAfterMeal, 10) || 140,
        },
        familyContact: {
          name: newPatientForm.familyName || "Emergency Contact",
          relation: newPatientForm.familyRelation,
          phone: newPatientForm.familyPhone || "+91 99999 00000",
        },
        patientConsented: newPatientForm.patientConsented,
        triageColor: "green",
        triageReason: "Newly enrolled patient; baseline targets established.",
        reviewed: true,
      },
      parsedMeds.map((m) => ({
        name: m.name,
        dose: m.dose,
        frequency: m.frequency,
        timing: m.timing,
        rawText: m.rawText,
        prescribedBy: doctorUser?.name || "Dr. A. Verma",
      }))
    );

    // Save initial medical history if entered by doctor
    if (newPatientForm.medicalHistoryText.trim()) {
      await addMedicalHistoryEntry(created.patient.id, {
        patientId: created.patient.id,
        type: "past illness",
        text: newPatientForm.medicalHistoryText.trim(),
        date: new Date().toISOString().split("T")[0],
        addedBy: "doctor",
        doctorVerified: true,
        verifiedBy: doctorUser?.name || "Dr. Verma",
        verifiedAt: new Date().toISOString(),
      });
    }

    // Generate QR Code with join code
    const qrUrl = await QRCode.toDataURL(
      `${window.location.origin}/?joinCode=${created.patient.joinCode}`
    );
    setCreatedResult({ patient: created.patient, qrDataUrl: qrUrl });
  };

  // Newest activity timestamp for sorting within color groups
  const getPatientLatestActivity = (p: Patient): number => {
    let maxTime = p.updatedAt ? new Date(p.updatedAt).getTime() : 0;
    const msgs = patientMessages[p.id] || [];
    for (const m of msgs) {
      const t = m.timestamp ? new Date(m.timestamp).getTime() : 0;
      if (t > maxTime) maxTime = t;
    }
    const notes = patientNotes[p.id] || [];
    for (const n of notes) {
      const t = n.timestamp ? new Date(n.timestamp).getTime() : 0;
      if (t > maxTime) maxTime = t;
    }
    return maxTime;
  };

  // Triage queue sorting: RED -> AMBER -> GREEN, inside each group newest activity first
  const sortedPatients = [...patients].sort((a, b) => {
    const rank: Record<string, number> = { red: 1, amber: 2, green: 3 };
    const aRank = rank[a.triageColor] || 4;
    const bRank = rank[b.triageColor] || 4;
    if (aRank !== bRank) return aRank - bRank;
    return getPatientLatestActivity(b) - getPatientLatestActivity(a);
  });

  // Get latest patient statement (never welcome or system reply)
  const getLatestPatientStatement = (patientId: string) => {
    const msgs = (patientMessages[patientId] || []).filter(
      (m) => m.sender === "patient" && !m.id.includes("init")
    );
    const notes = patientNotes[patientId] || [];

    const items: Array<{
      timeStr: string;
      timestamp: number;
      englishText: string;
      originalText?: string;
      originalLanguage?: string;
      translationPending?: boolean;
      translationError?: boolean;
    }> = [];

    for (const m of msgs) {
      items.push({
        timeStr: new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        timestamp: new Date(m.timestamp).getTime(),
        englishText: m.englishText || m.text,
        originalText: m.originalText || m.text,
        originalLanguage: m.originalLanguage,
        translationPending: Boolean(m.translationPending),
        translationError: Boolean(m.translationError),
      });
    }

    for (const n of notes) {
      items.push({
        timeStr: new Date(n.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        timestamp: new Date(n.timestamp).getTime(),
        englishText: n.englishText || n.text,
        originalText: n.originalText || n.text,
        originalLanguage: n.originalLanguage,
        translationPending: Boolean((n as any).translationPending),
        translationError: Boolean(n.translationError),
      });
    }

    items.sort((a, b) => b.timestamp - a.timestamp);
    return items.length > 0 ? items[0] : null;
  };

  // Deduplicate triage reasons & clean verbose text (no ruleId codes)
  const getDeduplicatedReasons = (reasons?: Array<{ ruleId: string; text: string; source: string }>) => {
    if (!reasons || reasons.length === 0) return [];
    const seen = new Set<string>();
    const formatted: string[] = [];
    for (const r of reasons) {
      const clean = formatCleanReason(r);
      if (!seen.has(clean)) {
        seen.add(clean);
        formatted.push(clean);
      }
    }
    return formatted;
  };

  // Check if automatic safety message was sent
  const getSentSafetyMessage = (patientId: string) => {
    const msgs = patientMessages[patientId] || [];
    return msgs.find(
      (m) =>
        m.sender === "agent" &&
        (m.isFixedMessage ||
          m.isEmergency ||
          m.id.includes("emergency") ||
          m.text.includes("hospital") ||
          m.text.includes("अस्पताल") ||
          m.text.includes("হাসপাতাল"))
    );
  };

  const pendingApprovalsCount = approvals.filter((a) => a.status === "pending").length;
  const redCount = patients.filter((p) => p.triageColor === "red").length;
  const amberCount = patients.filter((p) => p.triageColor === "amber").length;
  const greenCount = patients.filter((p) => p.triageColor === "green").length;

  return (
    <div className="flex-1 flex flex-col max-w-6xl w-full mx-auto p-3 sm:p-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-line">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-brand text-white flex items-center justify-center shadow-md">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
                Doctor Portal &bull; CareLoop
              </h1>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                Live Firestore
              </span>
            </div>
            <p className="text-xs text-zinc-600">
              Chronic Care Clinic Follow-Up Queue &bull; Patient-Doctor Boundary Enforced
            </p>
          </div>
        </div>

        {/* Doctor Identity & Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* RUN DAILY ROUND (8 AM IST Cloud Scheduler) */}
          <button
            type="button"
            onClick={handleRunDailyRound}
            disabled={isRunningDailyRound}
            className="hidden sm:flex px-3.5 py-1.5 rounded-xl bg-brand hover:bg-brand-strong text-white text-xs sm:text-sm font-bold items-center gap-1.5 shadow-card cursor-pointer transition disabled:opacity-50"
            title="Execute rules & agent across all patients (Cloud Scheduler 8:00 AM IST)"
          >
            <Sparkles className={`w-3.5 h-3.5 text-amber-300 ${isRunningDailyRound ? "animate-spin" : ""}`} />
            <span>{isRunningDailyRound ? "Running Round..." : "Run Daily Round"}</span>
            <span className="hidden sm:inline text-[10px] bg-white/20 px-1 py-0.2 rounded font-mono">
              8 AM IST
            </span>
          </button>

          {/* RESET DEMO DATA */}
          <button
            type="button"
            onClick={handleResetDemo}
            disabled={isResettingDemo}
            className="hidden sm:flex px-3 py-1.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-700 text-xs sm:text-sm font-semibold items-center gap-1 cursor-pointer shadow-2xs transition disabled:opacity-50"
            title="Restore seed data for live demo"
          >
            <RotateCcw className={`w-3.5 h-3.5 text-amber-600 ${isResettingDemo ? "animate-spin" : ""}`} />
            <span>{isResettingDemo ? "Resetting..." : "Reset Demo"}</span>
          </button>

          {/* ABOUT CARELOOP */}
          <button
            type="button"
            onClick={() => setShowAboutModal(true)}
            className="hidden sm:flex px-3 py-1.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-700 text-xs sm:text-sm font-semibold items-center gap-1 cursor-pointer shadow-2xs transition"
            title="CareLoop Safety Architecture & Fictional Data Policy"
          >
            <Info className="w-3.5 h-3.5 text-brand" />
            <span>About</span>
          </button>

          <div className="text-right hidden md:block ml-1">
            <div className="text-sm font-semibold text-ink">{doctorUser?.name}</div>
            <div className="text-xs text-zinc-500">Treating Physician</div>
          </div>

          <button
            onClick={handleGoogleSignIn}
            className="px-3 py-1.5 rounded-xl border border-line bg-white text-xs font-semibold text-ink hover:bg-zinc-50 flex items-center gap-1 shadow-2xs cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5 text-brand" />
            <span>Google</span>
          </button>
          {onLogout && (
            <button
              onClick={onLogout}
              className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-100 text-xs font-semibold text-zinc-700 hover:bg-zinc-200 flex items-center gap-1 cursor-pointer"
              title="Return to portal selection"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>
          )}
        </div>
      </div>

      {/* Red patients are shown by their triage colour at the top of the queue; no separate banner. */}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 my-5">
        <div className="grid grid-cols-2 gap-1 w-full sm:w-auto sm:flex bg-surface-2 p-1 rounded-2xl border border-line">
          <button
            onClick={() => setActiveTab("triage")}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
              activeTab === "triage"
                ? "bg-brand text-white shadow-card"
                : "text-zinc-700 hover:text-ink"
            }`}
          >
            <ActivityIcon className="w-4 h-4" />
            <span>Triage Queue</span>
            <div className="flex items-center gap-1 ml-1">
              <span className="w-2 h-2 rounded-full bg-red-400"></span>
              <span className="text-[11px] opacity-90">{redCount}</span>
              <span className="w-2 h-2 rounded-full bg-amber-400 ml-1"></span>
              <span className="text-[11px] opacity-90">{amberCount}</span>
            </div>
          </button>

          <button
            onClick={() => setActiveTab("weekly_reviews")}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
              activeTab === "weekly_reviews"
                ? "bg-brand text-white shadow-card"
                : "text-zinc-700 hover:text-ink"
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Weekly Reviews</span>
          </button>

          <button
            onClick={() => setActiveTab("approvals")}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
              activeTab === "approvals"
                ? "bg-brand text-white shadow-card"
                : "text-zinc-700 hover:text-ink"
            }`}
          >
            <UserCheck className="w-4 h-4" />
            <span>Doctor Approvals</span>
            {pendingApprovalsCount > 0 && (
              <span className="bg-red-600 text-white text-[11px] px-2 py-0.2 rounded-full">
                {pendingApprovalsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("new_patient")}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
              activeTab === "new_patient"
                ? "bg-brand text-white shadow-card"
                : "text-zinc-700 hover:text-ink"
            }`}
          >
            <PlusCircle className="w-4 h-4" />
            <span>First Visit (Add Patient)</span>
          </button>
        </div>

        {activeTab === "triage" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRunDailyRound}
              disabled={isRunningDailyRound}
              className="px-3.5 py-2 rounded-xl bg-brand hover:bg-brand-strong text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 cursor-pointer shadow-card disabled:opacity-50"
              title="Runs plain code rules & agent loop across all patients (8:00 AM IST Cloud Scheduler)"
            >
              <Sparkles className={`w-3.5 h-3.5 text-amber-300 ${isRunningDailyRound ? "animate-spin" : ""}`} />
              <span>{isRunningDailyRound ? "Running..." : "Run Daily Round (8 AM)"}</span>
            </button>
            <button
              onClick={handleRunAgent}
              disabled={isRunningAgent}
              className="px-3.5 py-2 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
              title="Execute 7-step CareLoop Agent Loop across all patients"
            >
              <Sparkles className={`w-3.5 h-3.5 text-brand ${isRunningAgent ? "animate-spin" : ""}`} />
              <span>{isRunningAgent ? "Running Agent..." : "Run Agent"}</span>
            </button>
            <button
              onClick={handleRerunTriage}
              disabled={isRerunningTriage}
              className="px-3.5 py-2 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
              title="Re-run plain code triage engine across all patients"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-brand ${isRerunningTriage ? "animate-spin" : ""}`} />
              <span>{isRerunningTriage ? "Running Triage..." : "Re-run Triage"}</span>
            </button>
            <button
              onClick={handleMarkAllGreen}
              className="px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              <span>Mark all green as reviewed</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {loading ? (
        <div className="text-center py-20 text-zinc-400 text-sm">Loading clinic records...</div>
      ) : (
        <>
          {/* TAB 1: TRIAGE QUEUE */}
          {activeTab === "triage" && (
            <div className="space-y-3">
              <div className="text-xs text-zinc-600 px-1 flex justify-between items-center">
                <span>
                  Sorted by urgency: <strong>Red &rarr; Amber &rarr; Green</strong>. Tap any row to view
                  patient readings, compliance, notes and chat.
                </span>
                <span className="text-zinc-400 font-mono text-[11px]">
                  Total {patients.length} patients
                </span>
              </div>

              <div className="space-y-2.5">
                {sortedPatients.map((p) => {
                  const isRed = p.triageColor === "red";
                  const isAmber = p.triageColor === "amber";
                  const isGreen = p.triageColor === "green";

                  const msgs = patientMessages[p.id] || [];
                  const patientMsgs = msgs.filter((m) => m.sender === "patient");

                  // Track unread patient messages for live "New" badge
                  const lastOpened = openedProfiles[p.id] || 0;
                  const hasUnreadPatientMessage = patientMsgs.some(
                    (m) => new Date(m.timestamp).getTime() > lastOpened
                  );

                  // Line 1: What the patient actually said (latest message or note, English, Show original toggle)
                  const latestStatement = getLatestPatientStatement(p.id);

                  // Line 2: Deduplicated triage reasons
                  const dedupReasons = getDeduplicatedReasons(p.triage?.reasons);

                  // Line 3: Automatic safety message if sent
                  const sentSafetyMsg = getSentSafetyMessage(p.id);

                  return (
                    <div
                      key={p.id}
                      onClick={() => handleOpenPatientProfile(p)}
                      className={`p-4 sm:p-5 rounded-2xl border transition shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:shadow-md ${
                        isRed
                          ? "border-l-4 border-l-[#DC2626] border-[#FECACA] bg-[#FEF2F2] hover:bg-red-50/80"
                          : isAmber
                          ? "border-l-4 border-l-[#D97706] border-[#FDE68A] bg-[#FFFBEB] hover:bg-amber-50/80"
                          : "border-l-4 border-l-[#059669] border-[#A7F3D0] bg-[#ECFDF5] hover:bg-emerald-50/80"
                      }`}
                    >
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <div
                          className={`w-2.5 h-2.5 rounded-full mt-2 shrink-0 ${
                            isRed ? "bg-[#DC2626]" : isAmber ? "bg-[#D97706]" : "bg-[#059669]"
                          }`}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-base sm:text-lg text-ink">{p.name}</span>
                            <span className="text-xs text-ink-2">
                              {p.age}y &bull; {p.language} &bull; {p.conditions.join(", ")}
                            </span>
                            <span className="text-[10px] font-mono bg-white/80 border border-zinc-200 text-zinc-700 px-1.5 py-0.5 rounded">
                              {p.joinCode}
                            </span>

                            {/* DPDP Consent Status Badge */}
                            {p.consentStatus === "withdrawn" || !p.patientConsented ? (
                              <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                <span>Consent: Withdrawn</span>
                              </span>
                            ) : (
                              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                <span>Consent: Active</span>
                              </span>
                            )}

                            {isRed && (
                              <span className="bg-white/90 text-[#DC2626] border border-[#FECACA] text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]"></span>
                                <span>Urgent</span>
                              </span>
                            )}
                            {isAmber && (
                              <span className="bg-white/90 text-[#D97706] border border-[#FDE68A] text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]"></span>
                                <span>Review</span>
                              </span>
                            )}
                            {isGreen && (
                              <span className="bg-white/90 text-[#059669] border border-[#A7F3D0] text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider flex items-center gap-1 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#059669]"></span>
                                <span>Stable</span>
                              </span>
                            )}

                            {/* Live New Message Badge (Clears when doctor clicks row) */}
                            {hasUnreadPatientMessage && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-600 text-white uppercase tracking-wider shadow-2xs flex items-center gap-1">
                                <MessageSquare className="w-3 h-3" />
                                <span>New</span>
                              </span>
                            )}
                          </div>

                          {/* Line 1: What patient actually said (time, English, Show original toggle, never welcome or system reply) */}
                          <div className="mt-2 text-xs text-ink bg-white p-3 rounded-xl border border-zinc-200/80 shadow-2xs">
                            {latestStatement ? (
                              <div>
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div>
                                    <span className="font-medium text-ink-2">
                                      Patient said ({latestStatement.timeStr}):{" "}
                                    </span>
                                    <span className="font-semibold text-base text-ink">
                                      &ldquo;
                                      {isStillTranslating(latestStatement)
                                        ? "Translating…"
                                        : latestStatement.translationError && (!latestStatement.englishText || latestStatement.englishText === latestStatement.originalText)
                                        ? `${latestStatement.originalText || ""} (not translated)`
                                        : latestStatement.englishText}
                                      &rdquo;
                                    </span>
                                  </div>
                                  {latestStatement.originalText && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleShowOriginalQueueRow(p.id);
                                      }}
                                      className="text-[11px] font-semibold text-brand hover:underline cursor-pointer"
                                    >
                                      {showOriginalQueueRows[p.id] ? "Hide original" : "Show original"}
                                    </button>
                                  )}
                                </div>
                                {showOriginalQueueRows[p.id] &&
                                  latestStatement.originalText && (
                                    <div className="mt-1.5 p-2 bg-zinc-50 rounded-lg border border-zinc-200 text-xs italic text-ink-2 font-serif">
                                      <span className="font-sans font-semibold text-ink-2 not-italic mr-1.5 text-[10px]">
                                        Original ({latestStatement.originalLanguage || p.language}):
                                      </span>
                                      &ldquo;{latestStatement.originalText}&rdquo;
                                    </div>
                                  )}
                              </div>
                            ) : (
                              <div className="text-ink-2 italic">No patient message or note yet</div>
                            )}
                          </div>

                          {/* Line 2: Deduplicated triage reasons (one clean line per reason, no rule-code chips) */}
                          <div className="mt-2 text-xs space-y-1">
                            {dedupReasons.length > 0 ? (
                              <>
                                {(expandedReasons[p.id] ? dedupReasons : dedupReasons.slice(0, 2)).map(
                                  (cleanReason, rIdx) => (
                                    <div key={rIdx} className="text-ink-2 font-medium leading-snug">
                                      {cleanReason}
                                    </div>
                                  )
                                )}
                                {dedupReasons.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleExpandedReasons(p.id);
                                    }}
                                    className="text-[11px] font-bold text-brand hover:underline cursor-pointer pt-0.5 block"
                                  >
                                    {expandedReasons[p.id]
                                      ? "Show less"
                                      : `+${dedupReasons.length - 2} more`}
                                  </button>
                                )}
                              </>
                            ) : (
                              <div className="text-ink-2 font-medium">
                                {(p.triageReason || "Routine chronic care follow-up")
                                  .replace(/\s*\([A-Z0-9_-]+\)/g, "")
                                  .replace(/\b(?:RED|AMBER)-[A-Z0-9_-]+\b:?\s*/g, "")
                                  .trim()}
                              </div>
                            )}
                          </div>

                          {/* Line 3 (only if sent): Automatic safety message sent to patient (small plain text with a small warning icon, no big red box) */}
                          {sentSafetyMsg && (
                            <div className="mt-1.5 text-[11px] text-ink-2 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>
                                Automatic safety message sent to patient (fixed text) (
                                {new Date(sentSafetyMsg.timestamp).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                                ): &ldquo;
                                {sentSafetyMsg.englishText || FIXED_EMERGENCY_MESSAGES.en}
                                &rdquo;
                              </span>
                            </div>
                          )}

                          {/* Line 4: Agent run status */}
                          {p.lastAgentRun && (
                            <div className="mt-1 text-[11px] text-zinc-500 flex items-center gap-1.5">
                              <Sparkles className="w-3 h-3 text-brand shrink-0" />
                              <span>
                                Agent: last run{" "}
                                {new Date(p.lastAgentRun.time).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                                {p.lastAgentRun.skipped
                                  ? " (skipped)"
                                  : `, ${p.lastAgentRun.actionsCount} ${
                                      p.lastAgentRun.actionsCount === 1 ? "action" : "actions"
                                    }`}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                        {isGreen && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMarkReviewed(p.id);
                            }}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                              p.reviewed
                                ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                : "bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-300"
                            }`}
                          >
                            {p.reviewed ? "✓ Reviewed" : "Mark Reviewed"}
                          </button>
                        )}

                        <span className="text-xs font-medium text-brand flex items-center gap-0.5">
                          Profile <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB: WEEKLY REVIEWS */}
          {activeTab === "weekly_reviews" && (
            <WeeklyReviewsList
              patients={patients}
              patientReadings={patientReadings}
              patientDoses={patientDoses}
              patientNotes={patientNotes}
              patientMedicines={patientMedicines}
              onSelectPatientReview={(p) => {
                setProfileTab("weekly_review");
                setSelectedPatient(p);
              }}
            />
          )}

          {/* TAB 2: DOCTOR APPROVALS */}
          {activeTab === "approvals" && (
            <div className="space-y-4">
              <div className="text-xs text-zinc-600">
                Items waiting for your decision. Anything pending for more than 24 hours is pinned to the top.
              </div>
              {approvalNotice && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start justify-between gap-2">
                  <span>{approvalNotice}</span>
                  <button type="button" onClick={() => setApprovalNotice(null)} aria-label="Dismiss" className="text-amber-700 cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {approvals.length === 0 ? (
                <div className="text-center py-12 glass rounded-2xl border border-line text-zinc-400 text-sm">
                  No approval cards at this time.
                </div>
              ) : (
                <div className="space-y-4">
                  {approvals.map((card) => {
                    const isOver24h =
                      card.status === "pending" && Date.now() - card.createdAt >= 86400000;
                    const hoursAgo = Math.round((Date.now() - card.createdAt) / 3600000);
                    const isPending = card.status === "pending";
                    const ownWords = (card.patientWordsOriginal || "").trim();
                    const rawQuote = (card.englishText || card.patientWords || "").trim();
                    // Older cards stored the "Translating…" placeholder; show the patient's own words instead
                    const quoteIsPlaceholder = rawQuote === "Translating…" && !isStillTranslating(card);
                    const quoteText = quoteIsPlaceholder ? `${ownWords || "Message"} (not translated)` : rawQuote;
                    const cardReasons = cleanReasonList(card.details?.reason).map((r) =>
                      r.includes("Translating…") ? r.replace("Translating…", ownWords || "message") : r
                    );
                    const wordsAreRuleText = isRuleTextNotPatientWords(quoteText);
                    const originalText = card.patientWordsOriginal || card.patientWords || "";
                    const wasTranslated =
                      !wordsAreRuleText &&
                      !quoteIsPlaceholder &&
                      Boolean(card.originalLanguage && card.originalLanguage !== "English") &&
                      Boolean(originalText) &&
                      originalText.trim() !== quoteText.trim();

                    return (
                      <div
                        key={card.id}
                        className={`p-5 rounded-2xl border shadow-sm transition ${
                          isOver24h
                            ? "border-red-400 bg-red-50/50"
                            : isPending
                            ? "border-amber-300 bg-amber-50/30"
                            : "border-zinc-200 bg-white"
                        }`}
                      >
                        {/* Header badge */}
                        <div className="flex items-center justify-between gap-2 pb-3 border-b border-line/60 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-ink">
                              {card.patientName}
                            </span>
                            <span className="text-zinc-500 font-mono text-[11px]">
                              {hoursAgo}h ago
                            </span>
                            {isOver24h && (
                              <span className="bg-red-600 text-white font-bold text-[10px] px-2 py-0.5 rounded-full animate-pulse">
                                OVER 24H - PINNED TOP
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full font-semibold uppercase text-[10px] ${
                              isPending
                                ? "bg-amber-100 text-amber-900 border border-amber-300"
                                : "bg-emerald-100 text-emerald-900 border border-emerald-300"
                            }`}
                          >
                            {card.status}
                          </span>
                        </div>

                        {/* 3 Explicit Approval Card Sections: "Patient wrote", "Why flagged", "Proposed action" */}
                        <div className="my-3 space-y-3">
                          {/* Section 1: Patient wrote (English + Show original) */}
                          <div className="bg-white p-3.5 rounded-xl border border-zinc-200 shadow-2xs space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold uppercase tracking-wider text-zinc-700 text-[11px]">
                                Patient wrote:
                              </span>
                              {card.translationError ? (
                                <span className="text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded-full">
                                  Translation unavailable
                                </span>
                              ) : wasTranslated ? (
                                <span className="text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
                                  Auto-translated from {card.originalLanguage}
                                </span>
                              ) : null}
                            </div>

                            {wordsAreRuleText ? (
                              <p className="text-xs text-zinc-600 italic">
                                This alert came from earlier messages. Open the patient to read their chat.
                              </p>
                            ) : (
                              <blockquote className="text-sm font-semibold text-ink leading-relaxed">
                                &ldquo;
                                {isStillTranslating(card)
                                  ? "Translating…"
                                  : card.translationError && (!card.englishText || card.englishText === card.patientWordsOriginal)
                                  ? `${card.patientWordsOriginal || ""} (not translated)`
                                  : quoteText}
                                &rdquo;
                              </blockquote>
                            )}

                            {wasTranslated && (
                              <div className="pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => toggleShowOriginal(card.id)}
                                  className="text-xs text-brand hover:text-brand-strong font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  {showOriginalCards[card.id] ? "Hide original" : "Show original"}
                                </button>
                                {showOriginalCards[card.id] && (
                                  <div className="mt-1.5 p-2.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs italic text-zinc-700 font-serif">
                                    <span className="font-sans font-semibold text-zinc-500 not-italic mr-1.5 text-[11px]">
                                      Original ({card.originalLanguage || "Patient language"}):
                                    </span>
                                    &ldquo;{card.patientWordsOriginal || card.patientWords}&rdquo;
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Section 2: Why flagged (deduplicated reasons with sources) */}
                          <div className="bg-surface p-3 rounded-xl border border-line text-xs">
                            <div className="font-bold text-zinc-700 text-[11px] uppercase tracking-wider mb-1">
                              Why flagged:
                            </div>
                            {cardReasons.length > 0 ? (
                              <ul className="list-disc pl-4 space-y-1 text-zinc-800 leading-relaxed">
                                {cardReasons.map((r) => (
                                  <li key={r}>{r}</li>
                                ))}
                              </ul>
                            ) : (
                              <div className="text-zinc-800 leading-relaxed">
                                Patient report triggered safety follow-up criteria.
                              </div>
                            )}
                          </div>

                          {/* Section 3: Proposed action */}
                          <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200 text-xs">
                            <div className="font-bold text-emerald-900 text-[11px] uppercase tracking-wider mb-1">
                              Proposed action:
                            </div>
                            <div className="text-emerald-950 font-semibold leading-relaxed">
                              {card.details?.action || "Review clinical condition and communicate instructions to patient."}
                            </div>
                          </div>
                        </div>

                        {/* Doctor Response Section */}
                        {isPending ? (
                          <div
                            aria-busy={sendingCardId === card.id}
                            className={`space-y-3 pt-2 border-t border-line/60 ${
                              sendingCardId === card.id ? "opacity-60 pointer-events-none" : ""
                            }`}
                          >
                            {sendingCardId === card.id && (
                              <div role="status" className="flex items-center gap-2 text-xs font-medium text-brand">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                Translating and sending to {card.patientName || "the patient"}…
                              </div>
                            )}
                            {/* Approve / Edit / Reject Primary Action Bar */}
                            <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const defaultReply = card.details?.action || "Your update has been reviewed and approved.";
                                  handleResolve(card.id, defaultReply, "approved");
                                }}
                                className="px-3.5 py-1.5 rounded-xl bg-brand hover:bg-brand-strong text-white text-xs font-bold cursor-pointer shadow-card flex items-center gap-1.5"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyInputs({ ...replyInputs, [card.id]: card.details?.action || "" });
                                }}
                                className="px-3.5 py-1.5 rounded-xl bg-white border border-line hover:bg-zinc-50 text-ink text-xs font-semibold cursor-pointer"
                              >
                                Edit Reply
                              </button>
                              <button
                                type="button"
                                onClick={() => handleResolve(card.id, "Proposal declined by doctor.", "rejected")}
                                className="px-3.5 py-1.5 rounded-xl bg-white border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer flex items-center gap-1"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            </div>

                            <div className="text-xs font-semibold text-ink">
                              Choose Doctor Reply (delivers to patient labeled &quot;From your doctor&quot;):
                            </div>

                            {/* Quick options */}
                            <div className="flex flex-wrap gap-2 text-xs">
                              {card.details?.severity === "urgent" && (
                                <button
                                  onClick={() => handleResolve(card.id, "Please go to the nearest emergency department immediately or call 108 / 112.")}
                                  className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer shadow-card flex items-center gap-1.5"
                                >
                                  <PhoneCall className="w-3.5 h-3.5" />
                                  <span>Go to hospital now / Call 108</span>
                                </button>
                              )}
                              <button
                                onClick={() => handleResolve(card.id, "You can take it.")}
                                className="px-3 py-1.5 rounded-xl bg-white border border-line hover:bg-zinc-50 text-ink font-medium cursor-pointer"
                              >
                                &ldquo;You can take it&rdquo;
                              </button>
                              <button
                                onClick={() => handleResolve(card.id, "Do not take it.")}
                                className="px-3 py-1.5 rounded-xl bg-white border border-line hover:bg-zinc-50 text-red-700 font-medium cursor-pointer"
                              >
                                &ldquo;Do not take it&rdquo;
                              </button>

                              {/* Please come to clinic with date */}
                              <div className="flex items-center gap-1 bg-white border border-line rounded-xl px-2.5 py-1">
                                <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                                <input
                                  type="date"
                                  value={clinicDates[card.id] || ""}
                                  onChange={(e) =>
                                    setClinicDates({ ...clinicDates, [card.id]: e.target.value })
                                  }
                                  className="text-xs bg-transparent focus:outline-none"
                                />
                                <button
                                  onClick={() => {
                                    const d = clinicDates[card.id] || "tomorrow";
                                    handleResolve(
                                      card.id,
                                      `Please come to the clinic on ${d} for a check-up.`
                                    );
                                  }}
                                  className="text-xs text-brand font-bold hover:underline cursor-pointer ml-1"
                                >
                                  &ldquo;Come to clinic&rdquo;
                                </button>
                              </div>

                              <button
                                onClick={() =>
                                  setMedChangeInputs({
                                    ...medChangeInputs,
                                    [card.id]: {
                                      show: !medChangeInputs[card.id]?.show,
                                      oldPlan: "Current dosage",
                                      newPlan: "",
                                      note: "Reviewed in approval card",
                                    },
                                  })
                                }
                                className="px-3 py-1.5 rounded-xl bg-brand/10 text-brand hover:bg-brand/20 font-medium flex items-center gap-1 cursor-pointer"
                              >
                                <Pill className="w-3.5 h-3.5" />
                                <span>Change Medicine Plan</span>
                              </button>
                            </div>

                            {/* Optional Med Change Expansion */}
                            {medChangeInputs[card.id]?.show && (
                              <div className="p-3 bg-white rounded-xl border border-brand/40 space-y-2 text-xs">
                                <div className="font-semibold text-brand">
                                  Adjust Prescription (Saved to medChanges)
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    placeholder="Old Plan (e.g. Amlodipine 5mg dinner)"
                                    value={medChangeInputs[card.id]?.oldPlan || ""}
                                    onChange={(e) =>
                                      setMedChangeInputs({
                                        ...medChangeInputs,
                                        [card.id]: {
                                          ...medChangeInputs[card.id],
                                          oldPlan: e.target.value,
                                        },
                                      })
                                    }
                                    className="p-2 border rounded-lg"
                                  />
                                  <input
                                    type="text"
                                    placeholder="New Plan (e.g. Amlodipine 5mg morning)"
                                    value={medChangeInputs[card.id]?.newPlan || ""}
                                    onChange={(e) =>
                                      setMedChangeInputs({
                                        ...medChangeInputs,
                                        [card.id]: {
                                          ...medChangeInputs[card.id],
                                          newPlan: e.target.value,
                                        },
                                      })
                                    }
                                    className="p-2 border rounded-lg font-bold"
                                  />
                                </div>
                              </div>
                            )}

                            {/* Custom reply input */}
                            <div className="flex gap-2">
                              <input
                                type="text"
                                placeholder="Or type custom doctor reply..."
                                value={replyInputs[card.id] || ""}
                                onChange={(e) =>
                                  setReplyInputs({ ...replyInputs, [card.id]: e.target.value })
                                }
                                className="flex-1 min-w-0 px-3 py-2 bg-white border border-line rounded-xl text-xs focus:outline-brand"
                              />
                              <DictationButton
                                language="English"
                                testId="approval-voice-typing"
                                onText={(spoken) =>
                                  setReplyInputs((prev) => ({
                                    ...prev,
                                    [card.id]: prev[card.id]?.trim() ? `${prev[card.id].trimEnd()} ${spoken}` : spoken,
                                  }))
                                }
                              />
                              <button
                                onClick={() => {
                                  if (replyInputs[card.id]?.trim()) {
                                    handleResolve(card.id, replyInputs[card.id].trim());
                                  }
                                }}
                                className="shrink-0 px-4 py-2 bg-brand hover:bg-brand-strong text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                              >
                                {sendingCardId === card.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>{sendingCardId === card.id ? "Sending…" : "Send"}</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="pt-2 border-t border-zinc-100 text-xs bg-emerald-50/60 p-3 rounded-xl space-y-1">
                            <div>
                              <strong className="text-emerald-900">
                                Resolved by {card.doctorName || "Doctor"}:
                              </strong>{" "}
                              &quot;{card.doctorReply}&quot;
                            </div>
                            {card.doctorReplyTranslated && card.doctorReplyTranslated !== card.doctorReply && (
                              <div className="text-zinc-600 text-[11px]">
                                <strong>Sent to patient in {card.originalLanguage || "their language"}:</strong> &quot;{card.doctorReplyTranslated}&quot;
                              </div>
                            )}
                            {card.medicationChange && (
                              <div className="text-zinc-600 mt-1">
                                <strong>Updated Prescription:</strong> {card.medicationChange}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: FIRST VISIT NEW PATIENT */}
          {activeTab === "new_patient" && (
            <div className="glass p-6 rounded-2xl border border-line shadow-sm max-w-3xl mx-auto">
              <h2 className="text-lg font-bold text-ink mb-1">
                First Visit: New Patient Enrollment
              </h2>
              <p className="text-xs text-zinc-600 mb-6">
                Fill the one short clinic form. The free-text prescription is parsed into medicine,
                dose, frequency, and timing. This is the only source of the patient&apos;s medicine list.
              </p>

              <form onSubmit={handleCreatePatientSubmit} className="space-y-5 text-xs">
                {/* Name, Age, Language */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-semibold block text-zinc-700 mb-1">Full Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Rajesh Gupta"
                      value={newPatientForm.name}
                      onChange={(e) => setNewPatientForm({ ...newPatientForm, name: e.target.value })}
                      className="w-full p-2.5 border border-line rounded-xl focus:outline-brand"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block text-zinc-700 mb-1">Age *</label>
                    <input
                      type="number"
                      required
                      placeholder="e.g. 52"
                      value={newPatientForm.age}
                      onChange={(e) => setNewPatientForm({ ...newPatientForm, age: e.target.value })}
                      className="w-full p-2.5 border border-line rounded-xl focus:outline-brand"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block text-zinc-700 mb-1">Language</label>
                    <select
                      value={newPatientForm.language}
                      onChange={(e) =>
                        setNewPatientForm({
                          ...newPatientForm,
                          language: e.target.value as "Hindi" | "Bengali" | "English",
                        })
                      }
                      className="w-full p-2.5 border border-line rounded-xl focus:outline-brand"
                    >
                      <option value="Hindi">Hindi (हिंदी)</option>
                      <option value="Bengali">Bengali (বাংলা)</option>
                      <option value="English">English</option>
                    </select>
                  </div>
                </div>

                {/* Chronic Conditions */}
                <div>
                  <label className="font-semibold block text-zinc-700 mb-1.5">
                    Diagnosed Chronic Conditions
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {["Hypertension", "Type 2 Diabetes", "Chronic Kidney Disease", "Heart Failure"].map(
                      (c) => {
                        const checked = newPatientForm.conditions.includes(c);
                        return (
                          <button
                            type="button"
                            key={c}
                            onClick={() => {
                              const next = checked
                                ? newPatientForm.conditions.filter((item) => item !== c)
                                : [...newPatientForm.conditions, c];
                              setNewPatientForm({ ...newPatientForm, conditions: next });
                            }}
                            className={`px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition ${
                              checked
                                ? "bg-brand text-white border-brand"
                                : "bg-surface/50 border-line text-zinc-700"
                            }`}
                          >
                            {checked ? "✓ " : "+ "}
                            {c}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                {/* Targets */}
                <div className="p-3.5 rounded-xl bg-surface/50 border border-line">
                  <label className="font-semibold block text-brand mb-2">
                    Doctor-Set Clinical Targets
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <span className="text-zinc-500 text-[11px]">BP Systolic (&lt;)</span>
                      <input
                        type="number"
                        value={newPatientForm.bpSystolic}
                        onChange={(e) =>
                          setNewPatientForm({ ...newPatientForm, bpSystolic: e.target.value })
                        }
                        className="w-full p-2 bg-white border border-line rounded-lg mt-0.5"
                      />
                    </div>
                    <div>
                      <span className="text-zinc-500 text-[11px]">BP Diastolic (&lt;)</span>
                      <input
                        type="number"
                        value={newPatientForm.bpDiastolic}
                        onChange={(e) =>
                          setNewPatientForm({ ...newPatientForm, bpDiastolic: e.target.value })
                        }
                        className="w-full p-2 bg-white border border-line rounded-lg mt-0.5"
                      />
                    </div>
                    <div>
                      <span className="text-zinc-500 text-[11px]">Fasting Sugar (&lt;)</span>
                      <input
                        type="number"
                        value={newPatientForm.sugarFasting}
                        onChange={(e) =>
                          setNewPatientForm({ ...newPatientForm, sugarFasting: e.target.value })
                        }
                        className="w-full p-2 bg-white border border-line rounded-lg mt-0.5"
                      />
                    </div>
                    <div>
                      <span className="text-zinc-500 text-[11px]">Post-Meal Sugar (&lt;)</span>
                      <input
                        type="number"
                        value={newPatientForm.sugarAfterMeal}
                        onChange={(e) =>
                          setNewPatientForm({ ...newPatientForm, sugarAfterMeal: e.target.value })
                        }
                        className="w-full p-2 bg-white border border-line rounded-lg mt-0.5"
                      />
                    </div>
                  </div>
                </div>

                {/* Family Contact & Consent */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-semibold block text-zinc-700 mb-1">
                      Family Contact Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Meena Gupta"
                      value={newPatientForm.familyName}
                      onChange={(e) =>
                        setNewPatientForm({ ...newPatientForm, familyName: e.target.value })
                      }
                      className="w-full p-2.5 border border-line rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block text-zinc-700 mb-1">Relation</label>
                    <input
                      type="text"
                      placeholder="e.g. Wife / Son"
                      value={newPatientForm.familyRelation}
                      onChange={(e) =>
                        setNewPatientForm({ ...newPatientForm, familyRelation: e.target.value })
                      }
                      className="w-full p-2.5 border border-line rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block text-zinc-700 mb-1">Phone</label>
                    <input
                      type="tel"
                      placeholder="+91 98765 43210"
                      value={newPatientForm.familyPhone}
                      onChange={(e) =>
                        setNewPatientForm({ ...newPatientForm, familyPhone: e.target.value })
                      }
                      className="w-full p-2.5 border border-line rounded-xl"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 p-3 bg-zinc-50 rounded-xl border border-zinc-200">
                  <input
                    type="checkbox"
                    id="consent"
                    required
                    checked={newPatientForm.patientConsented}
                    onChange={(e) =>
                      setNewPatientForm({ ...newPatientForm, patientConsented: e.target.checked })
                    }
                    className="w-4 h-4 text-brand rounded cursor-pointer"
                  />
                  <label htmlFor="consent" className="text-zinc-800 font-semibold cursor-pointer">
                    Patient has given explicit informed consent for CareLoop follow-up with their
                    treating physician.
                  </label>
                </div>

                {/* Past Medical History / Known Allergies */}
                <div>
                  <label className="font-semibold block text-zinc-700 mb-1">
                    Past Medical History / Known Allergies (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={newPatientForm.medicalHistoryText}
                    onChange={(e) =>
                      setNewPatientForm({ ...newPatientForm, medicalHistoryText: e.target.value })
                    }
                    placeholder="e.g. Diagnosed with hypertension 5 yrs ago, Sulfa allergy, prior appendectomy..."
                    className="w-full p-2.5 bg-white border border-line rounded-xl focus:outline-brand"
                  />
                </div>

                {/* Prescription Free Text Box & Parsing */}
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-zinc-800 block">
                      Prescription Free-Text Lines (One per medicine)
                    </label>
                    <button
                      type="button"
                      disabled={isParsing}
                      onClick={handleParsePrescription}
                      className="px-3 py-1.5 bg-brand text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 hover:bg-brand-strong cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isParsing ? "Parsing lines..." : "Parse Prescription Lines"}</span>
                    </button>
                  </div>

                  <textarea
                    rows={3}
                    value={newPatientForm.prescriptionText}
                    onChange={(e) =>
                      setNewPatientForm({ ...newPatientForm, prescriptionText: e.target.value })
                    }
                    placeholder="e.g.&#10;Amlodipine 5 mg OD at dinner&#10;Telmisartan 40 mg OD 7 am"
                    className="w-full p-3 font-mono text-xs border border-line rounded-xl bg-zinc-50 focus:outline-brand"
                  />

                  {/* Parsed Preview Table */}
                  {parsedMeds.length > 0 && (
                    <div className="mt-3 p-3 bg-surface/60 border border-brand/30 rounded-xl">
                      <div className="text-xs font-bold text-brand mb-2 flex items-center gap-1">
                        <Check className="w-4 h-4" />
                        <span>Parsed Schedule (Doctor Confirmation Required)</span>
                      </div>
                      <div className="divide-y divide-zinc-200">
                        {parsedMeds.map((m, idx) => (
                          <div key={idx} className="py-2 flex items-center justify-between text-xs">
                            <div>
                              <strong className="text-ink">
                                {m.name} {m.dose}
                              </strong>
                              <span className="text-zinc-500 ml-2">
                                ({m.frequency} &bull; {m.timing})
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-zinc-400">&quot;{m.rawText}&quot;</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Submit button */}
                <div className="pt-4 border-t border-line">
                  <button
                    type="submit"
                    className="w-full py-3 bg-brand hover:bg-brand-strong text-white rounded-xl font-bold text-sm shadow-md transition cursor-pointer flex items-center justify-center gap-2"
                  >
                    <span>Save Patient &amp; Generate Join Code / QR</span>
                  </button>
                </div>
              </form>

              {/* Created Result Modal */}
              {createdResult && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
                  <div className="glass rounded-3xl p-6 max-w-md w-full text-center border border-line shadow-2xl animate-in zoom-in-95">
                    <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 mx-auto flex items-center justify-center mb-3">
                      <CheckCircle className="w-6 h-6" />
                    </div>
                    <h3 className="text-xl font-bold text-ink">Patient Enrolled!</h3>
                    <p className="text-xs text-zinc-600 mb-4">
                      Share this Join Code or QR with <strong>{createdResult.patient.name}</strong> so
                      they can open their personal CareLoop portal in{" "}
                      <strong>{createdResult.patient.language}</strong>.
                    </p>

                    <div className="bg-surface p-4 rounded-2xl border border-line my-4 inline-block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={createdResult.qrDataUrl}
                        alt="Join Code QR"
                        className="w-48 h-48 mx-auto rounded-xl"
                      />
                      <div className="mt-3 font-mono font-bold text-xl text-brand tracking-widest">
                        {createdResult.patient.joinCode}
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        Patient Join Code (6 Characters)
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setCreatedResult(null);
                        setActiveTab("triage");
                      }}
                      className="w-full py-2.5 bg-brand text-white rounded-xl text-sm font-semibold cursor-pointer"
                    >
                      Done &bull; Return to Queue
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Patient Profile Modal */}
      {selectedPatient && (
        <PatientProfileModal
          key={`${selectedPatient.id}-${profileTab}`}
          patient={selectedPatient}
          initialTab={profileTab}
          onClose={() => {
            setSelectedPatient(null);
            setProfileTab("messages");
          }}
        />
      )}

      {/* Morning Summary Modal from Daily Round */}
      {showDailyRoundModal && morningSummary && (
        <MorningSummaryModal
          summary={morningSummary}
          onClose={() => setShowDailyRoundModal(false)}
          onSelectPatient={(patientId) => {
            const p = patients.find((pt) => pt.id === patientId);
            if (p) {
              handleOpenPatientProfile(p);
            }
          }}
        />
      )}

      {/* About CareLoop Modal */}
      {showAboutModal && (
        <AboutModal
          isOpen={showAboutModal}
          onClose={() => setShowAboutModal(false)}
          onResetDemo={handleResetDemo}
        />
      )}
    </div>
  );
}

function ActivityIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.48 12H2" />
    </svg>
  );
}
