"use client";

/**
 * Voice typing: records the person's voice in the browser, then Gemini writes
 * out what was said in their own script. The text goes into the text box for
 * them to check and send; nothing is sent automatically.
 *
 * Recording uses the Web Audio API (works in every modern phone browser,
 * including in-app browsers where built-in speech recognition does not).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedFetch } from "@/lib/api-client";
import { bytesToBase64, downsample, encodeWav, joinChunks, rmsLevel, TARGET_SAMPLE_RATE } from "@/lib/wav";

export type DictationError = "unsupported" | "denied" | "no-speech" | "failed";
export type DictationState = "idle" | "recording" | "transcribing";

/** Longest single recording, in seconds */
export const MAX_RECORDING_SECONDS = 30;
/** Below this loudness the recording is treated as silence and not sent */
const SILENCE_RMS = 0.004;

interface Recorder {
  stream: MediaStream;
  context: AudioContext;
  source: MediaStreamAudioSourceNode;
  processor: ScriptProcessorNode;
  chunks: Float32Array[];
}

export function isDictationSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  return typeof navigator.mediaDevices?.getUserMedia === "function" && Boolean(w.AudioContext || w.webkitAudioContext);
}

export function useDictation(onFinalText: (text: string) => void) {
  const [state, setState] = useState<DictationState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<DictationError | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const languageRef = useRef("English");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callbackRef = useRef(onFinalText);

  useEffect(() => {
    callbackRef.current = onFinalText;
  }, [onFinalText]);

  const release = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    const r = recorderRef.current;
    recorderRef.current = null;
    if (!r) return null;
    try {
      r.source.disconnect();
      r.processor.disconnect();
    } catch {
      // already disconnected
    }
    r.stream.getTracks().forEach((t) => t.stop());
    const sampleRate = r.context.sampleRate;
    r.context.close().catch(() => {});
    return { chunks: r.chunks, sampleRate };
  }, []);

  useEffect(() => () => void release(), [release]);

  const stop = useCallback(async () => {
    const recorded = release();
    if (!recorded) return;
    const samples = downsample(joinChunks(recorded.chunks), recorded.sampleRate, TARGET_SAMPLE_RATE);
    if (samples.length < TARGET_SAMPLE_RATE * 0.4 || rmsLevel(samples) < SILENCE_RMS) {
      setState("idle");
      setError("no-speech");
      return;
    }

    setState("transcribing");
    try {
      const audio = bytesToBase64(encodeWav(samples, TARGET_SAMPLE_RATE));
      const res = await authenticatedFetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio, language: languageRef.current }),
      });
      const data = await res.json().catch(() => ({}));
      const transcript = typeof data?.transcript === "string" ? data.transcript.trim() : "";
      if (transcript) {
        callbackRef.current(transcript);
        setError(null);
      } else {
        setError(res.ok ? "no-speech" : "failed");
      }
    } catch {
      setError("failed");
    } finally {
      setState("idle");
    }
  }, [release]);

  const start = useCallback(
    async (language: string) => {
      if (state !== "idle") return;
      if (!isDictationSupported()) {
        setError("unsupported");
        return;
      }
      setError(null);
      languageRef.current = language;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
        const context: AudioContext = new AudioCtx();
        if (context.state === "suspended") await context.resume().catch(() => {});
        const source = context.createMediaStreamSource(stream);
        const processor = context.createScriptProcessor(4096, 1, 1);
        const chunks: Float32Array[] = [];
        processor.onaudioprocess = (e) => {
          chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        };
        source.connect(processor);
        processor.connect(context.destination); // output stays silent; needed for capture in some browsers
        recorderRef.current = { stream, context, source, processor, chunks };

        setSeconds(0);
        setState("recording");
        const startedAt = Date.now();
        timerRef.current = setInterval(() => {
          const s = Math.floor((Date.now() - startedAt) / 1000);
          setSeconds(s);
          if (s >= MAX_RECORDING_SECONDS) void stop();
        }, 250);
      } catch (err) {
        const name = (err as { name?: string })?.name;
        setError(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "failed");
        release();
        setState("idle");
      }
    },
    [release, state, stop]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    state,
    listening: state === "recording",
    transcribing: state === "transcribing",
    seconds,
    error,
    start,
    stop,
    clearError,
  };
}
