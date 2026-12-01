"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Mic,
  MicOff,
  PhoneCall,
  AlertTriangle,
  X,
  Volume2,
  VolumeX,
  Clock,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  AlertOctagon,
  MessageSquare,
} from "lucide-react";
import { useGeminiLive, LiveVoiceStatus } from "@/lib/use-gemini-live";
import { FIXED_EMERGENCY_MESSAGES, FIXED_SELF_HARM_MESSAGES, langKey } from "@/lib/triage-rules";

interface LiveVoiceModalProps {
  patientId: string;
  patientName: string;
  patientLanguage?: string;
  joinCode?: string;
  isOpen: boolean;
  onClose: () => void;
  onFallbackToChat?: () => void;
}

export function LiveVoiceModal({
  patientId,
  patientName,
  patientLanguage = "Hindi",
  joinCode,
  isOpen,
  onClose,
  onFallbackToChat,
}: LiveVoiceModalProps) {
  const [emergencyDetails, setEmergencyDetails] = useState<{
    ruleId?: string;
    matchedWord?: string;
    emergencyMessage?: string;
    isSelfHarm?: boolean;
  } | null>(null);

  const emergencyAudioRef = useRef<HTMLAudioElement | null>(null);

  const lk = langKey(patientLanguage);

  const {
    status,
    userCaption,
    agentCaption,
    history,
    elapsedSeconds,
    remainingSeconds,
    errorMessage,
    isPreview,
    startCheckIn,
    stopSession,
  } = useGeminiLive({
    patientId,
    patientLanguage,
    joinCode,
    onEmergency: (details) => {
      setEmergencyDetails(details);
      playEmergencyAudio(details.isSelfHarm);
    },
    onIncomplete: () => {
      console.log("[CareLoop Voice] Check-in marked incomplete.");
    },
    onComplete: () => {
      console.log("[CareLoop Voice] Check-in completed successfully.");
    },
  });

  // Play pre-recorded emergency audio
  const playEmergencyAudio = (isSelfHarm = false) => {
    try {
      const audioPath = `/audio/emergency_${lk}.wav`;
      const audio = new Audio(audioPath);
      emergencyAudioRef.current = audio;
      audio.play().catch((err) => {
        console.warn("[CareLoop Voice] WAV playback failed, falling back to speechSynthesis:", err);
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          const text = isSelfHarm
            ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
            : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.rate = 0.9;
          window.speechSynthesis.speak(utterance);
        }
      });
    } catch {
      // ignore
    }
  };

  // Start a fresh session every time the modal opens (the modal stays mounted between check-ins,
  // so a second check-in must not wait for the status to return to "idle")
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setEmergencyDetails(null);
      startCheckIn();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, startCheckIn]);

  // Clean up emergency audio on close
  useEffect(() => {
    return () => {
      if (emergencyAudioRef.current) {
        emergencyAudioRef.current.pause();
        emergencyAudioRef.current = null;
      }
    };
  }, []);

  if (!isOpen) return null;

  // Format seconds mm:ss
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  // ─── EMERGENCY FULL-SCREEN OVERLAY ───────────────────────────────────────
  if (status === "emergency" || emergencyDetails) {
    const fixedMsg = emergencyDetails?.isSelfHarm
      ? FIXED_SELF_HARM_MESSAGES[lk] || FIXED_SELF_HARM_MESSAGES.en
      : FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;

    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-red-600 text-white p-6 md:p-12 animate-fade-in select-none">
        {/* Top Header */}
        <div className="w-full max-w-xl flex items-center justify-between border-b border-red-500/50 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-4 w-4 rounded-full bg-white animate-ping" />
            <span className="text-xl font-bold tracking-wide uppercase">Emergency Alert</span>
          </div>
          <button
            onClick={() => {
              if (emergencyAudioRef.current) emergencyAudioRef.current.pause();
              stopSession(false);
              onClose();
            }}
            className="p-2 rounded-full bg-red-700 hover:bg-red-800 text-white transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Center Alert Details */}
        <div className="w-full max-w-xl text-center my-auto space-y-6">
          <div className="inline-flex p-6 rounded-full bg-white/10 ring-8 ring-white/20 animate-pulse">
            <AlertOctagon className="w-20 h-20 text-white" />
          </div>

          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight">
            {emergencyDetails?.isSelfHarm ? "Help is Available Immediately" : "Urgent Medical Care Required"}
          </h1>

          <div className="p-6 bg-red-700/80 rounded-2xl border border-red-400 shadow-2xl backdrop-blur-sm text-left">
            <p className="text-xl md:text-2xl font-medium leading-relaxed mb-3">
              {fixedMsg}
            </p>
            {emergencyDetails?.matchedWord && (
              <p className="text-sm text-red-200 border-t border-red-600 pt-3">
                Detected red-flag symptom: <span className="font-semibold text-white">{emergencyDetails.matchedWord}</span>
              </p>
            )}
          </div>

          <div className="flex items-center justify-center gap-2 text-red-100 font-medium">
            <ShieldCheck className="w-5 h-5 text-green-300" />
            <span>Your doctor has been notified with high priority.</span>
          </div>
        </div>

        {/* Direct Emergency Call Buttons */}
        <div className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
          <a
            href="tel:108"
            className="flex items-center justify-center gap-3 py-4 px-6 rounded-2xl bg-white text-red-700 font-extrabold text-xl shadow-xl hover:bg-red-50 active:scale-95 transition-transform"
          >
            <PhoneCall className="w-7 h-7 text-red-600 animate-bounce" />
            Call 108 (Ambulance)
          </a>
          <a
            href="tel:112"
            className="flex items-center justify-center gap-3 py-4 px-6 rounded-2xl bg-red-800 border-2 border-white/60 text-white font-extrabold text-xl shadow-xl hover:bg-red-900 active:scale-95 transition-transform"
          >
            <PhoneCall className="w-7 h-7 text-yellow-300" />
            Call 112 (National)
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-zinc-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 bg-zinc-50/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-zinc-800 text-lg">CareLoop Voice Check-in</h2>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full font-semibold border ${
                    isPreview
                      ? "bg-amber-100 text-amber-800 border-amber-200"
                      : "bg-indigo-100 text-indigo-800 border-indigo-200"
                  }`}
                >
                  {isPreview ? "Preview" : "Live"}
                </span>
              </div>
              <p className="text-xs text-zinc-500">Speaking with {patientName} • {patientLanguage}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* 5-minute cap countdown */}
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-200/70 text-zinc-700 text-xs font-mono font-bold">
              <Clock className="w-3.5 h-3.5 text-zinc-500" />
              <span>{formatTime(remainingSeconds)}</span>
            </div>

            <button
              onClick={() => {
                stopSession(true);
                onClose();
              }}
              className="p-2 rounded-full hover:bg-zinc-200 text-zinc-400 hover:text-zinc-600 transition-colors"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status Indicator Bar */}
        <div className="px-6 py-2.5 bg-brand-soft border-b border-indigo-100/60 flex items-center justify-between text-xs font-medium">
          <div className="flex items-center gap-2">
            {status === "connecting" || status === "requesting_token" ? (
              <>
                <span className="flex h-2.5 w-2.5 rounded-full bg-amber-400 animate-ping" />
                <span className="text-amber-800 font-semibold">Connecting to CareLoop Voice...</span>
              </>
            ) : status === "speaking" ? (
              <>
                <span className="flex h-2.5 w-2.5 rounded-full bg-blue-500 animate-pulse" />
                <span className="text-blue-800 font-semibold">CareLoop is speaking...</span>
              </>
            ) : status === "listening" ? (
              <>
                <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-emerald-800 font-semibold">Listening to you... Speak normally.</span>
              </>
            ) : status === "interrupted" ? (
              <>
                <span className="flex h-2.5 w-2.5 rounded-full bg-indigo-400" />
                <span className="text-indigo-800 font-semibold">Listening...</span>
              </>
            ) : status === "completed" ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span className="text-emerald-800 font-semibold">Check-in finished.</span>
              </>
            ) : status === "error" ? (
              <>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span className="text-rose-700 font-semibold">Microphone or Voice Issue</span>
              </>
            ) : (
              <span className="text-zinc-600">Voice Assistant Ready</span>
            )}
          </div>

          <span className="text-zinc-400 text-[11px]">Safety verified by Code Rules</span>
        </div>

        {/* Live Captions Area (Prominent, High Readability for Elderly) */}
        <div className="flex-1 p-6 overflow-y-auto space-y-6 bg-zinc-50/40 min-h-[300px]">
          {/* Animated Visualizer Circle */}
          <div className="flex flex-col items-center justify-center py-4">
            <div
              className={`relative flex items-center justify-center w-28 h-28 rounded-full transition-all duration-300 ${
                status === "speaking"
                  ? "bg-blue-100 ring-8 ring-blue-50 scale-105"
                  : status === "listening"
                  ? "bg-emerald-100 ring-8 ring-emerald-50 scale-100"
                  : "bg-zinc-100"
              }`}
            >
              {status === "speaking" ? (
                <div className="flex items-center gap-1">
                  <span className="w-1.5 h-6 bg-blue-600 rounded-full animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-1.5 h-10 bg-blue-600 rounded-full animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-1.5 h-8 bg-blue-600 rounded-full animate-bounce" />
                  <span className="w-1.5 h-5 bg-blue-600 rounded-full animate-bounce [animation-delay:-0.2s]" />
                </div>
              ) : status === "listening" ? (
                <Mic className="w-10 h-10 text-emerald-600 animate-pulse" />
              ) : (
                <Mic className="w-10 h-10 text-zinc-400" />
              )}
            </div>
          </div>

          {/* User's Utterance Live Caption */}
          <div className="bg-white rounded-2xl p-5 border border-zinc-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                You said:
              </span>
              <span>Patient</span>
            </div>
            <p
              aria-live="polite"
              data-testid="live-voice-patient-words"
              className="text-xl md:text-2xl font-medium text-zinc-800 leading-snug min-h-[2.5rem] break-words"
            >
              {userCaption || (
                <span className="text-zinc-300 italic text-lg font-normal">
                  (Listening for your voice...)
                </span>
              )}
            </p>
          </div>

          {/* CareLoop's Voice Response Live Caption */}
          <div className="bg-brand-soft rounded-2xl p-5 border border-indigo-200/80 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-indigo-700 uppercase tracking-wider mb-2">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                CareLoop:
              </span>
              <span>Voice Helper</span>
            </div>
            <p
              aria-live="polite"
              className="text-xl md:text-2xl font-medium text-indigo-950 leading-snug min-h-[2.5rem] break-words"
            >
              {agentCaption || (
                <span className="text-indigo-400/80 italic text-lg font-normal">
                  (Greeting in progress...)
                </span>
              )}
            </p>
          </div>

          {isPreview && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              Preview mode: this server has no Gemini key, so the live voice reply is off. You can still type in
              Messages.
            </p>
          )}

          {/* Error Message if any */}
          {errorMessage && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{errorMessage}</p>
                <button
                  onClick={() => {
                    stopSession(true);
                    onClose();
                    onFallbackToChat?.();
                  }}
                  className="mt-2 text-xs font-bold text-amber-900 underline hover:no-underline"
                >
                  Switch to Text Chat or Voice Note
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="p-5 border-t border-zinc-100 bg-white flex flex-col sm:flex-row items-center justify-between gap-4">
          <button
            onClick={() => {
              stopSession(true);
              onClose();
              onFallbackToChat?.();
            }}
            className="flex items-center gap-2 text-sm text-zinc-600 hover:text-zinc-800 font-medium px-4 py-2.5 rounded-xl hover:bg-zinc-100 transition-colors"
          >
            <MessageSquare className="w-4 h-4 text-zinc-500" />
            Prefer text chat?
          </button>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              onClick={async () => {
                await stopSession(false);
                onClose();
              }}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md active:scale-95 transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Save &amp; Send Check-in
            </button>
            <button
              onClick={() => {
                stopSession(false);
                onClose();
              }}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm shadow-md hover:shadow-rose-600/25 active:scale-95 transition-all cursor-pointer"
            >
              <MicOff className="w-4 h-4" />
              End check-in
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
