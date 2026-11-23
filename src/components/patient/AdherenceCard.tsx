"use client";

import React from "react";
import { DoseRecord } from "@/types/careloop";
import { CheckCircle2, AlertCircle, Clock, Pill, FileText, ArrowRight, ShieldCheck } from "lucide-react";

interface AdherenceCardProps {
  allDoses: DoseRecord[];
  todayDoses: DoseRecord[];
  language?: string;
  onOpenVisitSheet?: () => void;
}

export function AdherenceCard({
  allDoses,
  todayDoses,
  language = "English",
  onOpenVisitSheet,
}: AdherenceCardProps) {
  // 1. Calculate 7-day adherence metrics
  const cutoff7 = new Date();
  cutoff7.setDate(cutoff7.getDate() - 7);
  const cutoff7Str = cutoff7.toISOString().split("T")[0];

  const last7DaysDoses = allDoses.filter((d) => d.date >= cutoff7Str);
  const takenCount7 = last7DaysDoses.filter((d) => d.taken === true).length;
  const missedCount7 = last7DaysDoses.filter((d) => d.taken === false).length;
  const totalRecorded7 = takenCount7 + missedCount7;
  const adherenceRate7 = totalRecorded7 > 0 ? Math.round((takenCount7 / totalRecorded7) * 100) : 100;

  // 2. Today's ticks progress
  const todayTaken = todayDoses.filter((d) => d.taken === true).length;
  const todayTotal = todayDoses.length;
  const todayPending = todayDoses.filter((d) => d.taken === null || d.status === "no_report").length;

  // 3. Status tier & encouraging messages (respectful, never blaming)
  const isHigh = adherenceRate7 >= 85;
  const isModerate = adherenceRate7 >= 70 && adherenceRate7 < 85;

  const statusLabel = isHigh
    ? language === "Hindi"
      ? "उत्कृष्ट नियमितता (85%+ दवा ली)"
      : language === "Bengali"
      ? "চমৎকার নিয়মিততা (85%+ ওষুধ নেওয়া হয়েছে)"
      : "High Consistency (85%+ Taken)"
    : isModerate
    ? language === "Hindi"
      ? "मध्यम नियमितता (कुछ खुराक छूटीं)"
      : language === "Bengali"
      ? "মাঝারি নিয়মিততা (কিছু ডোজ বাদ পড়েছে)"
      : "Moderate Consistency"
    : language === "Hindi"
    ? "ध्यान देने योग्य (खुराक छूटी हैं)"
    : language === "Bengali"
    ? "মনোযোগ প্রয়োজন (ডোজ বাদ পড়েছে)"
    : "Needs Attention (Missed Doses)";

  const supportiveNote = isHigh
    ? language === "Hindi"
      ? "बहुत बढ़िया! समय पर दवाइयाँ लेने से आपका रक्तचाप और स्वास्थ्य सुरक्षित रहता है।"
      : language === "Bengali"
      ? "দারুণ ধারাবাহিকতা! সময়মতো ওষুধ খেলে আপনার রক্তচাপ ও শরীর সুরক্ষিত থাকে।"
      : "Great consistency! Taking your medicines on schedule protects your heart and organs."
    : language === "Hindi"
    ? "काम की व्यस्तता में दवा छूटना स्वाभाविक है। यदि समय बदलना हो, तो नीचे डॉक्टर को संदेश भेजें।"
    : language === "Bengali"
    ? "কাজের ব্যস্ততায় অনেক সময় ওষুধ বাদ পড়তে পারে। সময়সূচী কঠিন মনে হলে নিচের বক্সে ডাক্তারকে জানান।"
    : "Missed doses happen when life gets busy. If timing is difficult, you can tell your doctor in the note box below.";

  return (
    <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#E3DACD] shadow-xs space-y-3.5">
      {/* Top Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0B7A68]/10 text-[#0B7A68] flex items-center justify-center shrink-0">
            <Pill className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#2A2119] flex items-center gap-2">
              <span>Medication Adherence Card</span>
              <span className="text-[10px] font-normal text-stone-500 hidden sm:inline">(7-day record)</span>
            </h3>
            <p className="text-xs text-stone-500">
              {todayTotal > 0
                ? `Today: ${todayTaken} of ${todayTotal} doses recorded`
                : "Your prescription adherence tracker"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`text-xs px-2.5 py-1 rounded-full font-bold border ${
              isHigh
                ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                : isModerate
                ? "bg-amber-50 text-amber-800 border-amber-300"
                : "bg-rose-50 text-rose-800 border-rose-300"
            }`}
          >
            {adherenceRate7}% Adherent
          </span>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex justify-between text-[11px] text-stone-600 font-medium">
          <span>{statusLabel}</span>
          <span className="font-mono text-stone-500">
            {takenCount7} taken &bull; {missedCount7} missed in last 7 days
          </span>
        </div>
        <div className="w-full h-2 bg-stone-100 rounded-full overflow-hidden border border-stone-200/60">
          <div
            className={`h-full transition-all duration-300 ${
              isHigh ? "bg-[#0B7A68]" : isModerate ? "bg-amber-500" : "bg-rose-600"
            }`}
            style={{ width: `${Math.max(5, Math.min(100, adherenceRate7))}%` }}
          />
        </div>
      </div>

      {/* Today's Mini Ticks Summary */}
      <div className="grid grid-cols-3 gap-2 bg-[#FAF6F0] p-2.5 rounded-xl border border-[#E3DACD]/70 text-xs">
        <div className="flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span className="text-stone-700">
            <strong>{todayTaken}</strong> taken today
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
          <span className="text-stone-700">
            <strong>{todayDoses.filter((d) => d.taken === false).length}</strong> missed
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span className="text-stone-700">
            <strong>{todayPending}</strong> pending
          </span>
        </div>
      </div>

      {/* Supportive Message and Family Visit Sheet CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-stone-100">
        <p className="text-xs text-stone-600 italic leading-relaxed flex-1">
          &ldquo;{supportiveNote}&rdquo;
        </p>

        {onOpenVisitSheet && (
          <button
            type="button"
            onClick={onOpenVisitSheet}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#FAF6F0] hover:bg-[#F2ECE1] border border-[#E3DACD] text-[#0B7A68] hover:text-[#086153] rounded-xl font-bold text-xs cursor-pointer transition shrink-0 shadow-2xs"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Family Visit Sheet</span>
            <ArrowRight className="w-3 h-3 ml-0.5" />
          </button>
        )}
      </div>
    </div>
  );
}
