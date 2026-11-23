"use client";

import React, { useState, useMemo } from "react";
import {
  Patient,
  Medicine,
  LabTest,
  MedicalReport,
  TimelineReportItem,
} from "@/types/careloop";
import { generateReportsBrief, formatBriefDate } from "@/lib/reports-brief";
import {
  FileText,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Activity,
  Layers,
  Sparkles,
  Pill,
  Clock,
  Eye,
  X,
  TrendingUp,
  TrendingDown,
  Minus,
  ShieldAlert,
  Copy,
  ExternalLink,
  ChevronRight,
  FlaskConical,
} from "lucide-react";

interface ReportsBriefCardProps {
  patient: Patient;
  reports: MedicalReport[];
  tests: LabTest[];
  medicines: Medicine[];
  onConfirmPrescriptionChange?: (medName: string, newDose: string) => void;
}

export function ReportsBriefCard({
  patient,
  reports,
  tests,
  medicines,
  onConfirmPrescriptionChange,
}: ReportsBriefCardProps) {
  // Generate the 6-section brief data
  const brief = useMemo(() => {
    return generateReportsBrief({ patient, reports, tests, medicines });
  }, [patient, reports, tests, medicines]);

  // Modal for inspecting original document
  const [selectedReport, setSelectedReport] = useState<MedicalReport | null>(null);
  const [confirmedMeds, setConfirmedMeds] = useState<Record<string, boolean>>({});

  const handleOpenOriginal = (reportId: string) => {
    const found = reports.find((r) => r.id === reportId);
    if (found) setSelectedReport(found);
  };

  const handleConfirmRx = (medName: string, dose: string) => {
    setConfirmedMeds((prev) => ({ ...prev, [medName]: true }));
    if (onConfirmPrescriptionChange) {
      onConfirmPrescriptionChange(medName, dose);
    }
  };

  return (
    <div className="space-y-4 text-[#2A2119]">
      {/* MANDATORY DISCLAIMER AT TOP */}
      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex items-center justify-between text-xs text-amber-950 shadow-2xs">
        <div className="flex items-center gap-2.5 font-medium">
          <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Extracted by AI. Please check against the original report.</strong>
          </span>
        </div>
        <span className="text-[11px] text-amber-800 hidden sm:inline">
          Doctor Brief &bull; Clinical Reference Only
        </span>
      </div>

      {/* BRIEF CONTAINER (Single page printable & readable card) */}
      <div className="bg-white rounded-2xl border border-[#E3DACD] p-5 sm:p-6 shadow-sm space-y-6">
        {/* Card Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3DACD] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-[#2A2119]">Reports Brief</h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#0B7A68]/10 text-[#0B7A68]">
                {brief.timeline.length} Reports
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-0.5">
              Comprehensive report synthesis for {patient.name} &bull; Last clinic visit:{" "}
              <strong>{formatBriefDate(patient.lastVisitDate || "") || "None recorded"}</strong>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-stone-400 font-mono">
              Generated: {brief.generatedDate}
            </span>
          </div>
        </div>

        {/* ─── SECTION 1: AT A GLANCE ────────────────────────────────────────── */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
            <Activity className="w-3.5 h-3.5 text-[#0B7A68]" />
            <span>1. At a Glance (Facts &amp; Numbers since last visit)</span>
          </div>

          <div className="bg-[#FAF6F0] rounded-xl p-4 border border-[#E3DACD] space-y-2">
            {brief.atAGlance.map((fact, idx) => (
              <div key={idx} className="flex items-start gap-2.5 text-xs text-stone-800 leading-relaxed">
                <span className="w-1.5 h-1.5 rounded-full bg-[#0B7A68] mt-1.5 shrink-0" />
                <span className="font-medium">{fact}</span>
              </div>
            ))}
          </div>
          <span className="text-[10px] text-stone-400 italic block pl-1">
            * Strict clinical boundary: Never contains diagnostic conclusions.
          </span>
        </div>

        {/* ─── SECTION 2: FLAGGED LAB VALUES ─────────────────────────────────── */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
              <FlaskConical className="w-3.5 h-3.5 text-[#0B7A68]" />
              <span>2. Flagged Lab Values</span>
            </div>
            <span className="text-[11px] text-stone-400">
              Only abnormal values grouped by panel; normal panels show one line
            </span>
          </div>

          <div className="space-y-2">
            {brief.flaggedLabPanels.length === 0 ? (
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>All lab panels are within normal reference ranges.</span>
              </div>
            ) : (
              brief.flaggedLabPanels.map((group, idx) => {
                const isNormal = group.allWithinRange;
                return (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-xl border text-xs leading-relaxed transition ${
                      isNormal
                        ? "bg-emerald-50/60 border-emerald-200 text-emerald-950"
                        : "bg-red-50/60 border-red-200 text-red-950"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        {isNormal ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <span className="font-bold text-xs">{group.lineText}</span>

                          {!isNormal && (
                            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-red-200/60">
                              {group.abnormalItems.map((item, i) => (
                                <div
                                  key={i}
                                  className="bg-white/80 p-2 rounded-lg border border-red-100 flex items-center justify-between text-[11px]"
                                >
                                  <div>
                                    <span className="font-semibold text-stone-800">
                                      {item.parameter}:
                                    </span>{" "}
                                    <span className="font-bold text-red-700">
                                      {item.value} {item.unit}
                                    </span>
                                    <span className="text-[10px] text-stone-500 block">
                                      Ref: {item.normalRange}
                                    </span>
                                  </div>

                                  <div className="text-right">
                                    <span
                                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        item.direction === "high"
                                          ? "bg-red-100 text-red-800"
                                          : item.direction === "low"
                                          ? "bg-amber-100 text-amber-800"
                                          : "bg-stone-200 text-stone-800"
                                      }`}
                                    >
                                      {item.trend === "up" && <TrendingUp className="w-3 h-3" />}
                                      {item.trend === "down" && <TrendingDown className="w-3 h-3" />}
                                      {item.trend === "same" && <Minus className="w-3 h-3" />}
                                      <span className="uppercase">{item.direction}</span>
                                    </span>
                                    {item.previousValue && (
                                      <span className="text-[9px] text-stone-400 block mt-0.5">
                                        prev: {item.previousValue}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ─── SECTION 3: IMAGING, PROCEDURES AND PATHOLOGY ──────────────────── */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
              <Layers className="w-3.5 h-3.5 text-[#0B7A68]" />
              <span>3. Imaging, Procedures and Pathology</span>
            </div>
            <span className="text-[11px] text-stone-400">
              Full quoted impression or final diagnosis copied word for word
            </span>
          </div>

          <div className="space-y-2.5">
            {brief.imagingProceduresPathology.length === 0 ? (
              <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-500">
                No imaging, procedure or pathology reports uploaded yet.
              </div>
            ) : (
              brief.imagingProceduresPathology.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-[#E3DACD] bg-[#FDFBF7] space-y-1.5 text-xs shadow-2xs hover:border-[#0B7A68]/60 transition cursor-pointer"
                  onClick={() => handleOpenOriginal(item.id)}
                  title="Click to view original document"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md font-bold text-[10px] uppercase bg-stone-200 text-stone-800">
                        {item.type}
                      </span>
                      <span className="font-bold text-sm text-[#2A2119]">{item.reportName}</span>
                    </div>
                    <span className="text-stone-400 text-xs font-mono">
                      {formatBriefDate(item.date)}
                    </span>
                  </div>

                  <div className="p-2.5 bg-white rounded-lg border border-stone-200/80 text-stone-800 italic leading-relaxed">
                    <span className="font-semibold text-stone-600 not-italic">
                      {item.type === "PATHOLOGY" ? "Final diagnosis (quoted): " : "Impression (quoted): "}
                    </span>
                    &ldquo;{item.quotedImpressionOrDiagnosis}&rdquo;
                  </div>

                  <div className="flex justify-end pt-1">
                    <span className="text-[11px] text-[#0B7A68] hover:underline flex items-center gap-1 font-semibold">
                      <Eye className="w-3 h-3" />
                      <span>View original upload</span>
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* ─── SECTION 4: REPEATED TESTS ─────────────────────────────────────── */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
              <Clock className="w-3.5 h-3.5 text-[#0B7A68]" />
              <span>4. Repeated Tests</span>
            </div>
            {brief.hiddenDuplicatesCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 text-stone-600 border border-stone-200">
                {brief.hiddenDuplicatesCount} exact duplicate upload
                {brief.hiddenDuplicatesCount > 1 ? "s" : ""} hidden
              </span>
            )}
          </div>

          <div className="space-y-2">
            {brief.repeatedTests.length === 0 ? (
              <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-500">
                No repeated tests detected in this evaluation window.
              </div>
            ) : (
              brief.repeatedTests.map((rep, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl border border-blue-200 bg-blue-50/50 text-xs text-blue-950 flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="font-medium">{rep.comparisonText}</span>
                  </div>
                  <span className="text-[10px] text-blue-700 font-mono">
                    {rep.runs.length} iterations
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* ─── SECTION 5: PRESCRIPTION CHECK ─────────────────────────────────── */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
              <Pill className="w-3.5 h-3.5 text-[#0B7A68]" />
              <span>5. Prescription Check</span>
            </div>
            <span className="text-[10px] text-amber-800 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
              Hard Rule: Never change medicine list on your own
            </span>
          </div>

          <div className="space-y-2.5">
            {brief.prescriptionCheck.length === 0 ? (
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Uploaded prescriptions match the current clinic medicine list.</span>
              </div>
            ) : (
              brief.prescriptionCheck.map((flag, idx) => {
                const isConfirmed = confirmedMeds[flag.medicineName];
                return (
                  <div
                    key={idx}
                    className="p-4 rounded-xl border border-amber-300 bg-amber-50/70 text-xs space-y-2 text-amber-950 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-sm text-[#2A2119]">
                            {flag.medicineName} &bull; {flag.reportedDose}
                          </div>
                          <p className="text-xs text-stone-700 mt-0.5 leading-relaxed">
                            {flag.explanation}
                          </p>
                          {flag.currentPrescription && (
                            <span className="text-[11px] text-stone-500 block mt-1">
                              Current Record: <strong>{flag.currentPrescription}</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isConfirmed ? (
                          <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Confirmed by Doctor</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleConfirmRx(flag.medicineName, flag.reportedDose)}
                            className="px-3 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white text-xs font-bold rounded-lg transition cursor-pointer shadow-xs"
                          >
                            Confirm Change
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ─── SECTION 6: TIMELINE ───────────────────────────────────────────── */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
              <Calendar className="w-3.5 h-3.5 text-[#0B7A68]" />
              <span>6. Timeline (Tap to open original report)</span>
            </div>
            <span className="text-[11px] text-stone-400">All reports by date</span>
          </div>

          <div className="space-y-2">
            {brief.timeline.length === 0 ? (
              <div className="p-4 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-500 text-center">
                No documents uploaded yet.
              </div>
            ) : (
              brief.timeline.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleOpenOriginal(item.id)}
                  className="p-3.5 rounded-xl border border-[#E3DACD] bg-white hover:bg-stone-50/80 transition cursor-pointer flex items-center justify-between gap-3 text-xs shadow-2xs group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#FAF6F0] border border-[#E3DACD] flex items-center justify-center text-stone-600 group-hover:border-[#0B7A68] transition shrink-0">
                      <FileText className="w-4 h-4 text-[#0B7A68]" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-[#2A2119] group-hover:text-[#0B7A68] transition">
                          {item.title}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-stone-100 text-stone-600 uppercase font-mono">
                          {item.type}
                        </span>
                      </div>
                      <p className="text-stone-500 text-[11px] mt-0.5 line-clamp-1">
                        {item.summary}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-stone-400 font-mono text-xs">
                      {formatBriefDate(item.date)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-stone-400 group-hover:text-[#0B7A68] transition" />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ─── ORIGINAL REPORT INSPECTION MODAL ──────────────────────────────── */}
      {selectedReport && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
            {/* Modal Header */}
            <div className="p-4 border-b border-[#E3DACD] bg-[#FAF6F0] flex items-center justify-between">
              <div>
                <h4 className="font-bold text-base text-[#2A2119]">{selectedReport.title}</h4>
                <p className="text-xs text-stone-500">
                  {selectedReport.fileName} &bull; Date: {formatBriefDate(selectedReport.date)} &bull;{" "}
                  {selectedReport.fileSizeKb ? `${selectedReport.fileSizeKb} KB` : "< 200 KB"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                className="p-1.5 rounded-full hover:bg-stone-200 text-stone-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Document Image or PDF Preview */}
              {selectedReport.fileDataUrl ? (
                <div className="border border-stone-200 rounded-xl overflow-hidden bg-stone-900 flex items-center justify-center min-h-[220px] max-h-[360px]">
                  {selectedReport.fileType === "pdf" ? (
                    <div className="p-8 text-center text-white space-y-2">
                      <FileText className="w-12 h-12 mx-auto text-[#0B7A68]" />
                      <div className="font-bold text-sm">PDF Document Attached</div>
                      <a
                        href={selectedReport.fileDataUrl}
                        download={selectedReport.fileName}
                        className="inline-block px-3 py-1.5 bg-[#0B7A68] hover:bg-[#086153] text-white text-xs font-bold rounded-lg transition"
                      >
                        Download PDF
                      </a>
                    </div>
                  ) : (
                    <img
                      src={selectedReport.fileDataUrl}
                      alt={selectedReport.title}
                      className="max-h-[350px] w-auto object-contain mx-auto"
                    />
                  )}
                </div>
              ) : (
                <div className="p-8 text-center bg-stone-50 rounded-xl text-stone-400 text-xs">
                  Original image stored in clinical archive.
                </div>
              )}

              {/* Extracted Details Breakdown */}
              <div className="space-y-3">
                <h5 className="font-bold text-xs uppercase tracking-wider text-stone-500">
                  AI Extracted Details (Verbatim Copy)
                </h5>

                {/* Lab Parameters */}
                {selectedReport.labParameters && selectedReport.labParameters.length > 0 && (
                  <div className="border border-[#E3DACD] rounded-xl overflow-hidden text-xs">
                    <table className="w-full text-left">
                      <thead className="bg-[#FAF6F0] border-b border-[#E3DACD] text-stone-700 font-bold">
                        <tr>
                          <th className="p-2.5">Parameter</th>
                          <th className="p-2.5">Value</th>
                          <th className="p-2.5">Reference Range</th>
                          <th className="p-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {selectedReport.labParameters.map((p, i) => (
                          <tr key={i} className={p.isAbnormal ? "bg-red-50/50" : ""}>
                            <td className="p-2.5 font-medium">{p.parameter}</td>
                            <td className="p-2.5 font-bold">
                              {p.value} {p.unit}
                              {p.titre && <span className="block text-[10px] text-stone-500">Titre: {p.titre}</span>}
                              {p.pattern && <span className="block text-[10px] text-stone-500">Pattern: {p.pattern}</span>}
                            </td>
                            <td className="p-2.5 text-stone-500 font-mono text-[11px]">
                              {p.normalRange}
                            </td>
                            <td className="p-2.5">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  p.isAbnormal
                                    ? "bg-red-100 text-red-800"
                                    : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {p.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Imaging Impression */}
                {selectedReport.imaging && (
                  <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-xl space-y-1.5 text-xs">
                    <div className="font-bold text-stone-700">
                      {selectedReport.imaging.modality} {selectedReport.imaging.bodyPart}
                    </div>
                    <p className="italic text-stone-900 leading-relaxed font-serif">
                      &ldquo;{selectedReport.imaging.impression}&rdquo;
                    </p>
                  </div>
                )}

                {/* Procedure Findings */}
                {selectedReport.procedure && (
                  <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-xl space-y-1.5 text-xs">
                    <div className="font-bold text-stone-700">
                      {selectedReport.procedure.procedureName}
                    </div>
                    {selectedReport.procedure.findings && (
                      <p className="text-stone-700">
                        <strong>Findings:</strong> {selectedReport.procedure.findings}
                      </p>
                    )}
                    <p className="italic text-stone-900 font-serif">
                      <strong>Impression:</strong> &ldquo;{selectedReport.procedure.impression}&rdquo;
                    </p>
                  </div>
                )}

                {/* Pathology Diagnosis */}
                {selectedReport.pathology && (
                  <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-xl space-y-1.5 text-xs">
                    <div className="font-bold text-stone-700">
                      {selectedReport.pathology.testType} ({selectedReport.pathology.specimen})
                    </div>
                    <p className="italic text-stone-900 font-serif">
                      <strong>Final diagnosis:</strong> &ldquo;{selectedReport.pathology.finalDiagnosis}&rdquo;
                    </p>
                  </div>
                )}

                {/* Prescription List */}
                {selectedReport.prescription && (
                  <div className="space-y-1.5 text-xs">
                    {selectedReport.prescription.medicines.map((m, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-stone-50 border border-stone-200 rounded-lg flex items-center justify-between"
                      >
                        <span className="font-bold text-stone-800">
                          {m.name} {m.dose}
                        </span>
                        <span className="text-stone-500 text-[11px]">{m.timing || m.frequency}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 border-t border-[#E3DACD] bg-[#FAF6F0] flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                className="px-4 py-2 bg-stone-800 hover:bg-black text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
