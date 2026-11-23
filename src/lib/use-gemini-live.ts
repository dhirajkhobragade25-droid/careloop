"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { PcmPlayer } from "./pcm-player";
import { authenticatedFetch } from "./api-client";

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

      onEmergency?.(details);
    },
    [onEmergency]
  );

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
        if (isIncomplete && !completedRef.current) {
          setStatus("incomplete");
          // Persist incomplete check-in to Firestore
          try {
            await authenticatedFetch("/api/live-tool", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                patientId,
                toolName: "end_checkin",
                sessionId: sessionIdRef.current,
                args: {
                  summary: "Voice check-in incomplete, doctor to review",
                  incomplete: true,
                  transcript: history,
                },
              }),
            });
          } catch {}
          onIncomplete?.();
        } else {
          setStatus("completed");
          onComplete?.();
        }
      }
    },
    [history, onComplete, onIncomplete, patientId]
  );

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
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      micStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioContextRef.current = audioCtx;

      // Load PCM recorder worklet
      await audioCtx.audioWorklet.addModule("/worklets/pcm-recorder-processor.js");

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
          setErrorMessage("Voice connection error. You can continue via text chat.");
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

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopSession(true);
    };
  }, [stopSession]);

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
