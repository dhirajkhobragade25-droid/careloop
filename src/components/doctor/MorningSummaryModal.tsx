"use client";

import React from "react";
import {
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Clock,
  Sparkles,
  X,
  ChevronRight,
  ShieldCheck,
  Send,
  UserCheck,
  Calendar,
} from "lucide-react";
import type { Patient } from "@/types/careloop";

export interface MorningSummaryData {
  runAt: string;
  schedulerCadence: string;
  totalPatients: number;
  redCount: number;
  amberCount: number;
  greenCount: number;
  redPatients: Array<{
    id: string;
    name: string;
    age: number;
    gender?: string;
    conditions: string[];
    joinCode: string;
    reason: string;
    triageColor: string;
  }>;
  amberPatients: Array<{
    id: string;
    name: string;
    age: number;
    gender?: string;
    conditions: string[];
    joinCode: string;
    reason: string;
    triageColor: string;
  }>;
  greenPatientNames: string[];
  remindersSent: number;
  openApprovals: number;
  silentPatients: Array<{ patientId: string; patientName: string; daysSilent: number }>;
}

interface MorningSummaryModalProps {
  summary: MorningSummaryData;
  onClose: () => void;
  onSelectPatient: (patientId: string) => void;
}

export function MorningSummaryModal({
  summary,
  onClose,
  onSelectPatient,
}: MorningSummaryModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white border border-[#E3DACD] rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 my-auto">
        {/* Header - Large, readable on projector */}
        <div className="p-5 sm:p-6 border-b border-[#E3DACD] bg-[#FAF6F0] flex items-start justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="px-2.5 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-[#0B7A68] text-white">
                Daily Round
              </span>
              <span className="text-xs text-stone-500 font-mono">
                {summary.runAt} &bull; 8:00 AM IST
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#2A2119] mt-1 tracking-tight">
              Morning Clinic Summary
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 mt-0.5">
              Automated rules and agent execution across all patients &bull; {summary.schedulerCadence}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-stone-200 text-stone-500 cursor-pointer transition"
            title="Close summary"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* High-Level Metrics (Projector High-Contrast Cards) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-4 text-center">
              <div className="text-2xl sm:text-4xl font-black text-red-700">{summary.redCount}</div>
              <div className="text-xs sm:text-sm font-bold text-red-950 uppercase tracking-wide mt-1">
                Red Emergency
              </div>
            </div>

            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 text-center">
              <div className="text-2xl sm:text-4xl font-black text-amber-700">{summary.amberCount}</div>
              <div className="text-xs sm:text-sm font-bold text-amber-950 uppercase tracking-wide mt-1">
                Amber Attention
              </div>
            </div>

            <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 text-center">
              <div className="text-2xl sm:text-4xl font-black text-emerald-700">{summary.greenCount}</div>
              <div className="text-xs sm:text-sm font-bold text-emerald-950 uppercase tracking-wide mt-1">
                Green Stable
              </div>
            </div>

            <div className="bg-[#FAF6F0] border-2 border-[#E3DACD] rounded-2xl p-4 text-center">
              <div className="text-2xl sm:text-4xl font-black text-[#0B7A68]">{summary.remindersSent}</div>
              <div className="text-xs sm:text-sm font-bold text-[#2A2119] uppercase tracking-wide mt-1">
                Reminders Sent
              </div>
            </div>
          </div>

          {/* ─── 1. RED PATIENTS FIRST WITH REASON ──────────────────────────── */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-red-600 animate-pulse" />
              <h3 className="text-base sm:text-lg font-extrabold text-red-950 uppercase tracking-wider">
                1. Red Flag Patients ({summary.redPatients.length}) &bull; Immediate Action Required
              </h3>
            </div>

            {summary.redPatients.length === 0 ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 text-sm font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>Zero patients in Red Emergency triage.</span>
              </div>
            ) : (
              <div className="space-y-3">
                {summary.redPatients.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 sm:p-5 rounded-2xl border-2 border-red-300 bg-red-50/70 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-base sm:text-lg font-black text-[#2A2119]">{p.name}</span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-red-200 text-red-900 font-bold uppercase">
                          RED ALERT
                        </span>
                        <span className="text-xs font-mono text-stone-500">{p.age} yrs &bull; {p.joinCode}</span>
                      </div>

                      <div className="text-xs text-stone-600 mt-0.5">
                        Conditions: <strong>{p.conditions.join(", ")}</strong>
                      </div>

                      <div className="mt-2 p-2.5 rounded-xl bg-white/90 border border-red-200 text-xs sm:text-sm font-semibold text-red-950 leading-relaxed">
                        Reason: {p.reason}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectPatient(p.id);
                        onClose();
                      }}
                      className="px-4 py-2.5 rounded-xl bg-red-700 hover:bg-red-800 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer shrink-0 self-end sm:self-center"
                    >
                      <span>Review Patient</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ─── 2. AMBER PATIENTS WITH REASON ─────────────────────────────── */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-amber-500" />
              <h3 className="text-base sm:text-lg font-extrabold text-amber-950 uppercase tracking-wider">
                2. Amber Attention Patients ({summary.amberPatients.length}) &bull; Monitor &amp; Adjust
              </h3>
            </div>

            {summary.amberPatients.length === 0 ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 text-sm font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>Zero patients in Amber triage.</span>
              </div>
            ) : (
              <div className="space-y-3">
                {summary.amberPatients.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 sm:p-5 rounded-2xl border-2 border-amber-300 bg-amber-50/70 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-base sm:text-lg font-black text-[#2A2119]">{p.name}</span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-bold uppercase">
                          AMBER
                        </span>
                        <span className="text-xs font-mono text-stone-500">{p.age} yrs &bull; {p.joinCode}</span>
                      </div>

                      <div className="text-xs text-stone-600 mt-0.5">
                        Conditions: <strong>{p.conditions.join(", ")}</strong>
                      </div>

                      <div className="mt-2 p-2.5 rounded-xl bg-white/90 border border-amber-200 text-xs sm:text-sm font-semibold text-amber-950 leading-relaxed">
                        Reason: {p.reason}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectPatient(p.id);
                        onClose();
                      }}
                      className="px-4 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer shrink-0 self-end sm:self-center"
                    >
                      <span>Open Profile</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ─── 3. NUMBER OF GREEN PATIENTS ───────────────────────────────── */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-emerald-500" />
              <h3 className="text-base sm:text-lg font-extrabold text-emerald-950 uppercase tracking-wider">
                3. Green Stable Patients ({summary.greenCount})
              </h3>
            </div>

            <div className="p-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 text-emerald-950 text-xs sm:text-sm flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>
                  <strong>{summary.greenCount} patients</strong> are currently stable, vitals within target bands, and compliant with prescribed therapy:{" "}
                  <strong className="underline">{summary.greenPatientNames.join(", ")}</strong>.
                </span>
              </div>
              <span className="text-xs font-bold text-emerald-800 uppercase px-2.5 py-1 bg-white rounded-lg border border-emerald-300 shrink-0 hidden sm:inline">
                All On Target
              </span>
            </div>
          </div>

          {/* ─── 4. PENDING APPROVALS & CLOUD SCHEDULER NOTICE ───────────────── */}
          <div className="p-4 rounded-2xl bg-[#FAF6F0] border border-[#E3DACD] text-xs text-stone-700 space-y-1.5">
            <div className="font-bold text-[#0B7A68] flex items-center gap-1.5 text-xs sm:text-sm">
              <ShieldCheck className="w-4 h-4" />
              <span>Production Automation &amp; Safety Compliance:</span>
            </div>
            <p className="text-xs leading-relaxed">
              In production, Google Cloud Scheduler executes this daily round at <strong>8:00 AM IST</strong>.
              All rules run deterministically as plain TypeScript code. Pending approvals count: <strong>{summary.openApprovals}</strong>.
              Reminders dispatched today: <strong>{summary.remindersSent}</strong>. Every step has been logged with audit verification.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-[#E3DACD] bg-[#FAF6F0] flex items-center justify-between">
          <span className="text-xs text-stone-500 hidden sm:inline">
            CareLoop Clinical Decision Support
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 bg-[#0B7A68] hover:bg-[#086153] text-white font-bold text-sm rounded-xl cursor-pointer shadow-xs transition"
          >
            Go to Triage Queue
          </button>
        </div>
      </div>
    </div>
  );
}
