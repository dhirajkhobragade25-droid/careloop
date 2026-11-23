"use client";

import React from "react";
import { Patient, Reading, DoseRecord, PatientNote, Medicine } from "@/types/careloop";
import { computeWeeklyStats } from "@/lib/weekly-review";
import {
  Calendar,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  ArrowRight,
  Pill,
  Activity,
  Heart,
  ChevronRight,
  Clock,
} from "lucide-react";

interface WeeklyReviewsListProps {
  patients: Patient[];
  patientReadings: Record<string, Reading[]>;
  patientDoses: Record<string, DoseRecord[]>;
  patientNotes: Record<string, PatientNote[]>;
  patientMedicines: Record<string, Medicine[]>;
  onSelectPatientReview: (patient: Patient) => void;
}

export function WeeklyReviewsList({
  patients,
  patientReadings,
  patientDoses,
  patientNotes,
  patientMedicines,
  onSelectPatientReview,
}: WeeklyReviewsListProps) {
  // Sort patients: RED first, AMBER second, then GREEN
  const sortedPatients = [...patients].sort((a, b) => {
    const rank: Record<string, number> = { red: 1, amber: 2, green: 3 };
    const aRank = rank[a.triageColor] || 4;
    const bRank = rank[b.triageColor] || 4;
    return aRank - bRank;
  });

  return (
    <div className="space-y-4">
      {/* Overview Card */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#E3DACD] shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#0B7A68]" />
            <h2 className="text-base sm:text-lg font-extrabold text-[#2A2119]">
              Weekly Reviews &bull; Prioritized Queue
            </h2>
          </div>
          <p className="text-xs text-stone-500 mt-0.5">
            Showing all chronic patients with 7-day computed health trends. RED and AMBER patients listed first.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold bg-red-100 text-red-800 border border-red-200 px-2.5 py-1 rounded-full">
            {patients.filter((p) => p.triageColor === "red").length} Red
          </span>
          <span className="text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-1 rounded-full">
            {patients.filter((p) => p.triageColor === "amber").length} Amber
          </span>
          <span className="text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-full">
            {patients.filter((p) => p.triageColor === "green").length} Green
          </span>
        </div>
      </div>

      {/* Patient Cards */}
      <div className="space-y-3">
        {sortedPatients.map((patient) => {
          const readings = patientReadings[patient.id] || [];
          const doses = patientDoses[patient.id] || [];
          const notes = patientNotes[patient.id] || [];
          const medicines = patientMedicines[patient.id] || [];

          const stats = computeWeeklyStats(patient, readings, doses, notes, medicines);

          const isRed = patient.triageColor === "red";
          const isAmber = patient.triageColor === "amber";

          const hasRecentReview = (patient as any).lastWeeklyReview?.date;

          return (
            <div
              key={patient.id}
              onClick={() => onSelectPatientReview(patient)}
              className={`bg-white p-4 sm:p-5 rounded-2xl border transition shadow-xs hover:shadow-md cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                isRed
                  ? "border-red-300 hover:border-red-400 bg-red-50/20"
                  : isAmber
                  ? "border-amber-300 hover:border-amber-400 bg-amber-50/15"
                  : "border-[#E3DACD] hover:border-[#0B7A68]"
              }`}
            >
              {/* Left Column: Patient Identity & Triage Badge */}
              <div className="space-y-1.5 md:max-w-md">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                      isRed
                        ? "bg-red-600 text-white border-red-700"
                        : isAmber
                        ? "bg-amber-500 text-white border-amber-600"
                        : "bg-emerald-600 text-white border-emerald-700"
                    }`}
                  >
                    {patient.triageColor}
                  </span>

                  <h3 className="font-extrabold text-sm sm:text-base text-[#2A2119]">
                    {patient.name}
                  </h3>

                  <span className="text-xs text-stone-500 font-medium">
                    ({patient.age}y &bull; {patient.gender || "Patient"} &bull; {patient.language})
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-stone-600 flex-wrap">
                  <span className="font-semibold text-stone-700">Conditions:</span>
                  <span>{patient.conditions?.join(", ") || "Chronic follow-up"}</span>
                </div>

                <p className="text-xs text-stone-600 font-medium leading-relaxed">
                  <strong>Assessment:</strong>{" "}
                  {(patient.triageReason || "Routine chronic care follow-up")
                    .replace(/\s*\([A-Z0-9_-]+\)/g, "")
                    .replace(/\b(?:RED|AMBER)-[A-Z0-9_-]+\b:?\s*/g, "")
                    .trim()}
                </p>
              </div>

              {/* Middle Column: 7-Day Computed Snapshot */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs py-2 md:py-0 border-y md:border-y-0 md:border-x border-stone-100 md:px-5">
                <div>
                  <span className="text-[10px] text-stone-500 uppercase block font-semibold">Blood Pressure</span>
                  <span className="font-bold text-[#2A2119]">
                    {stats.bp.avgSystolic ? `${stats.bp.avgSystolic}/${stats.bp.avgDiastolic}` : "No readings"}
                  </span>
                  {stats.bp.hasTarget && (
                    <span className="text-[10px] text-stone-500 block">
                      {stats.bp.daysAboveTarget} of {stats.bp.recordedDays} days &gt; target
                    </span>
                  )}
                </div>

                <div>
                  <span className="text-[10px] text-stone-500 uppercase block font-semibold">Adherence (Ticks)</span>
                  <span
                    className={`font-bold ${
                      stats.adherence.overallAdherencePct >= 80
                        ? "text-emerald-700"
                        : stats.adherence.overallAdherencePct >= 60
                        ? "text-amber-700"
                        : "text-red-700"
                    }`}
                  >
                    {stats.adherence.overallAdherencePct}%
                  </span>
                  <span className="text-[10px] text-stone-500 block">
                    {stats.adherence.totalTaken}/{stats.adherence.totalExpected} doses
                  </span>
                </div>

                <div>
                  <span className="text-[10px] text-stone-500 uppercase block font-semibold">Weekly Status</span>
                  {hasRecentReview ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full mt-0.5">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      Reviewed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full mt-0.5">
                      <Clock className="w-3 h-3 text-amber-600" />
                      Needs Review
                    </span>
                  )}
                </div>
              </div>

              {/* Right Column: Action Button */}
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPatientReview(patient);
                  }}
                  className="px-4 py-2 bg-[#0B7A68] hover:bg-[#086153] text-white font-bold text-xs rounded-xl shadow-2xs flex items-center gap-1.5 transition cursor-pointer"
                >
                  <span>Open Weekly Review</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
