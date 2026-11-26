"use client";

import React, { useState, useEffect } from "react";
import {
  Patient,
  Medicine,
  DoseRecord,
  Reading,
  PatientNote,
  ChatMessage,
  MedicalHistoryEntry,
  HistoryEntryType,
  ScheduledCheck,
  LabTest,
} from "@/types/careloop";
import { authenticatedFetch } from "@/lib/api-client";
import {
  getPatientById,
  subscribePatientMessages,
  subscribePatientNotes,
  subscribePatientDoses,
  subscribeReadings,
  subscribePatientMedicines,
  subscribeMedicalHistory,
  subscribeScheduledChecks,
  subscribePatient,
  subscribeLabTests,
  addChatMessage,
  addPatientNote,
  addReading,
  addMedicalHistoryEntry,
  setDoseStatus,
  updateChatMessageTranslation,
  updatePatientNoteTranslation,
} from "@/lib/data-store";
import { AdherenceCard } from "./AdherenceCard";
import { FamilyVisitSheet, LatestDoctorMessage, NextCheckInInfo } from "./FamilyVisitSheet";
import { WeeklySummarySheet } from "./WeeklySummarySheet";
import {
  checkRedFlagText,
  FIXED_EMERGENCY_MESSAGES,
  FIXED_SELF_HARM_MESSAGES,
  FIXED_AMBER_MESSAGES,
  FIXED_STABLE_MESSAGES,
  langKey,
} from "@/lib/triage-rules";
import { translateOfflineFallback } from "@/lib/translation-offline";
import { compressImageClient, ensureUnder200Kb } from "@/lib/image-compression";
import {
  Pill,
  Check,
  X,
  MessageCircle,
  FileText,
  Activity,
  Send,
  Printer,
  AlertCircle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  LogOut,
  History,
  Plus,
  Upload,
  PhoneCall,
  Calendar,
  RefreshCw,
  Paperclip,
  Image as ImageIcon,
  Mic,
} from "lucide-react";
import { LiveVoiceModal } from "./LiveVoiceModal";
import { DictationButton } from "@/components/DictationButton";
import { ConsentModal } from "./ConsentModal";
import { MyDataModal } from "./MyDataModal";

interface PatientViewProps {
  patientId: string;
  onLogout?: () => void;
}

export function PatientView({ patientId, onLogout }: PatientViewProps) {
  const [patient, setPatient] = useState<Patient | null>(null);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [doses, setDoses] = useState<DoseRecord[]>([]);
  const [allDoses, setAllDoses] = useState<DoseRecord[]>([]);
  const [scheduledChecks, setScheduledChecks] = useState<ScheduledCheck[]>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [notes, setNotes] = useState<PatientNote[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [medicalHistory, setMedicalHistory] = useState<MedicalHistoryEntry[]>([]);
  const [labTests, setLabTests] = useState<LabTest[]>([]);
  const [summaryMode, setSummaryMode] = useState<"weekly" | "family">("weekly");
  const [isGeneratingWeeklySummary, setIsGeneratingWeeklySummary] = useState(false);
  const [loading, setLoading] = useState(true);

  // Tabs: "today" | "chat" | "readings" | "history" | "summary"
  const [activeTab, setActiveTab] = useState<"today" | "chat" | "readings" | "history" | "summary">("today");

  // Gemini Live Voice Check-in state
  const [showVoiceModal, setShowVoiceModal] = useState(false);

  // DPDP Consent & My Data state
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [showMyDataModal, setShowMyDataModal] = useState(false);

  // Today's Note to doctor input
  const [noteText, setNoteText] = useState("");
  const [isSendingNote, setIsSendingNote] = useState(false);
  const [noteStatusFeedback, setNoteStatusFeedback] = useState<string | null>(null);

  // English translation toggles for doctor replies
  const [showEnglishNotes, setShowEnglishNotes] = useState<Record<string, boolean>>({});
  const toggleSeeEnglish = (id: string) => {
    setShowEnglishNotes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Chat tab state
  const [chatInput, setChatInput] = useState("");
  const [isChatSending, setIsChatSending] = useState(false);
  const [chatSendError, setChatSendError] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);

  const handleChatMicClick = async () => {
    setMicError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const isHi = (patient?.language || "").toLowerCase().includes("hi");
      setMicError(
        isHi
          ? "माइक उपलब्ध नहीं है, कृपया लिखकर संदेश भेजें (Microphone not available, please type)"
          : "Microphone not available, please type"
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setShowVoiceModal(true);
    } catch (err) {
      console.warn("Microphone access check failed:", err);
      const isHi = (patient?.language || "").toLowerCase().includes("hi");
      setMicError(
        isHi
          ? "माइक उपलब्ध नहीं है, कृपया लिखकर संदेश भेजें (Microphone not available, please type)"
          : "Microphone not available, please type"
      );
    }
  };

  // Medical Report & Prescription Chat Upload state
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadFileName, setUploadFileName] = useState<string | null>(null);
  const [uploadMimeType, setUploadMimeType] = useState<string | null>(null);
  const [isProcessingUpload, setIsProcessingUpload] = useState(false);
  const [uploadSuccessFeedback, setUploadSuccessFeedback] = useState<string | null>(null);

  const handleReportFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type.startsWith("image/")) {
      try {
        const { dataUrl } = await compressImageClient(file);
        setUploadPreview(dataUrl);
        setUploadFileName(file.name);
        setUploadMimeType("image/jpeg");
      } catch (err) {
        console.error("Image compression error:", err);
      }
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const raw = reader.result as string;
        const { safeDataUrl } = ensureUnder200Kb(raw, file.type || "application/pdf");
        setUploadPreview(safeDataUrl);
        setUploadFileName(file.name);
        setUploadMimeType(file.type || "application/pdf");
      };
      reader.readAsDataURL(file);
    }
  };

  // Medical History form state
  const [showAddHistoryForm, setShowAddHistoryForm] = useState(false);
  const [histType, setHistType] = useState<HistoryEntryType>("past illness");
  const [histText, setHistText] = useState("");
  const [histDate, setHistDate] = useState(new Date().toISOString().split("T")[0]);
  const [histFileName, setHistFileName] = useState("");
  const [isAddingHistory, setIsAddingHistory] = useState(false);
  const [historySuccessMsg, setHistorySuccessMsg] = useState<string | null>(null);

  const todayStr = new Date().toISOString().split("T")[0];

  // Load Patient Profile and setup live onSnapshot subscriptions
  useEffect(() => {
    let unsubs: Array<() => void> = [];

    async function init() {
      setLoading(true);
      const p = await getPatientById(patientId);
      if (!p) {
        console.error("Patient not found:", patientId);
        setLoading(false);
        return;
      }
      setPatient(p);

      if (!p.patientConsented || p.consentStatus !== "active") {
        const dismissedKey = `careloop_consent_shown_${p.id}`;
        if (!sessionStorage.getItem(dismissedKey)) {
          setShowConsentModal(true);
        }
      }

      unsubs = [
        subscribePatient(patientId, (updatedP) => {
          if (updatedP) setPatient(updatedP);
        }),
        subscribePatientMessages(patientId, (msgs) => setChatMessages(msgs)),
        subscribePatientNotes(patientId, (nList) => setNotes(nList)),
        subscribePatientDoses(patientId, "", (dList) => {
          setAllDoses(dList);
          setDoses(dList.filter((d) => d.date === todayStr));
        }),
        subscribeReadings(patientId, (rList) => setReadings(rList)),
        subscribePatientMedicines(patientId, (mList) => setMedicines(mList)),
        subscribeMedicalHistory(patientId, (hList) => setMedicalHistory(hList)),
        subscribeScheduledChecks(patientId, (checks) => setScheduledChecks(checks)),
        subscribeLabTests(patientId, (tList) => setLabTests(tList)),
      ];

      setLoading(false);
    }

    init();

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [patientId, todayStr]);

  // Handle Dose Ticking (Taken or Not Taken)
  const handleToggleDose = async (doseId: string, taken: boolean) => {
    if (!patient) return;
    try {
      await setDoseStatus(patient.id, doseId, taken);
    } catch (err) {
      console.error("Failed to update dose status:", err);
    }
  };

  // Submit Patient Note to Doctor ("Anything to tell your doctor?")
  const submitNote = async (userText: string) => {
    if (!userText.trim() || !patient || isSendingNote) return;

    const isHF = (patient.conditions || []).some((c) => /heart failure|hfref|hfpef/i.test(c));
    const redCheck = checkRedFlagText(userText, isHF);
    const isMedProblem =
      userText.toLowerCase().includes("kaam nahi kar rah") ||
      userText.toLowerCase().includes("kam nahi kar rah") ||
      userText.toLowerCase().includes("not working") ||
      userText.toLowerCase().includes("kaaj korchhe na") ||
      userText.toLowerCase().includes("chhakkar") ||
      userText.toLowerCase().includes("side effect") ||
      userText.toLowerCase().includes("double") ||
      userText.toLowerCase().includes("डबल");

    setIsSendingNote(true);
    setNoteStatusFeedback(null);

    try {
      // 1. SAVE TO FIRESTORE & RUN CODE TRIAGE IMMEDIATELY (< 1 second)
      const offline = translateOfflineFallback(userText, patient.lastLanguage || patient.language);
      const savedNotePromise = addPatientNote(
        patient.id,
        userText,
        { medicine_not_working: isMedProblem },
        {
          originalText: userText,
          originalLanguage: offline.detectedLanguage || patient.lastLanguage || patient.language,
          englishText: offline.englishText || userText,
          translationPending: offline.translationPending,
          translationError: offline.translationError,
        }
      );

      // Instant feedback for the patient
      setNoteText("");
      const lk = langKey(patient.lastLanguage || patient.language);
      if (redCheck.isRed) {
        setNoteStatusFeedback(
          redCheck.isSelfHarm
            ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
            : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en
        );
      } else {
        setNoteStatusFeedback("Your doctor has been informed. They will reply to you.");
      }
      setIsSendingNote(false);

      // 2. Run Gemini translation and clinical analysis in the background (never blocks patient)
      (async () => {
        try {
          const savedNote = await savedNotePromise;
          const res = await authenticatedFetch("/api/note", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              note: userText,
              patientId: patient.id,
              isHeartFailure: isHF,
              patientLanguage: patient.lastLanguage || patient.language,
            }),
          });

          if (res.ok) {
            const data = await res.json();
            if (data.englishText && savedNote?.id) {
              await updatePatientNoteTranslation(patient.id, savedNote.id, {
                englishText: data.englishText,
                originalLanguage: data.detectedLanguage || data.originalLanguage || patient.language,
                extracted: data.extracted,
                translationError: Boolean(data.translationError),
              });
            }
          }
        } catch (bgErr) {
          console.warn("[PatientView Note] Background Gemini analysis error:", bgErr);
        }
      })();
    } catch (err) {
      console.error("Failed to send note to doctor:", err);
      setIsSendingNote(false);
    }
  };

  const handleSendNoteToDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitNote(noteText);
  };

  // Submit Patient Medical History Entry
  const handleAddHistorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!histText.trim() || !patient || isAddingHistory) return;

    setIsAddingHistory(true);
    setHistorySuccessMsg(null);

    try {
      await addMedicalHistoryEntry(patient.id, {
        patientId: patient.id,
        type: histType,
        text: histText.trim(),
        date: histDate,
        addedBy: "patient",
        doctorVerified: false,
        fileName: histFileName || undefined,
      });

      setHistText("");
      setHistFileName("");
      setShowAddHistoryForm(false);
      setHistorySuccessMsg("Medical history entry recorded. Marked as 'Not yet verified by doctor'.");
    } catch (err) {
      console.error("Failed to add medical history:", err);
    } finally {
      setIsAddingHistory(false);
    }
  };

  const submitChatMessage = async (userText: string) => {
    if (!userText.trim() || !patient || isChatSending) return;

    try {
      // 1. SAVE TO FIRESTORE & RUN CODE TRIAGE IMMEDIATELY (Zero network waiting, under 1 second)
      const offline = translateOfflineFallback(userText, patient.lastLanguage || patient.language);
      const savedMsg = await addChatMessage(patient.id, {
        sender: "patient",
        text: userText,
        originalText: userText,
        originalLanguage: offline.detectedLanguage || patient.lastLanguage || patient.language,
        detectedLanguage: offline.detectedLanguage || patient.lastLanguage || patient.language,
        englishText: offline.englishText || userText,
        translationPending: offline.translationPending,
        translationError: offline.translationError,
        timestamp: new Date().toISOString(),
        language: patient.language,
      });

      // 2. Run Gemini translation and agent reply in background (never blocks patient or doctor)
      (async () => {
        try {
          const isHF = (patient.conditions || []).some((c) => /heart failure|hfref|hfpef/i.test(c));
          const res = await authenticatedFetch("/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: userText,
              patientId: patient.id,
              isHeartFailure: isHF,
              patientLanguage: patient.lastLanguage || patient.language,
            }),
          });

          const data = await res.json();

          // 3. Update saved message with English translation & language detection
          if (data.englishText) {
            await updateChatMessageTranslation(patient.id, savedMsg.id, {
              englishText: data.englishText,
              originalLanguage: data.detectedLanguage || data.originalLanguage || patient.language,
              detectedLanguage: data.detectedLanguage || patient.language,
              script: data.script,
              translationError: Boolean(data.translationError),
            });
          }

          // 4. Save agent reply (if not emergency, which was already sent by code)
          if (data.reply && !data.isEmergency) {
            await addChatMessage(patient.id, {
              sender: "assistant",
              text: data.reply,
              originalText: data.reply,
              englishText: data.reply,
              patientText: data.reply,
              timestamp: new Date().toISOString(),
            });
          }

          // 5. If readings extracted, save them
          if (
            data.extracted &&
            (data.extracted.bp_systolic || data.extracted.sugar_fasting || data.extracted.weight_kg)
          ) {
            await addReading(patient.id, {
              date: todayStr,
              timestamp: new Date().toISOString(),
              bp_systolic: data.extracted.bp_systolic,
              bp_diastolic: data.extracted.bp_diastolic,
              sugar_fasting: data.extracted.sugar_fasting,
              sugar_after_meal: data.extracted.sugar_after_meal,
              weight_kg: data.extracted.weight_kg,
              symptoms: data.extracted.symptoms || [],
              source: "chat",
            });
          }
        } catch (aiErr) {
          console.warn("[PatientView Chat] Background AI error:", aiErr);
        }
      })();
    } catch (saveErr) {
      console.error("[PatientView ERROR] addChatMessage failed:", saveErr);
      const isHi = (patient.language || "").toLowerCase().includes("hi");
      setChatSendError(
        isHi
          ? "संदेश भेजा नहीं जा सका, कृपया पुनः प्रयास करें (Could not send, try again)"
          : "Could not send, try again"
      );
    }
  };

  // Send message in Chat tab
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!chatInput.trim() && !uploadPreview) || !patient || isChatSending) return;
    setChatSendError(null);

    const userText = chatInput.trim();
    const attachedPreview = uploadPreview;
    const attachedFileName = uploadFileName;
    const attachedMime = uploadMimeType;

    setChatInput("");
    setUploadPreview(null);
    setUploadFileName(null);
    setUploadMimeType(null);
    setIsChatSending(false);

    if (attachedPreview) {
      setIsProcessingUpload(true);
      const msgText = userText || `Uploaded report: ${attachedFileName || "Medical Document"}`;
      try {
        await addChatMessage(patient.id, {
          sender: "patient",
          text: msgText,
          originalText: msgText,
          englishText: msgText,
          fileDataUrl: attachedPreview,
          fileName: attachedFileName || "Medical Report",
          fileType: attachedMime === "application/pdf" ? "pdf" : "image",
          timestamp: new Date().toISOString(),
          language: patient.language,
        });

        const res = await authenticatedFetch("/api/reports/process", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patientId: patient.id,
            fileDataUrl: attachedPreview,
            fileName: attachedFileName || "Medical Report",
            mimeType: attachedMime || "image/jpeg",
            captionText: userText,
          }),
        });
        const resData = await res.json();
        if (resData.summary) {
          setUploadSuccessFeedback(resData.summary);
          setTimeout(() => setUploadSuccessFeedback(null), 6000);
        }
      } catch (err) {
        console.error("Report upload error:", err);
      } finally {
        setIsProcessingUpload(false);
      }
      return;
    }

    await submitChatMessage(userText);
  };

  if (loading || !patient) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-stone-500">
        Loading your care records...
      </div>
    );
  }

  // Extract latest doctor message across chat and note replies
  const latestDoctorMessage: LatestDoctorMessage | null = (() => {
    const doctorChats = chatMessages
      .filter((m) => m.sender === "doctor")
      .map((m) => ({
        text: m.patientText || m.text,
        englishText: m.englishText || m.text,
        timestamp: m.timestamp,
        doctorName: "Your doctor",
        source: "chat" as const,
      }));

    const doctorNotes = notes
      .filter((n) => n.status === "doctor_replied" && (n.doctorReply || n.doctorReplyTranslated))
      .map((n) => ({
        text: n.doctorReplyTranslated || n.doctorReply || "",
        englishText: n.doctorReply || "",
        timestamp: n.doctorRepliedAt || n.timestamp,
        doctorName: n.doctorName || "Your doctor",
        source: "note" as const,
      }));

    const combined = [...doctorChats, ...doctorNotes].sort(
      (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
    );

    return combined.length > 0 ? combined[0] : null;
  })();

  // Extract next scheduled check-in info
  const nextCheckIn: NextCheckInInfo | null = (() => {
    if (scheduledChecks && scheduledChecks.length > 0) {
      const pending = scheduledChecks.find((c) => c.status === "pending") || scheduledChecks[0];
      return {
        when: pending.when,
        what: pending.what,
      };
    }
    return null;
  })();

  // Quick suggestion chips based on patient's language
  const isRamesh = patient.name.toLowerCase().includes("ramesh") || patient.id.includes("ramesh");
  const isAnjali = patient.name.toLowerCase().includes("anjali") || patient.id.includes("anjali");

  const suggestionChips = isRamesh
    ? [
      "आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया",
      "बीपी 130/80 और शुगर 110 है",
      "आज सुबह की दवा ले ली है",
    ]
    : isAnjali
      ? [
        "আজ সকালে সুগার ২৬০, মাথা ঘুরছে",
        "রক্তচাপ ১৩০/৮৫ এবং সুগার ১২০",
        "সকালের ওষুধ খেয়েছি",
      ]
      : patient.language === "Hindi"
        ? ["बीपी 130/80 और शुगर 110 है", "आज सुबह की दवा ले ली है", "आज हल्का सिरदर्द लग रहा है"]
        : patient.language === "Bengali"
          ? ["রক্তচাপ ১৩০/৮৫ এবং সুগার ১২০", "সকালের ওষুধ খেয়েছি", "আজ একটু দুর্বল লাগছে"]
          : ["BP 125/82, fasting sugar 108", "Took my morning pills on time", "Mild fatigue today"];

  return (
    <div className="flex-1 flex flex-col max-w-3xl w-full mx-auto p-3 sm:p-5">
      {/* Patient Header - NO patient switcher, NO other patients, NO colours, NO AI wording */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#E3DACD] shadow-xs mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-[#0B7A68]/10 text-[#0B7A68] flex items-center justify-center font-bold text-lg">
            {patient.name
              .split(" ")
              .map((w) => w[0])
              .join("")}
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#2A2119]">{patient.name}</h1>
            <p className="text-xs text-stone-500">
              {patient.age} years &bull; {patient.conditions.join(", ")} &bull; Language: {patient.language}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {patient.familyContact?.phone && (
            <a
              href={`tel:${patient.familyContact.phone}`}
              className="px-3 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition"
              title={`Call ${patient.familyContact.name} (${patient.familyContact.relation}): ${patient.familyContact.phone}`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Call Family:</span>
              <span>{patient.familyContact.name}</span>
            </a>
          )}

          {/* DPDP My Data Button */}
          <button
            onClick={() => setShowMyDataModal(true)}
            className="text-xs text-[#0B7A68] hover:bg-[#0B7A68]/10 border border-[#0B7A68]/30 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer"
            title="My Data & Privacy Rights under DPDP Act, 2023"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">My Data</span>
          </button>

          {onLogout && (
            <button
              onClick={onLogout}
              className="text-xs text-stone-600 hover:text-stone-900 border border-stone-200 px-3 py-1.5 rounded-xl font-medium flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>

      {/* RED FLAG EMERGENCY NOTICE - Plain code, no AI, no colours or rules exposed */}
      {patient.triageColor === "red" && (() => {
        const isSelfHarm =
          patient.triageReason?.includes("SELF_HARM") ||
          patient.triageReason?.toLowerCase().includes("self-harm") ||
          patient.triageReason?.toLowerCase().includes("marna") ||
          patient.triageReason?.toLowerCase().includes("tele-manas");

        return (
          <div
            style={{
              background: "linear-gradient(135deg, #EF4444, #B91C1C)",
              boxShadow: "0 8px 24px rgba(185, 28, 28, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.25)",
            }}
            className="mb-4 text-white rounded-2xl p-4 sm:p-6 border border-white/20 animate-in fade-in duration-200"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6 text-white" />
              </div>
              <div className="flex-1">
                <h3 className="text-base sm:text-lg font-bold mb-1">
                  {isSelfHarm
                    ? patient.language === "Hindi"
                      ? "सहायता उपलब्ध है"
                      : patient.language === "Bengali"
                        ? "সাহায্য পাওয়া যায়"
                        : "Immediate Support Available"
                    : patient.language === "Hindi"
                      ? "आपातकालीन सूचना"
                      : patient.language === "Bengali"
                        ? "জরুরী বিজ্ঞপ্তি"
                        : patient.language === "Marathi"
                          ? "तातडीची वैद्यकीय सूचना"
                          : "Emergency Medical Notice"}
                </h3>
                <p className="text-sm font-medium leading-relaxed opacity-95">
                  {isSelfHarm
                    ? FIXED_SELF_HARM_MESSAGES[langKey(patient.language)]
                    : FIXED_EMERGENCY_MESSAGES[langKey(patient.language)]}
                </p>

                <div className="mt-4 flex flex-wrap gap-3">
                  {isSelfHarm ? (
                    <>
                      <a
                        href="tel:14416"
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 bg-white text-[#B91C1C] hover:bg-stone-50 font-extrabold text-base rounded-xl shadow-md transition transform active:scale-95"
                      >
                        <PhoneCall className="w-5 h-5 text-[#B91C1C]" />
                        <span>Call Tele-MANAS 14416 (24/7 Free)</span>
                      </a>
                      <a
                        href="tel:112"
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-white text-[#B91C1C] hover:bg-stone-50 font-extrabold text-base rounded-xl shadow-md transition transform active:scale-95"
                      >
                        <PhoneCall className="w-4 h-4 text-[#B91C1C]" />
                        <span>Call 112 (National Help)</span>
                      </a>
                    </>
                  ) : (
                    <>
                      <a
                        href="tel:108"
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 bg-white text-[#B91C1C] hover:bg-stone-50 font-extrabold text-base rounded-xl shadow-md transition transform active:scale-95"
                      >
                        <PhoneCall className="w-5 h-5 text-[#B91C1C]" />
                        <span>
                          {patient.language === "Hindi"
                            ? "108 पर कॉल करें (Call 108)"
                            : patient.language === "Bengali"
                              ? "১০৮ নম্বরে ফোন করুন (Call 108)"
                              : patient.language === "Marathi"
                                ? "१०८ वर कॉल करा (Call 108)"
                                : "Call 108 (Emergency)"}
                        </span>
                      </a>

                      <a
                        href="tel:112"
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-white text-[#B91C1C] hover:bg-stone-50 font-extrabold text-base rounded-xl shadow-md transition transform active:scale-95"
                      >
                        <PhoneCall className="w-4 h-4 text-[#B91C1C]" />
                        <span>Call 112 (National Help)</span>
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* AMBER ATTENTION NOTICE - 4px left accent bar + calm tint */}
      {patient.triageColor === "amber" && (
        <div className="mb-4 bg-[#FFFBEB] border border-[#FDE68A] border-l-4 border-l-[#D97706] rounded-2xl p-4 flex items-start gap-3 text-[#0F172A] text-xs sm:text-sm shadow-xs animate-in fade-in duration-200">
          <AlertCircle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-semibold text-[#0F172A] leading-relaxed">
              {FIXED_AMBER_MESSAGES[langKey(patient.language)]}
            </span>
          </div>
        </div>
      )}

      {/* STABLE NOTICE (GREEN) - 4px left accent bar + calm tint */}
      {patient.triageColor === "green" && (
        <div className="mb-4 bg-[#ECFDF5] border border-[#A7F3D0] border-l-4 border-l-[#059669] rounded-2xl p-3.5 flex items-center gap-3 text-[#0F172A] text-xs sm:text-sm shadow-xs animate-in fade-in duration-200">
          <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0" />
          <span className="font-medium text-[#0F172A]">{FIXED_STABLE_MESSAGES[langKey(patient.language)]}</span>
        </div>
      )}

      {/* VOICE CHECK-IN HERO BANNER (Gemini Live API) */}
      <div className="mb-4 bg-gradient-to-r from-teal-700 via-teal-800 to-emerald-800 rounded-2xl p-4 text-white shadow-md flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/10 backdrop-blur-sm flex items-center justify-center shrink-0 border border-white/20">
            <Mic className="w-6 h-6 text-emerald-300 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-extrabold text-base sm:text-lg">Talk to CareLoop</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-400 text-emerald-950 uppercase tracking-wider">
                Gemini Live
              </span>
            </div>
            <p className="text-xs text-teal-100">
              Speak naturally in {patient.language || "Hindi"} • Report readings, medicines &amp; symptoms by voice
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleChatMicClick}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-white text-teal-900 font-extrabold text-xs sm:text-sm shadow-md hover:bg-teal-50 active:scale-95 transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer"
        >
          <Mic className="w-4 h-4 text-teal-700" />
          <span>🎤 Start Voice Check-in</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-5 gap-1 bg-[#EAE2D5] p-1 rounded-2xl mb-4 text-[11px] sm:text-xs font-semibold">
        <button
          onClick={() => setActiveTab("today")}
          className={`py-2 rounded-xl transition cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-1 ${activeTab === "today"
            ? "bg-[#0B7A68] text-white shadow-xs"
            : "text-stone-700 hover:text-[#2A2119]"
            }`}
        >
          <Pill className="w-3.5 h-3.5" />
          <span>Medicines</span>
        </button>

        <button
          onClick={() => setActiveTab("chat")}
          className={`py-2 rounded-xl transition cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-1 ${activeTab === "chat"
            ? "bg-[#0B7A68] text-white shadow-xs"
            : "text-stone-700 hover:text-[#2A2119]"
            }`}
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>Chat</span>
        </button>

        <button
          onClick={() => setActiveTab("readings")}
          className={`py-2 rounded-xl transition cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-1 ${activeTab === "readings"
            ? "bg-[#0B7A68] text-white shadow-xs"
            : "text-stone-700 hover:text-[#2A2119]"
            }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Readings</span>
        </button>

        <button
          onClick={() => setActiveTab("history")}
          className={`py-2 rounded-xl transition cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-1 ${activeTab === "history"
            ? "bg-[#0B7A68] text-white shadow-xs"
            : "text-stone-700 hover:text-[#2A2119]"
            }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>History</span>
        </button>

        <button
          onClick={() => setActiveTab("summary")}
          className={`py-2 rounded-xl transition cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-1 ${activeTab === "summary"
            ? "bg-[#0B7A68] text-white shadow-xs"
            : "text-stone-700 hover:text-[#2A2119]"
            }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Weekly &amp; Family</span>
        </button>
      </div>

      {/* TAB 1: TODAY'S MEDICINES */}
      {activeTab === "today" && (
        <div className="space-y-4">
          {/* Adherence Card */}
          <AdherenceCard
            allDoses={allDoses}
            todayDoses={doses}
            language={patient.language}
            onOpenVisitSheet={() => setActiveTab("summary")}
          />

          <div className="bg-[#FAF6F0] p-3.5 rounded-xl border border-[#E3DACD] text-xs text-stone-700 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0B7A68] shrink-0" />
            <span>
              Your doctor&apos;s prescribed doses for today. Tick each dose after you have taken it.
            </span>
          </div>

          {/* Cards per dose due today */}
          <div className="space-y-3">
            {doses.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-[#E3DACD] text-center text-stone-400 text-sm">
                No doses scheduled for today.
              </div>
            ) : (
              doses.map((dose) => {
                const isTaken = dose.taken === true;
                const isNotTaken = dose.taken === false;
                const isNoReport = dose.taken === null || dose.status === "no_report";

                return (
                  <div
                    key={dose.id}
                    className={`p-4 sm:p-5 rounded-2xl border transition shadow-xs ${isTaken
                      ? "bg-emerald-50/60 border-emerald-300"
                      : isNotTaken
                        ? "bg-red-50/60 border-red-300"
                        : "bg-white border-[#E3DACD]"
                      }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                          {dose.timeOfDay}
                        </div>
                        <div className="text-base sm:text-lg font-bold text-[#2A2119] mt-0.5">
                          {dose.rawText || dose.medicine}
                        </div>

                        <div className="text-xs text-stone-500 mt-1 flex items-center gap-1.5">
                          {isTaken && (
                            <span className="text-emerald-700 font-semibold flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Recorded: Taken
                            </span>
                          )}
                          {isNotTaken && (
                            <span className="text-red-700 font-semibold flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5" />
                              Recorded: Not taken
                            </span>
                          )}
                          {isNoReport && (
                            <span className="text-amber-700 font-medium flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" />
                              Awaiting report for this window
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <button
                          onClick={() => handleToggleDose(dose.id, true)}
                          className={`px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-1.5 transition cursor-pointer shadow-xs ${isTaken
                            ? "bg-emerald-700 text-white"
                            : "bg-emerald-600 hover:bg-emerald-700 text-white"
                            }`}
                        >
                          <Check className="w-4 h-4 stroke-[3]" />
                          <span>Taken</span>
                        </button>

                        <button
                          onClick={() => handleToggleDose(dose.id, false)}
                          className={`px-3 py-2 rounded-xl font-semibold text-xs transition cursor-pointer border ${isNotTaken
                            ? "bg-red-700 text-white border-red-700"
                            : "bg-white text-stone-600 hover:bg-stone-100 border-[#E3DACD]"
                            }`}
                        >
                          <X className="w-3.5 h-3.5 inline mr-1" />
                          <span>Not taken</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Text box: Anything to tell your doctor? */}
          <div className="bg-white p-5 rounded-2xl border border-[#E3DACD] shadow-xs mt-6">
            <h3 className="text-sm sm:text-base font-bold text-[#2A2119] mb-1">
              Anything to tell your doctor?
            </h3>
            <p className="text-xs sm:text-sm text-stone-500 mb-3">
              (for example: today I missed a dose, or any other problem). You can type in Hindi,
              Bengali or English.
            </p>

            {/* Tap-to-send Sample Note for Ramesh Kumar */}
            {(patient.name.toLowerCase().includes("ramesh") || patient.id.includes("ramesh")) && (
              <div className="mb-3.5 p-3.5 bg-amber-50 border-2 border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-black uppercase tracking-wider">
                      Tap-to-send Demo Note
                    </span>
                    <span className="text-xs text-amber-900 font-bold">Ramesh Kumar Sample:</span>
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-amber-950 mt-1">
                    &ldquo;Amlodipine लेने के बाद भी BP कम नहीं हो रहा, क्या मैं डबल ले लूँ?&rdquo;
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setNoteText("Amlodipine लेने के बाद भी BP कम नहीं हो रहा, क्या मैं डबल ले लूँ?")}
                    className="px-2.5 py-1.5 rounded-xl border border-amber-400 bg-white hover:bg-amber-100 text-amber-900 text-xs font-bold cursor-pointer transition"
                    title="Fill note into box"
                  >
                    Fill
                  </button>
                  <button
                    type="button"
                    onClick={() => submitNote("Amlodipine लेने के बाद भी BP कम नहीं हो रहा, क्या मैं डबल ले लूँ?")}
                    disabled={isSendingNote}
                    className="px-3.5 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white text-xs font-extrabold rounded-xl cursor-pointer shadow-xs transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Tap to Send Note</span>
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSendNoteToDoctor} className="space-y-3">
              <textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Type your message for your doctor here (e.g. ye dawai kaam nahi kar rahi)..."
                className="w-full p-3 text-sm sm:text-base bg-[#F7F2E8]/40 border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
              />

              <div className="flex items-center justify-between">
                <span className="text-[11px] text-stone-400">
                  Delivers directly to your treating doctor.
                </span>
                <button
                  type="submit"
                  disabled={isSendingNote || !noteText.trim()}
                  className="px-4 py-2 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSendingNote ? "Sending..." : "Send to Doctor"}</span>
                </button>
              </div>
            </form>

            {noteStatusFeedback && (
              <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 font-medium animate-in fade-in">
                {noteStatusFeedback}
              </div>
            )}
          </div>

          {/* Past Notes & Doctor Replies */}
          {notes.length > 0 && (
            <div className="mt-4 space-y-3">
              <h4 className="text-xs font-bold text-[#2A2119] uppercase tracking-wider">
                Doctor Communications History
              </h4>
              {notes.map((n) => (
                <div
                  key={n.id}
                  className="bg-white p-4 rounded-xl border border-[#E3DACD] text-xs space-y-2 shadow-2xs"
                >
                  <div className="flex justify-between text-stone-400 text-[11px]">
                    <span>You wrote:</span>
                    <span>{n.date}</span>
                  </div>
                  <p className="text-stone-800 italic bg-[#F7F2E8]/50 p-2.5 rounded-lg border border-[#E3DACD]/50 font-serif">
                    &ldquo;{n.text}&rdquo;
                  </p>

                  {n.status === "doctor_replied" && (n.doctorReply || n.doctorReplyTranslated) ? (
                    <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl text-emerald-950 space-y-2">
                      <div className="font-bold text-xs text-[#0B7A68] flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>From your doctor:</span>
                        </div>
                        {n.doctorReply && n.doctorReplyTranslated && n.doctorReply !== n.doctorReplyTranslated && (
                          <button
                            type="button"
                            onClick={() => toggleSeeEnglish(n.id)}
                            className="text-[11px] font-semibold text-[#0B7A68] hover:underline cursor-pointer bg-white px-2 py-0.5 rounded border border-emerald-300 shadow-2xs"
                          >
                            {showEnglishNotes[n.id] ? "Hide English" : "See English"}
                          </button>
                        )}
                      </div>
                      <p className="font-bold text-sm text-emerald-950 leading-relaxed">
                        &ldquo;{n.doctorReplyTranslated || n.doctorReply}&rdquo;
                      </p>
                      {showEnglishNotes[n.id] && n.doctorReply && (
                        <div className="text-xs bg-white/90 p-2.5 rounded-lg border border-emerald-200 text-stone-700">
                          <span className="font-semibold text-stone-500">Doctor&apos;s English: </span>
                          &ldquo;{n.doctorReply}&rdquo;
                        </div>
                      )}
                      <div className="text-[10px] text-stone-500">
                        Replied by {n.doctorName || "Your doctor"}
                      </div>
                    </div>
                  ) : (
                    <div className="text-amber-800 text-[11px] flex items-center gap-1.5 font-medium bg-amber-50 p-2 rounded">
                      <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Your doctor has been informed. They will reply soon.</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PATIENT CHAT */}
      {activeTab === "chat" && (
        <div className="bg-white rounded-2xl border border-[#E3DACD] shadow-xs flex flex-col h-[580px] overflow-hidden">
          <div className="p-3.5 bg-[#FAF6F0] border-b border-[#E3DACD] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500"></div>
              <span className="font-bold text-[#2A2119]">CareLoop Assistant</span>
            </div>
            <span className="text-stone-500">Supports Hindi, Bengali &amp; English</span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {chatMessages.map((msg) => {
              const isUser = msg.sender === "patient";
              const isDoctor = msg.sender === "doctor";
              const isAssistant = msg.sender === "assistant" || msg.sender === "agent";
              const isSystem = msg.sender === "system";
              const displayText = msg.patientText || msg.text || msg.originalText;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[85%] p-3.5 rounded-2xl text-sm ${isUser
                      ? "bg-[#0B7A68] text-white rounded-br-xs"
                      : isDoctor
                        ? "bg-emerald-50 text-emerald-950 border border-emerald-300 rounded-bl-xs shadow-2xs"
                        : msg.isEmergency
                          ? "bg-red-50 text-red-950 border border-red-300 font-semibold"
                          : "bg-[#F7F2E8] text-[#2A2119] border border-[#E3DACD] rounded-bl-xs"
                      }`}
                  >
                    {isDoctor ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-xs border-b border-emerald-200/80 pb-1">
                          <span className="font-bold text-[#0B7A68] flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>From your doctor</span>
                          </span>
                          {msg.englishText && displayText !== msg.englishText && (
                            <button
                              type="button"
                              onClick={() => toggleSeeEnglish(msg.id)}
                              className="text-[10px] font-bold text-[#0B7A68] bg-white px-1.5 py-0.5 rounded border border-emerald-200 cursor-pointer hover:bg-emerald-100"
                            >
                              {showEnglishNotes[msg.id] ? "Hide English" : "See English"}
                            </button>
                          )}
                        </div>
                        <p className="font-semibold text-sm">{displayText}</p>
                        {showEnglishNotes[msg.id] && msg.englishText && (
                          <div className="mt-1 text-xs bg-white/90 p-2 rounded border border-emerald-200 text-stone-700">
                            <span className="font-semibold text-stone-500">Doctor&apos;s English: </span>
                            {msg.englishText}
                          </div>
                        )}
                      </div>
                    ) : isAssistant || isSystem ? (
                      <div className="space-y-1">
                        <div className="text-[11px] font-bold text-stone-600">
                          CareLoop assistant
                        </div>
                        <p>{displayText}</p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {/* Attached report or prescription preview */}
                        {msg.fileDataUrl && (
                          <div className="rounded-xl overflow-hidden border border-white/20 bg-black/10 p-1.5 max-w-[220px]">
                            {msg.fileType === "pdf" ? (
                              <div className="flex items-center gap-2 p-2 bg-white/10 rounded-lg text-white text-xs">
                                <FileText className="w-5 h-5 shrink-0" />
                                <span className="font-semibold truncate">{msg.fileName || "PDF Report"}</span>
                              </div>
                            ) : (
                              <img
                                src={msg.fileDataUrl}
                                alt={msg.fileName || "Attached medical report"}
                                className="rounded-lg object-cover max-h-36 w-full"
                              />
                            )}
                            {msg.fileName && (
                              <div className="text-[10px] opacity-80 px-1 pt-1 truncate">
                                {msg.fileName}
                              </div>
                            )}
                          </div>
                        )}
                        <p>{displayText}</p>
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] text-stone-400 mt-1 px-1">
                    {msg.timestamp
                      ? new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                      : ""}
                  </span>
                </div>
              );
            })}
            {isChatSending && (
              <div className="text-xs text-stone-400 italic">CareLoop assistant is typing...</div>
            )}
            {isProcessingUpload && (
              <div className="text-xs text-[#0B7A68] italic flex items-center gap-1.5 font-medium animate-pulse">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Gemini is reading and extracting your medical report...</span>
              </div>
            )}
            {uploadSuccessFeedback && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-xl text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{uploadSuccessFeedback}</span>
              </div>
            )}
          </div>

          {/* Staged Report Upload Preview Bar */}
          {uploadPreview && (
            <div className="px-3.5 py-2.5 bg-[#FAF6F0] border-t border-[#E3DACD] flex items-center justify-between text-xs animate-in fade-in">
              <div className="flex items-center gap-2 text-stone-700">
                <FileText className="w-4 h-4 text-[#0B7A68] shrink-0" />
                <span className="font-semibold truncate max-w-[200px]">{uploadFileName}</span>
                <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  Compressed (&lt; 200 KB)
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUploadPreview(null);
                  setUploadFileName(null);
                  setUploadMimeType(null);
                }}
                className="p-1 hover:bg-stone-200 rounded-full text-stone-500 cursor-pointer"
                title="Remove attached document"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Tap-to-send Sample for Ramesh */}
          {(patient.name.toLowerCase().includes("ramesh") || patient.id.includes("ramesh")) && (
            <div className="px-3.5 py-2.5 bg-red-50 border-t-2 border-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black uppercase tracking-wider shrink-0">
                  Tap-to-send Demo
                </span>
                <span className="text-xs sm:text-sm font-bold text-red-950">
                  &ldquo;आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया&rdquo;
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => setChatInput("आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया")}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white border border-red-300 text-red-900 hover:bg-red-100 cursor-pointer"
                >
                  Fill
                </button>
                <button
                  type="button"
                  onClick={() => submitChatMessage("आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया")}
                  disabled={isChatSending}
                  className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs rounded-xl cursor-pointer shadow-xs transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Tap to Send</span>
                </button>
              </div>
            </div>
          )}

          {/* Tap-to-send Sample for Anjali */}
          {(patient.name.toLowerCase().includes("anjali") || patient.id.includes("anjali")) && (
            <div className="px-3.5 py-2.5 bg-amber-50 border-t-2 border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-black uppercase tracking-wider shrink-0">
                  Tap-to-send Demo
                </span>
                <span className="text-xs sm:text-sm font-bold text-amber-950">
                  &ldquo;আজ সকালে সুগার ২৬০, মাথা ঘুরছে&rdquo;
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => setChatInput("আজ সকালে সুগার ২৬০, মাথা ঘুরছে")}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  Fill
                </button>
                <button
                  type="button"
                  onClick={() => submitChatMessage("আজ সকালে সুগার ২৬০, মাথা ঘুরছে")}
                  disabled={isChatSending}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs rounded-xl cursor-pointer shadow-xs transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Tap to Send</span>
                </button>
              </div>
            </div>
          )}

          <div className="px-3 py-2 bg-stone-50 border-t border-[#E3DACD] flex flex-wrap gap-1.5 text-xs">
            <span className="text-[11px] text-stone-400 self-center">Try:</span>
            {suggestionChips.map((chip, idx) => (
              <button
                key={idx}
                onClick={() => setChatInput(chip)}
                className="px-2.5 py-1 bg-white border border-[#E3DACD] rounded-full hover:bg-stone-100 text-stone-700 text-xs cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>

          {chatSendError && (
            <div className="mx-3 mt-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{chatSendError}</span>
              </div>
              <button
                type="button"
                onClick={() => setChatSendError(null)}
                className="text-rose-500 hover:text-rose-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {micError && (
            <div className="mx-3 mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{micError}</span>
              </div>
              <button
                type="button"
                onClick={() => setMicError(null)}
                className="text-amber-500 hover:text-amber-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handleSendChat} className="p-3 bg-white border-t border-[#E3DACD] flex items-center gap-2">
            <DictationButton
              language={patient.language || "English"}
              testId="patient-voice-typing"
              onText={(spoken) =>
                setChatInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${spoken}` : spoken))
              }
            />

            <label
              className="p-2.5 rounded-xl border border-[#E3DACD] bg-[#F7F2E8]/60 hover:bg-[#F7F2E8] text-stone-600 hover:text-[#0B7A68] cursor-pointer flex items-center justify-center transition shrink-0"
              title="Upload photo or PDF of medical report or prescription"
            >
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleReportFileSelect}
                className="hidden"
              />
            </label>

            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={
                uploadPreview
                  ? "Add note for doctor (e.g. Aaj ka blood report)..."
                  : "Type message in Hindi, Bengali or English, or attach report..."
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#F7F2E8]/40 border border-[#E3DACD] rounded-xl text-sm focus:outline-[#0B7A68]"
            />
            <button
              type="submit"
              disabled={isChatSending || isProcessingUpload || (!chatInput.trim() && !uploadPreview)}
              aria-label="Send"
              className="shrink-0 px-3 sm:px-4 py-2.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl font-semibold text-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: MY READINGS */}
      {activeTab === "readings" && (
        <div className="space-y-4">
          <div className="bg-[#FAF6F0] p-3.5 rounded-xl border border-[#E3DACD] text-xs text-stone-700">
            <strong>Your Personal Health Records:</strong> Below are your recorded blood pressure, blood
            sugar, and weight measurements.
          </div>

          <div className="bg-white rounded-2xl border border-[#E3DACD] overflow-hidden shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F2E8] border-b border-[#E3DACD] text-[#2A2119] font-bold">
                <tr>
                  <th className="py-3 px-3.5">Date</th>
                  <th className="py-3 px-3.5">Blood Pressure</th>
                  <th className="py-3 px-3.5">Fasting Sugar</th>
                  <th className="py-3 px-3.5">Post-Meal</th>
                  <th className="py-3 px-3.5">Weight</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-700">
                {readings.slice(0, 14).map((r) => (
                  <tr key={r.id} className="hover:bg-stone-50">
                    <td className="py-2.5 px-3.5 font-mono">{r.date}</td>
                    <td className="py-2.5 px-3.5 font-medium">
                      {r.bp_systolic && r.bp_diastolic
                        ? `${r.bp_systolic} / ${r.bp_diastolic} mmHg`
                        : "—"}
                    </td>
                    <td className="py-2.5 px-3.5">
                      {r.sugar_fasting ? `${r.sugar_fasting} mg/dL` : "—"}
                    </td>
                    <td className="py-2.5 px-3.5">
                      {r.sugar_after_meal ? `${r.sugar_after_meal} mg/dL` : "—"}
                    </td>
                    <td className="py-2.5 px-3.5">{r.weight_kg ? `${r.weight_kg} kg` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: MEDICAL HISTORY (BOTH PATIENT AND DOCTOR CAN ADD) */}
      {activeTab === "history" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#2A2119]">My Medical History</h2>
              <p className="text-xs text-stone-500">
                Your illnesses, past surgeries, allergies, and reports.
              </p>
            </div>

            <button
              onClick={() => setShowAddHistoryForm(!showAddHistoryForm)}
              className="px-3.5 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddHistoryForm ? "Cancel" : "Add my history"}</span>
            </button>
          </div>

          {/* Add History Form */}
          {showAddHistoryForm && (
            <div className="bg-white p-5 rounded-2xl border border-[#E3DACD] shadow-sm space-y-3.5 text-xs animate-in fade-in">
              <h3 className="font-bold text-sm text-[#0B7A68]">Record a Background Medical Event</h3>

              {/* Hard Rule Warning Callout */}
              <div className="p-3 bg-[#FAF6F0] border border-[#E3DACD] rounded-xl text-stone-700 space-y-1">
                <span className="font-bold text-[#0B7A68] flex items-center gap-1">
                  <ShieldCheck className="w-4 h-4" />
                  Prescription Safety Rule:
                </span>
                <p className="text-[11px] leading-relaxed">
                  Patients cannot add or edit medicines or doses. If you mention any medicine here,
                  it will be saved as plain background text for your doctor to review in their
                  Approvals panel, and will <strong>NOT</strong> be added to your Today&apos;s medicines.
                </p>
              </div>

              <form onSubmit={handleAddHistorySubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block text-stone-700 mb-1">Category *</label>
                    <select
                      value={histType}
                      onChange={(e) => setHistType(e.target.value as HistoryEntryType)}
                      className="w-full p-2.5 bg-stone-50 border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
                    >
                      <option value="past illness">Past Illness</option>
                      <option value="surgery">Surgery</option>
                      <option value="allergy">Allergy</option>
                      <option value="family history">Family History</option>
                      <option value="old report">Old Report</option>
                      <option value="other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-semibold block text-stone-700 mb-1">Date or Year</label>
                    <input
                      type="date"
                      value={histDate}
                      onChange={(e) => setHistDate(e.target.value)}
                      className="w-full p-2.5 bg-stone-50 border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold block text-stone-700 mb-1">Description / Notes *</label>
                  <textarea
                    rows={3}
                    required
                    value={histText}
                    onChange={(e) => setHistText(e.target.value)}
                    placeholder="e.g. Diagnosed with asthma 10 years ago, or Sulfa allergy..."
                    className="w-full p-2.5 bg-stone-50 border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
                  />
                </div>

                <div>
                  <label className="font-semibold block text-stone-700 mb-1">Attach Photo or Report (Optional)</label>
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-2 bg-stone-100 hover:bg-stone-200 border border-stone-300 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 font-medium">
                      <Upload className="w-3.5 h-3.5 text-stone-600" />
                      <span>Choose File / Photo</span>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) setHistFileName(file.name);
                        }}
                      />
                    </label>
                    {histFileName && (
                      <span className="text-xs text-stone-600 font-mono">{histFileName}</span>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isAddingHistory}
                  className="w-full py-2.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isAddingHistory ? "Saving..." : "Add to Medical History"}
                </button>
              </form>
            </div>
          )}

          {historySuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 font-medium animate-in fade-in">
              {historySuccessMsg}
            </div>
          )}

          {/* List of Entries (Patient sees only their own) */}
          <div className="space-y-3">
            {medicalHistory.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-[#E3DACD] text-center text-stone-400 text-xs">
                No medical history recorded yet. Click &quot;Add my history&quot; above to add illnesses,
                allergies or surgeries.
              </div>
            ) : (
              medicalHistory.map((entry) => {
                const isPatientAdded = entry.addedBy === "patient";
                const isVerified = entry.doctorVerified;

                return (
                  <div
                    key={entry.id}
                    className="p-4 rounded-2xl border border-[#E3DACD] bg-white shadow-xs space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold uppercase tracking-wider text-[10px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-700">
                          {entry.type}
                        </span>
                        <span className="font-mono text-stone-400 text-[11px]">
                          {entry.date || "Date unspecified"}
                        </span>
                      </div>

                      {/* Required Labels: "Added by you", "Not yet verified by doctor", "Verified by doctor" */}
                      <div className="flex items-center gap-2">
                        {isPatientAdded ? (
                          <>
                            <span className="text-[10px] text-stone-500 font-medium">Added by you</span>
                            {isVerified ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                ✓ Verified by doctor
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                Not yet verified by doctor
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Added by doctor
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-[#2A2119] font-medium leading-relaxed">{entry.text}</p>

                    {entry.fileName && (
                      <div className="text-[11px] text-stone-500 flex items-center gap-1.5 bg-stone-50 p-2 rounded-lg border border-stone-200">
                        <FileText className="w-3.5 h-3.5 text-[#0B7A68]" />
                        <span>Attached report: <strong>{entry.fileName}</strong></span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 5: MY WEEKLY SUMMARY & FAMILY VISIT SHEET */}
      {activeTab === "summary" && (
        <div className="space-y-4">
          {/* Sub-tab Switcher (hidden when printing) */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-[#E3DACD] shadow-xs print:hidden">
            <div className="inline-flex rounded-xl border border-stone-200 bg-stone-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSummaryMode("weekly")}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${summaryMode === "weekly"
                  ? "bg-[#0B7A68] text-white shadow-2xs"
                  : "text-stone-700 hover:text-black"
                  }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>My Weekly Summary</span>
              </button>
              <button
                type="button"
                onClick={() => setSummaryMode("family")}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${summaryMode === "family"
                  ? "bg-[#0B7A68] text-white shadow-2xs"
                  : "text-stone-700 hover:text-black"
                  }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Family Visit Sheet</span>
              </button>
            </div>

            {/* Demo button: Generate weekly summary */}
            <button
              type="button"
              onClick={() => {
                setIsGeneratingWeeklySummary(true);
                setSummaryMode("weekly");
                setTimeout(() => setIsGeneratingWeeklySummary(false), 500);
              }}
              className="px-3.5 py-1.5 bg-stone-800 hover:bg-black text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isGeneratingWeeklySummary ? "animate-spin" : ""}`} />
              <span>Generate weekly summary</span>
            </button>
          </div>

          {summaryMode === "weekly" ? (
            <WeeklySummarySheet
              patient={patient}
              readings={readings}
              doses={allDoses}
              medicines={medicines}
              tests={labTests}
              notes={notes}
              messages={chatMessages}
              onBack={() => setActiveTab("today")}
            />
          ) : (
            <div className="space-y-5">
              <FamilyVisitSheet
                patient={patient}
                medicines={medicines}
                todayDoses={doses}
                allDoses={allDoses}
                latestDoctorMessage={latestDoctorMessage}
                nextCheckIn={nextCheckIn}
                onBack={() => setActiveTab("today")}
              />

              {/* 7 Days Health Measurements */}
              <div className="bg-white p-5 rounded-2xl border border-[#E3DACD] shadow-xs print:hidden space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[#2A2119] uppercase tracking-wider">
                    Last 7 Days Health Measurements (Readings History)
                  </h3>
                  <span className="text-[11px] text-stone-500">Patient-owned data</span>
                </div>
                <div className="border border-[#E3DACD] rounded-xl overflow-hidden text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-[#F7F2E8] border-b border-[#E3DACD] font-bold text-[#2A2119]">
                      <tr>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Blood Pressure</th>
                        <th className="py-2 px-3">Fasting Sugar</th>
                        <th className="py-2 px-3">Weight</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {readings.slice(0, 7).map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 px-3 font-mono">{r.date}</td>
                          <td className="py-2 px-3">
                            {r.bp_systolic ? `${r.bp_systolic}/${r.bp_diastolic} mmHg` : "—"}
                          </td>
                          <td className="py-2 px-3">
                            {r.sugar_fasting ? `${r.sugar_fasting} mg/dL` : "—"}
                          </td>
                          <td className="py-2 px-3">{r.weight_kg ? `${r.weight_kg} kg` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Live Voice Modal */}
      {patient && (
        <LiveVoiceModal
          patientId={patient.id}
          patientName={patient.name}
          patientLanguage={patient.language}
          joinCode={patient.joinCode}
          isOpen={showVoiceModal}
          onClose={() => setShowVoiceModal(false)}
          onFallbackToChat={() => {
            setShowVoiceModal(false);
            setActiveTab("chat");
          }}
        />
      )}

      {/* DPDP Consent Modal (Mandatory on First Sign-in) */}
      {patient && showConsentModal && (
        <ConsentModal
          patient={patient}
          onConsentSuccess={() => {
            try {
              sessionStorage.setItem(`careloop_consent_shown_${patient.id}`, "true");
            } catch {}
            setShowConsentModal(false);
            setPatient((prev) =>
              prev ? { ...prev, patientConsented: true, consentStatus: "active" } : null
            );
          }}
          onDecline={() => {
            try {
              sessionStorage.setItem(`careloop_consent_shown_${patient.id}`, "true");
            } catch {}
            setShowConsentModal(false);
            if (onLogout) onLogout();
          }}
        />
      )}

      {/* DPDP My Data & Privacy Management Modal */}
      {patient && (
        <MyDataModal
          patient={patient}
          isOpen={showMyDataModal}
          onClose={() => setShowMyDataModal(false)}
          onConsentWithdrawn={() => {
            setPatient((prev) =>
              prev ? { ...prev, patientConsented: false, consentStatus: "withdrawn" } : null
            );
          }}
        />
      )}
    </div>
  );
}
