"use client";

import React, { useState, useEffect } from "react";
import {
  ShieldAlert,
  Download,
  Edit3,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Clock,
  PhoneCall,
  X,
  FileText,
  UserX,
  RefreshCw,
} from "lucide-react";
import { Patient, ConsentRecord, DataRequest } from "@/types/careloop";
import { authenticatedFetch } from "@/lib/api-client";

interface MyDataModalProps {
  patient: Patient;
  isOpen: boolean;
  onClose: () => void;
  onConsentWithdrawn?: () => void;
}

export function MyDataModal({ patient, isOpen, onClose, onConsentWithdrawn }: MyDataModalProps) {
  const [consent, setConsent] = useState<ConsentRecord | null>(null);
  const [requests, setRequests] = useState<DataRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"overview" | "correction" | "deletion" | "withdraw">("overview");

  // Form states
  const [correctionDetails, setCorrectionDetails] = useState("");
  const [deletionReason, setDeletionReason] = useState("");
  const [retentionAck, setRetentionAck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    async function loadData() {
      setLoading(true);
      try {
        const [cRes, rRes] = await Promise.all([
          authenticatedFetch(`/api/patient/consent?patientId=${patient.id}`),
          authenticatedFetch(`/api/patient/data-request?patientId=${patient.id}`),
        ]);

        if (cRes.ok) {
          const cData = await cRes.json();
          setConsent(cData.consent);
        }
        if (rRes.ok) {
          const rData = await rRes.json();
          setRequests(rData.requests || []);
        }
      } catch (err) {
        console.warn("MyDataModal load error:", err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [isOpen, patient.id]);

  if (!isOpen) return null;

  // 1. Download JSON
  const handleDownloadJson = async () => {
    try {
      const res = await authenticatedFetch(`/api/patient/export-data?patientId=${patient.id}`);
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `careloop-my-data-${patient.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setActionError("Failed to download JSON data.");
    }
  };

  // 2. Submit Correction Request
  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionDetails.trim()) return;

    setSubmitting(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const res = await authenticatedFetch("/api/patient/data-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          patientName: patient.name,
          type: "correction",
          details: correctionDetails.trim(),
        }),
      });

      if (!res.ok) throw new Error("Failed to submit request.");
      const data = await res.json();
      setRequests((prev) => [data.request, ...prev]);
      setCorrectionDetails("");
      setActionSuccess("Correction request submitted to your treating doctor.");
      setActiveTab("overview");
    } catch (err: any) {
      setActionError(err.message || "Failed to submit correction request.");
    } finally {
      setSubmitting(false);
    }
  };

  // 3. Submit Deletion Request
  const handleSubmitDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retentionAck) {
      setActionError("Please acknowledge the statutory medical record retention notice.");
      return;
    }

    setSubmitting(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const res = await authenticatedFetch("/api/patient/data-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          patientName: patient.name,
          type: "deletion",
          details: deletionReason.trim() || "Patient requested erasure of personal health data under DPDP Act.",
          retentionNoticeAcknowledged: true,
        }),
      });

      if (!res.ok) throw new Error("Failed to submit deletion request.");
      const data = await res.json();
      setRequests((prev) => [data.request, ...prev]);
      setDeletionReason("");
      setActionSuccess("Deletion request submitted to your treating physician for statutory review.");
      setActiveTab("overview");
    } catch (err: any) {
      setActionError(err.message || "Failed to submit deletion request.");
    } finally {
      setSubmitting(false);
    }
  };

  // 4. Withdraw Consent
  const handleWithdrawConsent = async () => {
    setSubmitting(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const res = await authenticatedFetch("/api/patient/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          action: "withdraw",
        }),
      });

      if (!res.ok) throw new Error("Failed to withdraw consent.");
      const data = await res.json();
      setConsent(data.record);
      setActionSuccess("Your consent has been withdrawn. Routine check-in processing has been paused.");
      onConsentWithdrawn?.();
    } catch (err: any) {
      setActionError(err.message || "Failed to withdraw consent.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm animate-in fade-in">
      <div className="max-w-2xl w-full bg-white rounded-3xl border border-[#E3DACD] shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-[#2A2119]">
        {/* Header */}
        <div className="px-6 py-4 bg-[#F7F2E8] border-b border-[#E3DACD] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-[#0B7A68] text-white shadow-sm">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#2A2119]">
                My Data & Privacy (DPDP Act, 2023)
              </h2>
              <p className="text-xs text-stone-500">
                Manage your digital health records, consent status, and statutory requests
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-stone-200 px-6 bg-stone-50 text-xs font-semibold">
          <button
            onClick={() => setActiveTab("overview")}
            className={`py-3 px-3 border-b-2 transition cursor-pointer ${
              activeTab === "overview"
                ? "border-[#0B7A68] text-[#0B7A68]"
                : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            Overview & Download
          </button>
          <button
            onClick={() => setActiveTab("correction")}
            className={`py-3 px-3 border-b-2 transition cursor-pointer ${
              activeTab === "correction"
                ? "border-[#0B7A68] text-[#0B7A68]"
                : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            Request Correction
          </button>
          <button
            onClick={() => setActiveTab("deletion")}
            className={`py-3 px-3 border-b-2 transition cursor-pointer ${
              activeTab === "deletion"
                ? "border-[#0B7A68] text-[#0B7A68]"
                : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            Request Erasure
          </button>
          <button
            onClick={() => setActiveTab("withdraw")}
            className={`py-3 px-3 border-b-2 transition cursor-pointer ${
              activeTab === "withdraw"
                ? "border-rose-600 text-rose-700"
                : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            Withdraw Consent
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs sm:text-sm">
          {/* ALWAYS VISIBLE EMERGENCY BANNER */}
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-3 text-rose-900">
            <PhoneCall className="w-5 h-5 text-rose-600 shrink-0" />
            <div className="text-xs">
              <span className="font-bold">Emergency Notice:</span> Ambulance{" "}
              <span className="underline font-bold">108</span> and Emergency{" "}
              <span className="underline font-bold">112</span> remain always active and independent
              of your consent or erasure requests.
            </div>
          </div>

          {actionSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{actionSuccess}</span>
            </div>
          )}

          {actionError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          {/* TAB 1: OVERVIEW & DOWNLOAD */}
          {activeTab === "overview" && (
            <div className="space-y-4">
              {/* Consent Status Card */}
              <div className="p-4 rounded-2xl border border-stone-200 bg-[#FAF7F0] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-stone-900 text-xs uppercase tracking-wider">
                    Current Consent Status
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                      consent?.status === "active"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {consent?.status === "active" ? "Active (सक्रिय)" : "Withdrawn / Inactive"}
                  </span>
                </div>

                <div className="text-xs text-stone-600 space-y-1">
                  <div>
                    <span className="font-medium text-stone-800">Version:</span>{" "}
                    {consent?.version || "1.0"} ·{" "}
                    <span className="font-medium text-stone-800">Language:</span>{" "}
                    {consent?.language || patient.language || "English"}
                  </div>
                  <div>
                    <span className="font-medium text-stone-800">Research Use:</span>{" "}
                    {consent?.choices.researchUse ? "Granted" : "Disabled (Default OFF)"} ·{" "}
                    <span className="font-medium text-stone-800">Family Notifications:</span>{" "}
                    {consent?.choices.familyContact ? "Granted" : "Disabled (Default OFF)"}
                  </div>
                  <div>
                    <span className="font-medium text-stone-800">Grievance Contact:</span>{" "}
                    {consent?.noticeSummary?.grievanceContact || "grievance@careloop.in"}
                  </div>
                </div>
              </div>

              {/* Data Export Button */}
              <div className="p-4 rounded-2xl border border-stone-200 bg-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-stone-900 text-xs sm:text-sm">
                    Download My Complete Health Data (JSON)
                  </h4>
                  <p className="text-xs text-stone-500">
                    Export your full readings, medicine adherence ticks, notes, reports, and consent history.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="px-4 py-2.5 rounded-xl bg-[#0B7A68] hover:bg-[#086153] text-white font-bold text-xs shadow-sm flex items-center gap-2 cursor-pointer shrink-0"
                >
                  <Download className="w-4 h-4" /> Download JSON
                </button>
              </div>

              {/* Requests History List */}
              <div className="space-y-2">
                <h4 className="font-bold text-stone-900 text-xs uppercase tracking-wider">
                  My Data Requests (माझ्या विनंत्या)
                </h4>
                {requests.length === 0 ? (
                  <p className="text-xs text-stone-500 italic p-3 bg-stone-50 rounded-xl border border-stone-100">
                    No correction or deletion requests submitted yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {requests.map((r) => (
                      <div
                        key={r.id}
                        className="p-3 rounded-xl border border-stone-200 bg-stone-50/60 flex items-start justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2 font-bold text-stone-900">
                            <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-stone-200">
                              {r.type}
                            </span>
                            <span>{new Date(r.requestedAt).toLocaleDateString()}</span>
                          </div>
                          <p className="text-stone-700 mt-1">{r.details}</p>
                          {r.doctorResponseNote && (
                            <p className="text-stone-600 mt-1 italic bg-white p-1.5 rounded border border-stone-200">
                              Doctor note: {r.doctorResponseNote}
                            </p>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                            r.status === "approved"
                              ? "bg-emerald-100 text-emerald-800"
                              : r.status === "rejected"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: REQUEST CORRECTION */}
          {activeTab === "correction" && (
            <form onSubmit={handleSubmitCorrection} className="space-y-4">
              <div>
                <h4 className="font-bold text-stone-900 text-xs sm:text-sm">
                  Request Correction of Medical / Personal Data
                </h4>
                <p className="text-xs text-stone-500 mt-1">
                  Under Section 12 of the DPDP Act, 2023, you have the right to request correction of inaccurate, incomplete, or outdated personal health data.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Describe the error and what correction is requested *
                </label>
                <textarea
                  required
                  rows={4}
                  placeholder="e.g. My blood pressure reading recorded on Monday morning was mistakenly entered as 186/112 instead of 126/82. Please correct."
                  value={correctionDetails}
                  onChange={(e) => setCorrectionDetails(e.target.value)}
                  className="w-full p-3 rounded-2xl border border-stone-300 text-xs focus:ring-2 focus:ring-[#0B7A68] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("overview")}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-xs text-stone-600 hover:bg-stone-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !correctionDetails.trim()}
                  className="px-5 py-2 rounded-xl bg-[#0B7A68] hover:bg-[#086153] disabled:opacity-50 text-white font-bold text-xs shadow-sm cursor-pointer"
                >
                  {submitting ? "Submitting..." : "Send Request to Doctor"}
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: REQUEST ERASURE */}
          {activeTab === "deletion" && (
            <form onSubmit={handleSubmitDeletion} className="space-y-4">
              <div>
                <h4 className="font-bold text-stone-900 text-xs sm:text-sm text-rose-900">
                  Request Data Erasure & Account Deletion
                </h4>
                <p className="text-xs text-stone-600 mt-1">
                  Submit a request to erase your personal health records from CareLoop servers.
                </p>
              </div>

              {/* STATUTORY MEDICAL RETENTION NOTICE */}
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-700" />
                  Statutory Medical Records Retention Notice (कायदेशीर वैद्यकीय रेकॉर्ड सूचना)
                </div>
                <p className="leading-relaxed">
                  Under the National Medical Commission (NMC) regulations, Indian Clinical Establishments Acts, and state medical council bylaws, medical practitioners are legally mandated to retain patient consultation and treatment records for a minimum statutory period (typically <strong>3 years</strong> from the date of consultation).
                </p>
                <p className="leading-relaxed">
                  Therefore, your treating physician must review this erasure request. If approved, data outside the mandatory medical retention period will be completely purged from CareLoop servers, and an operational log (without clinical content) will be generated.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Reason for erasure request (Optional)
                </label>
                <textarea
                  rows={3}
                  placeholder="Optional: Provide reason for requesting data erasure..."
                  value={deletionReason}
                  onChange={(e) => setDeletionReason(e.target.value)}
                  className="w-full p-3 rounded-2xl border border-stone-300 text-xs focus:ring-2 focus:ring-[#0B7A68] focus:outline-none"
                />
              </div>

              <label className="flex items-start gap-3 p-3 rounded-2xl border border-stone-200 bg-white hover:bg-stone-50 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={retentionAck}
                  onChange={(e) => setRetentionAck(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0B7A68]"
                />
                <span className="text-xs text-stone-800 font-medium">
                  I understand that medical records may be subject to mandatory legal retention by my doctor, and this request will be sent to my doctor for review and approval.
                </span>
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("overview")}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-xs text-stone-600 hover:bg-stone-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !retentionAck}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs shadow-sm cursor-pointer"
                >
                  {submitting ? "Submitting..." : "Submit Deletion Request to Doctor"}
                </button>
              </div>
            </form>
          )}

          {/* TAB 4: WITHDRAW CONSENT */}
          {activeTab === "withdraw" && (
            <div className="space-y-4">
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-900 space-y-2">
                <h4 className="font-bold flex items-center gap-1.5 text-sm">
                  <ShieldAlert className="w-4 h-4 text-rose-700" />
                  Withdraw CareLoop Consent (संमती मागे घ्या)
                </h4>
                <p className="leading-relaxed">
                  Under Section 6(4) of the DPDP Act, 2023, you have the right to withdraw your consent at any time as easily as you gave it.
                </p>
                <p className="leading-relaxed font-semibold">
                  What happens upon withdrawal:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Your daily check-in monitoring, readings recording, and chat features will be immediately paused.</li>
                  <li>No new data will be processed by CareLoop or the AI agent.</li>
                  <li>Existing records are archived strictly for your doctor's statutory medical documentation.</li>
                  <li><strong>Emergency numbers (108 / 112) remain always accessible.</strong></li>
                </ul>
              </div>

              {consent?.status === "withdrawn" ? (
                <div className="p-3 bg-stone-100 border border-stone-200 rounded-xl text-xs text-stone-700 font-semibold text-center">
                  Your consent is currently withdrawn. You can re-consent at any time by signing in again.
                </div>
              ) : (
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("overview")}
                    className="px-4 py-2 rounded-xl border border-stone-300 text-xs text-stone-600 hover:bg-stone-100 cursor-pointer"
                  >
                    Keep Consent Active
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleWithdrawConsent}
                    className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs shadow-sm cursor-pointer flex items-center gap-2"
                  >
                    <UserX className="w-4 h-4" />
                    {submitting ? "Withdrawing..." : "Confirm & Withdraw Consent"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
