"use client";

import React, { useState, useEffect } from "react";
import {
  Patient,
  LabTest,
  Medicine,
  MedChange,
  TestSuggestionGroup,
  TestSuggestionItem,
} from "@/types/careloop";
import {
  generateCodeTestSuggestions,
  combineCodeAndGeminiSuggestions,
  isTestAbnormal,
  formatTimeAgo,
} from "@/lib/test-rules";
import { approveTestSuggestion } from "@/lib/data-store";
import { authenticatedFetch } from "@/lib/api-client";
import {
  FlaskConical,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  ShieldCheck,
  Check,
  X,
  FileText,
  AlertTriangle,
  RefreshCw,
  Info,
} from "lucide-react";

interface TestsCardProps {
  patient: Patient;
  tests: LabTest[];
  medicines: Medicine[];
  medChanges?: MedChange[];
  doctorName?: string;
}

export function TestsCard({
  patient,
  tests,
  medicines,
  medChanges = [],
  doctorName = "Dr. Verma",
}: TestsCardProps) {
  // 1. Initial plain TypeScript code rules evaluation (Safety Floor)
  const [suggestionGroups, setSuggestionGroups] = useState<TestSuggestionGroup[]>(() =>
    generateCodeTestSuggestions(patient, tests, medicines, medChanges)
  );

  const [isLoadingAi, setIsLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Per-item approval & dismissal state
  const [approvingItemId, setApprovingItemId] = useState<string | null>(null);
  const [doctorNoteInput, setDoctorNoteInput] = useState("");
  const [approvedItems, setApprovedItems] = useState<Record<string, { note?: string; time: string }>>({});
  const [dismissedItems, setDismissedItems] = useState<Record<string, { note?: string }>>({});

  // 2. Query Gemini for AI suggestion additions and combine with safety floor
  const fetchGeminiAdditions = async () => {
    setIsLoadingAi(true);
    setAiError(null);

    // Baseline code rules safety floor
    const codeFloor = generateCodeTestSuggestions(patient, tests, medicines, medChanges);

    try {
      const res = await authenticatedFetch("/api/tests/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient,
          tests,
          medicines,
          medChanges,
          codeSuggestions: codeFloor,
        }),
      });

      if (!res.ok) throw new Error("AI suggestion endpoint returned error");
      const data = await res.json();

      if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        const combined = combineCodeAndGeminiSuggestions(codeFloor, data.suggestions);
        setSuggestionGroups(combined);
      } else {
        // Fallback to code suggestions alone
        setSuggestionGroups(codeFloor);
      }
    } catch (err: any) {
      console.warn("[TestsCard] AI fetch failed, showing code suggestions alone:", err);
      setAiError("Gemini suggestions unavailable; showing safety-floor code rules alone.");
      setSuggestionGroups(codeFloor);
    } finally {
      setIsLoadingAi(false);
    }
  };

  useEffect(() => {
    fetchGeminiAdditions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id, tests.length, medicines.length]);

  // Handle doctor approving a suggestion line
  const handleConfirmApproval = async (item: TestSuggestionItem) => {
    try {
      await approveTestSuggestion(patient.id, patient.name, item, doctorNoteInput);
      setApprovedItems((prev) => ({
        ...prev,
        [item.id]: {
          note: doctorNoteInput.trim() || undefined,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      }));
      setApprovingItemId(null);
      setDoctorNoteInput("");
    } catch (err) {
      console.error("[TestsCard] Approval failed:", err);
    }
  };

  // Handle doctor dismissing a suggestion line
  const handleDismiss = (item: TestSuggestionItem) => {
    setDismissedItems((prev) => ({
      ...prev,
      [item.id]: { note: "Marked not needed by doctor" },
    }));
  };

  // Sort tests by date desc
  const sortedTests = [...tests].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  return (
    <div className="space-y-6 text-[#2A2119]">
      {/* Card Header & Safety Disclaimer */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#E3DACD] shadow-xs flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-[#0B7A68]" />
            <h3 className="text-base font-extrabold text-[#2A2119]">
              Diagnostic Tests &amp; Clinical Follow-up Suggestions
            </h3>
            <span className="bg-[#0B7A68]/10 text-[#0B7A68] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
              Doctor View Only
            </span>
          </div>
          <p className="text-xs text-stone-500 mt-1 max-w-2xl leading-relaxed">
            Suggestions come from <strong>plain code rules</strong> (safety floor) and <strong>Gemini AI</strong>.
            Goal: patients do not pay for repeat tests that were recently normal. Gemini never orders or prescribes; only your approval moves a line to the Approvals Log.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchGeminiAdditions}
          disabled={isLoadingAi}
          className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAi ? "animate-spin text-[#0B7A68]" : ""}`} />
          <span>{isLoadingAi ? "Evaluating AI..." : "Re-evaluate"}</span>
        </button>
      </div>

      {aiError && (
        <div className="text-xs p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-700 shrink-0" />
          <span>{aiError}</span>
        </div>
      )}

      {/* ───────────────── 1. RECENT TESTS TABLE ───────────────── */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#E3DACD] shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-extrabold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-[#0B7A68]" />
            <span>Recent Tests ({sortedTests.length})</span>
          </h4>
          <span className="text-[11px] text-stone-500">Normal vs Abnormal evaluated by lab reference range</span>
        </div>

        {sortedTests.length === 0 ? (
          <div className="p-4 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-500 italic">
            No recent laboratory tests recorded for this patient.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#F7F2E8] text-stone-700 font-bold border-b border-[#E3DACD]">
                <tr>
                  <th className="p-3">Test Name</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Result</th>
                  <th className="p-3">Reference Range</th>
                  <th className="p-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {sortedTests.map((t) => {
                  const abnormalInfo = isTestAbnormal(t);
                  return (
                    <tr key={t.id} className="hover:bg-stone-50/70 transition">
                      <td className="p-3 font-bold text-[#2A2119]">{t.name}</td>
                      <td className="p-3 text-stone-600 font-mono">{t.date}</td>
                      <td className="p-3 font-extrabold text-stone-900">
                        {t.value} {t.unit || ""}
                      </td>
                      <td className="p-3 text-stone-500">{t.normalRange || "—"}</td>
                      <td className="p-3 text-right">
                        {abnormalInfo.isAbnormal ? (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-300"
                            title={abnormalInfo.reason}
                          >
                            <AlertCircle className="w-3 h-3" />
                            <span>Abnormal</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Normal</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ───────────────── 2. SUGGESTIONS IN THREE GROUPS ───────────────── */}
      <div className="space-y-4">
        {suggestionGroups.map((group) => {
          const visibleItems = group.items.filter((it) => !dismissedItems[it.id]);

          const isThisWeek = group.group === "this_week";
          const isNextDraw = group.group === "next_blood_draw";
          const isRecentlyDone = group.group === "recently_done";

          const containerStyle = isThisWeek
            ? "border-red-200 bg-red-50/20"
            : isNextDraw
            ? "border-blue-200 bg-blue-50/20"
            : "border-emerald-200 bg-emerald-50/20";

          const headerBadge = isThisWeek
            ? "bg-red-100 text-red-800 border-red-300"
            : isNextDraw
            ? "bg-blue-100 text-blue-800 border-blue-300"
            : "bg-emerald-100 text-emerald-800 border-emerald-300";

          return (
            <div
              key={group.group}
              className={`p-4 sm:p-5 rounded-2xl border ${containerStyle} shadow-2xs space-y-3`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${headerBadge} uppercase tracking-wider`}>
                    {group.title}
                  </span>
                  <span className="text-xs font-bold text-stone-700">
                    ({visibleItems.length})
                  </span>
                </div>
                <p className="text-[11px] text-stone-500">{group.description}</p>
              </div>

              {visibleItems.length === 0 ? (
                <p className="text-xs text-stone-400 italic py-1">
                  No suggestions in this category.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {visibleItems.map((item) => {
                    const isApproved = Boolean(approvedItems[item.id]);

                    return (
                      <div
                        key={item.id}
                        className={`p-3.5 rounded-xl border bg-white shadow-2xs space-y-2 ${
                          item.isAbnormal ? "border-red-300" : "border-stone-200"
                        }`}
                      >
                        {/* Suggestion text line (Fixed wording: "may be needed" & "possible reason") */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="text-xs sm:text-sm font-bold text-[#2A2119] leading-snug">
                              {item.lineText}
                            </p>

                            {/* Line Metadata Badges */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {item.sourceType === "disagreement" ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-md">
                                  <AlertTriangle className="w-3 h-3 text-amber-700" />
                                  <span>Code + AI Disagreement: Evaluated to More Cautious Group</span>
                                </span>
                              ) : item.sourceType === "ai" ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-purple-100 text-purple-900 border border-purple-200 px-2 py-0.5 rounded-md">
                                  <Sparkles className="w-3 h-3 text-purple-700" />
                                  <span>AI suggestion</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-stone-100 text-stone-800 border border-stone-200 px-2 py-0.5 rounded-md">
                                  <ShieldCheck className="w-3 h-3 text-[#0B7A68]" />
                                  <span>{item.sourceLabel}</span>
                                </span>
                              )}

                              {item.dataUsed && (
                                <span className="text-[10px] text-stone-500 bg-stone-50 px-2 py-0.5 rounded border border-stone-200">
                                  Data used: {item.dataUsed}
                                </span>
                              )}

                              {item.guideline && (
                                <span className="text-[10px] text-stone-500 bg-stone-50 px-2 py-0.5 rounded border border-stone-200">
                                  Guideline: {item.guideline}
                                </span>
                              )}
                            </div>

                            {/* Disagreement explanation if both reasons present */}
                            {item.sourceType === "disagreement" && item.codeReason && item.aiReason && (
                              <div className="text-[11px] bg-amber-50/80 p-2 rounded-lg border border-amber-200 text-amber-950 mt-1 space-y-0.5">
                                <p><strong>Rule reason:</strong> {item.codeReason}</p>
                                <p><strong>AI reason:</strong> {item.aiReason}</p>
                              </div>
                            )}
                          </div>

                          {/* Approval Status or Actions */}
                          <div className="shrink-0 text-right">
                            {isApproved ? (
                              <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-xs border border-emerald-300">
                                <Check className="w-3.5 h-3.5" />
                                <span>Approved</span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                {approvingItemId === item.id ? (
                                  <div className="flex items-center gap-1 animate-in fade-in">
                                    <input
                                      type="text"
                                      placeholder="Optional note e.g. 'Lab on Friday'"
                                      value={doctorNoteInput}
                                      onChange={(e) => setDoctorNoteInput(e.target.value)}
                                      className="text-xs p-1.5 rounded-lg border border-stone-300 w-44 font-sans focus:outline-none focus:ring-1 focus:ring-[#0B7A68]"
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleConfirmApproval(item)}
                                      className="px-2 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-lg text-xs font-bold cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setApprovingItemId(null)}
                                      className="p-1.5 text-stone-400 hover:text-stone-700 cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setApprovingItemId(item.id)}
                                      className="px-2.5 py-1 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-lg text-xs font-bold transition shadow-2xs cursor-pointer flex items-center gap-1"
                                      title="Approve suggestion & move to Doctor Approvals log"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>Approve</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDismiss(item)}
                                      className="px-2 py-1 text-stone-500 hover:text-stone-800 hover:bg-stone-100 rounded-lg text-xs font-semibold cursor-pointer transition"
                                      title="Mark Not Needed"
                                    >
                                      Not needed
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Approved Note Display */}
                        {isApproved && approvedItems[item.id]?.note && (
                          <div className="text-[11px] text-emerald-900 bg-emerald-50 p-2 rounded-lg border border-emerald-200">
                            <strong>Doctor note in approvals log:</strong> &ldquo;{approvedItems[item.id].note}&rdquo; (Recorded at {approvedItems[item.id].time})
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
