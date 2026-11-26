"use client";

import React, { useState, useEffect } from "react";
import {
  Patient,
  Reading,
  Medicine,
  DoseRecord,
  PatientNote,
  AgentLogEntry,
  ChatMessage,
  MedicalHistoryEntry,
  HistoryEntryType,
  LabTest,
  MedicalReport,
  VoiceCheckInSession,
  DataRequest,
  ConsentRecord,
} from "@/types/careloop";
import { authenticatedFetch } from "@/lib/api-client";
import { DictationButton } from "@/components/DictationButton";
import {
  subscribeReadings,
  subscribePatientNotes,
  subscribePatientMessages,
  subscribePatientMedicines,
  subscribePatientDoses,
  subscribeAgentLogs,
  subscribeMedicalHistory,
  subscribeLabTests,
  subscribeMedicalReports,
  subscribeVoiceCheckInSessions,
  addMedicalHistoryEntry,
  verifyMedicalHistoryEntry,
  addChatMessage,
  getDataRequestsByPatient,
  getPatientConsent,
} from "@/lib/data-store";
import { formatCleanReason } from "@/lib/triage-rules";
import {
  X,
  Activity,
  Pill,
  MessageSquare,
  ClipboardList,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  History,
  Plus,
  ShieldCheck,
  FileText,
  AlertTriangle,
  Sliders,
  Save,
  Sparkles,
  PhoneCall,
  Calendar,
  FlaskConical,
  Mic,
  XCircle,
  Trash2,
} from "lucide-react";
import { WeeklyReviewTab } from "./WeeklyReviewTab";
import { TestsCard } from "./TestsCard";
import { ReportsBriefCard } from "./ReportsBriefCard";
import { VoiceCheckInCard } from "./VoiceCheckInCard";

interface PatientProfileModalProps {
  patient: Patient;
  onClose: () => void;
  initialTab?: "weekly_review" | "reports_brief" | "tests" | "voice" | "messages" | "history" | "readings" | "medicines" | "notes" | "logs" | "privacy_requests";
}

export function PatientProfileModal({ patient, onClose, initialTab = "weekly_review" }: PatientProfileModalProps) {
  const [activeTab, setActiveTab] = useState<
    "weekly_review" | "reports_brief" | "tests" | "voice" | "messages" | "history" | "readings" | "medicines" | "notes" | "logs" | "privacy_requests"
  >(initialTab);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [doses, setDoses] = useState<DoseRecord[]>([]);
  const [notes, setNotes] = useState<PatientNote[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [historyEntries, setHistoryEntries] = useState<MedicalHistoryEntry[]>([]);
  const [tests, setTests] = useState<LabTest[]>([]);
  const [reports, setReports] = useState<MedicalReport[]>([]);
  const [voiceSessions, setVoiceSessions] = useState<VoiceCheckInSession[]>([]);
  const [logs, setLogs] = useState<AgentLogEntry[]>([]);
  const [dataRequests, setDataRequests] = useState<DataRequest[]>([]);
  const [consentRecord, setConsentRecord] = useState<ConsentRecord | null>(null);
  const [resolvingRequestId, setResolvingRequestId] = useState<string | null>(null);
  const [doctorActionNote, setDoctorActionNote] = useState<string>("");
  const [loading, setLoading] = useState(true);

  // Doctor direct reply in Messages tab
  const [doctorReplyInput, setDoctorReplyInput] = useState("");
  const [doctorSendError, setDoctorSendError] = useState<string | null>(null);
  const [translationNotice, setTranslationNotice] = useState<string | null>(null);
  const [doctorSpeechLanguage, setDoctorSpeechLanguage] = useState<string>("English");
  const [targetLanguage, setTargetLanguage] = useState<string>(
    patient.lastLanguage || patient.language || "Hindi"
  );
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isRunningPatientAgent, setIsRunningPatientAgent] = useState(false);

  const handleRunAgentForPatient = async () => {
    setIsRunningPatientAgent(true);
    try {
      const res = await authenticatedFetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: patient.id }),
      });
      if (!res.ok) throw new Error("Agent run failed");
    } catch (err) {
      console.error("Failed to run agent for patient:", err);
    } finally {
      setIsRunningPatientAgent(false);
    }
  };

  // Doctor add history entry state
  const [showAddForm, setShowAddForm] = useState(false);
  const [entryType, setEntryType] = useState<HistoryEntryType>("past illness");
  const [entryText, setEntryText] = useState("");
  const [entryDate, setEntryDate] = useState(new Date().toISOString().split("T")[0]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Doctor edit targets state
  const [isEditingTargets, setIsEditingTargets] = useState(false);
  const [targetForm, setTargetForm] = useState({
    bp_systolic: patient.targets.bp_systolic || 130,
    bp_diastolic: patient.targets.bp_diastolic || 80,
    sugar_fasting: patient.targets.sugar_fasting || 110,
    sugar_after_meal: patient.targets.sugar_after_meal || 140,
    weight_kg: patient.targets.weight_kg || "",
  });
  const [isSavingTargets, setIsSavingTargets] = useState(false);
  const [targetSuccessMsg, setTargetSuccessMsg] = useState<string | null>(null);

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingTargets(true);
    setTargetSuccessMsg(null);
    try {
      const res = await authenticatedFetch("/api/patient/update-targets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          targets: {
            bp_systolic: Number(targetForm.bp_systolic) || 130,
            bp_diastolic: Number(targetForm.bp_diastolic) || 80,
            sugar_fasting: Number(targetForm.sugar_fasting) || 110,
            sugar_after_meal: Number(targetForm.sugar_after_meal) || 140,
            weight_kg: targetForm.weight_kg ? Number(targetForm.weight_kg) : undefined,
          },
        }),
      });
      if (!res.ok) throw new Error("Failed to save targets");
      setTargetSuccessMsg("Targets updated! Triage automatically re-evaluated.");
      setIsEditingTargets(false);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSavingTargets(false);
    }
  };

  // Show original toggle for notes and chat
  const [showOriginalNotes, setShowOriginalNotes] = useState<Record<string, boolean>>({});
  const toggleOriginalNote = (id: string) => {
    setShowOriginalNotes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const [showOriginalChat, setShowOriginalChat] = useState<Record<string, boolean>>({});
  const toggleOriginalChat = (id: string) => {
    setShowOriginalChat((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Doctor sends message to patient directly from Messages section
  const handleSendDoctorMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorReplyInput.trim() || isSendingReply) return;

    const text = doctorReplyInput.trim();
    setIsSendingReply(true);
    setDoctorSendError(null);

    try {
      let translated = text;
      let translationFailed = false;
      setTranslationNotice(null);
      const langToSend = targetLanguage || patient.lastLanguage || patient.language;
      if (langToSend && langToSend !== "English") {
        try {
          const res = await authenticatedFetch("/api/translate/doctor-reply", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, targetLanguage: langToSend }),
          });
          const data = await res.json();
          if (data.translatedText && !data.translationError) {
            translated = data.translatedText;
          } else {
            translationFailed = true;
          }
        } catch (e) {
          console.warn("Doctor message translation fallback:", e);
          translationFailed = true;
        }
      }

      const savedMsg = await addChatMessage(patient.id, {
        sender: "doctor",
        text: translated,
        originalText: text,
        originalLanguage: "English",
        englishText: text,
        patientText: translated,
        detectedLanguage: "English",
        script: "native",
        timestamp: new Date().toISOString(),
      });

      // Optimistically update messages list
      setMessages((prev) => [savedMsg, ...prev.filter((m) => m.id !== savedMsg.id)]);
      setDoctorReplyInput("");
      if (translationFailed) {
        setTranslationNotice(
          `Could not translate into ${langToSend}, so the patient received your message in English. Try again in a minute, or use a short, simple sentence.`
        );
      }
    } catch (err) {
      console.error("Failed to send doctor message:", err);
      setDoctorSendError("Could not send, try again");
    } finally {
      setIsSendingReply(false);
    }
  };

  // Live onSnapshot subscriptions for the selected patient
  useEffect(() => {
    setLoading(true);
    const unsubs = [
      subscribeReadings(patient.id, (r) => {
        setReadings(r);
        setLoading(false);
      }),
      subscribePatientMedicines(patient.id, (m) => setMedicines(m)),
      subscribePatientDoses(patient.id, "", (d) => setDoses(d)),
      subscribePatientNotes(patient.id, (n) => setNotes(n)),
      subscribePatientMessages(patient.id, (msgs) => setMessages(msgs)),
      subscribeMedicalHistory(patient.id, (h) => setHistoryEntries(h)),
      subscribeLabTests(patient.id, (t) => setTests(t)),
      subscribeMedicalReports(patient.id, (reps) => setReports(reps)),
      subscribeVoiceCheckInSessions(patient.id, (v) => setVoiceSessions(v)),
      subscribeAgentLogs(patient.id, (l) => setLogs(l)),
    ];

    getDataRequestsByPatient(patient.id).then((r) => setDataRequests(r)).catch(console.error);
    getPatientConsent(patient.id).then((c) => setConsentRecord(c)).catch(console.error);

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [patient.id]);

  const handleResolveDataRequest = async (requestId: string, status: "approved" | "rejected") => {
    if (status === "approved") {
      const confirmed = window.confirm(
        "Are you sure you want to approve this request? For deletion requests, non-statutory records will be permanently purged while statutory records are preserved per NMC regulations."
      );
      if (!confirmed) return;
    }
    setResolvingRequestId(requestId);
    try {
      const res = await authenticatedFetch("/api/patient/data-request", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          requestId,
          status,
          doctorResponseNote: doctorActionNote.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to resolve request");
      }
      setDoctorActionNote("");
      const updated = await getDataRequestsByPatient(patient.id);
      setDataRequests(updated);
      const updatedConsent = await getPatientConsent(patient.id);
      setConsentRecord(updatedConsent);
    } catch (err) {
      console.error("Failed to resolve request:", err);
      alert(err instanceof Error ? err.message : "Failed to resolve request");
    } finally {
      setResolvingRequestId(null);
    }
  };

  const handleDoctorAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryText.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await addMedicalHistoryEntry(patient.id, {
        patientId: patient.id,
        type: entryType,
        text: entryText.trim(),
        date: entryDate,
        addedBy: "doctor",
        doctorVerified: true,
        verifiedBy: "Dr. A. Verma",
        verifiedAt: new Date().toISOString(),
      });
      setEntryText("");
      setShowAddForm(false);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyEntry = async (historyId: string) => {
    try {
      await verifyMedicalHistoryEntry(patient.id, historyId, "Dr. A. Verma");
    } catch (err) {
      console.error(err);
    }
  };

  const takenCount = doses.filter((d) => d.taken === true).length;
  const missedCount = doses.filter((d) => d.taken === false).length;
  const totalRecorded = takenCount + missedCount;
  const complianceRate = totalRecorded > 0 ? Math.round((takenCount / totalRecorded) * 100) : 100;

  // Deduplicate triage reasons by ruleId (no cutting with "...")
  const dedupReasons: Array<{ ruleId: string; mergedText: string; source: string }> = (() => {
    if (!patient.triage?.reasons || patient.triage.reasons.length === 0) return [];
    const map = new Map<string, { ruleId: string; texts: Set<string>; source: string }>();
    for (const r of patient.triage.reasons) {
      if (!map.has(r.ruleId)) {
        map.set(r.ruleId, { ruleId: r.ruleId, texts: new Set([r.text]), source: r.source });
      } else {
        map.get(r.ruleId)!.texts.add(r.text);
      }
    }
    return Array.from(map.values()).map((v) => ({
      ruleId: v.ruleId,
      mergedText: Array.from(v.texts).join("; "),
      source: v.source,
    }));
  })();

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto">
      <div className="bg-[#FFFFFF] border border-[#E3DACD] rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto">
        {/* Header (Always visible at top, contains Targets, Edit Targets, and Run agent button) */}
        <div className="p-4 sm:p-5 border-b border-[#E3DACD] bg-[#F7F2E8]/60 flex items-start justify-between shrink-0">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-xl sm:text-2xl font-bold text-[#2A2119]">{patient.name}</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full font-mono bg-stone-200 text-stone-800">
                Code: {patient.joinCode}
              </span>
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider bg-white/90 border shadow-2xs ${
                  patient.triageColor === "red"
                    ? "border-[#FECACA] text-[#DC2626]"
                    : patient.triageColor === "amber"
                    ? "border-[#FDE68A] text-[#D97706]"
                    : "border-[#A7F3D0] text-[#059669]"
                }`}
              >
                Triage {patient.triageColor}
              </span>
            </div>

            <p className="text-xs text-stone-600 mt-1">
              {patient.age} yrs &bull; {patient.gender || "Patient"} &bull; Language: {patient.language} &bull;{" "}
              {patient.conditions.join(", ")}
            </p>

            <div className="mt-2 text-xs flex flex-wrap items-center gap-3 text-stone-500">
              <span className="bg-white/80 px-2 py-1 rounded-md border border-stone-200">
                <strong>Targets:</strong> BP &lt; {patient.targets.bp_systolic || 130}/{patient.targets.bp_diastolic || 80}
                {patient.targets.sugar_fasting && `, Fasting Sugar < ${patient.targets.sugar_fasting}`}
                {patient.targets.weight_kg && `, Weight: ${patient.targets.weight_kg}kg`}
              </span>
              <button
                type="button"
                onClick={() => setIsEditingTargets(!isEditingTargets)}
                className="px-2 py-1 rounded-md border border-[#0B7A68] text-[#0B7A68] hover:bg-[#0B7A68]/10 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Sliders className="w-3 h-3" />
                <span>{isEditingTargets ? "Cancel" : "Edit Targets"}</span>
              </button>
              <button
                type="button"
                onClick={handleRunAgentForPatient}
                disabled={isRunningPatientAgent}
                className="px-2.5 py-1 rounded-md bg-[#0B7A68] hover:bg-[#086153] text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 text-xs"
                title="Trigger the autonomous agent loop for this patient"
              >
                <Sparkles className={`w-3.5 h-3.5 ${isRunningPatientAgent ? "animate-spin" : ""}`} />
                <span>{isRunningPatientAgent ? "Running Agent..." : "Run agent"}</span>
              </button>
              <span className="flex items-center gap-1.5 flex-wrap">
                <strong>Family:</strong> {patient.familyContact.name} ({patient.familyContact.relation}) &bull;{" "}
                <span className="font-mono">{patient.familyContact.phone}</span>
                {patient.familyContact.phone && (
                  <a
                    href={`tel:${patient.familyContact.phone}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0B7A68]/10 hover:bg-[#0B7A68]/20 text-[#0B7A68] font-bold text-[11px] cursor-pointer"
                    title={`Call family member: ${patient.familyContact.name}`}
                  >
                    <PhoneCall className="w-3 h-3" />
                    <span>Call</span>
                  </a>
                )}
              </span>
              <span>
                <strong>Consent:</strong> {patient.patientConsented ? "✓ Consented" : "Pending"}
              </span>
            </div>

            {/* Inline Target Editor */}
            {isEditingTargets && (
              <form onSubmit={handleSaveTargets} className="mt-3 p-3 bg-white border border-[#0B7A68]/40 rounded-xl space-y-2 animate-in fade-in text-xs">
                <div className="font-bold text-[#0B7A68] flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Personalise Targets (Doctor only — rules will use these edited targets)</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div>
                    <label className="text-[10px] text-stone-600 font-semibold block">Systolic BP</label>
                    <input
                      type="number"
                      value={targetForm.bp_systolic}
                      onChange={(e) => setTargetForm({ ...targetForm, bp_systolic: Number(e.target.value) })}
                      className="w-full p-1.5 border border-stone-300 rounded text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-stone-600 font-semibold block">Diastolic BP</label>
                    <input
                      type="number"
                      value={targetForm.bp_diastolic}
                      onChange={(e) => setTargetForm({ ...targetForm, bp_diastolic: Number(e.target.value) })}
                      className="w-full p-1.5 border border-stone-300 rounded text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-stone-600 font-semibold block">Fasting Sugar</label>
                    <input
                      type="number"
                      value={targetForm.sugar_fasting}
                      onChange={(e) => setTargetForm({ ...targetForm, sugar_fasting: Number(e.target.value) })}
                      className="w-full p-1.5 border border-stone-300 rounded text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-stone-600 font-semibold block">Post-Meal Sugar</label>
                    <input
                      type="number"
                      value={targetForm.sugar_after_meal}
                      onChange={(e) => setTargetForm({ ...targetForm, sugar_after_meal: Number(e.target.value) })}
                      className="w-full p-1.5 border border-stone-300 rounded text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-stone-600 font-semibold block">Target Weight (kg)</label>
                    <input
                      type="number"
                      value={targetForm.weight_kg}
                      placeholder="Optional"
                      onChange={(e) => setTargetForm({ ...targetForm, weight_kg: e.target.value })}
                      className="w-full p-1.5 border border-stone-300 rounded text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={isSavingTargets}
                    className="px-3 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-lg font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingTargets ? "Saving & Evaluating..." : "Save Targets & Re-evaluate"}</span>
                  </button>
                </div>
              </form>
            )}

            {targetSuccessMsg && (
              <div className="mt-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 p-2 rounded-lg font-medium">
                {targetSuccessMsg}
              </div>
            )}
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Modal Body (max-height 90vh, overflow-y auto on laptop and phone) */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {/* Triage reason callout with calm base */}
          <div className="p-4 sm:p-5 bg-white border-b border-stone-200">
            <div
              className={`p-4 rounded-xl border border-l-4 shadow-xs space-y-2.5 ${
                patient.triageColor === "red"
                  ? "border-l-[#DC2626] border-[#FECACA] bg-[#FEF2F2]"
                  : patient.triageColor === "amber"
                  ? "border-l-[#D97706] border-[#FDE68A] bg-[#FFFBEB]"
                  : "border-l-[#059669] border-[#A7F3D0] bg-[#ECFDF5]"
              }`}
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-bold text-xs flex items-center gap-2 text-[#0F172A]">
                  <span>Plain Code Triage Engine:</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-white/95 border shadow-2xs ${
                      patient.triageColor === "red"
                        ? "border-[#FECACA] text-[#DC2626]"
                        : patient.triageColor === "amber"
                        ? "border-[#FDE68A] text-[#D97706]"
                        : "border-[#A7F3D0] text-[#059669]"
                    }`}
                  >
                    {patient.triageColor}
                  </span>
                </span>
                <span className="text-[#475569] text-[11px] font-medium">14-Day compliance: {complianceRate}%</span>
              </div>

              {dedupReasons.length > 0 ? (
                <div className="space-y-1.5 pt-0.5">
                  {dedupReasons.map((r, i) => (
                    <div key={i} className="flex items-start gap-2 bg-white/95 p-3 rounded-lg border border-stone-200/80 shadow-2xs">
                      <div className="flex-1">
                        <span className="font-semibold text-[#0F172A] text-xs sm:text-sm">
                          {formatCleanReason({ ruleId: r.ruleId, text: r.mergedText, source: r.source })}
                        </span>
                        {r.source && (
                          <span className="block text-[11px] text-[#475569] mt-0.5">Guideline Source: {r.source}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#475569] font-medium">
                  <strong className="text-[#0F172A]">Assessment:</strong>{" "}
                  {(patient.triageReason || "Routine chronic care follow-up")
                    .replace(/\s*\([A-Z0-9_-]+\)/g, "")
                    .replace(/\b(?:RED|AMBER)-[A-Z0-9_-]+\b:?\s*/g, "")
                    .trim()}
                </p>
              )}
            </div>
          </div>

          {/* Tabs (sticky so they stay accessible when scrolling on laptop and phone) */}
          <div className="sticky top-0 z-10 flex border-b border-[#E3DACD] bg-white px-5 gap-5 text-xs sm:text-sm overflow-x-auto shrink-0 shadow-2xs">
            <button
              onClick={() => setActiveTab("weekly_review")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "weekly_review"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <Calendar className="w-4 h-4" />
              <span>Weekly Review</span>
            </button>
            <button
              onClick={() => setActiveTab("reports_brief")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "reports_brief"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <FileText className="w-4 h-4" />
              <span>Reports Brief ({reports.length})</span>
            </button>
            <button
              onClick={() => setActiveTab("tests")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "tests"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <FlaskConical className="w-4 h-4" />
              <span>Tests ({tests.length})</span>
            </button>
            <button
              onClick={() => setActiveTab("voice")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "voice"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <Mic className="w-4 h-4" />
              <span>Voice ({voiceSessions.length})</span>
              {voiceSessions.some((v) => v.status === "emergency") && (
                <span className="bg-red-600 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
                  Alert
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab("messages")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "messages"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <MessageCircle className="w-4 h-4" />
              <span>Messages ({messages.length})</span>
              {messages.some((m) => m.sender === "patient") && (
                <span className="bg-blue-600 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
                  Live
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab("history")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "history"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <History className="w-4 h-4" />
              <span>Medical History ({historyEntries.length})</span>
            </button>
            <button
              onClick={() => setActiveTab("readings")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "readings"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <Activity className="w-4 h-4" />
              <span>Readings ({readings.length})</span>
            </button>
            <button
              onClick={() => setActiveTab("medicines")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "medicines"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <Pill className="w-4 h-4" />
              <span>Medicines ({medicines.length})</span>
            </button>
            <button
              onClick={() => setActiveTab("notes")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "notes"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Patient Notes ({notes.length})</span>
            </button>
            <button
              onClick={() => setActiveTab("logs")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "logs"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <ClipboardList className="w-4 h-4" />
              <span>Agent Log</span>
            </button>
            <button
              onClick={() => setActiveTab("privacy_requests")}
              className={`py-3 font-semibold border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${activeTab === "privacy_requests"
                  ? "border-[#0B7A68] text-[#0B7A68]"
                  : "border-transparent text-stone-500 hover:text-[#2A2119]"
                }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>DPDP & Requests ({dataRequests.filter((r) => r.status === "pending").length})</span>
            </button>
          </div>

          {/* Tab Content */}
          <div className="p-4 sm:p-5 bg-[#FDFBF7]">
            {loading ? (
              <div className="text-center py-12 text-stone-400">Loading patient profile data...</div>
            ) : (
              <>
                {/* WEEKLY REVIEW TAB (Last 7 Days + 4-Week Baseline) */}
                {activeTab === "weekly_review" && (
                  <WeeklyReviewTab
                    patient={patient}
                    readings={readings}
                    doses={doses}
                    notes={notes}
                    medicines={medicines}
                    onOpenMedicineEditor={() => setActiveTab("medicines")}
                    onOpenTargetEditor={() => setIsEditingTargets(true)}
                  />
                )}

                {/* REPORTS BRIEF TAB (1-Page Doctor Brief: 6 ordered sections) */}
                {activeTab === "reports_brief" && (
                  <ReportsBriefCard
                    patient={patient}
                    reports={reports}
                    tests={tests}
                    medicines={medicines}
                  />
                )}

                {/* TESTS CARD TAB (A6: Recent tests + Suggestions in 3 groups) */}
                {activeTab === "tests" && (
                  <TestsCard
                    patient={patient}
                    tests={tests}
                    medicines={medicines}
                  />
                )}

                {/* VOICE CHECK-IN TAB (Gemini Live Audio Sessions) */}
                {activeTab === "voice" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-[#E3DACD]">
                      <div>
                        <h3 className="text-base font-bold text-[#2A2119]">Voice Check-in Sessions</h3>
                        <p className="text-xs text-stone-500">
                          Patient voice check-ins via Gemini Live API. Triage colours and red flags verified by plain code rules.
                        </p>
                      </div>
                      <span className="text-xs px-2.5 py-1 bg-teal-50 text-teal-800 border border-teal-200 rounded-full font-bold">
                        {voiceSessions.length} total sessions
                      </span>
                    </div>

                    {voiceSessions.length === 0 ? (
                      <div className="p-8 text-center bg-[#FAF6F0] rounded-2xl border border-[#E3DACD] text-stone-500 text-sm">
                        <Mic className="w-8 h-8 text-stone-400 mx-auto mb-2 opacity-50" />
                        <p className="font-medium text-stone-700">No voice check-in sessions recorded yet.</p>
                        <p className="text-xs text-stone-400 mt-1 max-w-md mx-auto">
                          When {patient.name} uses &ldquo;Talk to CareLoop&rdquo; on their phone or computer, their live voice check-in card will appear here with an English summary, readings, doses, symptoms, and full transcript.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {voiceSessions.map((s) => (
                          <VoiceCheckInCard key={s.id} session={s} />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* MEDICAL HISTORY TAB (Timeline View, Newest First) */}
                {activeTab === "history" && (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-[#2A2119]">
                          Medical History Timeline (Newest First)
                        </h3>
                        <p className="text-xs text-stone-500">
                          Past illnesses, surgeries, allergies, family history, and reports recorded by
                          doctor or patient.
                        </p>
                      </div>

                      <button
                        onClick={() => setShowAddForm(!showAddForm)}
                        className="px-3 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddForm ? "Cancel" : "Add Entry (Doctor)"}</span>
                      </button>
                    </div>

                    {/* Doctor Add History Form */}
                    {showAddForm && (
                      <form
                        onSubmit={handleDoctorAddEntry}
                        className="p-4 bg-[#F7F2E8]/60 border border-[#0B7A68]/40 rounded-2xl space-y-3 text-xs animate-in fade-in"
                      >
                        <div className="font-bold text-[#0B7A68]">Record New Medical History (Doctor)</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="font-semibold block text-stone-700 mb-1">Entry Category</label>
                            <select
                              value={entryType}
                              onChange={(e) => setEntryType(e.target.value as HistoryEntryType)}
                              className="w-full p-2 bg-white border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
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
                            <label className="font-semibold block text-stone-700 mb-1">Date</label>
                            <input
                              type="date"
                              value={entryDate}
                              onChange={(e) => setEntryDate(e.target.value)}
                              className="w-full p-2 bg-white border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="font-semibold block text-stone-700 mb-1">Clinical Details</label>
                          <textarea
                            rows={2}
                            required
                            value={entryText}
                            onChange={(e) => setEntryText(e.target.value)}
                            placeholder="e.g. Mild renal impairment noted in 2023; Sulfa drug allergy..."
                            className="w-full p-2.5 bg-white border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="px-4 py-2 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isSubmitting ? "Saving..." : "Save History Entry"}
                        </button>
                      </form>
                    )}

                    {/* History Timeline */}
                    {historyEntries.length === 0 ? (
                      <div className="text-center py-10 bg-[#FAF6F0] rounded-2xl border border-[#E3DACD] text-stone-400 text-xs">
                        No medical history entries recorded for this patient.
                      </div>
                    ) : (
                      <div className="relative pl-6 space-y-4 border-l-2 border-[#E3DACD] ml-2">
                        {historyEntries.map((entry) => {
                          const isDoctorAdded = entry.addedBy === "doctor";
                          const isVerified = entry.doctorVerified;

                          return (
                            <div key={entry.id} className="relative group">
                              {/* Timeline dot */}
                              <div
                                className={`absolute -left-[31px] top-1.5 w-4 h-4 rounded-full border-2 border-white ${isDoctorAdded
                                    ? "bg-[#0B7A68]"
                                    : isVerified
                                      ? "bg-emerald-500"
                                      : "bg-amber-400 ring-2 ring-amber-100"
                                  }`}
                              />

                              <div className="p-4 rounded-2xl border border-[#E3DACD] bg-white shadow-2xs space-y-2 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold uppercase tracking-wider text-[10px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-700">
                                      {entry.type}
                                    </span>
                                    <span className="font-mono text-stone-400 text-[11px]">
                                      {entry.date || "Date unspecified"}
                                    </span>
                                  </div>

                                  {/* AddedBy & Verification Badges */}
                                  <div className="flex items-center gap-2">
                                    {isDoctorAdded ? (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                        Added by doctor
                                      </span>
                                    ) : isVerified ? (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                        ✓ Verified by doctor
                                      </span>
                                    ) : (
                                      <div className="flex items-center gap-2">
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                          Added by patient (Not verified)
                                        </span>
                                        <button
                                          onClick={() => handleVerifyEntry(entry.id)}
                                          className="px-2 py-0.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-lg text-[10px] font-semibold cursor-pointer"
                                        >
                                          Verify Entry
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <p className="text-sm text-[#2A2119] font-medium leading-relaxed">
                                  {entry.text}
                                </p>

                                {entry.fileName && (
                                  <div className="text-[11px] text-stone-500 flex items-center gap-1.5 bg-stone-50 p-2 rounded-lg border border-stone-200">
                                    <FileText className="w-3.5 h-3.5 text-[#0B7A68]" />
                                    <span>Attached report: <strong>{entry.fileName}</strong></span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Readings Tab */}
                {activeTab === "readings" && (
                  <div className="space-y-4">
                    <div className="overflow-x-auto rounded-xl border border-[#E3DACD]">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F7F2E8] text-[#2A2119] font-semibold border-b border-[#E3DACD]">
                          <tr>
                            <th className="py-2.5 px-3">Date</th>
                            <th className="py-2.5 px-3">BP (Systolic / Diastolic)</th>
                            <th className="py-2.5 px-3">Fasting Sugar</th>
                            <th className="py-2.5 px-3">Post-Meal Sugar</th>
                            <th className="py-2.5 px-3">Weight</th>
                            <th className="py-2.5 px-3">Symptoms / Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 text-stone-700">
                          {readings.map((r) => {
                            const isHighBp = r.bp_systolic && r.bp_systolic >= 140;
                            const isHighSugar = r.sugar_fasting && r.sugar_fasting >= 130;
                            return (
                              <tr key={r.id} className="hover:bg-stone-50">
                                <td className="py-2 px-3 font-mono">{r.date}</td>
                                <td className="py-2 px-3">
                                  {r.bp_systolic && r.bp_diastolic ? (
                                    <span
                                      className={
                                        isHighBp
                                          ? "text-red-700 font-bold bg-red-50 px-1.5 py-0.5 rounded"
                                          : "font-medium"
                                      }
                                    >
                                      {r.bp_systolic}/{r.bp_diastolic} mmHg
                                    </span>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                                <td className="py-2 px-3">
                                  {r.sugar_fasting ? (
                                    <span
                                      className={
                                        isHighSugar
                                          ? "text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded"
                                          : "font-medium"
                                      }
                                    >
                                      {r.sugar_fasting} mg/dL
                                    </span>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                                <td className="py-2 px-3">
                                  {r.sugar_after_meal ? `${r.sugar_after_meal} mg/dL` : "—"}
                                </td>
                                <td className="py-2 px-3">{r.weight_kg ? `${r.weight_kg} kg` : "—"}</td>
                                <td className="py-2 px-3 text-stone-500">
                                  {r.symptoms && r.symptoms.length > 0 ? (
                                    <span className="text-red-600 font-medium">
                                      {r.symptoms.join(", ")}
                                    </span>
                                  ) : (
                                    r.notes || "—"
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Medicines Tab */}
                {activeTab === "medicines" && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-bold text-[#2A2119] mb-3">
                        Current Prescriptions (Only source of medicines)
                      </h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {medicines.map((m) => (
                          <div
                            key={m.id}
                            className="p-3.5 rounded-xl border border-[#E3DACD] bg-[#F7F2E8]/40"
                          >
                            <div className="font-semibold text-[#0B7A68] text-sm">
                              {m.name} {m.dose}
                            </div>
                            <div className="text-xs font-mono text-stone-700 mt-1">
                              &quot;{m.rawText}&quot;
                            </div>
                            <div className="text-[11px] text-stone-500 mt-2 flex justify-between">
                              <span>Timing: {m.timing}</span>
                              <span>Prescribed: {m.startDate}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-bold text-[#2A2119]">
                          Dose Compliance Log ({complianceRate}%)
                        </h3>
                        <div className="text-xs flex gap-3">
                          <span className="text-emerald-700 font-medium">✓ {takenCount} Taken</span>
                          <span className="text-red-700 font-medium">✗ {missedCount} Missed</span>
                        </div>
                      </div>
                      <div className="max-h-60 overflow-y-auto rounded-xl border border-[#E3DACD] divide-y divide-stone-100 text-xs">
                        {doses.map((d) => (
                          <div
                            key={d.id}
                            className="py-2 px-3 flex items-center justify-between hover:bg-stone-50"
                          >
                            <div className="flex items-center gap-2">
                              {d.taken ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              ) : (
                                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                              )}
                              <div>
                                <span className="font-medium text-[#2A2119]">{d.medicine}</span>
                                <span className="text-stone-400 ml-2">({d.timeOfDay})</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 font-mono text-stone-500">
                              <span>{d.date}</span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold ${d.taken ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                                  }`}
                              >
                                {d.taken ? "Taken" : "Missed"}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Notes Tab */}
                {activeTab === "notes" && (
                  <div className="space-y-4">
                    {notes.length === 0 ? (
                      <div className="text-center py-10 text-stone-400 text-xs">
                        No notes sent by patient yet.
                      </div>
                    ) : (
                      notes.map((n) => {
                        const hasTranslation =
                          Boolean(n.originalLanguage && n.originalLanguage !== "English") ||
                          Boolean(n.originalText && n.englishText && n.originalText !== n.englishText);

                        return (
                          <div
                            key={n.id}
                            className="p-4 rounded-xl border border-[#E3DACD] bg-[#F7F2E8]/40 space-y-2.5 text-xs"
                          >
                            <div className="flex justify-between items-center text-stone-500">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[#0B7A68]">Patient Note</span>
                                {n.translationError ? (
                                  <span className="text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.2 rounded-full">
                                    Translation unavailable
                                  </span>
                                ) : hasTranslation ? (
                                  <span className="text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.2 rounded-full">
                                    Auto-translated from {n.originalLanguage || patient.language}
                                  </span>
                                ) : null}
                              </div>
                              <span className="font-mono text-[11px]">{n.date}</span>
                            </div>

                            {/* English translation shown first in bold */}
                            <div className="text-[#2A2119] text-sm font-bold bg-white p-3 rounded-lg border border-stone-200 shadow-2xs leading-relaxed">
                              &ldquo;
                              {n.translationPending
                                ? "Translating…"
                                : n.translationError && (!n.englishText || n.englishText === n.originalText)
                                  ? "Untranslated message, doctor to review"
                                  : n.englishText || n.text}
                              &rdquo;
                            </div>

                            {/* Show original toggle */}
                            {hasTranslation && (
                              <div className="pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => toggleOriginalNote(n.id)}
                                  className="text-xs text-[#0B7A68] hover:text-[#086153] font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  {showOriginalNotes[n.id] ? "Hide original" : "Show original"}
                                </button>
                                {showOriginalNotes[n.id] && (
                                  <div className="mt-1.5 p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-xs italic text-stone-700 font-serif">
                                    <span className="font-sans font-semibold text-stone-500 not-italic mr-1.5 text-[11px]">
                                      Original ({n.originalLanguage || patient.language}):
                                    </span>
                                    &ldquo;{n.originalText || n.text}&rdquo;
                                  </div>
                                )}
                              </div>
                            )}

                            {n.extracted && (
                              <div className="pt-2 text-[11px] text-stone-600 bg-stone-50 p-2.5 rounded border border-stone-100">
                                <strong>AI Extracted:</strong>{" "}
                                {n.extracted.question_about_medicine && "Question about medication • "}
                                {n.extracted.medicine_not_working && "Reported medicine not working • "}
                                {n.extracted.side_effects &&
                                  n.extracted.side_effects.length > 0 &&
                                  `Side effects: ${n.extracted.side_effects.join(", ")} • `}
                                Language: {n.extracted.language || patient.language}
                              </div>
                            )}
                            {n.doctorReply ? (
                              <div className="mt-2 bg-emerald-50 p-2.5 rounded border border-emerald-200 text-emerald-900 space-y-1">
                                <div>
                                  <strong>Doctor Reply:</strong> {n.doctorReply} (by {n.doctorName || "Doctor"}{" "}
                                  on {n.doctorRepliedAt?.slice(0, 10)})
                                </div>
                                {n.doctorReplyTranslated && n.doctorReplyTranslated !== n.doctorReply && (
                                  <div className="text-stone-600 text-[11px]">
                                    <strong>Sent to patient ({n.originalLanguage || patient.language}):</strong> &quot;{n.doctorReplyTranslated}&quot;
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-amber-800 text-[11px] bg-amber-50 p-2 rounded border border-amber-200">
                                Pending doctor reply in Approvals panel.
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Messages Tab (Live onSnapshot, Newest First, English Translation First) */}
                {activeTab === "messages" && (
                  <div className="space-y-4">
                    {/* Doctor direct send message */}
                    <form
                      onSubmit={handleSendDoctorMessage}
                      className="p-3 bg-[#F7F2E8]/70 border border-[#E3DACD] rounded-xl flex flex-col gap-2"
                    >
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder={`Message to ${patient.name} (will be translated to their language)`}
                          value={doctorReplyInput}
                          onChange={(e) => setDoctorReplyInput(e.target.value)}
                          className="flex-1 bg-white border border-[#E3DACD] rounded-lg px-3 py-2 text-xs focus:outline-[#0B7A68]"
                        />
                        <DictationButton
                          language={doctorSpeechLanguage}
                          uiLanguage="English"
                          testId="doctor-voice-typing"
                          onText={(spoken) =>
                            setDoctorReplyInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${spoken}` : spoken))
                          }
                        />
                        <button
                          type="submit"
                          disabled={isSendingReply || !doctorReplyInput.trim()}
                          className="px-4 py-2 bg-[#0B7A68] hover:bg-[#086153] disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                        >
                          {isSendingReply ? "Sending..." : "Send Message"}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
                        <span>Will be sent in</span>
                        <select
                          value={targetLanguage}
                          onChange={(e) => setTargetLanguage(e.target.value)}
                          className="bg-white border border-[#E3DACD] rounded px-2 py-0.5 text-xs font-semibold text-[#0B7A68] focus:outline-none cursor-pointer"
                        >
                          <option value="Marathi">Marathi</option>
                          <option value="Hindi">Hindi</option>
                          <option value="Bengali">Bengali</option>
                          <option value="English">English</option>
                        </select>
                        <span className="ml-3">Voice typing in</span>
                        <select
                          value={doctorSpeechLanguage}
                          onChange={(e) => setDoctorSpeechLanguage(e.target.value)}
                          aria-label="Voice typing language"
                          className="bg-white border border-[#E3DACD] rounded px-2 py-0.5 text-xs font-semibold text-[#0B7A68] focus:outline-none cursor-pointer"
                        >
                          <option value="English">English</option>
                          <option value="Hindi">Hindi</option>
                          <option value="Bengali">Bengali</option>
                          <option value="Marathi">Marathi</option>
                        </select>
                      </div>

                      {translationNotice && (
                        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-xs flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{translationNotice}</span>
                        </div>
                      )}
                      {doctorSendError && (
                        <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{doctorSendError}</span>
                        </div>
                      )}
                    </form>

                    <div className="flex items-center justify-between text-xs text-stone-500">
                      <span>
                        Live messages between patient and clinic (<strong>newest first</strong>, real-time onSnapshot):
                      </span>
                      <span className="font-mono">{messages.length} messages</span>
                    </div>

                    {messages.length === 0 ? (
                      <div className="text-center py-8 text-stone-400 text-xs">
                        No chat messages logged yet.
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                        {[...messages]
                          .sort(
                            (a, b) =>
                              new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
                          )
                          .map((m) => {
                            const isPatient = m.sender === "patient";
                            const isDoctor = m.sender === "doctor";
                            const isEmergencyOrFixed =
                              Boolean(m.isFixedMessage) ||
                              Boolean(m.isEmergency) ||
                              m.id.includes("emergency") ||
                              m.text.includes("hospital") ||
                              m.text.includes("अस्पताल") ||
                              m.text.includes("হাসপাতাল");

                            const senderLabel = isPatient
                              ? "Patient"
                              : isDoctor
                                ? "From doctor"
                                : isEmergencyOrFixed
                                  ? "Automatic safety message (fixed text)"
                                  : "CareLoop assistant";

                            const hasTranslation =
                              (Boolean(m.originalLanguage && m.originalLanguage !== "English") ||
                                Boolean(m.originalText && m.englishText && m.originalText !== m.englishText)) &&
                              Boolean(m.originalText);

                            // Doctor sees English only
                            const displayEnglishText =
                              m.translationPending
                                ? "Translating…"
                                : m.translationError && (!m.englishText || m.englishText === m.originalText)
                                  ? "Untranslated message, doctor to review"
                                  : m.englishText ||
                                  (isEmergencyOrFixed
                                    ? "EMERGENCY: Please go to the nearest hospital immediately or call emergency services (108). Do not wait for a clinic reply."
                                    : m.text);

                            return (
                              <div
                                key={m.id}
                                className={`p-3.5 rounded-xl border text-xs shadow-2xs ${isPatient
                                    ? "bg-amber-50/50 border-amber-200/80 text-[#2A2119]"
                                    : isDoctor
                                      ? "bg-emerald-50/70 border-emerald-200 text-emerald-950"
                                      : isEmergencyOrFixed
                                        ? "bg-red-50/80 border-red-200 text-red-950"
                                        : "bg-stone-50 border-stone-200 text-[#2A2119]"
                                  }`}
                              >
                                <div className="flex justify-between items-center text-[11px] mb-2 gap-2">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase tracking-wider ${isPatient
                                          ? "bg-blue-100 text-blue-900 border border-blue-300"
                                          : isDoctor
                                            ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                                            : isEmergencyOrFixed
                                              ? "bg-red-100 text-red-900 border border-red-300"
                                              : "bg-stone-200 text-stone-800 border border-stone-300"
                                        }`}
                                    >
                                      {senderLabel}
                                    </span>
                                    {hasTranslation && (
                                      m.translationPending || m.translationError ? (
                                        <span className="text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.2 rounded-full">
                                          Translation pending
                                        </span>
                                      ) : (
                                        <span className="text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.2 rounded-full">
                                          Auto-translated from {m.detectedLanguage || m.originalLanguage || patient.language}
                                          {m.script === "romanized" ? " (romanized)" : ""}
                                        </span>
                                      )
                                    )}
                                  </div>
                                  <span className="font-mono text-stone-400 text-[10px]">
                                    {m.timestamp
                                      ? new Date(m.timestamp).toLocaleString([], {
                                        month: "short",
                                        day: "numeric",
                                        hour: "2-digit",
                                        minute: "2-digit",
                                        second: "2-digit",
                                      })
                                      : ""}
                                  </span>
                                </div>

                                {/* English translation shown first in bold */}
                                <div className="text-sm font-bold text-[#2A2119] leading-relaxed">
                                  &ldquo;{displayEnglishText}&rdquo;
                                </div>

                                {/* Doctor message: Show "Sent in <Language>: <text>" */}
                                {isDoctor && m.patientText && m.patientText !== displayEnglishText && (
                                  <div className="mt-1 text-xs text-emerald-800 font-medium">
                                    Sent in {targetLanguage || patient.lastLanguage || patient.language}: &ldquo;{m.patientText}&rdquo;
                                  </div>
                                )}

                                {/* Show original toggle for translated messages */}
                                {hasTranslation && (
                                  <div className="pt-1.5 mt-1.5 border-t border-stone-200">
                                    <button
                                      type="button"
                                      onClick={() => toggleOriginalChat(m.id)}
                                      className="text-[11px] text-[#0B7A68] hover:text-[#086153] font-semibold flex items-center gap-1 cursor-pointer"
                                    >
                                      {showOriginalChat[m.id] ? "Hide original" : "Show original"}
                                    </button>
                                    {showOriginalChat[m.id] && (
                                      <div className="mt-1.5 p-2 bg-white/90 border border-stone-200 rounded text-xs italic text-stone-700 font-serif">
                                        <span className="font-sans font-semibold text-stone-500 not-italic mr-1.5 text-[10px]">
                                          Original ({m.originalLanguage || patient.language}):
                                        </span>
                                        &ldquo;{m.originalText || m.text}&rdquo;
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

                {/* Agent Log Tab */}
                {activeTab === "logs" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-[#E3DACD] gap-2 flex-wrap">
                      <div>
                        <h4 className="text-xs font-bold text-[#2A2119]">7-Step Agent Loop Trace</h4>
                        <p className="text-[11px] text-stone-500">
                          OBSERVE &bull; PLAN &bull; DECIDE &bull; SELF-CHECK &bull; ACT &bull; LOG &bull; FOLLOW-UP
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleRunAgentForPatient}
                        disabled={isRunningPatientAgent}
                        className="px-3 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                        title="Trigger the autonomous 7-step loop for this patient"
                      >
                        <Sparkles className={`w-3.5 h-3.5 ${isRunningPatientAgent ? "animate-spin" : ""}`} />
                        <span>{isRunningPatientAgent ? "Running Agent..." : "Run Agent Now"}</span>
                      </button>
                    </div>
                    {logs.length === 0 ? (
                      <div className="text-center py-8 text-stone-400 text-xs">No agent logs recorded yet. Tap &apos;Run Agent Now&apos; to execute.</div>
                    ) : (
                      logs.map((log) => (
                        <div
                          key={log.id}
                          className="p-3.5 rounded-xl border border-[#E3DACD] bg-white text-xs space-y-1.5"
                        >
                          <div className="flex justify-between text-stone-500 font-mono text-[11px]">
                            <span>Agent Execution Trace {log.model ? `(${log.model})` : ""}</span>
                            <span>{log.date} {log.timestamp ? new Date(log.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}</span>
                          </div>
                          <div>
                            <strong className="text-stone-700">OBSERVED:</strong> {log.whatSaw}
                          </div>
                          <div>
                            <strong className="text-stone-700">PLAN:</strong> {log.plan}
                          </div>
                          {log.selfCheck && (
                            <div className="text-stone-700">
                              <strong>SELF-CHECK:</strong> {log.selfCheck}
                            </div>
                          )}
                          <div>
                            <strong className="text-stone-700">REASON:</strong> {log.why}
                          </div>
                          <div className="text-[#0B7A68]">
                            <strong>ACTION TAKEN:</strong> {log.whatDid}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* DPDP & Data Requests Tab */}
                {activeTab === "privacy_requests" && (
                  <div className="space-y-5">
                    {/* Consent Ledger Overview */}
                    <div className="p-4 rounded-xl border border-[#E3DACD] bg-white shadow-2xs space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-stone-200">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="w-5 h-5 text-[#0B7A68]" />
                          <h4 className="font-bold text-sm text-[#2A2119]">DPDP Consent Record</h4>
                        </div>
                        <span
                          className={`text-xs px-2.5 py-0.5 rounded-full font-semibold uppercase ${
                            consentRecord?.status === "active"
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                              : consentRecord?.status === "withdrawn"
                              ? "bg-red-100 text-red-800 border border-red-300"
                              : "bg-amber-100 text-amber-800 border border-amber-300"
                          }`}
                        >
                          Consent: {consentRecord?.status || patient.consentStatus || "Not Set"}
                        </span>
                      </div>

                      {consentRecord ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="bg-stone-50 p-3 rounded-lg border border-stone-200 space-y-1">
                            <p className="text-stone-500 font-medium">Consent Details</p>
                            <p><strong className="text-stone-700">Notice Version:</strong> {consentRecord.noticeVersion}</p>
                            <p><strong className="text-stone-700">Language:</strong> {consentRecord.language}</p>
                            <p><strong className="text-stone-700">Timestamp:</strong> {new Date(consentRecord.timestamp).toLocaleString()}</p>
                            <p><strong className="text-stone-700">Age Verification:</strong> {consentRecord.ageVerified ? "18+ Adult" : "Guardian Consented"}</p>
                          </div>

                          <div className="bg-stone-50 p-3 rounded-lg border border-stone-200 space-y-1">
                            <p className="text-stone-500 font-medium">Optional Choices (Default OFF)</p>
                            <div className="flex items-center gap-1.5">
                              {consentRecord.choices?.anonymisedResearch ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-stone-400" />
                              )}
                              <span>Anonymised Research: {consentRecord.choices?.anonymisedResearch ? "Permitted (Opted-in)" : "Declined (Default)"}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {consentRecord.choices?.familyContact ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-stone-400" />
                              )}
                              <span>Family Notification: {consentRecord.choices?.familyContact ? "Permitted (Opted-in)" : "Declined (Default)"}</span>
                            </div>
                            <p className="text-[11px] text-stone-500 pt-1">
                              Record ID: <span className="font-mono">{consentRecord.id}</span> (Append-only ledger)
                            </p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-stone-500 italic">No formal consent record registered yet. Patient will be prompted upon next sign-in.</p>
                      )}
                    </div>

                    {/* Statutory Medical Retention Notice */}
                    <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 text-xs text-amber-900 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>Statutory Medical Record Retention Advisory (NMC / Clinical Establishments Act)</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-amber-800">
                        Under Indian National Medical Commission regulations and the Clinical Establishments Act, treating doctors are mandated to preserve patient medical records (clinical charts, prescriptions, and lab tests) for a minimum of 3 years. DPDP right to erasure requests cannot destroy legally mandated clinical history; approving erasure purges non-statutory records and logs an immutable audit event.
                      </p>
                    </div>

                    {/* Patient Data Requests */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-xs text-[#2A2119] uppercase tracking-wider">
                          Patient Data Rights Requests ({dataRequests.length})
                        </h4>
                        <span className="text-[11px] text-stone-500">
                          {dataRequests.filter((r) => r.status === "pending").length} pending review
                        </span>
                      </div>

                      {dataRequests.length === 0 ? (
                        <div className="p-6 text-center text-stone-400 bg-white rounded-xl border border-dashed border-[#E3DACD] text-xs">
                          No data access, correction, or erasure requests have been filed by this patient.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {dataRequests.map((req) => (
                            <div
                              key={req.id}
                              className="p-4 rounded-xl border border-[#E3DACD] bg-white shadow-2xs space-y-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                                      req.type === "deletion"
                                        ? "bg-red-100 text-red-800 border border-red-200"
                                        : "bg-blue-100 text-blue-800 border border-blue-200"
                                    }`}
                                  >
                                    {req.type === "deletion" ? "Erasure / Deletion Request" : "Correction Request"}
                                  </span>
                                  <span className="text-stone-400 font-mono text-[11px]">
                                    {new Date(req.createdAt || req.requestedAt).toLocaleString()}
                                  </span>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-full font-semibold text-[11px] uppercase ${
                                    req.status === "approved"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : req.status === "rejected"
                                      ? "bg-stone-100 text-stone-800"
                                      : "bg-amber-100 text-amber-800 font-bold"
                                  }`}
                                >
                                  Status: {req.status}
                                </span>
                              </div>

                              <div className="bg-stone-50 p-2.5 rounded-lg border border-stone-200">
                                <p className="text-stone-500 text-[11px] font-semibold">Patient Note / Specifics:</p>
                                <p className="text-stone-800 text-xs mt-0.5 whitespace-pre-wrap">{req.details}</p>
                                {req.retentionNoticeAcknowledged && (
                                  <p className="text-[10px] text-stone-500 mt-1 italic">
                                    Patient acknowledged 3-year statutory medical record retention rule upon submission.
                                  </p>
                                )}
                              </div>

                              {req.status === "pending" ? (
                                <div className="pt-2 border-t border-stone-100 space-y-2">
                                  <div>
                                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                                      Doctor Resolution Note (Optional)
                                    </label>
                                    <input
                                      type="text"
                                      value={doctorActionNote}
                                      onChange={(e) => setDoctorActionNote(e.target.value)}
                                      placeholder="e.g. Non-statutory logs purged. Prescriptions retained under NMC regulation."
                                      className="w-full text-xs p-2 rounded-lg border border-stone-300 focus:outline-none focus:ring-1 focus:ring-[#0B7A68]"
                                    />
                                  </div>

                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      disabled={resolvingRequestId === req.id}
                                      onClick={() => handleResolveDataRequest(req.id, "rejected")}
                                      className="px-3 py-1.5 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-100 font-semibold text-xs cursor-pointer disabled:opacity-50"
                                    >
                                      Reject Request
                                    </button>
                                    <button
                                      type="button"
                                      disabled={resolvingRequestId === req.id}
                                      onClick={() => handleResolveDataRequest(req.id, "approved")}
                                      className={`px-3 py-1.5 rounded-lg text-white font-semibold text-xs cursor-pointer disabled:opacity-50 ${
                                        req.type === "deletion"
                                          ? "bg-red-700 hover:bg-red-800"
                                          : "bg-[#0B7A68] hover:bg-[#086153]"
                                      }`}
                                    >
                                      {resolvingRequestId === req.id
                                        ? "Processing..."
                                        : req.type === "deletion"
                                        ? "Approve & Purge Non-Statutory Data"
                                        : "Approve Correction"}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="text-[11px] text-stone-500 pt-1 border-t border-stone-100 flex items-center justify-between">
                                  <span>
                                    Resolved by: <strong>{req.resolvedBy || "Doctor"}</strong> on{" "}
                                    {req.resolvedAt ? new Date(req.resolvedAt).toLocaleString() : "N/A"}
                                  </span>
                                  {req.doctorResponseNote && (
                                    <span className="italic text-stone-600">
                                      Note: &ldquo;{req.doctorResponseNote}&rdquo;
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
