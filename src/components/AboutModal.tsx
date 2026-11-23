"use client";

import React from "react";
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  FileCode,
  AlertOctagon,
  Stethoscope,
  ListOrdered,
  X,
  Info,
  Sparkles,
} from "lucide-react";

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onResetDemo?: () => void;
}

export function AboutModal({ isOpen, onClose, onResetDemo }: AboutModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white border border-[#E3DACD] rounded-3xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 my-auto">
        {/* Header - projector & mobile friendly */}
        <div className="p-5 sm:p-6 border-b border-[#E3DACD] bg-[#FAF6F0] flex items-start justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-[#0B7A68] text-white">
                About CareLoop
              </span>
              <span className="text-xs text-stone-500 font-medium">Safety Architecture &amp; Demo</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#2A2119] mt-1 tracking-tight">
              CareLoop: Autonomous Chronic Care Loop
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 mt-1">
              Closing the gap between clinic visits for Hypertension, Diabetes, and Heart Failure.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-stone-200 text-stone-500 cursor-pointer transition shrink-0"
            title="Close"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 text-[#2A2119]">
          {/* Mission & Overview */}
          <section className="space-y-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
              <Info className="w-4 h-4 text-[#0B7A68]" />
              What CareLoop Does
            </h3>
            <p className="text-sm sm:text-base leading-relaxed text-stone-800">
              In India, chronic disease management fails between 3-month clinic visits. Patients forget doses, experience symptoms, or change routines without clinical guidance. <strong>CareLoop</strong> connects patients directly to their doctor’s clinic through daily conversational WhatsApp-style check-ins, automated vitals tracking, intelligent medical report intake, and weekly reviews.
            </p>
          </section>

          {/* 5 Core Safety Rules */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-red-900 flex items-center gap-1.5">
                <ShieldCheck className="w-5 h-5 text-[#0B7A68]" />
                The 5 Non-Negotiable Safety Rules
              </h3>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                Enforced in Code
              </span>
            </div>

            <div className="space-y-2.5">
              {/* Rule 1 */}
              <div className="p-3.5 rounded-2xl border-2 border-stone-200 bg-[#FAF6F0] flex items-start gap-3">
                <div className="w-7 h-7 rounded-xl bg-[#0B7A68] text-white flex items-center justify-center font-black text-sm shrink-0 mt-0.5">
                  1
                </div>
                <div>
                  <h4 className="text-sm font-black text-[#2A2119]">The doctor approves every clinical step</h4>
                  <p className="text-xs sm:text-sm text-stone-600 mt-0.5 leading-snug">
                    AI and background agents propose draft messages, test suggestions, and dosage adjustments. No clinical action is communicated to the patient until the licensed doctor explicitly taps <strong>Approve</strong>.
                  </p>
                </div>
              </div>

              {/* Rule 2 */}
              <div className="p-3.5 rounded-2xl border-2 border-stone-200 bg-[#FAF6F0] flex items-start gap-3">
                <div className="w-7 h-7 rounded-xl bg-[#0B7A68] text-white flex items-center justify-center font-black text-sm shrink-0 mt-0.5">
                  2
                </div>
                <div>
                  <h4 className="text-sm font-black text-[#2A2119]">Rules run as plain code</h4>
                  <p className="text-xs sm:text-sm text-stone-600 mt-0.5 leading-snug">
                    Triage categorization (Red, Amber, Green), blood pressure safety cutoffs (&ge; 180/120 mmHg), hypoglycemia cutoffs (&lt; 70 mg/dL), and clinical test scheduling intervals run strictly as deterministic TypeScript code — never delegated to an LLM.
                  </p>
                </div>
              </div>

              {/* Rule 3 */}
              <div className="p-3.5 rounded-2xl border-2 border-stone-200 bg-[#FAF6F0] flex items-start gap-3">
                <div className="w-7 h-7 rounded-xl bg-[#0B7A68] text-white flex items-center justify-center font-black text-sm shrink-0 mt-0.5">
                  3
                </div>
                <div>
                  <h4 className="text-sm font-black text-[#2A2119]">Emergency advice is fixed text</h4>
                  <p className="text-xs sm:text-sm text-stone-600 mt-0.5 leading-snug">
                    Red-flag emergencies (chest pain, severe dyspnea, hypertensive crisis) trigger an instantaneous, hardcoded emergency directive with emergency phone numbers in the patient’s language (Hindi, Bengali, Marathi, English) without waiting for LLM completion.
                  </p>
                </div>
              </div>

              {/* Rule 4 */}
              <div className="p-3.5 rounded-2xl border-2 border-stone-200 bg-[#FAF6F0] flex items-start gap-3">
                <div className="w-7 h-7 rounded-xl bg-[#0B7A68] text-white flex items-center justify-center font-black text-sm shrink-0 mt-0.5">
                  4
                </div>
                <div>
                  <h4 className="text-sm font-black text-[#2A2119]">Only the doctor answers medicine questions</h4>
                  <p className="text-xs sm:text-sm text-stone-600 mt-0.5 leading-snug">
                    If a patient asks whether to stop, double, or adjust medication, the agent is strictly prohibited from answering. It flags the message for immediate doctor review and provides a safe holding message.
                  </p>
                </div>
              </div>

              {/* Rule 5 */}
              <div className="p-3.5 rounded-2xl border-2 border-stone-200 bg-[#FAF6F0] flex items-start gap-3">
                <div className="w-7 h-7 rounded-xl bg-[#0B7A68] text-white flex items-center justify-center font-black text-sm shrink-0 mt-0.5">
                  5
                </div>
                <div>
                  <h4 className="text-sm font-black text-[#2A2119]">Every agent step is logged</h4>
                  <p className="text-xs sm:text-sm text-stone-600 mt-0.5 leading-snug">
                    Every background evaluation, Gemini prompt/response, test interval check, and triage decision is recorded immutably in the <strong>Agent Log</strong> with exact millisecond timestamps, inputs, and rule triggers for auditability.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Fictional Patients Disclaimer */}
          <div className="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50 text-amber-950 flex items-center gap-3">
            <AlertOctagon className="w-6 h-6 text-amber-700 shrink-0" />
            <div className="text-xs sm:text-sm font-semibold">
              <strong>All patients are fictional. Not for clinical use.</strong>
              <p className="font-normal text-amber-900 mt-0.5">
                All records, medical histories, vitals, lab reports, and doctor responses are generated for demonstration and safety evaluation purposes only.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-[#E3DACD] bg-[#FAF6F0] flex flex-col sm:flex-row items-center justify-between gap-3">
          {onResetDemo && (
            <button
              type="button"
              onClick={() => {
                onResetDemo();
                onClose();
              }}
              className="px-4 py-2 text-xs font-bold text-stone-700 hover:text-stone-900 bg-white border border-stone-300 rounded-xl hover:bg-stone-100 cursor-pointer transition shadow-2xs"
            >
              Reset Demo Data to Initial Seed
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-6 py-2.5 bg-[#0B7A68] hover:bg-[#086153] text-white font-bold text-sm rounded-xl cursor-pointer shadow-xs transition ml-auto"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
