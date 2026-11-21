"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { DemoBanner } from "@/components/DemoBanner";
import { DoctorView } from "@/components/doctor/DoctorView";
import { PatientView } from "@/components/patient/PatientView";
import { RoleSwitcherModal } from "@/components/RoleSwitcherModal";
import { Patient } from "@/types/careloop";
import { getPatients, verifyPatientLogin } from "@/lib/data-store";
import { Stethoscope, User, KeyRound, ArrowRight, ShieldCheck, HeartPulse, LogIn } from "lucide-react";
import { signInWithGoogle } from "@/lib/firebase";

const SESSION_KEY = "careloop_user_session_v1";

function MainContent() {
  const searchParams = useSearchParams();
  const urlJoinCode = searchParams.get("joinCode");

  // State: "landing" | "doctor" | "patient"
  const [role, setRole] = useState<"landing" | "doctor" | "patient">("landing");
  const [activePatientId, setActivePatientId] = useState<string | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);

  // Patient Login Form state
  const [showPatientLogin, setShowPatientLogin] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [confirmInput, setConfirmInput] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    async function init() {
      const pts = await getPatients();
      setPatients(pts);

      // Check URL join code deep link
      if (urlJoinCode) {
        setJoinCodeInput(urlJoinCode.toUpperCase());
        setShowPatientLogin(true);
      } else {
        // Restore existing session if present
        try {
          const saved = sessionStorage.getItem(SESSION_KEY);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.role === "doctor") {
              setRole("doctor");
            } else if (parsed.role === "patient" && parsed.patientId) {
              setRole("patient");
              setActivePatientId(parsed.patientId);
            }
          }
        } catch {
          // ignore
        }
      }
      setLoading(false);
    }
    init();
  }, [urlJoinCode]);

  const handlePatientLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim() || !confirmInput.trim()) {
      setLoginError("Please enter both your Join Code and verification details.");
      return;
    }

    setIsVerifying(true);
    setLoginError("");

    try {
      const patient = await verifyPatientLogin(joinCodeInput, confirmInput);
      if (patient) {
        setRole("patient");
        setActivePatientId(patient.id);
        setShowPatientLogin(false);
        sessionStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ role: "patient", patientId: patient.id })
        );
      } else {
        setLoginError(
          "Verification failed. Check the 6-digit Join Code and your name or phone number. (Demo codes: RK6281, AD4829, SD5514, MI6793, PS5842)"
        );
      }
    } catch {
      setLoginError("Login verification error. Please try again.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleDoctorLogin = async () => {
    try {
      await signInWithGoogle();
      setRole("doctor");
      setActivePatientId(null);
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ role: "doctor" }));
    } catch {
      // In demo environment, allow entering doctor portal
      setRole("doctor");
      setActivePatientId(null);
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ role: "doctor" }));
    }
  };

  const handleLogout = () => {
    setRole("landing");
    setActivePatientId(null);
    setShowPatientLogin(false);
    sessionStorage.removeItem(SESSION_KEY);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F2E8] flex items-center justify-center text-stone-500 text-sm">
        Initializing CareLoop...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F2E8] text-[#2A2119] flex flex-col font-sans">
      {/* 1. Thin top banner on EVERY screen */}
      <DemoBanner />

      {/* 2. Main Portal Routing */}
      <main className="flex-1 flex flex-col">
        {/* LANDING PAGE: Two Buttons "I am a Doctor" & "I am a Patient" */}
        {role === "landing" && (
          <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
            <div className="max-w-xl w-full bg-white rounded-3xl border border-[#E3DACD] p-6 sm:p-10 shadow-xl text-center space-y-6 animate-in fade-in zoom-in-95">
              {/* Logo / Badge */}
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-[#0B7A68] text-white shadow-lg mx-auto">
                <HeartPulse className="w-9 h-9" />
              </div>

              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2A2119]">
                  Welcome to CareLoop
                </h1>
                <p className="text-xs sm:text-sm text-stone-600 mt-2 max-w-md mx-auto">
                  Continuous follow-up care for chronic conditions between visits to your own treating physician.
                </p>
              </div>

              {!showPatientLogin ? (
                /* The Two Primary Role Buttons */
                <div className="space-y-3 pt-2">
                  <button
                    onClick={handleDoctorLogin}
                    className="w-full p-4 rounded-2xl bg-[#0B7A68] hover:bg-[#086153] text-white font-bold text-base shadow-md transition flex items-center justify-between px-6 cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5">
                      <Stethoscope className="w-6 h-6 shrink-0" />
                      <div className="text-left">
                        <div className="text-base font-bold">I am a Doctor</div>
                        <div className="text-[11px] opacity-80 font-normal">
                          Google sign-in &bull; Triage queue &bull; Approvals &bull; New patients
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 shrink-0" />
                  </button>

                  <button
                    onClick={() => {
                      setShowPatientLogin(true);
                      setLoginError("");
                    }}
                    className="w-full p-4 rounded-2xl bg-[#F7F2E8] hover:bg-[#F0E8DC] border-2 border-[#0B7A68] text-[#2A2119] font-bold text-base transition flex items-center justify-between px-6 cursor-pointer shadow-2xs"
                  >
                    <div className="flex items-center gap-3.5">
                      <User className="w-6 h-6 text-[#0B7A68] shrink-0" />
                      <div className="text-left">
                        <div className="text-base font-bold text-[#0B7A68]">I am a Patient</div>
                        <div className="text-[11px] text-stone-600 font-normal">
                          Enter Join Code given by your doctor to view your records
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-[#0B7A68] shrink-0" />
                  </button>
                </div>
              ) : (
                /* Patient Verification Form: Join Code + Name or Phone Last 4 */
                <div className="text-left bg-[#F7F2E8]/60 p-5 rounded-2xl border border-[#E3DACD] space-y-4 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm text-[#2A2119]">Patient Secure Sign-In</h3>
                    <button
                      onClick={() => setShowPatientLogin(false)}
                      className="text-xs text-stone-500 hover:text-[#2A2119] underline cursor-pointer"
                    >
                      &larr; Back
                    </button>
                  </div>
                  <p className="text-xs text-stone-600">
                    Enter the 6-character Join Code provided on your clinic prescription or QR card.
                  </p>

                  <form onSubmit={handlePatientLoginSubmit} className="space-y-3.5 text-xs">
                    <div>
                      <label className="font-semibold block text-stone-700 mb-1">
                        Clinic Join Code *
                      </label>
                      <input
                        type="text"
                        required
                        value={joinCodeInput}
                        onChange={(e) => {
                          setJoinCodeInput(e.target.value.toUpperCase());
                          setLoginError("");
                        }}
                        placeholder="e.g. RK6281"
                        className="w-full p-3 font-mono text-sm tracking-widest uppercase bg-white border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
                      />
                    </div>

                    <div>
                      <label className="font-semibold block text-stone-700 mb-1">
                        Confirm Identity: Your First Name OR Last 4 Digits of Phone *
                      </label>
                      <input
                        type="text"
                        required
                        value={confirmInput}
                        onChange={(e) => {
                          setConfirmInput(e.target.value);
                          setLoginError("");
                        }}
                        placeholder="e.g. Ramesh or 3210"
                        className="w-full p-3 text-sm bg-white border border-[#E3DACD] rounded-xl focus:outline-[#0B7A68]"
                      />
                    </div>

                    {loginError && (
                      <p className="text-xs text-red-700 bg-red-50 p-2.5 rounded-lg border border-red-200">
                        {loginError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={isVerifying}
                      className="w-full py-3 bg-[#0B7A68] hover:bg-[#086153] text-white rounded-xl font-bold text-sm shadow-md transition cursor-pointer disabled:opacity-50"
                    >
                      {isVerifying ? "Verifying..." : "Enter My CareLoop"}
                    </button>
                  </form>
                </div>
              )}

              <div className="text-[11px] text-stone-400 border-t border-[#E3DACD] pt-4 flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0B7A68]" />
                <span>Boundary enforced: strictly between patient and treating physician.</span>
              </div>
            </div>
          </div>
        )}

        {/* DOCTOR VIEW: Protected for doctors */}
        {role === "doctor" && <DoctorView onLogout={handleLogout} />}

        {/* PATIENT VIEW: Protected for verified patient */}
        {role === "patient" && activePatientId && (
          <PatientView patientId={activePatientId} onLogout={handleLogout} />
        )}
      </main>

      {/* 3. Demo Mode Floating Switcher (controlled by NEXT_PUBLIC_DEMO_MODE) */}
      <RoleSwitcherModal
        currentRole={role}
        currentPatientId={activePatientId || undefined}
        patients={patients}
        onSelectDoctor={() => {
          setRole("doctor");
          setActivePatientId(null);
          sessionStorage.setItem(SESSION_KEY, JSON.stringify({ role: "doctor" }));
        }}
        onSelectPatient={(patientId) => {
          setRole("patient");
          setActivePatientId(patientId);
          sessionStorage.setItem(SESSION_KEY, JSON.stringify({ role: "patient", patientId }));
        }}
      />
    </div>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs">Loading CareLoop...</div>}>
      <MainContent />
    </Suspense>
  );
}
