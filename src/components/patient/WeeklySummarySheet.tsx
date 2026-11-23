"use client";

import React, { useState } from "react";
import {
  Patient,
  Reading,
  DoseRecord,
  Medicine,
  LabTest,
  ChatMessage,
  PatientNote,
} from "@/types/careloop";
import { computeWeeklyStats } from "@/lib/weekly-review";
import { WeeklyReviewCharts } from "../doctor/WeeklyReviewCharts";
import {
  Printer,
  ChevronLeft,
  Calendar,
  Pill,
  CheckCircle2,
  AlertCircle,
  FileText,
  Activity,
  Heart,
  Download,
  Share2,
} from "lucide-react";

interface WeeklySummarySheetProps {
  patient: Patient;
  readings: Reading[];
  doses: DoseRecord[];
  medicines: Medicine[];
  tests?: LabTest[];
  notes?: PatientNote[];
  messages?: ChatMessage[];
  onBack?: () => void;
}

export function WeeklySummarySheet({
  patient,
  readings,
  doses,
  medicines,
  tests = [],
  notes = [],
  messages = [],
  onBack,
}: WeeklySummarySheetProps) {
  const [languageMode, setLanguageMode] = useState<"bilingual" | "patient" | "english">("bilingual");

  // Compute 7-day facts in pure TypeScript
  const stats = computeWeeklyStats(patient, readings, doses, notes, medicines);

  // Extract doctor's instructions sent to the patient
  // (Only approved patient-facing messages from doctor; NEVER doctor internal notes!)
  const doctorInstructions: Array<{
    id: string;
    date: string;
    text: string;
    englishText?: string;
    doctorName?: string;
  }> = [];

  // From notes where doctor replied
  for (const n of notes) {
    if (n.status === "doctor_replied" && (n.doctorReply || n.doctorReplyTranslated)) {
      doctorInstructions.push({
        id: `doc-n-${n.id}`,
        date: n.doctorRepliedAt ? n.doctorRepliedAt.split("T")[0] : n.date,
        text: n.doctorReplyTranslated || n.doctorReply || "",
        englishText: n.doctorReply || "",
        doctorName: n.doctorName || "Your doctor",
      });
    }
  }

  // From chat messages sent by doctor
  for (const m of messages) {
    if (m.sender === "doctor") {
      doctorInstructions.push({
        id: `doc-m-${m.id}`,
        date: m.timestamp ? m.timestamp.split("T")[0] : "",
        text: m.patientText || m.text,
        englishText: m.englishText || m.text,
        doctorName: "Your doctor",
      });
    }
  }

  const patientLang = patient.lastLanguage || patient.language || "English";
  const isHindi = patientLang.toLowerCase().includes("hindi");
  const isMarathi = patientLang.toLowerCase().includes("marathi");
  const isBengali = patientLang.toLowerCase().includes("bengali");

  const titleInLang = isHindi
    ? "मेरा साप्ताहिक स्वास्थ्य सारांश"
    : isMarathi
    ? "माझा साप्ताहिक आरोग्य सारांश"
    : isBengali
    ? "আমার সাপ্তাহিক স্বাস্থ্য সারাংশ"
    : "My Weekly Health Summary";

  const subtitleInLang = isHindi
    ? "आपके अपने इनपुट और डॉक्टर के निर्देशों पर आधारित (आप इसे किसी भी डॉक्टर को दिखा सकते हैं)"
    : isMarathi
    ? "तुमच्या नोंदींवर आणि डॉक्टरांच्या सूचनांवर आधारित (तुम्ही हे कोणत्याही डॉक्टरांना दाखवू शकता)"
    : isBengali
    ? "আপনার ইনপুট এবং ডাক্তারের নির্দেশাবলীর উপর ভিত্তি করে (আপনি এটি যে কোনো ডাক্তারকে দেখাতে পারেন)"
    : "Based strictly on your inputs & doctor instructions. You may show this to any doctor you choose.";

  return (
    <div className="space-y-4 font-sans text-[#2A2119]">
      {/* Top Action Bar (hidden when printing to PDF) */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-[#E3DACD] shadow-xs print:hidden">
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-1.5 rounded-xl border border-stone-200 hover:bg-stone-100 text-stone-600 cursor-pointer"
              title="Back"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <h2 className="text-sm font-bold text-[#2A2119]">My Weekly Summary</h2>
            <p className="text-[11px] text-stone-500">
              Download as PDF &bull; Printable for any doctor of your choice
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Language Toggle */}
          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-100 p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setLanguageMode("bilingual")}
              className={`px-2.5 py-1 rounded-md transition ${
                languageMode === "bilingual"
                  ? "bg-white text-[#0B7A68] shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Both Languages
            </button>
            <button
              type="button"
              onClick={() => setLanguageMode("patient")}
              className={`px-2.5 py-1 rounded-md transition ${
                languageMode === "patient"
                  ? "bg-white text-[#0B7A68] shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              {patientLang}
            </button>
            <button
              type="button"
              onClick={() => setLanguageMode("english")}
              className={`px-2.5 py-1 rounded-md transition ${
                languageMode === "english"
                  ? "bg-white text-[#0B7A68] shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              English
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Save as PDF / Print</span>
          </button>
        </div>
      </div>

      {/* ───────────────── PRINTABLE CONTAINER ───────────────── */}
      {/* STRICT SAFETY RULE:
          Leaves out triage colours, AI points, test suggestions, and doctor internal notes! */}
      <div className="bg-white p-5 sm:p-7 rounded-2xl border border-[#E3DACD] shadow-sm text-[#2A2119] print:p-0 print:border-none print:shadow-none print:m-0 space-y-6">
        {/* Document Header */}
        <div className="border-b-2 border-[#0B7A68] pb-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0B7A68]"></span>
              <span className="text-xs font-bold uppercase tracking-wider text-[#0B7A68]">
                CareLoop &bull; Chronic Disease Follow-up
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-[#2A2119] mt-1">
              {languageMode !== "english" ? titleInLang : "My Weekly Health Summary"}
            </h1>
            {languageMode === "bilingual" && patientLang !== "English" && (
              <h2 className="text-sm font-bold text-stone-600">My Weekly Health Summary</h2>
            )}
            <p className="text-xs text-stone-500 mt-1 max-w-xl">
              {languageMode !== "english" ? subtitleInLang : "Based strictly on your inputs & doctor instructions. You may show this to any doctor you choose."}
            </p>
          </div>

          <div className="text-right">
            <span className="text-[10px] text-stone-400 uppercase font-bold block">Patient Name</span>
            <span className="text-base font-extrabold text-[#2A2119]">{patient.name}</span>
            <span className="text-xs text-stone-500 block">
              {patient.age}y &bull; {patient.gender || "Patient"} &bull; Join: {patient.joinCode}
            </span>
            <span className="text-[10px] text-[#0B7A68] font-bold block mt-1">
              Week: {stats.startDate} to {stats.endDate}
            </span>
          </div>
        </div>

        {/* 1. BP AND SUGAR CHARTS */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#0B7A68]" />
            <span>1. Health Readings &amp; Trends</span>
          </h3>
          <WeeklyReviewCharts
            readings={readings}
            targets={patient.targets}
            conditions={patient.conditions}
            hideTargetEditButton={true}
          />
        </div>

        {/* 2. CURRENT MEDICINES AS PRESCRIBED */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
            <Pill className="w-3.5 h-3.5 text-[#0B7A68]" />
            <span>2. Current Medicines as Prescribed</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {medicines.map((m) => (
              <div
                key={m.id}
                className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/70 flex items-start gap-3"
              >
                <div className="w-8 h-8 rounded-lg bg-white border border-stone-200 flex items-center justify-center font-bold text-xs text-[#0B7A68] shrink-0">
                  Rx
                </div>
                <div>
                  <h4 className="font-bold text-sm text-[#2A2119]">{m.name} {m.dose}</h4>
                  <p className="text-xs text-stone-600 mt-0.5">{m.frequency} &bull; {m.timing}</p>
                  {m.prescribedBy && (
                    <p className="text-[10px] text-stone-400 mt-1">Prescribed by: {m.prescribedBy}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 3. DOSES TAKEN AND MISSED */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#0B7A68]" />
              <span>3. Doses Taken and Missed (Last 7 Days)</span>
            </h3>
            <span className="text-xs font-extrabold text-[#0B7A68]">
              {stats.adherence.overallAdherencePct}% Adherence ({stats.adherence.totalTaken} of {stats.adherence.totalExpected} doses)
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-stone-50 text-stone-600 font-bold border-b border-stone-200">
                <tr>
                  <th className="p-3">Medicine</th>
                  <th className="p-3 text-center">Taken</th>
                  <th className="p-3 text-center">Missed</th>
                  <th className="p-3 text-right">Adherence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {stats.adherence.byMedicine.map((m, i) => (
                  <tr key={i}>
                    <td className="p-3 font-bold text-[#2A2119]">
                      {m.name} {m.dose}
                    </td>
                    <td className="p-3 text-center font-bold text-emerald-700">{m.taken}</td>
                    <td className="p-3 text-center font-bold text-red-700">{m.missed}</td>
                    <td className="p-3 text-right font-bold text-stone-800">{m.pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 4. TESTS DONE WITH RESULTS */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#0B7A68]" />
            <span>4. Diagnostic Tests &amp; Laboratory Results</span>
          </h3>

          {tests.length === 0 ? (
            <div className="p-4 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-500 italic">
              No tests recorded
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-stone-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-stone-50 text-stone-600 font-bold border-b border-stone-200">
                  <tr>
                    <th className="p-3">Test Name</th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Result</th>
                    <th className="p-3">Reference Range</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {tests.map((t) => (
                    <tr key={t.id}>
                      <td className="p-3 font-bold text-[#2A2119]">{t.name}</td>
                      <td className="p-3 text-stone-600">{t.date}</td>
                      <td className="p-3 font-extrabold text-[#0B7A68]">{t.value} {t.unit}</td>
                      <td className="p-3 text-stone-500">{t.normalRange}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 5. DOCTOR'S INSTRUCTIONS SENT TO PATIENT ("From your doctor") */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
            <Heart className="w-3.5 h-3.5 text-[#0B7A68]" />
            <span>5. Doctor&apos;s Instructions Sent to You</span>
          </h3>

          {doctorInstructions.length === 0 ? (
            <div className="p-4 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-600">
              No new prescription instructions sent this week. Continue taking your current medicines as prescribed.
            </div>
          ) : (
            <div className="space-y-2.5">
              {doctorInstructions.map((ins) => (
                <div
                  key={ins.id}
                  className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/50 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[10px] text-stone-500">
                    <span className="font-bold text-[#0B7A68] uppercase tracking-wider">
                      From your doctor ({ins.doctorName || "Treating Doctor"})
                    </span>
                    {ins.date && <span>{ins.date}</span>}
                  </div>
                  <p className="font-bold text-sm text-[#2A2119] leading-relaxed">
                    &ldquo;{ins.text}&rdquo;
                  </p>
                  {ins.englishText && ins.englishText !== ins.text && languageMode === "bilingual" && (
                    <p className="text-xs text-stone-600 italic">
                      English: &ldquo;{ins.englishText}&rdquo;
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Disclaimer */}
        <div className="pt-4 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3 text-[11px] text-stone-500">
          <div>
            <strong>Patient Privacy Notice:</strong> This summary belongs to you. CareLoop never shares or sends this data to anyone automatically.
          </div>
          <div>
            Demo with fictional patients &bull; CareLoop Follow-up System
          </div>
        </div>
      </div>
    </div>
  );
}
