"use client";

import React, { useState } from "react";
import { AboutModal } from "./AboutModal";
import { Info, RotateCcw } from "lucide-react";
import { authenticatedFetch } from "@/lib/api-client";

export function DemoBanner() {
  const [showAbout, setShowAbout] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const handleReset = async () => {
    if (!window.confirm("Reset all patients, vitals, doses, notes, and tests back to initial demo seed data?")) {
      return;
    }
    setIsResetting(true);
    try {
      const res = await authenticatedFetch("/api/demo/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Failed to reset demo");
      alert("Demo data successfully restored to initial seed state!");
      window.location.reload();
    } catch (err) {
      console.error("Reset demo error:", err);
      alert("Failed to reset demo data.");
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <>
      <div className="w-full bg-white text-ink-2 py-2 px-3 sm:px-6 text-[11px] sm:text-xs font-medium flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line">
        <div className="flex items-center gap-2 mx-auto sm:mx-0">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-500" aria-hidden="true"></span>
          <span className="font-semibold text-ink">Demo with fictional patients. Not for clinical use.</span>
        </div>

        <div className="flex items-center gap-2 mx-auto sm:mx-0">
          <button
            type="button"
            onClick={() => setShowAbout(true)}
            className="px-2 py-0.5 rounded-md text-brand hover:bg-brand-soft text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
            title="Read CareLoop Safety Rules & Architecture"
          >
            <Info className="w-3.5 h-3.5" aria-hidden="true" />
            <span>About CareLoop</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            disabled={isResetting}
            className="px-2 py-0.5 rounded-md text-ink-2 hover:bg-surface-2 text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
            title="Restore seed data"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{isResetting ? "Resetting..." : "Reset Demo"}</span>
          </button>
          {/* The demo role switch renders here (RoleSwitcherModal) */}
          <span id="demo-role-slot" className="contents" />
        </div>
      </div>

      <AboutModal
        isOpen={showAbout}
        onClose={() => setShowAbout(false)}
        onResetDemo={handleReset}
      />
    </>
  );
}
