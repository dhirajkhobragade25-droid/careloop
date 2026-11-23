"use client";

import React from "react";
import { Patient, Medicine, DoseRecord } from "@/types/careloop";
import {
  Printer,
  PhoneCall,
  CheckCircle2,
  AlertCircle,
  Clock,
  Pill,
  Calendar,
  MessageSquare,
  ShieldCheck,
  Heart,
  ChevronLeft,
} from "lucide-react";

export interface LatestDoctorMessage {
  text: string;
  englishText?: string;
  timestamp?: string;
  doctorName?: string;
  source?: "chat" | "note";
}

export interface NextCheckInInfo {
  when: string;
  what?: string;
  frequency?: string;
}

interface FamilyVisitSheetProps {
  patient: Patient;
  medicines: Medicine[];
  todayDoses: DoseRecord[];
  allDoses?: DoseRecord[];
  latestDoctorMessage?: LatestDoctorMessage | null;
  nextCheckIn?: NextCheckInInfo | null;
  onBack?: () => void;
}

export function FamilyVisitSheet({
  patient,
  medicines,
  todayDoses,
  allDoses = [],
  latestDoctorMessage,
  nextCheckIn,
  onBack,
}: FamilyVisitSheetProps) {
  const todayDateFormatted = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // Calculate adherence rate for 7 days
  const cutoff7 = new Date();
  cutoff7.setDate(cutoff7.getDate() - 7);
  const cutoff7Str = cutoff7.toISOString().split("T")[0];
  const last7DaysDoses = allDoses.filter((d) => d.date >= cutoff7Str);
  const takenCount7 = last7DaysDoses.filter((d) => d.taken === true).length;
  const missedCount7 = last7DaysDoses.filter((d) => d.taken === false).length;
  const total7 = takenCount7 + missedCount7;
  const adherenceRate7 = total7 > 0 ? Math.round((takenCount7 / total7) * 100) : 100;

  // Next check-in string fallback
  const nextCheckInDisplay =
    nextCheckIn?.when ||
    (patient.checkinFrequency === "daily"
      ? "Tomorrow, 8:00 AM (Daily check-in)"
      : patient.checkinFrequency === "twice_daily"
      ? "Today evening (Twice-daily check-in)"
      : patient.checkinFrequency === "every_2_days"
      ? "In 2 days (Alternate day check-in)"
      : patient.checkinFrequency === "weekly"
      ? "Next week (Weekly follow-up)"
      : "Tomorrow, 8:00 AM (Daily routine follow-up)");

  const nextCheckInAction =
    nextCheckIn?.what ||
    "Check blood pressure / sugar readings and record morning & evening medicines.";

  // Doctor message fallback
  const doctorMsgText =
    latestDoctorMessage?.text ||
    latestDoctorMessage?.englishText ||
    "All current medicines are active. Continue taking your prescribed doses as advised.";
  const doctorMsgEnglish = latestDoctorMessage?.englishText;
  const doctorMsgDate = latestDoctorMessage?.timestamp
    ? new Date(latestDoctorMessage.timestamp).toLocaleDateString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="space-y-4 font-sans">
      {/* Top Action Bar (hidden when printing) */}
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
            <h2 className="text-sm font-bold text-[#2A2119]">Family Visit Sheet</h2>
            <p className="text-[11px] text-stone-500">
              One-page printable summary for family &amp; caregivers
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {patient.familyContact?.phone && (
            <a
              href={`tel:${patient.familyContact.phone}`}
              className="px-3.5 py-2 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition"
              title={`Call ${patient.familyContact.name}`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>
                Call {patient.familyContact.name} ({patient.familyContact.relation})
              </span>
            </a>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-stone-800 hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Sheet</span>
          </button>
        </div>
      </div>

      {/* ONE-PAGE PRINTABLE CONTAINER (page-break-inside: avoid) */}
      <div className="bg-white p-5 sm:p-7 rounded-2xl border border-[#E3DACD] shadow-sm text-[#2A2119] print:p-0 print:border-none print:shadow-none print:m-0 space-y-5">
        {/* Document Header */}
        <div className="border-b-2 border-[#0B7A68] pb-3.5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0B7A68]"></span>
              <span className="text-xs font-bold uppercase tracking-wider text-[#0B7A68]">
                CareLoop &bull; Chronic Disease Follow-up
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#2A2119] mt-0.5">
              Family Visit &amp; Care Sheet
            </h1>
            <p className="text-xs text-stone-500">
              Printed on: {todayDateFormatted} &bull; Confidential Clinical Summary for Family
            </p>
          </div>

          <div className="text-left sm:text-right text-xs text-stone-600 bg-[#FAF6F0] p-2.5 rounded-xl border border-[#E3DACD] print:border-stone-300">
            <div>
              <strong className="text-stone-900">Patient:</strong> {patient.name} ({patient.age}y &bull;{" "}
              {patient.gender || "Patient"})
            </div>
            <div>
              <strong className="text-stone-900">Conditions:</strong> {patient.conditions.join(", ")}
            </div>
            <div>
              <strong className="text-stone-900">Language:</strong> {patient.language} &bull;{" "}
              <strong className="text-stone-900">Code:</strong> {patient.joinCode}
            </div>
          </div>
        </div>

        {/* Family Contact & Helpline Call Bar */}
        <div className="p-3 bg-emerald-50/80 rounded-xl border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Heart className="w-4 h-4 text-[#0B7A68] shrink-0" />
            <div>
              <span className="font-semibold text-emerald-950">Family Contact: </span>
              <strong>{patient.familyContact?.name || "Family Member"}</strong> (
              {patient.familyContact?.relation || "Contact"}) &bull;{" "}
              <span className="font-mono">{patient.familyContact?.phone}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {patient.familyContact?.phone && (
              <a
                href={`tel:${patient.familyContact.phone}`}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-lg text-xs font-bold shadow-2xs print:hidden"
              >
                <PhoneCall className="w-3 h-3" />
                <span>Call {patient.familyContact.name}</span>
              </a>
            )}
            <span className="text-[11px] text-stone-600 hidden sm:inline">
              Emergency: <strong>108 / 112</strong>
            </span>
          </div>
        </div>

        {/* 2-Column Grid for Medicines and Today's Ticks */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* SECTION 1: MEDICINES */}
          <div className="space-y-2">
            <div className="flex items-center justify-between border-b border-stone-200 pb-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B7A68] flex items-center gap-1.5">
                <Pill className="w-3.5 h-3.5" />
                <span>1. Active Prescription Medicines ({medicines.length})</span>
              </h3>
              <span className="text-[10px] text-stone-500">Doctor Prescribed</span>
            </div>

            <div className="space-y-2">
              {medicines.length === 0 ? (
                <div className="p-3 bg-stone-50 rounded-xl text-stone-400 text-xs text-center">
                  No active medicines listed.
                </div>
              ) : (
                medicines.map((m) => (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-xl border border-[#E3DACD] bg-[#FDFBF7] text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between">
                      <strong className="text-stone-900 text-sm">
                        {m.name} {m.dose}
                      </strong>
                      <span className="text-[10px] px-2 py-0.5 rounded font-mono font-semibold bg-stone-200/80 text-stone-800">
                        {m.frequency}
                      </span>
                    </div>
                    <div className="text-stone-600 text-[11px]">
                      <strong>Timing:</strong> {m.timing}
                    </div>
                    {m.rawText && m.rawText !== `${m.name} ${m.dose}` && (
                      <div className="text-stone-500 text-[10px] italic">
                        Prescription note: &ldquo;{m.rawText}&rdquo;
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* SECTION 2: TODAY'S TICKS */}
          <div className="space-y-2">
            <div className="flex items-center justify-between border-b border-stone-200 pb-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B7A68] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>2. Today&apos;s Medicine Ticks ({todayDoses.length})</span>
              </h3>
              <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                7-Day Adherence: {adherenceRate7}%
              </span>
            </div>

            <div className="space-y-2">
              {todayDoses.length === 0 ? (
                <div className="p-3 bg-stone-50 rounded-xl text-stone-400 text-xs text-center">
                  No scheduled doses logged for today.
                </div>
              ) : (
                todayDoses.map((d) => {
                  const isTaken = d.taken === true;
                  const isNotTaken = d.taken === false;
                  const isPending = d.taken === null || d.status === "no_report";

                  return (
                    <div
                      key={d.id}
                      className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        isTaken
                          ? "bg-emerald-50/70 border-emerald-200"
                          : isNotTaken
                          ? "bg-red-50/70 border-red-200"
                          : "bg-amber-50/50 border-amber-200"
                      }`}
                    >
                      <div>
                        <div className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">
                          {d.timeOfDay}
                        </div>
                        <div className="font-bold text-stone-900 text-sm">
                          {d.rawText || d.medicine}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isTaken && (
                          <span className="px-2 py-1 rounded-lg bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>✓ Taken</span>
                          </span>
                        )}
                        {isNotTaken && (
                          <span className="px-2 py-1 rounded-lg bg-red-700 text-white font-bold text-[11px] flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" />
                            <span>✗ Missed</span>
                          </span>
                        )}
                        {isPending && (
                          <span className="px-2 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 font-semibold text-[11px] flex items-center gap-1">
                            <Clock className="w-3 h-3 text-amber-700" />
                            <span>Pending tick</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* 2-Column Grid for Next Check-In and Doctor's Latest Message */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* SECTION 3: NEXT CHECK-IN */}
          <div className="p-4 rounded-xl border border-[#E3DACD] bg-[#FAF6F0] space-y-2 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B7A68] flex items-center gap-1.5 border-b border-[#E3DACD] pb-1">
              <Calendar className="w-3.5 h-3.5" />
              <span>3. Next Scheduled Check-In</span>
            </h3>

            <div className="space-y-1">
              <div className="text-sm font-bold text-stone-900">{nextCheckInDisplay}</div>
              <p className="text-stone-600 text-xs leading-relaxed">{nextCheckInAction}</p>
            </div>

            <div className="pt-2 border-t border-stone-200/80 text-[11px] text-stone-500 space-y-0.5">
              <div>
                <strong>BP Target:</strong> &lt; {patient.targets.bp_systolic || 130}/
                {patient.targets.bp_diastolic || 80} mmHg
              </div>
              {patient.targets.sugar_fasting && (
                <div>
                  <strong>Fasting Sugar Target:</strong> &lt; {patient.targets.sugar_fasting} mg/dL
                </div>
              )}
              {patient.targets.weight_kg && (
                <div>
                  <strong>Target Weight:</strong> {patient.targets.weight_kg} kg
                </div>
              )}
            </div>
          </div>

          {/* SECTION 4: DOCTOR'S LATEST MESSAGE */}
          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-emerald-200 pb-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B7A68] flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>4. Doctor&apos;s Latest Message</span>
              </h3>
              {doctorMsgDate && <span className="text-[10px] text-stone-500">{doctorMsgDate}</span>}
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-emerald-900 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0B7A68]" />
                <span>From your doctor:</span>
              </div>
              <p className="text-sm font-bold text-stone-950 leading-relaxed bg-white p-3 rounded-lg border border-emerald-200 shadow-2xs">
                &ldquo;{doctorMsgText}&rdquo;
              </p>
              {doctorMsgEnglish && doctorMsgEnglish !== doctorMsgText && (
                <div className="text-[11px] text-stone-600 italic">
                  English copy: &ldquo;{doctorMsgEnglish}&rdquo;
                </div>
              )}
            </div>

            {latestDoctorMessage?.doctorName && (
              <div className="text-[10px] text-stone-500 text-right">
                Sent by {latestDoctorMessage.doctorName}
              </div>
            )}
          </div>
        </div>

        {/* Footer Notice */}
        <div className="pt-2 border-t border-[#E3DACD] text-[10px] text-stone-500 flex flex-wrap items-center justify-between gap-2">
          <span>
            CareLoop Chronic Care Follow-up &bull; Patient-owned summary &bull; Emergency Ambulance: 108 &bull; National: 112
          </span>
          <span className="font-mono">Code: {patient.joinCode}</span>
        </div>
      </div>
    </div>
  );
}
