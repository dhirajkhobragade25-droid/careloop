"use client";

import React from "react";

export function DemoBanner() {
  return (
    <div className="w-full bg-[#2A2119] text-[#F7F2E8] py-1.5 px-4 text-center text-xs sm:text-sm font-medium tracking-wide shadow-sm flex items-center justify-center gap-2">
      <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
      <span>Demo with fictional patients. Not for clinical use.</span>
    </div>
  );
}
