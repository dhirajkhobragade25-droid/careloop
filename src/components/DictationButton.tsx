"use client";

import { Mic, MicOff, Square } from "lucide-react";
import { useDictation, type DictationError } from "@/lib/use-dictation";

const TEXT: Record<string, { listening: string; start: string; errors: Record<DictationError, string> }> = {
  English: {
    listening: "Listening… speak now",
    start: "Voice typing",
    errors: {
      unsupported: "Voice typing isn't available in this browser. Please type, or open in Chrome.",
      denied: "Allow microphone access to use voice typing.",
      "no-speech": "Didn't hear anything. Tap the mic and speak.",
      failed: "Voice typing stopped. Tap the mic to try again.",
    },
  },
  Hindi: {
    listening: "सुन रहे हैं… बोलिए",
    start: "बोलकर लिखें",
    errors: {
      unsupported: "इस ब्राउज़र में बोलकर लिखना उपलब्ध नहीं है। कृपया टाइप करें।",
      denied: "बोलकर लिखने के लिए माइक की अनुमति दें।",
      "no-speech": "कुछ सुनाई नहीं दिया। माइक दबाकर फिर बोलें।",
      failed: "बोलकर लिखना रुक गया। माइक दबाकर फिर कोशिश करें।",
    },
  },
  Bengali: {
    listening: "শুনছি… বলুন",
    start: "বলে লিখুন",
    errors: {
      unsupported: "এই ব্রাউজারে বলে লেখা যায় না। অনুগ্রহ করে টাইপ করুন।",
      denied: "বলে লেখার জন্য মাইকের অনুমতি দিন।",
      "no-speech": "কিছু শোনা যায়নি। মাইকে চাপ দিয়ে আবার বলুন।",
      failed: "বলে লেখা থেমে গেছে। মাইকে চাপ দিয়ে আবার চেষ্টা করুন।",
    },
  },
  Marathi: {
    listening: "ऐकत आहोत… बोला",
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
  className?: string;
  testId?: string;
}

/** Mic button for voice typing. Shows what it hears above the button. */
export function DictationButton({ language, uiLanguage, onText, className, testId }: DictationButtonProps) {
  const { listening, interim, error, start, stop, clearError } = useDictation(onText);
  const t = TEXT[uiLanguage || language] || TEXT.English;
  const status = listening ? interim || t.listening : error ? t.errors[error] : "";

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        data-testid={testId}
        onClick={() => (listening ? stop() : start(language))}
        aria-pressed={listening}
        aria-label={listening ? "Stop voice typing" : `${t.start} (${language})`}
        title={listening ? "Stop" : `${t.start} (${language})`}
        className={
          className ||
          `p-2.5 rounded-xl border flex items-center justify-center transition cursor-pointer ${
            listening
              ? "bg-rose-600 border-rose-600 text-white animate-pulse"
              : "bg-teal-50 border-teal-300 text-teal-800 hover:bg-teal-100"
          }`
        }
      >
        {listening ? <Square className="w-4 h-4" /> : error === "unsupported" ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
      </button>
      {status && (
        <div
          role="status"
          onClick={clearError}
          className={`absolute bottom-full left-0 mb-2 w-max max-w-[16rem] px-3 py-2 rounded-xl text-xs shadow-md z-20 ${
            listening ? "bg-stone-900 text-white" : "bg-amber-50 text-amber-900 border border-amber-200"
          }`}
        >
          {status}
        </div>
      )}
    </div>
  );
}
