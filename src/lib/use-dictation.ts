"use client";

/**
 * Voice typing. The text goes into the text box for the person to check and
 * send; nothing is sent automatically.
 *
 * 1. Where the browser has speech recognition (Chrome on Android, Safari on
 *    iPhone), the words appear in the box live while the person speaks,
 *    exactly as heard (speech-typing.ts).
 * 2. Otherwise (some in-app browsers), or after that fails once, the voice is
 *    recorded with the Web Audio API and Gemini writes out what was said.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedFetch } from "@/lib/api-client";
import { bytesToBase64, downsample, encodeWav, joinChunks, rmsLevel, TARGET_SAMPLE_RATE } from "@/lib/wav";
import {
  getSpeechRecognition,
  speechLangFor,
  speechResultsText,
  SPEECH_ERRORS_USE_RECORDER,
} from "@/lib/speech-typing";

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
  if (getSpeechRecognition()) return true;
  return typeof navigator.mediaDevices?.getUserMedia === "function" && Boolean(w.AudioContext || w.webkitAudioContext);
}

/**
 * @param onFinalText called once with the finished words
 * @param onLiveText optional: called with the words heard so far while the person speaks
 *   (live typing); called with "" if nothing was kept, so the box can go back to what it had
 */
export function useDictation(onFinalText: (text: string) => void, onLiveText?: (text: string) => void) {
  const [state, setState] = useState<DictationState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<DictationError | null>(null);
  const [liveWords, setLiveWords] = useState("");
  const recorderRef = useRef<Recorder | null>(null);
  const speechRef = useRef<any>(null);
  // After browser speech recognition fails once, use recording + Gemini for the rest of the visit
  const speechBrokenRef = useRef(false);
  const languageRef = useRef("English");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callbackRef = useRef(onFinalText);
  const liveRef = useRef(onLiveText);

  useEffect(() => {
    callbackRef.current = onFinalText;
    liveRef.current = onLiveText;
  }, [onFinalText, onLiveText]);

  // Stop browser speech recognition without keeping anything (unmount)
  useEffect(
    () => () => {
      try {
        speechRef.current?.abort();
      } catch {
        // already stopped
      }
      speechRef.current = null;
    },
    []
  );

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
    if (speechRef.current) {
      // Finish now; the last words arrive in onresult/onend
      setState("transcribing");
      const rec = speechRef.current;
      try {
        rec.stop();
      } catch {
        // already stopped
      }
      // Never leave the button stuck if the browser does not end the session
      setTimeout(() => {
        if (speechRef.current === rec) {
          try {
            rec.abort();
          } catch {
            // already stopped
          }
        }
      }, 3000);
      return;
    }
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

  // Live typing with the browser's own speech recognition. Returns false if it could not start.
  const startSpeech = useCallback((SR: new () => any, language: string): boolean => {
    let rec: any;
    try {
      rec = new SR();
      rec.lang = speechLangFor(language);
      rec.interimResults = true;
      // One sentence per tap: Chrome on Android repeats words in continuous mode
      rec.continuous = false;
      rec.maxAlternatives = 1;
    } catch {
      speechBrokenRef.current = true;
      return false;
    }

    let finalText = "";
    let shownText = "";
    let failure: DictationError | null = null;

    rec.onresult = (e: any) => {
      const heard = speechResultsText(e?.results);
      finalText = heard.finalText;
      shownText = heard.shownText;
      setLiveWords(shownText);
      if (shownText) liveRef.current?.(shownText);
    };

    rec.onerror = (e: any) => {
      const code = String(e?.error || "");
      if (code === "no-speech" || code === "aborted") {
        failure = "no-speech";
        return;
      }
      // The next tap records and lets Gemini write it out instead
      if (SPEECH_ERRORS_USE_RECORDER.has(code)) speechBrokenRef.current = true;
      failure = "failed";
    };

    rec.onend = () => {
      if (speechRef.current === rec) speechRef.current = null;
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      setLiveWords("");
      const text = finalText || shownText;
      if (text) {
        callbackRef.current(text);
        setError(null);
      } else {
        liveRef.current?.("");
        setError(failure || "no-speech");
      }
      setState("idle");
    };

    try {
      rec.start();
    } catch {
      speechBrokenRef.current = true;
      return false;
    }

    speechRef.current = rec;
    setError(null);
    setLiveWords("");
    setSeconds(0);
    setState("recording");
    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(s);
      if (s >= MAX_RECORDING_SECONDS) {
        try {
          rec.stop();
        } catch {
          // already stopped
        }
      }
    }, 250);
    return true;
  }, []);

  const start = useCallback(
    async (language: string) => {
      if (state !== "idle") return;
      const SR = getSpeechRecognition();
      if (SR && !speechBrokenRef.current && startSpeech(SR, language)) return;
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
    [release, state, stop, startSpeech]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    state,
    listening: state === "recording",
    transcribing: state === "transcribing",
    seconds,
    /** Words heard so far in live typing ("" otherwise) */
    liveWords,
    error,
    start,
    stop,
    clearError,
  };
}
