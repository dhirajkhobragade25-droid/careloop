"use client";

import { AlertCircle, HeartHandshake, PhoneCall, X } from "lucide-react";
import { FIXED_EMERGENCY_MESSAGES, FIXED_SELF_HARM_MESSAGES, langKey } from "@/lib/triage-rules";

/**
 * The safety card a patient sees right after sending a red-flag message.
 * The body is the fixed, pre-written message (never AI text). Plain code decides
 * when it shows (see patient-alerts.ts); the patient can close it, and the same
 * fixed message stays in their chat.
 */

type Lang = "en" | "hi" | "bn" | "mr";

const UI: Record<
  Lang,
  {
    emergencyTitle: string;
    supportTitle: string;
    call108: string;
    call112: string;
    teleManas: string;
    teleManasNote: string;
    savedInChat: string;
    ok: string;
    close: string;
  }
> = {
  en: {
    emergencyTitle: "Emergency Medical Notice",
    supportTitle: "Immediate Support Available",
    call108: "Call 108",
    call112: "112 · National helpline",
    teleManas: "Call Tele-MANAS 14416",
    teleManasNote: "Free, 24×7",
    savedInChat: "This message also stays in your chat.",
    ok: "OK",
    close: "Close",
  },
  hi: {
    emergencyTitle: "आपातकालीन सूचना",
    supportTitle: "सहायता उपलब्ध है",
    call108: "108 पर कॉल करें",
    call112: "112 · राष्ट्रीय हेल्पलाइन",
    teleManas: "Tele-MANAS 14416 पर कॉल करें",
    teleManasNote: "मुफ़्त, 24×7",
    savedInChat: "यह संदेश आपकी चैट में भी रहेगा।",
    ok: "ठीक है",
    close: "बंद करें",
  },
  bn: {
    emergencyTitle: "জরুরী বিজ্ঞপ্তি",
    supportTitle: "সাহায্য পাওয়া যায়",
    call108: "১০৮ নম্বরে ফোন করুন",
    call112: "112 · জাতীয় হেল্পলাইন",
    teleManas: "Tele-MANAS 14416 নম্বরে ফোন করুন",
    teleManasNote: "বিনামূল্যে, 24×7",
    savedInChat: "এই বার্তাটি আপনার চ্যাটেও থাকবে।",
    ok: "ঠিক আছে",
    close: "বন্ধ করুন",
  },
  mr: {
    emergencyTitle: "तातडीची वैद्यकीय सूचना",
    supportTitle: "मदत उपलब्ध आहे",
    call108: "१०८ वर कॉल करा",
    call112: "112 · राष्ट्रीय हेल्पलाइन",
    teleManas: "Tele-MANAS 14416 वर कॉल करा",
    teleManasNote: "मोफत, 24×7",
    savedInChat: "हा संदेश तुमच्या चॅटमध्येही राहील.",
    ok: "ठीक आहे",
    close: "बंद करा",
  },
};

function toLang(language?: string): Lang {
  const k = langKey(language);
  return k === "hi" || k === "bn" || k === "mr" ? k : "en";
}

export function EmergencyCard({
  language,
  selfHarm,
  onClose,
}: {
  language?: string;
  selfHarm: boolean;
  onClose: () => void;
}) {
  const lang = toLang(language);
  const t = UI[lang];
  const body = selfHarm
    ? FIXED_SELF_HARM_MESSAGES[lang] || FIXED_SELF_HARM_MESSAGES.en
    : FIXED_EMERGENCY_MESSAGES[lang] || FIXED_EMERGENCY_MESSAGES.en;

  // Red for a medical emergency; a calmer indigo for emotional-support messages
  const tone = selfHarm
    ? {
        frame: "border-indigo-200/80 from-indigo-50",
        bar: "from-indigo-400 via-brand to-indigo-500",
        badge: "bg-brand ring-indigo-100",
        title: "text-brand-strong",
        primary: "bg-brand hover:bg-brand-strong shadow-[0_10px_24px_-10px_rgba(79,70,229,0.75)]",
        secondary: "border-indigo-200 text-brand-strong hover:bg-indigo-50",
        rule: "border-indigo-100",
        glow: "shadow-[0_16px_40px_-18px_rgba(79,70,229,0.45)]",
      }
    : {
        frame: "border-rose-200/80 from-rose-50",
        bar: "from-rose-500 via-red-500 to-rose-600",
        badge: "bg-rose-600 ring-rose-100",
        title: "text-rose-700",
        primary: "bg-rose-600 hover:bg-rose-700 shadow-[0_10px_24px_-10px_rgba(225,29,72,0.75)]",
        secondary: "border-rose-200 text-rose-700 hover:bg-rose-50",
        rule: "border-rose-100",
        glow: "shadow-[0_16px_40px_-18px_rgba(190,18,60,0.45)]",
      };

  const Icon = selfHarm ? HeartHandshake : AlertCircle;

  return (
    <section
      role="alert"
      aria-labelledby="emergency-card-title"
      data-testid="patient-emergency-card"
      lang={lang}
      className={`relative mb-4 overflow-hidden rounded-3xl border bg-gradient-to-b ${tone.frame} via-white to-white ${tone.glow} animate-in fade-in duration-300`}
    >
      <div aria-hidden className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${tone.bar}`} />

      <div className="p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <span
            aria-hidden
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white ring-4 ${tone.badge}`}
          >
            <Icon className="h-[22px] w-[22px]" strokeWidth={2.25} />
          </span>

          <div className="min-w-0 flex-1 pt-0.5">
            <h3
              id="emergency-card-title"
              className={`text-[19px] font-medium leading-snug tracking-tight ${tone.title}`}
            >
              {selfHarm ? t.supportTitle : t.emergencyTitle}
            </h3>
            <p className="mt-2 text-[15px] leading-7 text-ink text-pretty">{body}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="-mr-1.5 -mt-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 transition hover:bg-white hover:text-ink"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="mt-5 grid gap-2.5">
          {selfHarm ? (
            <a
              href="tel:14416"
              className={`flex min-h-[54px] flex-col items-center justify-center rounded-2xl px-5 py-2 text-white transition active:scale-[0.98] ${tone.primary}`}
            >
              <span className="flex items-center gap-2.5 text-[16px] font-medium">
                <PhoneCall className="h-[18px] w-[18px]" />
                {t.teleManas}
              </span>
              <span className="text-[12px] text-white/85">{t.teleManasNote}</span>
            </a>
          ) : (
            <a
              href="tel:108"
              className={`flex min-h-[54px] items-center justify-center gap-2.5 rounded-2xl px-5 text-[16px] font-medium text-white transition active:scale-[0.98] ${tone.primary}`}
            >
              <PhoneCall className="h-[18px] w-[18px]" />
              {t.call108}
            </a>
          )}
          <a
            href="tel:112"
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border bg-white/80 px-5 text-[15px] font-medium transition active:scale-[0.98] ${tone.secondary}`}
          >
            <PhoneCall className="h-4 w-4" />
            {t.call112}
          </a>
        </div>

        <div className={`mt-4 flex items-center justify-between gap-3 border-t pt-3.5 ${tone.rule}`}>
          <p className="text-[12.5px] leading-snug text-ink-3">{t.savedInChat}</p>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full px-4 py-1.5 text-[14px] font-medium text-ink-2 transition hover:bg-zinc-100"
          >
            {t.ok}
          </button>
        </div>
      </div>
    </section>
  );
}
