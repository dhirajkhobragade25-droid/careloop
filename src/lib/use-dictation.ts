"use client";

/**
 * Voice typing (speech-to-text) with the browser's built-in speech recognition.
 * Works in Chrome on Android and desktop. The spoken text is put into the text
 * box for the person to check and send; nothing is sent automatically.
 */

import { useCallback, useEffect, useRef, useState } from "react";

export const DICTATION_LOCALES: Record<string, string> = {
  English: "en-IN",
  Hindi: "hi-IN",
  Bengali: "bn-IN",
  Marathi: "mr-IN",
};

export type DictationError = "unsupported" | "denied" | "no-speech" | "failed";

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
}

function getRecognitionConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isDictationSupported(): boolean {
  return getRecognitionConstructor() !== null;
}

export function useDictation(onFinalText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<DictationError | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const callbackRef = useRef(onFinalText);

  useEffect(() => {
    callbackRef.current = onFinalText;
  }, [onFinalText]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // already stopped
      }
    };
  }, []);

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // already stopped
    }
  }, []);

  const start = useCallback((language: string) => {
    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      setError("unsupported");
      return;
    }
    try {
      recognitionRef.current?.abort();
    } catch {
      // nothing to stop
    }

    const recognition = new Recognition();
    recognition.lang = DICTATION_LOCALES[language] || "en-IN";
    recognition.interimResults = true;
    // One phrase per tap: continuous mode repeats words on some Android phones.
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: any) => {
      let finalText = "";
      let interimText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript || "";
        if (result.isFinal) finalText += transcript;
        else interimText += transcript;
      }
      setInterim(interimText);
      if (finalText.trim()) callbackRef.current(finalText.trim());
    };
    recognition.onerror = (event: any) => {
      const code = event?.error;
      setError(
        code === "not-allowed" || code === "service-not-allowed"
          ? "denied"
          : code === "no-speech"
            ? "no-speech"
            : code === "aborted"
              ? null
              : "failed"
      );
    };
    recognition.onend = () => {
      setListening(false);
      setInterim("");
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    setError(null);
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      setError("failed");
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { listening, interim, error, start, stop, clearError };
}
