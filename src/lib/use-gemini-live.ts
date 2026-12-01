"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { PcmPlayer } from "./pcm-player";
import { authenticatedFetch } from "./api-client";
import { langKey } from "./triage-rules";
import { saveVoiceCheckInSession } from "./data-store";
import { appendPiece, isSpokenTextPart, readTranscriptPieces } from "./live-transcript";
import type { VoiceCheckInSession } from "@/types/careloop";

/** Pause after the patient's last word before the code rules check the sentence */
const RED_FLAG_CHECK_PAUSE_MS = 700;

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
  // Preview mode: the server has no Gemini key, so nothing is sent to Gemini Live
  const [isPreview, setIsPreview] = useState(false);

  // References
  const wsRef = useRef<WebSocket | null>(null);
  // Live session state for retry and error handling
  const setupDoneRef = useRef(false);
  const retriedRef = useRef(false);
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
  // The transcript lives in this ref (state is only for display), so stopSession always saves every turn
  const historyRef = useRef<LiveVoiceHistoryItem[]>([]);

  // Words of the turn in progress, built up from Live's transcription pieces
  const patientTurnRef = useRef("");
  const patientTurnStartedRef = useRef("");
  const agentTurnRef = useRef("");
  const agentTurnOpenRef = useRef(false);
  // Last patient sentence sent to the code rules, so the same words are not checked twice
  const checkedWordsRef = useRef("");
  const redFlagTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushHistory = useCallback((item: LiveVoiceHistoryItem) => {
    historyRef.current = [...historyRef.current, item];
    setHistory(historyRef.current);
  }, []);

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

  // Outside safety net: the plain-code red-flag rules check the patient's own words
  const checkPatientWords = useCallback(() => {
    if (redFlagTimerRef.current) {
      clearTimeout(redFlagTimerRef.current);
      redFlagTimerRef.current = null;
    }
    const words = patientTurnRef.current.trim();
    if (!words || words === checkedWordsRef.current || isEmergencyRef.current) return;
    checkedWordsRef.current = words;

    authenticatedFetch("/api/live-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        patientId,
        transcript: words.slice(0, 4000),
        patientLanguage,
        sessionId: sessionIdRef.current,
      }),
    })
      .then((r) => r.json())
      .then((turnRes) => {
        if (turnRes?.isEmergency) {
          triggerEmergency({
            ruleId: turnRes.ruleId,
            matchedWord: turnRes.matchedWord,
            emergencyMessage: turnRes.emergencyMessage,
            isSelfHarm: turnRes.isSelfHarm,
          });
        }
      })
      .catch(() => {});
  }, [patientId, patientLanguage, triggerEmergency]);

  // Save the patient's sentence and CareLoop's reply as one transcript line each
  const finishTurns = useCallback(() => {
    const patientWords = patientTurnRef.current.trim();
    if (patientWords) {
      checkPatientWords();
      pushHistory({
        speaker: "patient",
        text: patientWords,
        timestamp: patientTurnStartedRef.current || new Date().toISOString(),
      });
    }
    patientTurnRef.current = "";
    patientTurnStartedRef.current = "";
    checkedWordsRef.current = "";

    const agentWords = agentTurnRef.current.trim();
    if (agentWords) {
      pushHistory({ speaker: "agent", text: agentWords, timestamp: new Date().toISOString() });
    }
    agentTurnRef.current = "";
    agentTurnOpenRef.current = false;
  }, [checkPatientWords, pushHistory]);

  const statusRef = useRef<LiveVoiceStatus>(status);
  statusRef.current = status;
  const elapsedSecondsRef = useRef(elapsedSeconds);
  elapsedSecondsRef.current = elapsedSeconds;

  // Stop the mic, audio and connection without saving anything
  const releaseMedia = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (redFlagTimerRef.current) {
      clearTimeout(redFlagTimerRef.current);
      redFlagTimerRef.current = null;
    }

    if (pcmPlayerRef.current) {
      pcmPlayerRef.current.interrupt();
      pcmPlayerRef.current.close();
      pcmPlayerRef.current = null;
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
  }, []);

  // Stop session
  const stopSession = useCallback(
    async (isIncomplete = false) => {
      // Keep the last words said before the session ended (and let the code rules check them)
      finishTurns();
      releaseMedia();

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
            // Never invent what the patient said: with nothing captured, the transcript stays empty
            // Only the patient's own words count; CareLoop's greeting alone is not a check-in
            const heard = historyRef.current.some((h) => h.speaker === "patient");
            const compSession: VoiceCheckInSession = {
              id: sid,
              patientId,
              startedAt: new Date(Date.now() - (elapsedSecondsRef.current || 30) * 1000).toISOString(),
              endedAt: new Date().toISOString(),
              durationSeconds: Math.max(elapsedSecondsRef.current, 10),
              status: heard ? "completed" : "incomplete",
              language: patientLanguage || "Hindi",
              summaryEn: heard
                ? `Voice check-in completed in ${patientLanguage || "Hindi"}. Doctor to review the transcript.`
                : "Voice check-in ended before anything was captured. Doctor to review.",
              transcript: heard ? historyRef.current : [],
              readingsCaptured: [],
              dosesCaptured: [],
              symptomsReported: [],
              triageColor: "AMBER",
              triageReason: heard ? "Voice check-in to review" : "No speech captured in voice check-in",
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
                    // Nothing captured: the doctor sees it as incomplete, not as a finished check-in
                    incomplete: !heard,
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
    [patientId, patientLanguage, releaseMedia, finishTurns]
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
  // fallback = second try on the backup live model, after the first one closed before it was ready
  const beginCheckIn = useCallback(async (fallback: boolean) => {
    try {
      setStatus("requesting_token");
      setErrorMessage(null);
      setUserCaption("");
      setAgentCaption("");
      setHistory([]);
      historyRef.current = [];
      patientTurnRef.current = "";
      patientTurnStartedRef.current = "";
      agentTurnRef.current = "";
      agentTurnOpenRef.current = false;
      checkedWordsRef.current = "";
      setIsPreview(false);
      setElapsedSeconds(0);
      isEmergencyRef.current = false;
      completedRef.current = false;
      setupDoneRef.current = false;
      sessionIdRef.current = `voice-${Date.now()}`;

      // 1. Request ephemeral token from server
      const tokenRes = await authenticatedFetch("/api/live-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, joinCode, ...(fallback ? { fallback: true } : {}) }),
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
      // Only the server's explicit demo token runs the offline preview. Real ephemeral tokens
      // look like "auth_tokens/…" (no dot), which the old check mistook for a demo token.
      if (token === "demo-live-token") {
        console.log("[CareLoop Live Voice] Operating in preview demo mode.");
        setIsPreview(true);
        setStatus("listening");
        const greeting =
          patientLanguage === "Bengali"
            ? "নমস্কার! আপনি কেমন আছেন? আজকের ওষুধ ও প্রেসার মাপ বলুন।"
            : patientLanguage === "Marathi"
            ? "नमस्कार! आज तुम्हाला कसे वाटते? आजचे औषध आणि रक्तदाब सांगा."
            : "नमस्ते! आज आपकी तबीयत कैसी है? आज की दवा और बीपी का माप बताएं।";
        setAgentCaption(greeting);
        pushHistory({ speaker: "agent", text: greeting, timestamp: new Date().toISOString() });
        return;
      }

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioContextRef.current = audioCtx;
      // Phones can create the audio context paused when it starts after a network wait
      if (audioCtx.state === "suspended") await audioCtx.resume().catch(() => {});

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
      pcmPlayerRef.current.prime();

      // 4. Connect WebSocket using Ephemeral Token with BidiGenerateContentConstrained
      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${token}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      // Handle recorder worklet chunks -> send to Gemini Live
      workletNode.port.onmessage = (event) => {
        if (ws.readyState === WebSocket.OPEN && !isEmergencyRef.current) {
          const pcmBuffer = event.data as ArrayBuffer;
          const base64Data = arrayBufferToBase64(pcmBuffer);
          // Current Live API format (mediaChunks is deprecated)
          const realtimeMsg = {
            realtimeInput: {
              audio: {
                mimeType: "audio/pcm;rate=16000",
                data: base64Data,
              },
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

      // CareLoop's voice has started a new reply: show its words fresh, and check what the patient said
      const startAgentTurn = () => {
        if (agentTurnOpenRef.current) return;
        agentTurnOpenRef.current = true;
        agentTurnRef.current = "";
        setAgentCaption("");
        checkPatientWords();
      };

      // Status goes back to "listening" only when the reply has finished playing
      const settleToListening = () => {
        if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
        const wait = pcmPlayerRef.current?.remainingMs() ?? 0;
        settleTimerRef.current = setTimeout(() => {
          settleTimerRef.current = null;
          if (!isEmergencyRef.current && statusRef.current === "speaking") setStatus("listening");
        }, wait);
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
          setupDoneRef.current = true;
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

        // B. Live transcription: the patient's words and CareLoop's spoken words, in small pieces.
        // They arrive in serverContent.inputTranscription / outputTranscription, in no fixed order
        // with the audio, so each turn's words are built up here and saved when the turn ends.
        const pieces = readTranscriptPieces(data);

        if (pieces.patient) {
          if (!patientTurnRef.current) {
            patientTurnStartedRef.current = new Date().toISOString();
          }
          patientTurnRef.current = appendPiece(patientTurnRef.current, pieces.patient);
          // Shown exactly as heard, in the patient's own words
          setUserCaption(patientTurnRef.current);

          // Check the sentence with the code rules as soon as the patient pauses
          if (redFlagTimerRef.current) clearTimeout(redFlagTimerRef.current);
          redFlagTimerRef.current = setTimeout(checkPatientWords, RED_FLAG_CHECK_PAUSE_MS);
        }

        if (pieces.agent) {
          startAgentTurn();
          agentTurnRef.current = appendPiece(agentTurnRef.current, pieces.agent);
          setAgentCaption(agentTurnRef.current);
        }

        // C. Server Content (audio, turn completion, interruptions)
        if (data.serverContent) {
          const sc = data.serverContent;

          // 1. The patient spoke over CareLoop: stop its audio at once
          if (sc.interrupted) {
            console.log("[CareLoop Live Voice] User interrupted model.");
            if (pcmPlayerRef.current) {
              pcmPlayerRef.current.interrupt();
            }
            if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
            finishTurns();
            setStatus("listening");
          }

          // 2. Model turn parts: audio to play. Thinking text is never shown to the patient.
          if (sc.modelTurn?.parts) {
            for (const part of sc.modelTurn.parts) {
              if (part.inlineData?.data) {
                startAgentTurn();
                if (settleTimerRef.current) {
                  clearTimeout(settleTimerRef.current);
                  settleTimerRef.current = null;
                }
                setStatus("speaking");
                if (pcmPlayerRef.current) {
                  pcmPlayerRef.current.feedChunk(part.inlineData.data);
                }
              } else if (isSpokenTextPart(part) && !sc.outputTranscription) {
                // Text reply (no audio transcription in this message)
                startAgentTurn();
                agentTurnRef.current = appendPiece(agentTurnRef.current, part.text);
                setAgentCaption(agentTurnRef.current);
              }
            }
          }

          // 3. Turn complete: save both sides of this exchange
          if (sc.turnComplete) {
            finishTurns();
            settleToListening();
          }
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
                        id: call.id,
                        name: call.name,
                        response: { output: result },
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

      const unavailableMessage = (reason?: string) => {
        const lk = langKey(patientLanguage);
        const base =
          lk === "hi"
            ? "वॉयस कनेक्शन अभी उपलब्ध नहीं है। कृपया Messages में लिखकर भेजें।"
            : lk === "bn"
            ? "ভয়েস সংযোগ এখন উপলব্ধ নেই। অনুগ্রহ করে Messages-এ লিখে পাঠান।"
            : lk === "mr"
            ? "व्हॉइस कनेक्शन आत्ता उपलब्ध नाही. कृपया Messages मध्ये लिहून पाठवा."
            : "Voice connection is not available right now. Please type in Messages.";
        return reason ? `${base} (${reason.slice(0, 80)})` : base;
      };

      ws.onerror = (e) => {
        // onclose always follows; it decides whether to retry or show the message
        console.error("[CareLoop Live Voice] WebSocket error:", e);
      };

      ws.onclose = (e) => {
        console.log(`[CareLoop Live Voice] WebSocket closed (code ${e.code}):`, e.reason);
        // Closed by us (End check-in, emergency, or a newer connection replaced it)
        if (wsRef.current !== ws || isEmergencyRef.current || completedRef.current) return;

        if (!setupDoneRef.current) {
          // The live model closed before it was ready (busy, quota, or model not available)
          releaseMedia();
          if (!fallback && !retriedRef.current) {
            retriedRef.current = true;
            console.warn("[CareLoop Live Voice] Retrying once on the backup live model");
            void beginCheckInRef.current(true);
            return;
          }
          setErrorMessage(unavailableMessage(e.reason));
          setStatus("error");
          return;
        }

        if (e.code !== 1000 && e.code !== 1005) {
          setErrorMessage(unavailableMessage(e.reason));
        }
        stopSession(true);
      };
    } catch (err: any) {
      console.error("[CareLoop Live Voice] Start failed:", err);
      setErrorMessage(err.message || "Failed to start live voice check-in.");
      setStatus("error");
      stopSession(true);
    }
  }, [
    joinCode,
    patientId,
    patientLanguage,
    stopSession,
    triggerEmergency,
    releaseMedia,
    checkPatientWords,
    finishTurns,
    pushHistory,
  ]);

  const beginCheckInRef = useRef(beginCheckIn);
  beginCheckInRef.current = beginCheckIn;

  // Start Check-in (a fresh start gets one automatic retry on the backup model)
  const startCheckIn = useCallback(() => {
    retriedRef.current = false;
    return beginCheckIn(false);
  }, [beginCheckIn]);

  return {
    status,
    userCaption,
    agentCaption,
    history,
    elapsedSeconds,
    remainingSeconds: Math.max(0, 300 - elapsedSeconds),
    errorMessage,
    isPreview,
    startCheckIn,
    stopSession,
  };
}
