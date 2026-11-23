"use client";

import React, { useState } from "react";
import {
  Mic,
  Calendar,
  Clock,
  Activity,
  Pill,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import type { VoiceCheckInSession } from "@/types/careloop";

interface VoiceCheckInCardProps {
  session: VoiceCheckInSession;
}

export function VoiceCheckInCard({ session }: VoiceCheckInCardProps) {
  const [showOriginal, setShowOriginal] = useState(false);

  const isEmergency = session.status === "emergency" || session.triageColor === "RED";
  const isIncomplete = session.status === "incomplete" || session.triageColor === "AMBER";

  const formattedDate = new Date(session.startedAt).toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div
      className={`rounded-2xl border p-5 transition-all shadow-sm ${
        isEmergency
          ? "border-red-300 bg-red-50/50"
          : isIncomplete
          ? "border-amber-300 bg-amber-50/40"
          : "border-slate-200 bg-white"
      }`}
    >
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 mb-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold shadow-sm ${
              isEmergency
                ? "bg-red-600 text-white"
                : isIncomplete
                ? "bg-amber-500 text-white"
                : "bg-teal-600 text-white"
            }`}
          >
            <Mic className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-800 text-sm">Voice check-in</span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                  isEmergency
                    ? "bg-red-100 text-red-800 border-red-200"
                    : isIncomplete
                    ? "bg-amber-100 text-amber-800 border-amber-200"
                    : "bg-emerald-100 text-emerald-800 border-emerald-200"
                }`}
              >
                {session.triageColor || (isEmergency ? "RED" : isIncomplete ? "AMBER" : "GREEN")}
              </span>
            </div>
            <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
              <Calendar className="w-3 h-3" />
              <span>{formattedDate}</span>
              {session.durationSeconds && (
                <>
                  <span>•</span>
                  <Clock className="w-3 h-3" />
                  <span>{Math.round(session.durationSeconds)}s</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="text-right">
          <span className="text-xs text-slate-500 font-medium">
            Language: <strong className="text-slate-700">{session.language}</strong>
          </span>
        </div>
      </div>

      {/* English Clinical Summary */}
      <div className="mb-4">
        <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-slate-400" />
          Clinical Summary (English)
        </h4>
        <p className="text-sm text-slate-800 font-medium bg-slate-50 p-3 rounded-xl border border-slate-100 leading-relaxed">
          {session.summaryEn || "Voice check-in conversation recorded and processed."}
        </p>
      </div>

      {/* Plain Code Triage Reason */}
      <div className="mb-4 flex items-center gap-2 text-xs">
        <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" />
        <span className="text-slate-600">
          Triage rule: <strong className="text-slate-800">{session.triageReason}</strong>
        </span>
      </div>

      {/* Captured Health Readings & Doses */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4 text-xs">
        {/* Readings */}
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
          <span className="font-semibold text-slate-600 block mb-1.5 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-teal-600" />
            Readings Captured:
          </span>
          {session.readingsCaptured && session.readingsCaptured.length > 0 ? (
            <ul className="space-y-1">
              {session.readingsCaptured.map((r, i) => (
                <li key={i} className="text-slate-700 font-medium">
                  • {r.type.toUpperCase()}:{" "}
                  {r.values.systolic != null
                    ? `${r.values.systolic}/${r.values.diastolic} mmHg`
                    : `${r.values.value || "-"}`}
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-slate-400 italic">No readings logged during session</span>
          )}
        </div>

        {/* Doses */}
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
          <span className="font-semibold text-slate-600 block mb-1.5 flex items-center gap-1.5">
            <Pill className="w-3.5 h-3.5 text-indigo-600" />
            Medicines Confirmed:
          </span>
          {session.dosesCaptured && session.dosesCaptured.length > 0 ? (
            <ul className="space-y-1">
              {session.dosesCaptured.map((d, i) => (
                <li key={i} className="text-slate-700 font-medium flex items-center gap-1.5">
                  <CheckCircle2
                    className={`w-3 h-3 ${d.taken ? "text-emerald-600" : "text-amber-500"}`}
                  />
                  <span>
                    {d.medicineName || d.medicineId}: <strong>{d.taken ? "Taken" : "Missed"}</strong>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-slate-400 italic">No dose changes reported</span>
          )}
        </div>
      </div>

      {/* Reported Symptoms if any */}
      {session.symptomsReported && session.symptomsReported.length > 0 && (
        <div className="mb-4 bg-rose-50/60 border border-rose-100 p-3 rounded-xl text-xs">
          <span className="font-semibold text-rose-800 block mb-1 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
            Symptoms Reported:
          </span>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {session.symptomsReported.map((sym, idx) => (
              <span
                key={idx}
                className="px-2 py-0.5 bg-white text-rose-800 border border-rose-200 rounded-md font-medium"
              >
                {sym}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Show Original Transcript Toggle */}
      <div className="pt-2 border-t border-slate-100">
        <button
          onClick={() => setShowOriginal(!showOriginal)}
          className="flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-900 transition-colors py-1"
        >
          <span>{showOriginal ? "Hide original transcript" : "Show original transcript"}</span>
          {showOriginal ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showOriginal && (
          <div className="mt-3 bg-slate-900 text-slate-100 p-4 rounded-xl text-xs space-y-2.5 max-h-60 overflow-y-auto font-mono">
            {session.transcript && session.transcript.length > 0 ? (
              session.transcript.map((t, idx) => (
                <div key={idx} className="leading-relaxed">
                  <span
                    className={
                      t.speaker === "patient"
                        ? "text-emerald-400 font-bold"
                        : "text-sky-300 font-bold"
                    }
                  >
                    {t.speaker === "patient" ? "[Patient]" : "[CareLoop]"}:
                  </span>{" "}
                  <span className="text-slate-200">{t.text}</span>
                </div>
              ))
            ) : (
              <p className="text-slate-400 italic">No verbatim transcript available for this session.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
