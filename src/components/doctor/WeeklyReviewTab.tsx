"use client";

import React, { useState, useEffect } from "react";
import {
  Patient,
  Reading,
  DoseRecord,
  PatientNote,
  Medicine,
  WeeklyReviewData,
} from "@/types/careloop";
import {
  computeWeeklyStats,
  draftWeeklyPatientMessage,
} from "@/lib/weekly-review";
import { WeeklyReviewCharts } from "./WeeklyReviewCharts";
import { authenticatedFetch } from "@/lib/api-client";
import {
  safeUpdateDoc,
  safeSetDoc,
  doc,
  getDb,
} from "@/lib/data-store";
import {
  Calendar,
  CheckCircle2,
  AlertCircle,
  Pill,
  Sparkles,
  Send,
  MessageSquare,
  Sliders,
  Edit3,
  Clock,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";

interface WeeklyReviewTabProps {
  patient: Patient;
  readings: Reading[];
  doses: DoseRecord[];
  notes: PatientNote[];
  medicines: Medicine[];
  onOpenMedicineEditor?: () => void;
  onOpenTargetEditor?: () => void;
  doctorName?: string;
}

export function WeeklyReviewTab({
  patient,
  readings,
  doses,
  notes,
  medicines,
  onOpenMedicineEditor,
  onOpenTargetEditor,
  doctorName = "Dr. Verma",
}: WeeklyReviewTabProps) {
  // Compute weekly numbers in pure TypeScript
  const [stats, setStats] = useState<WeeklyReviewData>(() =>
    computeWeeklyStats(patient, readings, doses, notes, medicines)
  );

  useEffect(() => {
    setStats(computeWeeklyStats(patient, readings, doses, notes, medicines));
  }, [patient, readings, doses, notes, medicines]);

  // Points to consider state (Gemini + Code Safety Filter)
  const [points, setPoints] = useState<string[]>(stats.pointsToConsider);
  const [isLoadingPoints, setIsLoadingPoints] = useState(false);

  // Doctor decision state
  const [decisionAction, setDecisionAction] = useState<
    "continue_as_is" | "change" | "ask_to_visit"
  >("continue_as_is");
  const [doctorNote, setDoctorNote] = useState("");
  const [draftEnglish, setDraftEnglish] = useState("");
  const [draftTranslated, setDraftTranslated] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  // Initialize draft message whenever decision changes
  useEffect(() => {
    const drafts = draftWeeklyPatientMessage(
      decisionAction,
      patient.name,
      doctorNote
    );
    setDraftEnglish(drafts.englishText);

    const lang = (patient.lastLanguage || patient.language || "English").toLowerCase();
    if (lang.includes("hindi")) {
      setDraftTranslated(drafts.hindiText);
    } else if (lang.includes("marathi")) {
      setDraftTranslated(drafts.marathiText);
    } else if (lang.includes("bengali")) {
      setDraftTranslated(drafts.bengaliText);
    } else {
      setDraftTranslated(drafts.englishText);
    }
  }, [decisionAction, patient.name, patient.language, patient.lastLanguage]);

  // Request fresh Points to Consider from Gemini with code safety enforcement
  const handleRefreshPoints = async () => {
    setIsLoadingPoints(true);
    try {
      const res = await authenticatedFetch("/api/weekly-review/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facts: stats.computedFacts,
          patientId: patient.id,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.points) && data.points.length > 0) {
          setPoints(data.points);
        }
      }
    } catch (err) {
      console.warn("Could not fetch Gemini points, keeping computed defaults:", err);
    } finally {
      setIsLoadingPoints(false);
    }
  };

  // Submit doctor weekly decision & patient draft message
  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitSuccess(null);

    try {
      const db = getDb();
      const todayStr = new Date().toISOString();
      const approvalCardId = `appr-week-${Date.now()}`;

      // 1. Create Approval Card for the drafted patient message
      // (Uses existing approval card schema: English + Patient's language, sent only after Approve)
      const approvalRecord = {
        id: approvalCardId,
        patientId: patient.id,
        patientName: patient.name,
        tool: "weekly_review",
        details: {
          reason: `Weekly review decision: ${decisionAction.replace(/_/g, " ").toUpperCase()}`,
          severity: decisionAction === "ask_to_visit" ? "urgent" : "routine",
          action: decisionAction,
          weeklyStats: {
            bpDaysAboveTarget: stats.bp.daysAboveTarget,
            avgBp: stats.bp.avgSystolic ? `${stats.bp.avgSystolic}/${stats.bp.avgDiastolic}` : null,
            adherencePct: stats.adherence.overallAdherencePct,
          },
        },
        patientWords: draftEnglish,
        patientWordsOriginal: draftTranslated,
        originalLanguage: patient.lastLanguage || patient.language || "English",
        englishText: draftEnglish,
        doctorReply: draftEnglish,
        doctorReplyTranslated: draftTranslated,
        status: "pending",
        createdAt: Date.now(),
      };

      await safeSetDoc(doc(db, "approvals", approvalCardId), approvalRecord);

      // 2. Update patient profile with latest weekly review record
      await safeUpdateDoc(doc(db, "patients", patient.id), {
        lastWeeklyReview: {
          date: todayStr,
          decision: decisionAction,
          doctorNote: doctorNote.trim() || undefined,
          reviewedBy: doctorName,
        },
        reviewed: true,
        updatedAt: todayStr,
      });

      setSubmitSuccess(
        "Weekly review decision saved! Patient message card created in Doctor Approvals for final review."
      );
    } catch (err) {
      console.error("Failed to submit weekly review:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#0B7A68]/10 via-[#0B7A68]/5 to-transparent p-4 sm:p-5 rounded-2xl border border-[#0B7A68]/20 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B7A68]">
            <Calendar className="w-4 h-4" />
            <span>Weekly Review &bull; 7-Day Inputs with 4-Week Baseline</span>
          </div>
          <h3 className="text-base sm:text-lg font-extrabold text-[#2A2119] mt-0.5">
            {patient.name} &bull; {stats.startDate} to {stats.endDate}
          </h3>
          <p className="text-xs text-stone-600 mt-1">
            Built strictly from patient-reported inputs. Computed in plain code; Gemini never calculates or changes prescriptions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {stats.bp.hasTarget ? (
            <div className="text-right">
              <span className="text-[10px] font-bold text-stone-500 uppercase block">Doctor Target</span>
              <span className="text-xs font-bold text-[#0B7A68] bg-white px-2 py-1 rounded-lg border border-stone-200 shadow-2xs">
                BP ≤ {stats.bp.targetSystolic}/{stats.bp.targetDiastolic} mmHg
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-amber-800 bg-amber-100 px-2 py-1 rounded-lg border border-amber-300">
                No target set
              </span>
              {onOpenTargetEditor && (
                <button
                  type="button"
                  onClick={onOpenTargetEditor}
                  className="px-2.5 py-1 text-xs font-bold bg-[#0B7A68] text-white rounded-lg hover:bg-[#086153] flex items-center gap-1 shadow-2xs cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  Set Target
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ───────────────── 1. LINE CHARTS ───────────────── */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#0B7A68]" />
          <span>Patient Readings &amp; Target Bands (Phone Readable)</span>
        </h4>
        <WeeklyReviewCharts
          readings={readings}
          targets={patient.targets}
          conditions={patient.conditions}
          onEditTargets={onOpenTargetEditor}
        />
      </div>

      {/* ───────────────── 2. DOSES TAKEN VS MISSED ───────────────── */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-stone-200 shadow-2xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-[#2A2119] flex items-center gap-1.5">
              <Pill className="w-4 h-4 text-[#0B7A68]" />
              <span>Medication Adherence (From Patient Ticks)</span>
            </h4>
            <p className="text-[11px] text-stone-500">
              Recorded over the past 7 days across all prescribed medicines
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`text-xs font-extrabold px-2.5 py-1 rounded-full border ${
                stats.adherence.overallAdherencePct >= 80
                  ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                  : stats.adherence.overallAdherencePct >= 60
                  ? "bg-amber-50 text-amber-800 border-amber-300"
                  : "bg-red-50 text-red-800 border-red-300"
              }`}
            >
              Overall: {stats.adherence.overallAdherencePct}% Adherence
            </span>
            <span className="text-xs text-stone-600 font-semibold">
              ({stats.adherence.totalTaken} of {stats.adherence.totalExpected} doses taken)
            </span>
          </div>
        </div>

        {/* Adherence by Medicine Table */}
        <div className="overflow-x-auto rounded-xl border border-stone-200">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-stone-50 text-stone-700 font-bold border-b border-stone-200">
              <tr>
                <th className="p-3">Medicine</th>
                <th className="p-3">Prescribed Dose</th>
                <th className="p-3 text-center">Taken</th>
                <th className="p-3 text-center">Missed</th>
                <th className="p-3 text-right">Adherence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {stats.adherence.byMedicine.map((med, idx) => (
                <tr key={idx} className="hover:bg-stone-50/50">
                  <td className="p-3 font-bold text-[#2A2119]">{med.name}</td>
                  <td className="p-3 text-stone-600">{med.dose || "As directed"}</td>
                  <td className="p-3 text-center font-bold text-emerald-700">{med.taken}</td>
                  <td className="p-3 text-center font-bold text-red-700">{med.missed}</td>
                  <td className="p-3 text-right">
                    <span
                      className={`font-bold px-2 py-0.5 rounded text-[11px] ${
                        med.pct >= 80
                          ? "bg-emerald-100 text-emerald-900"
                          : med.pct >= 60
                          ? "bg-amber-100 text-amber-900"
                          : "bg-red-100 text-red-900"
                      }`}
                    >
                      {med.pct}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {stats.adherence.longestMissedRun && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>Longest missed sequence:</strong> {stats.adherence.longestMissedRun.count} consecutive doses of {stats.adherence.longestMissedRun.medicine}.
            </span>
          </div>
        )}
      </div>

      {/* ───────────────── 3. PATIENT'S NOTES FROM THE WEEK ───────────────── */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-stone-200 shadow-2xs space-y-3">
        <h4 className="text-xs sm:text-sm font-bold text-[#2A2119] flex items-center gap-1.5">
          <MessageSquare className="w-4 h-4 text-[#0B7A68]" />
          <span>Patient Notes &amp; Doctor Replies (This Week)</span>
        </h4>

        {stats.notes.length === 0 ? (
          <p className="text-xs text-stone-500 italic py-2">
            No subjective notes or symptom complaints submitted by patient in the last 7 days.
          </p>
        ) : (
          <div className="space-y-2.5">
            {stats.notes.map((n) => (
              <div key={n.id} className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-stone-500 text-[10px]">
                  <span className="font-semibold uppercase tracking-wider text-stone-700">Patient Note</span>
                  <span>{n.date}</span>
                </div>
                <p className="font-bold text-[#2A2119] leading-relaxed">
                  &ldquo;{n.englishText || n.text}&rdquo;
                </p>
                {n.doctorReply && (
                  <div className="mt-2 pt-2 border-t border-stone-200/80 text-emerald-950 flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-emerald-800">Doctor replied: </span>
                      <span>&ldquo;{n.doctorReply}&rdquo;</span>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ───────────────── 4. CURRENT MEDICINE LIST ───────────────── */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-stone-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h4 className="text-xs sm:text-sm font-bold text-[#2A2119] flex items-center gap-1.5">
            <Pill className="w-4 h-4 text-[#0B7A68]" />
            <span>Current Prescribed Medicines</span>
          </h4>
          {onOpenMedicineEditor && (
            <button
              type="button"
              onClick={onOpenMedicineEditor}
              className="text-xs font-bold text-[#0B7A68] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Prescriptions
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {medicines.map((m) => (
            <div key={m.id} className="p-3 rounded-xl border border-stone-200 bg-stone-50/60 flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0 text-[#0B7A68] font-bold text-xs">
                Rx
              </div>
              <div>
                <h5 className="font-bold text-xs text-[#2A2119]">{m.name} {m.dose}</h5>
                <p className="text-[11px] text-stone-500">{m.frequency} &bull; {m.timing}</p>
                {m.prescribedBy && (
                  <p className="text-[10px] text-stone-400 mt-0.5">By {m.prescribedBy}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ───────────────── 5. POINTS TO CONSIDER (GEMINI + CODE FILTER) ───────────────── */}
      <div className="bg-emerald-50/60 p-4 sm:p-5 rounded-2xl border border-emerald-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#0B7A68]" />
            <h4 className="text-xs sm:text-sm font-bold text-emerald-950">
              Points to Consider (Formulated as Possibilities with Facts)
            </h4>
          </div>
          <button
            type="button"
            onClick={handleRefreshPoints}
            disabled={isLoadingPoints}
            className="text-[11px] font-bold text-[#0B7A68] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isLoadingPoints ? "animate-spin" : ""}`} />
            Refresh Points
          </button>
        </div>

        <div className="text-[11px] text-emerald-900 bg-emerald-100/70 px-3 py-1.5 rounded-lg border border-emerald-200 font-medium">
          <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-[#0B7A68]" />
          <strong>Code safety enforced:</strong> Evaluates only computed numbers. Never recommends specific drugs, doses, or alterations.
        </div>

        <ul className="space-y-2 text-xs text-stone-800">
          {points.map((pt, i) => (
            <li key={i} className="flex items-start gap-2 bg-white p-3 rounded-xl border border-emerald-200/80 shadow-2xs">
              <span className="w-5 h-5 rounded-full bg-[#0B7A68] text-white flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                {i + 1}
              </span>
              <span className="font-semibold text-stone-900 leading-relaxed">
                {pt}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* ───────────────── 6. DOCTOR'S DECISION & PATIENT DRAFT MESSAGE ───────────────── */}
      <form onSubmit={handleSubmitDecision} className="bg-white p-4 sm:p-6 rounded-2xl border-2 border-stone-300 shadow-sm space-y-5">
        <div className="border-b border-stone-200 pb-3">
          <h4 className="text-sm font-extrabold text-[#2A2119]">
            Doctor&apos;s Weekly Decision &bull; {patient.name}
          </h4>
          <p className="text-xs text-stone-500">
            Select your clinical direction. CareLoop drafts a message in the patient&apos;s language which you inspect before sending.
          </p>
        </div>

        {/* Decision Radio Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label
            className={`p-3.5 rounded-xl border-2 cursor-pointer transition flex flex-col justify-between ${
              decisionAction === "continue_as_is"
                ? "border-[#0B7A68] bg-teal-50/50 text-[#0B7A68]"
                : "border-stone-200 hover:border-stone-300 text-stone-700"
            }`}
          >
            <div className="flex items-center gap-2">
              <input
                type="radio"
                name="decision"
                value="continue_as_is"
                checked={decisionAction === "continue_as_is"}
                onChange={() => setDecisionAction("continue_as_is")}
                className="text-[#0B7A68] focus:ring-[#0B7A68]"
              />
              <span className="font-bold text-xs sm:text-sm">Continue As Is</span>
            </div>
            <p className="text-[11px] text-stone-500 mt-2">
              Maintain current treatment plan and routine follow-up schedule.
            </p>
          </label>

          <label
            className={`p-3.5 rounded-xl border-2 cursor-pointer transition flex flex-col justify-between ${
              decisionAction === "change"
                ? "border-[#0B7A68] bg-teal-50/50 text-[#0B7A68]"
                : "border-stone-200 hover:border-stone-300 text-stone-700"
            }`}
          >
            <div className="flex items-center gap-2">
              <input
                type="radio"
                name="decision"
                value="change"
                checked={decisionAction === "change"}
                onChange={() => {
                  setDecisionAction("change");
                  if (onOpenMedicineEditor) onOpenMedicineEditor();
                }}
                className="text-[#0B7A68] focus:ring-[#0B7A68]"
              />
              <span className="font-bold text-xs sm:text-sm">Change Medication</span>
            </div>
            <p className="text-[11px] text-stone-500 mt-2">
              Opens prescription editor. You update name, dose &amp; timing yourself.
            </p>
          </label>

          <label
            className={`p-3.5 rounded-xl border-2 cursor-pointer transition flex flex-col justify-between ${
              decisionAction === "ask_to_visit"
                ? "border-[#0B7A68] bg-teal-50/50 text-[#0B7A68]"
                : "border-stone-200 hover:border-stone-300 text-stone-700"
            }`}
          >
            <div className="flex items-center gap-2">
              <input
                type="radio"
                name="decision"
                value="ask_to_visit"
                checked={decisionAction === "ask_to_visit"}
                onChange={() => setDecisionAction("ask_to_visit")}
                className="text-[#0B7A68] focus:ring-[#0B7A68]"
              />
              <span className="font-bold text-xs sm:text-sm">Ask to Visit Clinic</span>
            </div>
            <p className="text-[11px] text-stone-500 mt-2">
              Request patient visit the clinic in person for clinical evaluation.
            </p>
          </label>
        </div>

        {/* Doctor clinical note (internal) */}
        <div>
          <label className="block text-xs font-bold text-stone-700 mb-1">
            Doctor Internal Note (Clinical reason for medical record):
          </label>
          <textarea
            rows={2}
            value={doctorNote}
            onChange={(e) => setDoctorNote(e.target.value)}
            placeholder="e.g. Adherence satisfactory, BP persistently elevated. Follow up next week."
            className="w-full text-xs p-3 rounded-xl border border-stone-200 focus:outline-none focus:ring-2 focus:ring-[#0B7A68] bg-stone-50 font-sans"
          />
        </div>

        {/* Drafted Patient Message (English + Translated) */}
        <div className="bg-stone-50 p-4 rounded-xl border border-stone-200 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-stone-700">
              Draft Message for Patient (&ldquo;From your doctor&rdquo;)
            </span>
            <span className="text-[10px] font-bold bg-[#0B7A68]/10 text-[#0B7A68] px-2 py-0.5 rounded-full">
              Sent only after Doctor Approval
            </span>
          </div>

          <div className="space-y-2">
            <div>
              <span className="text-[11px] font-semibold text-stone-500">English Version:</span>
              <textarea
                rows={2}
                value={draftEnglish}
                onChange={(e) => setDraftEnglish(e.target.value)}
                className="w-full text-xs p-2.5 rounded-lg border border-stone-200 bg-white focus:outline-none focus:ring-1 focus:ring-[#0B7A68] font-bold text-[#2A2119]"
              />
            </div>

            <div>
              <span className="text-[11px] font-semibold text-stone-500">
                Patient&apos;s Language ({patient.lastLanguage || patient.language}):
              </span>
              <textarea
                rows={2}
                value={draftTranslated}
                onChange={(e) => setDraftTranslated(e.target.value)}
                className="w-full text-xs p-2.5 rounded-lg border border-stone-200 bg-white focus:outline-none focus:ring-1 focus:ring-[#0B7A68] font-bold text-[#2A2119]"
              />
            </div>
          </div>
        </div>

        {submitSuccess && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-xs font-bold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{submitSuccess}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-5 py-2.5 bg-[#0B7A68] hover:bg-[#086153] text-white font-extrabold text-xs sm:text-sm rounded-xl shadow-xs transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>{isSubmitting ? "Saving..." : "Approve & Create Doctor Approval Card"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
