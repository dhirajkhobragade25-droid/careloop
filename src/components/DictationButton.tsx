"use client";

import { Loader2, Mic, MicOff, Square } from "lucide-react";
import { useDictation, type DictationError } from "@/lib/use-dictation";

const TEXT: Record<string, { listening: string; transcribing: string; start: string; errors: Record<DictationError, string> }> = {
  English: {
    listening: "Recording… tap again to finish",
    transcribing: "Writing down what you said…",
    start: "Voice typing",
    errors: {
      unsupported: "Voice typing isn't available in this browser. Please type, or open in Chrome.",
      denied: "Allow microphone access to use voice typing.",
      "no-speech": "Didn't hear anything. Tap the mic and speak.",
      failed: "Voice typing stopped. Tap the mic to try again.",
    },
  },
  Hindi: {
    listening: "रिकॉर्ड हो रहा है… खत्म करने के लिए फिर दबाएँ",
    transcribing: "आपकी बात लिखी जा रही है…",
    start: "बोलकर लिखें",
    errors: {
      unsupported: "इस ब्राउज़र में बोलकर लिखना उपलब्ध नहीं है। कृपया टाइप करें।",
      denied: "बोलकर लिखने के लिए माइक की अनुमति दें।",
      "no-speech": "कुछ सुनाई नहीं दिया। माइक दबाकर फिर बोलें।",
      failed: "बोलकर लिखना रुक गया। माइक दबाकर फिर कोशिश करें।",
    },
  },
  Bengali: {
    listening: "রেকর্ড হচ্ছে… শেষ করতে আবার চাপুন",
    transcribing: "আপনার কথা লেখা হচ্ছে…",
    start: "বলে লিখুন",
    errors: {
      unsupported: "এই ব্রাউজারে বলে লেখা যায় না। অনুগ্রহ করে টাইপ করুন।",
      denied: "বলে লেখার জন্য মাইকের অনুমতি দিন।",
      "no-speech": "কিছু শোনা যায়নি। মাইকে চাপ দিয়ে আবার বলুন।",
      failed: "বলে লেখা থেমে গেছে। মাইকে চাপ দিয়ে আবার চেষ্টা করুন।",
    },
  },
  Marathi: {
    listening: "रेकॉर्डिंग सुरू आहे… संपवण्यासाठी पुन्हा दाबा",
    transcribing: "तुमचे बोलणे लिहिले जात आहे…",
    start: "बोलून लिहा",
    errors: {
      unsupported: "या ब्राउझरमध्ये बोलून लिहिता येत नाही. कृपया टाइप करा.",
      denied: "बोलून लिहिण्यासाठी मायक्रोफोनची परवानगी द्या.",
      "no-speech": "काही ऐकू आले नाही. माइक दाबून पुन्हा बोला.",
      failed: "बोलून लिहिणे थांबले. माइक दाबून पुन्हा प्रयत्न करा.",
    },
  },
};

interface DictationButtonProps {
  /** Language being spoken: English, Hindi, Bengali or Marathi */
  language: string;
  /** Language for the button's own labels (defaults to the spoken language) */
  uiLanguage?: string;
  /** Called with each finished phrase; append it to the text box */
  onText: (text: string) => void;
  /**
   * Optional live typing: called with the words heard so far while the person speaks,
   * and with "" if nothing was kept. Without it, the words show above the mic instead.
   */
  onLiveText?: (text: string) => void;
  className?: string;
  testId?: string;
}

/** Mic button for voice typing: tap to record, tap again to finish; Gemini writes it out. */
export function DictationButton({ language, uiLanguage, onText, onLiveText, className, testId }: DictationButtonProps) {
  const { listening, transcribing, seconds, liveWords, error, start, stop, clearError } = useDictation(
    onText,
    onLiveText
  );
  const t = TEXT[uiLanguage || language] || TEXT.English;
  const clock = `0:${String(seconds).padStart(2, "0")}`;
  const status = listening
    ? `${clock} · ${liveWords && !onLiveText ? liveWords : t.listening}`
    : transcribing
      ? t.transcribing
      : error
        ? t.errors[error]
        : "";

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        data-testid={testId}
        onClick={() => (listening ? void stop() : void start(language))}
        disabled={transcribing}
        aria-pressed={listening}
        aria-busy={transcribing}
        aria-label={listening ? "Stop voice typing" : `${t.start} (${language})`}
        title={listening ? "Stop" : `${t.start} (${language})`}
        className={
          className ||
          `p-2.5 rounded-xl border flex items-center justify-center transition cursor-pointer ${
            listening
              ? "bg-rose-600 border-rose-600 text-white animate-pulse"
              : "bg-brand-soft border-brand/30 text-brand hover:bg-brand/10 disabled:opacity-60"
          }`
        }
      >
        {listening ? (
          <Square className="w-4 h-4" />
        ) : transcribing ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : error === "unsupported" ? (
          <MicOff className="w-4 h-4" />
        ) : (
          <Mic className="w-4 h-4" />
        )}
      </button>
      {status && (
        <div
          role="status"
          onClick={clearError}
          className={`absolute bottom-full left-0 mb-2 w-max max-w-[16rem] px-3 py-2 rounded-xl text-xs shadow-md z-20 ${
            listening || transcribing ? "bg-ink text-white" : "bg-amber-50 text-amber-900 border border-amber-200"
          }`}
        >
          {status}
        </div>
      )}
    </div>
  );
}
