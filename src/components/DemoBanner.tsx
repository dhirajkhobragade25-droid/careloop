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
      <div className="w-full bg-[#2A2119] text-[#F7F2E8] py-1.5 px-3 sm:px-6 text-xs sm:text-sm font-medium tracking-wide shadow-sm flex flex-wrap items-center justify-between gap-2 border-b border-[#3D3025]">
        <div className="flex items-center gap-2 mx-auto sm:mx-0">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse"></span>
          <span className="font-semibold">Demo with fictional patients. Not for clinical use.</span>
        </div>

        <div className="flex items-center gap-2 mx-auto sm:mx-0">
          <button
            type="button"
            onClick={() => setShowAbout(true)}
            className="px-2.5 py-0.5 rounded-md bg-stone-700/80 hover:bg-stone-600 text-[#F7F2E8] text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
            title="Read CareLoop Safety Rules & Architecture"
          >
            <Info className="w-3.5 h-3.5 text-teal-300" />
            <span>About CareLoop</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            disabled={isResetting}
            className="px-2.5 py-0.5 rounded-md bg-stone-700/80 hover:bg-stone-600 text-[#F7F2E8] text-xs font-semibold flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
            title="Restore seed data"
          >
            <RotateCcw className={`w-3.5 h-3.5 text-amber-300 ${isResetting ? "animate-spin" : ""}`} />
            <span>{isResetting ? "Resetting..." : "Reset Demo"}</span>
          </button>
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
