"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Patient } from "@/types/careloop";
import { Stethoscope, User, RefreshCw, X, Sparkles } from "lucide-react";
import { authenticatedFetch } from "@/lib/api-client";

interface RoleSwitcherModalProps {
  currentRole: "landing" | "doctor" | "patient";
  currentPatientId?: string;
  patients: Patient[];
  isDemoUser?: boolean;
  onSelectDoctor: () => void;
  onSelectPatient: (patientId: string) => void;
  onResetData?: () => void;
}

export function RoleSwitcherModal({
  currentRole,
  currentPatientId,
  patients,
  isDemoUser = false,
  onSelectDoctor,
  onSelectPatient,
  onResetData,
}: RoleSwitcherModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  // The switch lives in the demo banner at the top (no floating button over the content)
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.getElementById("demo-role-slot"));
  }, []);

  // Controlled by NEXT_PUBLIC_DEMO_MODE AND user being a demo account
  const isDemoMode = process.env.NEXT_PUBLIC_DEMO_MODE !== "false";

  if (!isDemoMode || !isDemoUser) {
    return null;
  }

  return (
    <>
      {slot
        ? createPortal(
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              aria-label="Demo: switch between doctor and patient"
              className="px-2 py-0.5 rounded-md text-brand hover:bg-brand-soft text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
            >
              <span>Switch role</span>
            </button>,
            slot
          )
        : (
          <div className="fixed bottom-28 right-3 z-40">
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              aria-label="Demo: switch between doctor and patient"
              className="px-2.5 py-1.5 bg-ink/85 text-white rounded-full text-[11px] font-semibold shadow-lg cursor-pointer"
            >
              Switch role
            </button>
          </div>
        )}

      {/* Switcher Modal */}
      {isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] border border-line rounded-3xl max-w-md w-full p-6 shadow-2xl relative animate-in fade-in zoom-in-95 duration-150">
            <button
              onClick={() => setIsOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 mb-1">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                Demo Mode Active
              </span>
              <span className="text-[11px] text-zinc-400 font-mono">NEXT_PUBLIC_DEMO_MODE</span>
            </div>
            <h2 className="text-xl font-bold text-ink mb-1">Jump Role for Testing</h2>
            <p className="text-xs text-zinc-600 mb-5">
              Jump instantly to the Doctor Portal or any of the 5 fictional patients.
            </p>

            {/* Doctor option */}
            <div className="mb-4">
              <button
                onClick={() => {
                  onSelectDoctor();
                  setIsOpen(false);
                }}
                className={`w-full p-3.5 rounded-2xl border flex items-center justify-between text-left transition cursor-pointer ${
                  currentRole === "doctor"
                    ? "bg-brand/10 border-brand text-brand"
                    : "bg-surface/60 hover:bg-surface border-line text-ink"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center">
                    <Stethoscope className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-sm">Doctor Portal</div>
                    <div className="text-[11px] opacity-75">Triage queue &bull; Approvals &bull; New Patient</div>
                  </div>
                </div>
                {currentRole === "doctor" && (
                  <span className="text-xs bg-brand text-white px-2 py-0.5 rounded-full font-medium">
                    Active
                  </span>
                )}
              </button>
            </div>

            {/* Patients list */}
            <div>
              <label className="text-xs font-semibold text-zinc-500 uppercase tracking-wider block mb-2">
                Jump to Demo Patient
              </label>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {patients.map((p) => {
                  const isSelected = currentRole === "patient" && currentPatientId === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => {
                        onSelectPatient(p.id);
                        setIsOpen(false);
                      }}
                      className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left transition cursor-pointer ${
                        isSelected
                          ? "bg-brand/10 border-brand text-brand"
                          : "bg-white hover:bg-zinc-50 border-line text-ink"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-zinc-200 text-zinc-700 flex items-center justify-center font-bold text-xs">
                          {p.name
                            .split(" ")
                            .map((w) => w[0])
                            .join("")}
                        </div>
                        <div>
                          <div className="font-bold text-xs">{p.name}</div>
                          <div className="text-[10px] text-zinc-500">
                            {p.conditions.join(", ")} &bull; Code: <strong>{p.joinCode}</strong>
                          </div>
                        </div>
                      </div>
                      {isSelected ? (
                        <span className="text-[10px] bg-brand text-white px-2 py-0.5 rounded-full font-medium">
                          Active
                        </span>
                      ) : (
                        <span className="text-[11px] text-zinc-400 font-medium">Open &rarr;</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Demo Controls */}
            <div className="mt-5 pt-4 border-t border-line flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (onResetData) {
                    onResetData();
                  } else {
                    if (window.confirm("Reset all patient data to demo seed state?")) {
                      await authenticatedFetch("/api/demo/reset", { method: "POST" });
                      window.location.reload();
                    }
                  }
                }}
                className="px-3 py-1.5 rounded-xl border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-ink text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-600" />
                <span>Reset Demo Data</span>
              </button>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-4 py-1.5 rounded-xl bg-brand hover:bg-brand-strong text-white text-xs font-bold cursor-pointer transition shadow-2xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
