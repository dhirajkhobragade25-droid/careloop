"use client";

import React, { useState } from "react";
import { Reading, Targets } from "@/types/careloop";
import { Sliders, AlertCircle, TrendingUp, Calendar } from "lucide-react";

interface WeeklyReviewChartsProps {
  readings: Reading[];
  targets: Targets;
  conditions: string[];
  onEditTargets?: () => void;
  hideTargetEditButton?: boolean; // For patient view where patient doesn't edit doctor's targets
}

export function WeeklyReviewCharts({
  readings,
  targets,
  conditions,
  onEditTargets,
  hideTargetEditButton = false,
}: WeeklyReviewChartsProps) {
  const [viewMode, setViewMode] = useState<"7days" | "5weeks">("7days");
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  const isHF = (conditions || []).some((c) =>
    /heart failure|hfref|hfpef/i.test(c)
  );

  // Filter readings based on viewMode
  const now = new Date();
  const cutoffDays = viewMode === "7days" ? 7 : 35;
  const cutoffDate = new Date(now);
  cutoffDate.setDate(cutoffDate.getDate() - cutoffDays);
  const cutoffStr = cutoffDate.toISOString().split("T")[0];

  const sortedReadings = [...readings]
    .filter((r) => r.date >= cutoffStr)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  // Aggregate readings by date (take latest or highest of the day)
  const readingsByDate = new Map<string, Reading>();
  for (const r of sortedReadings) {
    readingsByDate.set(r.date, r);
  }
  const dateList = Array.from(readingsByDate.keys()).sort();

  // Targets
  const targetSys = targets?.bp_systolic;
  const targetDia = targets?.bp_diastolic;
  const targetFasting = targets?.sugar_fasting;
  const targetPostMeal = targets?.sugar_after_meal;

  // Chart dimensions
  const width = 560;
  const height = 180;
  const padding = { top: 25, right: 30, bottom: 35, left: 45 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  // Helper to map values to coordinates
  const getX = (idx: number, total: number) => {
    if (total <= 1) return padding.left + chartW / 2;
    return padding.left + (idx / (total - 1)) * chartW;
  };

  const getY = (val: number, min: number, max: number) => {
    if (max === min) return padding.top + chartH / 2;
    const clamped = Math.max(min, Math.min(max, val));
    return padding.top + chartH - ((clamped - min) / (max - min)) * chartH;
  };

  return (
    <div className="space-y-6">
      {/* View Toggle */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-stone-700">
          <Calendar className="w-4 h-4 text-[#0B7A68]" />
          <span>Timeline:</span>
          <div className="inline-flex rounded-lg border border-stone-200 bg-stone-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("7days")}
              className={`px-2.5 py-1 text-xs font-bold rounded-md transition ${
                viewMode === "7days"
                  ? "bg-white text-[#0B7A68] shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Last 7 Days
            </button>
            <button
              type="button"
              onClick={() => setViewMode("5weeks")}
              className={`px-2.5 py-1 text-xs font-bold rounded-md transition ${
                viewMode === "5weeks"
                  ? "bg-white text-[#0B7A68] shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              5-Week Trend
            </button>
          </div>
        </div>

        <div className="text-[11px] text-stone-500">
          Showing {dateList.length} recording days ({viewMode === "7days" ? "past week" : "past 35 days"})
        </div>
      </div>

      {/* ───────────────── CHART 1: BLOOD PRESSURE ───────────────── */}
      <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-red-600"></div>
            <h4 className="text-xs sm:text-sm font-bold text-[#2A2119]">
              Blood Pressure (Systolic &amp; Diastolic)
            </h4>
            <div className="flex items-center gap-2 ml-2 text-[10px]">
              <span className="flex items-center gap-1 text-red-700 font-semibold">
                <span className="w-2 h-2 rounded-full bg-red-600"></span> Systolic
              </span>
              <span className="flex items-center gap-1 text-teal-800 font-semibold">
                <span className="w-2 h-2 rounded-full bg-teal-600"></span> Diastolic
              </span>
            </div>
          </div>

          {/* Target status */}
          {targetSys && targetDia ? (
            <span className="text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
              Target: ≤ {targetSys} / {targetDia} mmHg
            </span>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                <AlertCircle className="w-3 h-3 text-amber-700" />
                No target set
              </span>
              {onEditTargets && !hideTargetEditButton && (
                <button
                  type="button"
                  onClick={onEditTargets}
                  className="text-[10px] font-bold text-[#0B7A68] hover:underline flex items-center gap-0.5"
                >
                  <Sliders className="w-3 h-3" />
                  Set Target
                </button>
              )}
            </div>
          )}
        </div>

        {/* BP SVG Line Chart */}
        {(() => {
          const bpPoints = dateList
            .map((d) => {
              const r = readingsByDate.get(d);
              if (r && typeof r.bp_systolic === "number" && typeof r.bp_diastolic === "number") {
                return { date: d, sys: r.bp_systolic, dia: r.bp_diastolic };
              }
              return null;
            })
            .filter(Boolean) as Array<{ date: string; sys: number; dia: number }>;

          if (bpPoints.length === 0) {
            return (
              <div className="py-8 text-center text-xs text-stone-500 bg-stone-50 rounded-lg">
                No blood pressure readings recorded in this timeframe.
              </div>
            );
          }

          const allSys = bpPoints.map((p) => p.sys);
          const allDia = bpPoints.map((p) => p.dia);
          const minVal = Math.min(60, ...allDia, targetDia || 80);
          const maxVal = Math.max(180, ...allSys, targetSys || 140) + 10;

          // Target band shading (green area below targetSys / targetDia)
          const targetSysY = targetSys ? getY(targetSys, minVal, maxVal) : null;
          const targetDiaY = targetDia ? getY(targetDia, minVal, maxVal) : null;

          // SVG paths
          const sysPathD = bpPoints
            .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(i, bpPoints.length)} ${getY(p.sys, minVal, maxVal)}`)
            .join(" ");

          const diaPathD = bpPoints
            .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(i, bpPoints.length)} ${getY(p.dia, minVal, maxVal)}`)
            .join(" ");

          return (
            <div className="relative w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto text-stone-800"
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Background grid lines */}
                {[80, 100, 120, 140, 160].map((v) => {
                  const y = getY(v, minVal, maxVal);
                  return (
                    <g key={v}>
                      <line
                        x1={padding.left}
                        y1={y}
                        x2={padding.left + chartW}
                        y2={y}
                        stroke="#E5E7EB"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <text
                        x={padding.left - 6}
                        y={y + 3}
                        fontSize="9"
                        fill="#9CA3AF"
                        textAnchor="end"
                        fontFamily="monospace"
                      >
                        {v}
                      </text>
                    </g>
                  );
                })}

                {/* Target Band Shading (Target zone) */}
                {targetSysY !== null && targetDiaY !== null && (
                  <rect
                    x={padding.left}
                    y={targetSysY}
                    width={chartW}
                    height={Math.max(0, getY(minVal, minVal, maxVal) - targetSysY)}
                    fill="#10B981"
                    fillOpacity="0.06"
                  />
                )}

                {/* Target lines */}
                {targetSysY !== null && (
                  <line
                    x1={padding.left}
                    y1={targetSysY}
                    x2={padding.left + chartW}
                    y2={targetSysY}
                    stroke="#059669"
                    strokeWidth="1.5"
                    strokeDasharray="4 2"
                  />
                )}
                {targetDiaY !== null && (
                  <line
                    x1={padding.left}
                    y1={targetDiaY}
                    x2={padding.left + chartW}
                    y2={targetDiaY}
                    stroke="#0D9488"
                    strokeWidth="1.5"
                    strokeDasharray="4 2"
                  />
                )}

                {/* Systolic Line */}
                <path d={sysPathD} fill="none" stroke="#DC2626" strokeWidth="2.5" strokeLinecap="round" />
                {/* Diastolic Line */}
                <path d={diaPathD} fill="none" stroke="#0D9488" strokeWidth="2.5" strokeLinecap="round" />

                {/* Data Points */}
                {bpPoints.map((p, i) => {
                  const cx = getX(i, bpPoints.length);
                  const cySys = getY(p.sys, minVal, maxVal);
                  const cyDia = getY(p.dia, minVal, maxVal);
                  const isHovered = activeTooltip === `bp-${i}`;
                  const isSysAbove = targetSys && p.sys > targetSys;

                  return (
                    <g key={i}>
                      {/* Systolic dot */}
                      <circle
                        cx={cx}
                        cy={cySys}
                        r={isHovered ? 5 : 3.5}
                        fill={isSysAbove ? "#DC2626" : "#EF4444"}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveTooltip(`bp-${i}`)}
                        onMouseLeave={() => setActiveTooltip(null)}
                      />
                      {/* Diastolic dot */}
                      <circle
                        cx={cx}
                        cy={cyDia}
                        r={isHovered ? 5 : 3.5}
                        fill="#0D9488"
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveTooltip(`bp-${i}`)}
                        onMouseLeave={() => setActiveTooltip(null)}
                      />

                      {/* Value label on 7-day view */}
                      {viewMode === "7days" && (
                        <text
                          x={cx}
                          y={cySys - 7}
                          fontSize="9"
                          fill="#7F1D1D"
                          fontWeight="bold"
                          textAnchor="middle"
                          fontFamily="sans-serif"
                        >
                          {p.sys}/{p.dia}
                        </text>
                      )}

                      {/* X Axis Date label */}
                      {(viewMode === "7days" || i % 5 === 0 || i === bpPoints.length - 1) && (
                        <text
                          x={cx}
                          y={height - 10}
                          fontSize="9"
                          fill="#6B7280"
                          textAnchor="middle"
                          fontFamily="sans-serif"
                        >
                          {p.date.slice(5)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          );
        })()}
      </div>

      {/* ───────────────── CHART 2: BLOOD SUGAR ───────────────── */}
      <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-amber-600"></div>
            <h4 className="text-xs sm:text-sm font-bold text-[#2A2119]">
              Blood Glucose (Fasting &amp; After-Meal)
            </h4>
            <div className="flex items-center gap-2 ml-2 text-[10px]">
              <span className="flex items-center gap-1 text-amber-700 font-semibold">
                <span className="w-2 h-2 rounded-full bg-amber-600"></span> Fasting
              </span>
              <span className="flex items-center gap-1 text-purple-700 font-semibold">
                <span className="w-2 h-2 rounded-full bg-purple-600"></span> After-Meal
              </span>
            </div>
          </div>

          {/* Targets */}
          {targetFasting || targetPostMeal ? (
            <div className="flex items-center gap-1.5 text-[10px] font-bold">
              {targetFasting && (
                <span className="bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-full">
                  Fasting ≤ {targetFasting} mg/dL
                </span>
              )}
              {targetPostMeal && (
                <span className="bg-purple-50 text-purple-900 border border-purple-200 px-2 py-0.5 rounded-full">
                  Post-Meal ≤ {targetPostMeal} mg/dL
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                <AlertCircle className="w-3 h-3 text-amber-700" />
                No sugar targets set
              </span>
              {onEditTargets && !hideTargetEditButton && (
                <button
                  type="button"
                  onClick={onEditTargets}
                  className="text-[10px] font-bold text-[#0B7A68] hover:underline flex items-center gap-0.5"
                >
                  <Sliders className="w-3 h-3" />
                  Set Target
                </button>
              )}
            </div>
          )}
        </div>

        {/* Sugar SVG Line Chart */}
        {(() => {
          const sugarPoints = dateList
            .map((d) => {
              const r = readingsByDate.get(d);
              const fasting = typeof r?.sugar_fasting === "number" ? r.sugar_fasting : null;
              const postMeal = typeof r?.sugar_after_meal === "number" ? r.sugar_after_meal : null;
              if (fasting !== null || postMeal !== null) {
                return { date: d, fasting, postMeal };
              }
              return null;
            })
            .filter(Boolean) as Array<{ date: string; fasting: number | null; postMeal: number | null }>;

          if (sugarPoints.length === 0) {
            return (
              <div className="py-8 text-center text-xs text-stone-500 bg-stone-50 rounded-lg">
                No blood sugar readings recorded in this timeframe.
              </div>
            );
          }

          const allVals = sugarPoints.flatMap((p) => [p.fasting, p.postMeal]).filter((v): v is number => v !== null);
          const minVal = Math.min(60, ...allVals, targetFasting || 90);
          const maxVal = Math.max(220, ...allVals, targetPostMeal || 180) + 15;

          const targetFastingY = targetFasting ? getY(targetFasting, minVal, maxVal) : null;
          const targetPostMealY = targetPostMeal ? getY(targetPostMeal, minVal, maxVal) : null;

          // Points with fasting
          const fastingPoints = sugarPoints.filter((p) => p.fasting !== null);
          const postMealPoints = sugarPoints.filter((p) => p.postMeal !== null);

          const fastingPathD = fastingPoints
            .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(sugarPoints.findIndex((sp) => sp.date === p.date), sugarPoints.length)} ${getY(p.fasting!, minVal, maxVal)}`)
            .join(" ");

          const postMealPathD = postMealPoints
            .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(sugarPoints.findIndex((sp) => sp.date === p.date), sugarPoints.length)} ${getY(p.postMeal!, minVal, maxVal)}`)
            .join(" ");

          return (
            <div className="relative w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto text-stone-800"
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Background grid */}
                {[80, 120, 160, 200].map((v) => {
                  const y = getY(v, minVal, maxVal);
                  return (
                    <g key={v}>
                      <line
                        x1={padding.left}
                        y1={y}
                        x2={padding.left + chartW}
                        y2={y}
                        stroke="#E5E7EB"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <text
                        x={padding.left - 6}
                        y={y + 3}
                        fontSize="9"
                        fill="#9CA3AF"
                        textAnchor="end"
                        fontFamily="monospace"
                      >
                        {v}
                      </text>
                    </g>
                  );
                })}

                {/* Target Lines */}
                {targetFastingY !== null && (
                  <line
                    x1={padding.left}
                    y1={targetFastingY}
                    x2={padding.left + chartW}
                    y2={targetFastingY}
                    stroke="#D97706"
                    strokeWidth="1.5"
                    strokeDasharray="4 2"
                  />
                )}
                {targetPostMealY !== null && (
                  <line
                    x1={padding.left}
                    y1={targetPostMealY}
                    x2={padding.left + chartW}
                    y2={targetPostMealY}
                    stroke="#7C3AED"
                    strokeWidth="1.5"
                    strokeDasharray="4 2"
                  />
                )}

                {/* Paths */}
                {fastingPathD && <path d={fastingPathD} fill="none" stroke="#D97706" strokeWidth="2.5" strokeLinecap="round" />}
                {postMealPathD && <path d={postMealPathD} fill="none" stroke="#7C3AED" strokeWidth="2.5" strokeLinecap="round" />}

                {/* Points */}
                {sugarPoints.map((p, i) => {
                  const cx = getX(i, sugarPoints.length);
                  return (
                    <g key={i}>
                      {p.fasting !== null && (
                        <>
                          <circle
                            cx={cx}
                            cy={getY(p.fasting, minVal, maxVal)}
                            r="3.5"
                            fill="#D97706"
                            stroke="#FFFFFF"
                            strokeWidth="1.5"
                          />
                          {viewMode === "7days" && (
                            <text
                              x={cx}
                              y={getY(p.fasting, minVal, maxVal) - 6}
                              fontSize="8"
                              fill="#92400E"
                              fontWeight="bold"
                              textAnchor="middle"
                            >
                              F:{p.fasting}
                            </text>
                          )}
                        </>
                      )}
                      {p.postMeal !== null && (
                        <>
                          <circle
                            cx={cx}
                            cy={getY(p.postMeal, minVal, maxVal)}
                            r="3.5"
                            fill="#7C3AED"
                            stroke="#FFFFFF"
                            strokeWidth="1.5"
                          />
                          {viewMode === "7days" && (
                            <text
                              x={cx}
                              y={getY(p.postMeal, minVal, maxVal) - 6}
                              fontSize="8"
                              fill="#5B21B6"
                              fontWeight="bold"
                              textAnchor="middle"
                            >
                              P:{p.postMeal}
                            </text>
                          )}
                        </>
                      )}

                      {(viewMode === "7days" || i % 5 === 0 || i === sugarPoints.length - 1) && (
                        <text
                          x={cx}
                          y={height - 10}
                          fontSize="9"
                          fill="#6B7280"
                          textAnchor="middle"
                          fontFamily="sans-serif"
                        >
                          {p.date.slice(5)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          );
        })()}
      </div>

      {/* ───────────────── CHART 3: WEIGHT (Heart Failure Only) ───────────────── */}
      {isHF && (
        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-blue-600"></div>
              <h4 className="text-xs sm:text-sm font-bold text-[#2A2119]">
                Weight Monitoring &bull; Heart Failure Fluid Retention
              </h4>
            </div>
            <span className="text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 rounded-full">
              Target: Dry Weight Stability (± 1.5 kg)
            </span>
          </div>

          {(() => {
            const weightPoints = dateList
              .map((d) => {
                const r = readingsByDate.get(d);
                if (r && typeof r.weight_kg === "number") {
                  return { date: d, weight: r.weight_kg };
                }
                return null;
              })
              .filter(Boolean) as Array<{ date: string; weight: number }>;

            if (weightPoints.length === 0) {
              return (
                <div className="py-6 text-center text-xs text-stone-500 bg-stone-50 rounded-lg">
                  No weight entries recorded in this timeframe.
                </div>
              );
            }

            const allWeights = weightPoints.map((p) => p.weight);
            const minW = Math.min(...allWeights) - 2;
            const maxW = Math.max(...allWeights) + 2;

            const pathD = weightPoints
              .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(i, weightPoints.length)} ${getY(p.weight, minW, maxW)}`)
              .join(" ");

            return (
              <div className="relative w-full overflow-hidden">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="w-full h-auto text-stone-800"
                  preserveAspectRatio="xMidYMid meet"
                >
                  <path d={pathD} fill="none" stroke="#2563EB" strokeWidth="2.5" strokeLinecap="round" />
                  {weightPoints.map((p, i) => {
                    const cx = getX(i, weightPoints.length);
                    const cy = getY(p.weight, minW, maxW);
                    return (
                      <g key={i}>
                        <circle cx={cx} cy={cy} r="4" fill="#2563EB" stroke="#FFFFFF" strokeWidth="1.5" />
                        <text
                          x={cx}
                          y={cy - 6}
                          fontSize="9"
                          fill="#1E40AF"
                          fontWeight="bold"
                          textAnchor="middle"
                        >
                          {p.weight} kg
                        </text>
                        <text
                          x={cx}
                          y={height - 10}
                          fontSize="9"
                          fill="#6B7280"
                          textAnchor="middle"
                        >
                          {p.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
