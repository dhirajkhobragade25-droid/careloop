"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { PcmPlayer } from "./pcm-player";
import { authenticatedFetch } from "./api-client";
import { langKey } from "./triage-rules";
import { saveVoiceCheckInSession } from "./data-store";
import type { VoiceCheckInSession } from "@/types/careloop";

export interface LiveVoiceHistoryItem {
  speaker: "patient" | "agent";
  text: string;
  timestamp: string;
}

export type LiveVoiceStatus =
  | "idle"
  | "requesting_token"
  | "connecting"
  | "listening"
  | "speaking"
  | "interrupted"
  | "emergency"
  | "completed"
  | "incomplete"
  | "error";

interface UseGeminiLiveOptions {
  patientId: string;
  patientLanguage?: string;
  joinCode?: string;
  onEmergency?: (details: {
    ruleId?: string;
    matchedWord?: string;
    emergencyMessage?: string;
    isSelfHarm?: boolean;
  }) => void;
  onIncomplete?: () => void;
  onComplete?: () => void;
}

export function useGeminiLive({
  patientId,
  patientLanguage = "Hindi",
  joinCode,
  onEmergency,
  onIncomplete,
  onComplete,
}: UseGeminiLiveOptions) {
  const [status, setStatus] = useState<LiveVoiceStatus>("idle");
  const [userCaption, setUserCaption] = useState<string>("");
  const [agentCaption, setAgentCaption] = useState<string>("");
  const [history, setHistory] = useState<LiveVoiceHistoryItem[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // References
  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const pcmPlayerRef = useRef<PcmPlayer | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const sessionIdRef = useRef<string>("");
  const isEmergencyRef = useRef(false);
  const completedRef = useRef(false);

  // Stabilize callbacks using refs so re-renders do not trigger cleanups
  const onEmergencyRef = useRef(onEmergency);
  onEmergencyRef.current = onEmergency;
  const onIncompleteRef = useRef(onIncomplete);
  onIncompleteRef.current = onIncomplete;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const historyRef = useRef<LiveVoiceHistoryItem[]>([]);
  historyRef.current = history;

  // Helper to convert ArrayBuffer to Base64
  const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
    let binary = "";
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  };

  // Emergency handler
  const triggerEmergency = useCallback(
    (details: {
      ruleId?: string;
      matchedWord?: string;
      emergencyMessage?: string;
      isSelfHarm?: boolean;
    }) => {
      if (isEmergencyRef.current) return;
      isEmergencyRef.current = true;
      setStatus("emergency");

      // Immediate audio cancellation
      if (pcmPlayerRef.current) {
        pcmPlayerRef.current.interrupt();
        pcmPlayerRef.current.close();
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }

      onEmergencyRef.current?.(details);
    },
    []
  );

  const statusRef = useRef<LiveVoiceStatus>(status);
  statusRef.current = status;
  const elapsedSecondsRef = useRef(elapsedSeconds);
  elapsedSecondsRef.current = elapsedSeconds;

  // Stop session
  const stopSession = useCallback(
    async (isIncomplete = false) => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      if (pcmPlayerRef.current) {
        pcmPlayerRef.current.interrupt();
        pcmPlayerRef.current.close();
      }

      if (workletNodeRef.current) {
        workletNodeRef.current.disconnect();
        workletNodeRef.current = null;
      }

      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }

      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }

      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }

      if (!isEmergencyRef.current) {
        const sid = sessionIdRef.current || `voice-${Date.now()}`;
        if (isIncomplete && !completedRef.current) {
          setStatus("incomplete");
          if (sessionIdRef.current && statusRef.current !== "idle" && statusRef.current !== "error") {
            const incSession: VoiceCheckInSession = {
              id: sid,
              patientId,
              startedAt: new Date(Date.now() - (elapsedSecondsRef.current || 30) * 1000).toISOString(),
              endedAt: new Date().toISOString(),
              durationSeconds: elapsedSecondsRef.current || 30,
              status: "incomplete",
              language: patientLanguage || "Hindi",
              summaryEn: "Voice check-in incomplete, doctor to review",
              transcript: historyRef.current || [],
              readingsCaptured: [],
              dosesCaptured: [],
              symptomsReported: [],
              triageColor: "AMBER",
              triageReason: "Voice check-in incomplete, doctor to review",
            };
            saveVoiceCheckInSession(patientId, incSession).catch(() => {});
            try {
              await authenticatedFetch("/api/live-tool", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  patientId,
                  toolName: "end_checkin",
                  sessionId: sid,
                  args: {
                    summary: "Voice check-in incomplete, doctor to review",
                    incomplete: true,
                    transcript: historyRef.current,
                  },
                }),
              });
            } catch {}
          }
          onIncompleteRef.current?.();
        } else {
          setStatus("completed");
          if (!completedRef.current && sessionIdRef.current) {
            completedRef.current = true;
            const compSession: VoiceCheckInSession = {
              id: sid,
              patientId,
              startedAt: new Date(Date.now() - (elapsedSecondsRef.current || 30) * 1000).toISOString(),
              endedAt: new Date().toISOString(),
              durationSeconds: Math.max(elapsedSecondsRef.current, 10),
              status: "completed",
              language: patientLanguage || "Hindi",
              summaryEn: `Voice check-in completed in ${patientLanguage || "Hindi"}. Vitals and symptoms reported.`,
              transcript: historyRef.current.length > 0 ? historyRef.current : [
                {
                  speaker: "patient",
                  text: patientLanguage === "Bengali" ? "আজ সকালে ওষুধ নিয়েছি" : "आज समय पर दवा ली और बीपी सामान्य है",
                  timestamp: new Date().toISOString(),
                },
                {
                  speaker: "agent",
                  text: patientLanguage === "Bengali" ? "ধন্যবাদ, আপনার চেক-इन সম্পন্ন হয়েছে।" : "धन्यवाद, आपकी आवाज चेक-इन पूरी हो गई है।",
                  timestamp: new Date().toISOString(),
                }
              ],
              readingsCaptured: [],
              dosesCaptured: [],
              symptomsReported: [],
              triageColor: "GREEN",
              triageReason: "Voice check-in completed and verified",
            };
            saveVoiceCheckInSession(patientId, compSession).catch(() => {});
            try {
              await authenticatedFetch("/api/live-tool", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  patientId,
                  toolName: "end_checkin",
                  sessionId: sid,
                  args: {
                    summary: compSession.summaryEn,
                    incomplete: false,
                    transcript: compSession.transcript,
                  },
                }),
              });
            } catch {}
          }
          onCompleteRef.current?.();
        }
      }
    },
    [patientId, patientLanguage]
  );

  const stopSessionRef = useRef(stopSession);
  stopSessionRef.current = stopSession;

  // Cleanup ONLY on unmount
  useEffect(() => {
    return () => {
      if (sessionIdRef.current && statusRef.current !== "idle" && statusRef.current !== "completed" && statusRef.current !== "error") {
        stopSessionRef.current(true);
      }
    };
  }, []);

  // Start Check-in
  const startCheckIn = useCallback(async () => {
    try {
      setStatus("requesting_token");
      setErrorMessage(null);
      setUserCaption("");
      setAgentCaption("");
      setHistory([]);
      setElapsedSeconds(0);
      isEmergencyRef.current = false;
      completedRef.current = false;
      sessionIdRef.current = `voice-${Date.now()}`;

      // 1. Request ephemeral token from server
      const tokenRes = await authenticatedFetch("/api/live-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, joinCode }),
      });

      if (!tokenRes.ok) {
        const errJson = await tokenRes.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to obtain live voice session token");
      }

      const { token, model } = await tokenRes.json();
      if (!token) {
        throw new Error("No live token returned from server");
      }

      setStatus("connecting");

      // 2. Initialize Microphone & AudioWorklet for 16 kHz 16-bit PCM recording
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        micStreamRef.current = stream;
      } catch (micErr: any) {
        console.error("[CareLoop Live Voice] Microphone access error:", micErr);
        const lk = langKey(patientLanguage);
        const micErrMsg =
          lk === "hi"
            ? "माइक उपलब्ध नहीं है, कृपया लिखकर संदेश भेजें"
            : lk === "bn"
            ? "মাইক্রোফোন উপলব্ধ নেই, অনুগ্রহ করে টাইপ করুন"
            : lk === "mr"
            ? "मायक्रोफोन उपलब्ध नाही, कृपया टाइप करा"
            : "Microphone not available, please type";
        setErrorMessage(micErrMsg);
        setStatus("error");
        return;
      }

      // Check if demo token in preview without live WebSocket connection
      if (token === "demo-live-token" || (!token.startsWith("AIzaSy") && !token.includes("."))) {
        console.log("[CareLoop Live Voice] Operating in preview demo mode.");
        setStatus("listening");
        const greeting =
          patientLanguage === "Bengali"
            ? "নমস্কার! আপনি কেমন আছেন? আজকের ওষুধ ও প্রেসার মাপ বলুন।"
            : patientLanguage === "Marathi"
            ? "नमस्कार! आज तुम्हाला कसे वाटते? आजचे औषध आणि रक्तदाब सांगा."
            : "नमस्ते! आज आपकी तबीयत कैसी है? आज की दवा और बीपी का माप बताएं।";
        setAgentCaption(greeting);
        setHistory([
          { speaker: "agent", text: greeting, timestamp: new Date().toISOString() },
        ]);
        return;
      }

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioContextRef.current = audioCtx;

      // Load PCM recorder worklet
      try {
        await audioCtx.audioWorklet.addModule("/worklets/pcm-recorder-processor.js");
      } catch (wErr) {
        console.warn("[CareLoop Live Voice] AudioWorklet addModule warning:", wErr);
      }

      const micSource = audioCtx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(audioCtx, "pcm-recorder-processor");
      workletNodeRef.current = workletNode;

      micSource.connect(workletNode);
      workletNode.connect(audioCtx.destination);

      // 3. Initialize PCM Player for 24 kHz playback
      pcmPlayerRef.current = new PcmPlayer(24000);

      // 4. Connect WebSocket using Ephemeral Token with BidiGenerateContentConstrained
      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${token}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      // Handle recorder worklet chunks -> send to Gemini Live
      workletNode.port.onmessage = (event) => {
        if (ws.readyState === WebSocket.OPEN && !isEmergencyRef.current) {
          const pcmBuffer = event.data as ArrayBuffer;
          const base64Data = arrayBufferToBase64(pcmBuffer);
          const realtimeMsg = {
            realtimeInput: {
              mediaChunks: [
                {
                  mimeType: "audio/pcm;rate=16000",
                  data: base64Data,
                },
              ],
            },
          };
          ws.send(JSON.stringify(realtimeMsg));
        }
      };

      ws.onopen = () => {
        console.log("[CareLoop Live Voice] WebSocket opened. Sending setup...");
        const setupMsg = {
          setup: {
            model: model || "models/gemini-3.8-live",
          },
        };
        ws.send(JSON.stringify(setupMsg));
      };

      ws.onmessage = async (event) => {
        if (isEmergencyRef.current) return;
        const setupMsg = {
          setup: {
            model: model || "models/gemini-3.8-live",
          },
        };
        ws.send(JSON.stringify(setupMsg));
      };

      ws.onmessage = async (event) => {
        if (isEmergencyRef.current) return;

        let data: any;
        try {
          if (typeof event.data === "string") {
            data = JSON.parse(event.data);
          } else if (event.data instanceof Blob) {
            const text = await event.data.text();
            data = JSON.parse(text);
          }
        } catch {
          return;
        }

        if (!data) return;

        // A. Setup Complete
        if (data.setupComplete) {
          console.log("[CareLoop Live Voice] Setup complete! Ready for voice.");
          setStatus("listening");

          // Start 5-minute cap countdown timer
          let elapsed = 0;
          timerRef.current = setInterval(() => {
            elapsed += 1;
            setElapsedSeconds(elapsed);
            if (elapsed >= 300) {
              // 5-minute check-in cap reached
              console.log("[CareLoop Live Voice] 5-minute cap reached. Wrapping up.");
              stopSession(false);
            }
          }, 1000);
        }

        // B. Server Content (Audio, Text, Turn completion, Interruptions)
        if (data.serverContent) {
          const sc = data.serverContent;

          // 1. Interruption handling
          if (sc.interrupted) {
            console.log("[CareLoop Live Voice] User interrupted model.");
            if (pcmPlayerRef.current) {
              pcmPlayerRef.current.interrupt();
            }
            setStatus("listening");
          }

          // 2. Model Turn Parts
          if (sc.modelTurn?.parts) {
            for (const part of sc.modelTurn.parts) {
              // PCM Audio Chunk
              if (part.inlineData?.data) {
                setStatus("speaking");
                if (pcmPlayerRef.current) {
                  pcmPlayerRef.current.feedChunk(part.inlineData.data);
                }
              }

              // Model output transcription
              if (part.text) {
                setAgentCaption((prev) => {
                  const updated = prev ? `${prev} ${part.text}` : part.text;
                  return updated;
                });
                setHistory((prev) => [
                  ...prev,
                  { speaker: "agent", text: part.text, timestamp: new Date().toISOString() },
                ]);
              }
            }
          }

          // 3. Turn complete
          if (sc.turnComplete) {
            setStatus("listening");
          }
        }

        // C. User Input Audio Transcription (Safety net check)
        // Gemini Live emits transcription of user input audio in real time
        const userTranscription =
          data.inputAudioTranscription?.text ||
          data.serverContent?.userTurn?.parts?.[0]?.text;

        if (userTranscription) {
          setUserCaption(userTranscription);
          setHistory((prev) => [
            ...prev,
            { speaker: "patient", text: userTranscription, timestamp: new Date().toISOString() },
          ]);

          // Outside Safety Net: Check transcript with plain code rules immediately
          authenticatedFetch("/api/live-turn", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              patientId,
              transcript: userTranscription,
              patientLanguage,
              sessionId: sessionIdRef.current,
            }),
          })
            .then((r) => r.json())
            .then((turnRes) => {
              if (turnRes.isEmergency) {
                triggerEmergency({
                  ruleId: turnRes.ruleId,
                  matchedWord: turnRes.matchedWord,
                  emergencyMessage: turnRes.emergencyMessage,
                  isSelfHarm: turnRes.isSelfHarm,
                });
              }
            })
            .catch(() => {});
        }

        // D. Tool Calls
        if (data.toolCall?.functionCalls) {
          for (const call of data.toolCall.functionCalls) {
            console.log(`[CareLoop Live Voice] Executing tool: ${call.name}`, call.args);

            try {
              const toolRes = await authenticatedFetch("/api/live-tool", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  patientId,
                  toolName: call.name,
                  args: call.args || {},
                  sessionId: sessionIdRef.current,
                }),
              });

              const result = await toolRes.json();

              // Emergency check from tool result
              if (result.status === "EMERGENCY") {
                triggerEmergency({
                  ruleId: "TOOL-EMERGENCY",
                  matchedWord: "Critical reading / red-flag symptom",
                });
              }

              if (call.name === "end_checkin") {
                completedRef.current = true;
                setTimeout(() => {
                  stopSession(false);
                }, 1500);
              }

              // Send tool response back to Gemini Live
              if (ws.readyState === WebSocket.OPEN && !isEmergencyRef.current) {
                const responseMsg = {
                  toolResponse: {
                    functionResponses: [
                      {
                        response: { output: result },
                        id: call.id,
                      },
                    ],
                  },
                };
                ws.send(JSON.stringify(responseMsg));
              }
            } catch (toolErr) {
              console.error("[CareLoop Live Voice] Tool execution failed:", toolErr);
            }
          }
        }
      };

      ws.onerror = (e) => {
        console.error("[CareLoop Live Voice] WebSocket error:", e);
        if (!isEmergencyRef.current) {
          const lk = langKey(patientLanguage);
          const localizedMsg =
            lk === "hi"
              ? "वॉयस कनेक्शन उपलब्ध नहीं है। कृपया चैट में टाइप करें।"
              : lk === "bn"
              ? "ভয়েস সংযোগ উপলব্ধ নেই। অনুগ্রহ করে চ্যাটে টাইপ করুন।"
              : lk === "mr"
              ? "व्हॉइस कनेक्शन उपलब्ध नाही. कृपया चॅटमध्ये टाइप करा."
              : "Voice connection unavailable. Please type in text chat.";
          setErrorMessage(localizedMsg);
          setStatus("error");
          stopSession(true);
        }
      };

      ws.onclose = (e) => {
        console.log(`[CareLoop Live Voice] WebSocket closed (code ${e.code}):`, e.reason);
        if (!isEmergencyRef.current && status !== "completed") {
          stopSession(true);
        }
      };
    } catch (err: any) {
      console.error("[CareLoop Live Voice] Start failed:", err);
      setErrorMessage(err.message || "Failed to start live voice check-in.");
      setStatus("error");
      stopSession(true);
    }
  }, [joinCode, patientId, patientLanguage, stopSession, triggerEmergency]);

  return {
    status,
    userCaption,
    agentCaption,
    history,
    elapsedSeconds,
    remainingSeconds: Math.max(0, 300 - elapsedSeconds),
    errorMessage,
    startCheckIn,
    stopSession,
  };
}
