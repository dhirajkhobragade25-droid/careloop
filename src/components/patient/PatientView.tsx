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
} from "@/types/careloop";
import {
  getPatientById,
  subscribePatientMessages,
  subscribePatientNotes,
  subscribePatientDoses,
  subscribeReadings,
  subscribePatientMedicines,
  subscribeMedicalHistory,
  subscribePatient,
  addChatMessage,
  addPatientNote,
  addReading,
  addMedicalHistoryEntry,
  setDoseStatus,
  updateChatMessageTranslation,
  updatePatientNoteTranslation,
} from "@/lib/data-store";
import {
  checkRedFlagText,
  FIXED_EMERGENCY_MESSAGES,
  FIXED_SELF_HARM_MESSAGES,
  FIXED_AMBER_MESSAGES,
  FIXED_STABLE_MESSAGES,
  langKey,
} from "@/lib/triage-rules";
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
} from "lucide-react";

interface PatientViewProps {
  patientId: string;
  onLogout?: () => void;
}

export function PatientView({ patientId, onLogout }: PatientViewProps) {
  const [patient, setPatient] = useState<Patient | null>(null);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [doses, setDoses] = useState<DoseRecord[]>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [notes, setNotes] = useState<PatientNote[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [medicalHistory, setMedicalHistory] = useState<MedicalHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Tabs: "today" | "chat" | "readings" | "history" | "summary"
  const [activeTab, setActiveTab] = useState<"today" | "chat" | "readings" | "history" | "summary">("today");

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

      unsubs = [
        subscribePatient(patientId, (updatedP) => {
          if (updatedP) setPatient(updatedP);
        }),
        subscribePatientMessages(patientId, (msgs) => setChatMessages(msgs)),
        subscribePatientNotes(patientId, (nList) => setNotes(nList)),
        subscribePatientDoses(patientId, todayStr, (dList) => setDoses(dList)),
        subscribeReadings(patientId, (rList) => setReadings(rList)),
        subscribePatientMedicines(patientId, (mList) => setMedicines(mList)),
        subscribeMedicalHistory(patientId, (hList) => setMedicalHistory(hList)),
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
  const handleSendNoteToDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() || !patient || isSendingNote) return;

    const userText = noteText.trim();
    const isHF = (patient.conditions || []).some((c) => /heart failure|hfref|hfpef/i.test(c));
    const redCheck = checkRedFlagText(userText, isHF);
    const isMedProblem =
      userText.toLowerCase().includes("kaam nahi kar rah") ||
      userText.toLowerCase().includes("kam nahi kar rah") ||
      userText.toLowerCase().includes("not working") ||
      userText.toLowerCase().includes("kaaj korchhe na") ||
      userText.toLowerCase().includes("chhakkar") ||
      userText.toLowerCase().includes("side effect");

    setIsSendingNote(true);
    setNoteStatusFeedback(null);

    try {
      // 1. SAVE TO FIRESTORE & RUN CODE TRIAGE IMMEDIATELY (< 1 second)
      const savedNotePromise = addPatientNote(
        patient.id,
        userText,
        { medicine_not_working: isMedProblem },
        {
          originalText: userText,
          originalLanguage: patient.lastLanguage || patient.language,
          englishText: userText,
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
          const res = await fetch("/api/note", {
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

  // Send message in Chat tab
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !patient || isChatSending) return;

    const userText = chatInput.trim();
    setChatInput("");
    setIsChatSending(false);

    try {
      // 1. SAVE TO FIRESTORE & RUN CODE TRIAGE IMMEDIATELY (Zero network waiting, under 1 second)
      const savedMsg = await addChatMessage(patient.id, {
        sender: "patient",
        text: userText,
        originalText: userText,
        originalLanguage: patient.lastLanguage || patient.language,
        englishText: userText,
        timestamp: new Date().toISOString(),
        language: patient.language,
      });

      // 2. Run Gemini translation and agent reply in background (never blocks patient or doctor)
      (async () => {
        try {
          const isHF = (patient.conditions || []).some((c) => /heart failure|hfref|hfpef/i.test(c));
          const res = await fetch("/api/chat", {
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
    }
  };

  if (loading || !patient) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-stone-500">
        Loading your care records...
      </div>
    );
  }

  // Quick suggestion chips based on patient's language
  const suggestionChips =
    patient.language === "Hindi"
      ? ["बीपी 130/80 और शुगर 110 है", "आज सुबह की दवा ले ली है", "आज हल्का सिरदर्द लग रहा है"]
      : patient.language === "Bengali"
        ? ["রক্তচাপ ১৩০/৮৫ এবং সুগার ১২০", "সকালের ওষুধ খেয়েছি", "আজ একটু দুর্বল লাগছে"]
        : ["BP 125/82, fasting sugar 108", "Took my morning pills on time", "Mild fatigue today"];

  return (
    <div className="flex-1 flex flex-col max-w-3xl w-full mx-auto p-3 sm:p-5">
      {/* Patient Header - NO patient switcher, NO other patients, NO colours, NO AI wording */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#E3DACD] shadow-xs mb-4 flex items-center justify-between">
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

      {/* RED FLAG EMERGENCY NOTICE - Plain code, no AI, no colours or rules exposed */}
      {patient.triageColor === "red" && (() => {
        const isSelfHarm =
          patient.triageReason?.includes("SELF_HARM") ||
          patient.triageReason?.toLowerCase().includes("self-harm") ||
          patient.triageReason?.toLowerCase().includes("marna") ||
          patient.triageReason?.toLowerCase().includes("tele-manas");

        return (
          <div className="mb-4 bg-red-600 text-white rounded-2xl p-4 sm:p-5 shadow-lg border-2 border-red-700 animate-in fade-in">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6 text-white" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold mb-1">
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
                        className="inline-flex items-center gap-2 px-6 py-3 bg-white text-red-700 hover:bg-stone-100 font-extrabold text-base rounded-xl shadow-md transition transform active:scale-95"
                      >
                        <PhoneCall className="w-5 h-5" />
                        <span>Call Tele-MANAS 14416 (24/7 Free)</span>
                      </a>
                      <a
                        href="tel:112"
                        className="inline-flex items-center gap-2 px-5 py-3 bg-red-700 hover:bg-red-800 text-white font-bold text-sm rounded-xl border border-white/30"
                      >
                        <PhoneCall className="w-4 h-4" />
                        <span>Call 112 (National Help)</span>
                      </a>
                    </>
                  ) : (
                    <>
                      <a
                        href="tel:108"
                        className="inline-flex items-center gap-2 px-6 py-3 bg-white text-red-700 hover:bg-stone-100 font-extrabold text-base rounded-xl shadow-md transition transform active:scale-95"
                      >
                        <PhoneCall className="w-5 h-5" />
                        <span>
                          {patient.language === "Hindi"
                            ? "108 पर कॉल करें (Call 108)"
                            : patient.language === "Bengali"
                              ? "১০৮ নম্বরে ফোন করুন (Call 108)"
                              : "Call 108 (Emergency)"}
                        </span>
                      </a>

                      <a
                        href="tel:112"
                        className="inline-flex items-center gap-2 px-5 py-3 bg-red-700 hover:bg-red-800 text-white font-bold text-sm rounded-xl border border-white/30"
                      >
                        <PhoneCall className="w-4 h-4" />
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

      {/* AMBER ATTENTION NOTICE - Fixed wording only */}
      {patient.triageColor === "amber" && (
        <div className="mb-4 bg-amber-50 border border-amber-300 rounded-2xl p-4 flex items-start gap-3 text-amber-950 text-xs sm:text-sm">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-semibold leading-relaxed">
              {FIXED_AMBER_MESSAGES[langKey(patient.language)]}
            </span>
          </div>
        </div>
      )}

      {/* STABLE NOTICE (GREEN) - Fixed wording only */}
      {patient.triageColor === "green" && (
        <div className="mb-4 bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center gap-3 text-emerald-900 text-xs sm:text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span className="font-medium">{FIXED_STABLE_MESSAGES[langKey(patient.language)]}</span>
        </div>
      )}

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
          <span>Summary</span>
        </button>
      </div>

      {/* TAB 1: TODAY'S MEDICINES */}
      {activeTab === "today" && (
        <div className="space-y-4">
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
            <h3 className="text-sm font-bold text-[#2A2119] mb-1">
              Anything to tell your doctor?
            </h3>
            <p className="text-xs text-stone-500 mb-3">
              (for example: today I missed a dose, or any other problem). You can type in Hindi,
              Bengali or English.
            </p>

            <form onSubmit={handleSendNoteToDoctor} className="space-y-3">
              <textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Type your message for your doctor here (e.g. ye dawai kaam nahi kar rahi)..."
                className="w-full p-3 text-sm bg-[#F7F2E8]/40 border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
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
                    className={`max-w-[85%] p-3.5 rounded-2xl text-sm ${
                      isUser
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
                      displayText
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
          </div>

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

          <form onSubmit={handleSendChat} className="p-3 bg-white border-t border-[#E3DACD] flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Type your message in Hindi, Bengali or English..."
              className="flex-1 px-3.5 py-2.5 bg-[#F7F2E8]/40 border border-[#E3DACD] rounded-xl text-sm focus:outline-[#0B7A68]"
            />
            <button
              type="submit"
              disabled={isChatSending || !chatInput.trim()}
              className="px-4 py-2.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl font-semibold text-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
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

      {/* TAB 5: WEEKLY SUMMARY */}
      {activeTab === "summary" && (
        <div className="space-y-4">
          <div className="bg-white p-6 rounded-2xl border border-[#E3DACD] shadow-sm print:border-none print:shadow-none">
            <div className="flex items-start justify-between border-b border-[#E3DACD] pb-4 mb-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0B7A68]">
                  CareLoop &bull; Patient Health Summary
                </span>
                <h2 className="text-xl font-bold text-[#2A2119] mt-0.5">{patient.name}</h2>
                <p className="text-xs text-stone-500">
                  Age: {patient.age} &bull; Conditions: {patient.conditions.join(", ")}
                </p>
              </div>

              <button
                onClick={() => window.print()}
                className="px-3.5 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs print:hidden"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Download</span>
              </button>
            </div>

            <div className="bg-[#FAF6F0] p-3 rounded-xl border border-[#E3DACD] text-xs text-stone-700 mb-5">
              <strong>Your Data, Your Ownership:</strong> You own this weekly summary and may download,
              print, or present it to any doctor of your choice. CareLoop never transfers your records to
              third parties.
            </div>

            <div className="mb-6">
              <h3 className="text-xs font-bold text-[#2A2119] uppercase tracking-wider mb-2">
                Last 7 Days Health Measurements
              </h3>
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

            <div>
              <h3 className="text-xs font-bold text-[#2A2119] uppercase tracking-wider mb-2">
                Active Prescription (As Prescribed by Your Doctor)
              </h3>
              <div className="space-y-2">
                {medicines.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl border border-[#E3DACD] bg-[#F7F2E8]/40 flex items-center justify-between text-xs"
                  >
                    <div>
                      <strong className="text-[#0B7A68] text-sm">
                        {m.name} {m.dose}
                      </strong>
                      <div className="text-stone-600 mt-0.5">Timing: {m.timing}</div>
                    </div>
                    <span className="font-mono text-stone-400 text-[11px]">&quot;{m.rawText}&quot;</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
