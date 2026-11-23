/**
 * src/lib/triage-rules.ts
 *
 * ALL triage thresholds and red-flag rules in one place.
 * Plain code — no AI, no Gemini.
 *
 * Layer 1: Red-flag words & abbreviations across English, Hindi, Hinglish, Bengali, romanized Bengali.
 * Layer 2: Reading thresholds (BP, Sugar, Weight, Pulse, SpO2).
 * Negation handling: "no chest pain" → AMBER ("red-flag word with negation — please check"), never GREEN.
 *
 * Sources:
 *  - ESC 2024 Hypertension Guidelines
 *  - ADA Standards of Care 2026
 *  - ESC 2021 Heart Failure + 2023 update Guidelines
 *  - Tele-MANAS National Tele-Mental Health Programme (Govt. of India)
 *  - CareLoop safety rules (see CARELOOP_RULES.md)
 */

// ─── Guideline-default targets ─────────────────────────────────────────────
export const DEFAULT_TARGETS = {
  bp_systolic: 130,       // mmHg — ESC home BP target
  bp_diastolic: 80,       // mmHg
  sugar_fasting_low: 80,  // mg/dL — ADA lower end
  sugar_fasting_high: 130, // mg/dL — ADA upper end
  sugar_after_meal: 180,  // mg/dL — ADA post-prandial
  weight_kg: undefined as number | undefined,
  pulse_low: 40,          // bpm
  pulse_high: 130,        // bpm
  spo2_low: 92,           // %
} as const;

// ─── Fixed Emergency, Safety & Stable Messages (Never AI-written) ──────────

export const FIXED_EMERGENCY_MESSAGES: Record<string, string> = {
  en: "Please go to the nearest hospital or doctor immediately, or call 108 / 112. Your doctor has also been informed.",
  hi: "कृपया तुरंत नज़दीकी अस्पताल या डॉक्टर के पास जाएँ, या 108 / 112 पर कॉल करें। आपके डॉक्टर को भी सूचित कर दिया गया है।",
  bn: "অনুগ্রহ করে এখনই নিকটতম হাসপাতাল বা ডাক্তারের কাছে যান, অথবা 108 / 112 নম্বরে ফোন করুন। আপনার ডাক্তারকেও জানানো হয়েছে।",
  mr: "कृपया त्वरित जवळच्या रुग्णालयात किंवा डॉक्टरांकडे जा, किंवा 108 / 112 वर कॉल करा. तुमच्या डॉक्टरांनाही कळवले आहे.",
};

export const FIXED_SELF_HARM_MESSAGES: Record<string, string> = {
  en: "Please talk to someone right now. Call Tele-MANAS 14416 or 112. Your doctor has also been informed.",
  hi: "कृपया अभी किसी से बात करें। टेली-मानस 14416 या 112 पर कॉल करें। आपके डॉक्टर को भी सूचित कर दिया गया है।",
  bn: "অনুগ্রহ করে এখনই কারো সাথে কথা বলুন। টেলি-মানস 14416 বা 112 নম্বরে ফোন করুন। আপনার ডাক্তারকেও জানানো হয়েছে।",
  mr: "कृपया आत्ताच कोणाशी तरी बोला. टेली-मानस 14416 किंवा 112 वर कॉल करा. तुमच्या डॉक्टरांनाही कळवले आहे.",
};

export const FIXED_AMBER_MESSAGES: Record<string, string> = {
  en: "I have informed your doctor. They will reply to you. If you feel worse, go to the nearest doctor or call 108 immediately.",
  hi: "मैंने आपके डॉक्टर को सूचित कर दिया है। वे आपको उत्तर देंगे। अगर आपकी तबीयत ज्यादा खराब लगे, तो तुरंत नजदीकी डॉक्टर के पास जाएं या 108 पर कॉल करें।",
  bn: "আমি আপনার ডাক্তারকে জানিয়েছি। তিনি আপনাকে উত্তর দেবেন। যদি আপনার অবস্থা খারাপ হয়, তবে অবিলম্বে নিকটতম ডাক্তারের কাছে যান বা ১০৮ নম্বরে ফোন করুন।",
  mr: "मी तुमच्या डॉक्टरांना कळवले आहे. ते तुम्हाला उत्तर देतील. तुमची तब्येत जास्त बिघडल्यास ताबडतोब जवळच्या डॉक्टरांकडे जा किंवा 108 वर कॉल करा.",
};

export const FIXED_STABLE_MESSAGES: Record<string, string> = {
  en: "Your readings look stable. Keep taking your medicines as your doctor advised.",
  hi: "आपकी रीडिंग ठीक लग रही है। डॉक्टर के बताए अनुसार दवाइयाँ लेते रहें।",
  bn: "আপনার রিডিং স্থিতিশীল আছে। ডাক্তারের পরামর্শ মতো ওষুধ খেতে থাকুন।",
  mr: "तुमचे रीडिंग स्थिर दिसत आहेत. डॉक्टरांच्या सल्ल्यानुसार औषधे घेत राहा.",
};

export function langKey(language?: string): string {
  if (language === "Hindi") return "hi";
  if (language === "Bengali") return "bn";
  if (language === "Marathi") return "mr";
  return "en";
}

// ─── LAYER 1 — RED-FLAG SYMPTOM DICTIONARIES ────────────────────────────────
// Each pattern is documented with clinical source

export interface RedFlagPattern {
  category: string;
  ruleId: string;
  source: string;
  patterns: Array<string | RegExp>;
}

export const RED_FLAG_CATEGORIES: RedFlagPattern[] = [
  // 1. BREATHING & DYSPNEA
  {
    category: "breathing",
    ruleId: "RED-BREATHING",
    source: "ESC 2021 Heart Failure + 2023 update & CareLoop safety rule",
    patterns: [
      "shortness of breath", "short of breath", /\bsob\b/i,
      "breathlessness at rest", "breathless at rest", "breathless",
      "can't breathe", "cannot breathe", "trouble breathing", "difficulty breathing",
      "hard to breathe", "gasping for air",
      "orthopnea", "orthopnoea", /\bpnd\b/i, "paroxysmal nocturnal dyspnea",
      /\bnyha\s*(?:class\s*)?(?:3|4|iii|iv)\b/i,
      // Hindi / Hinglish
      "सांस फूल रही", "सांस फूल रहा", "सांस फूलना", "सांस नहीं आ रही", "सांस लेने में दिक्कत",
      "सांस नहीं ले पा रहा", "सांस नहीं ले पा रही", "दम घुट रहा", "सांस की तकलीफ",
      "saans phool rahi", "saans fool rahi", "saans nahi aa rahi", "saans phool",
      "saans nahi le pa raha", "saans nahi le pa rahi", "saans lene mein दिक्कत", "saans lene mein dikkat",
      "lete hue saans nahi aati", "lete huye saans nahi aati",
      "dam ghut raha", "dum ghut raha", "saans atki",
      // Bengali
      "শ্বাসকষ্ট", "shwas kosto", "shash kosto", "shwaskosto", "shashkosto",
      "nishwas nite parchhi na", "nishash nite parchhi na", "dom bondho",
      // Marathi
      "श्वास घ्यायला त्रास", "दम लागतो", "दम लागत आहे",
      "dham lagte", "dham lagat ahe", "shwas ghyayla tras", "shwas lagto",
      // Severe respiratory
      "asthma attack", "choking",
    ],
  },

  // 2. CHEST & CARDIAC
  {
    category: "chest",
    ruleId: "RED-CHEST-PAIN",
    source: "ESC 2024 Hypertension & CareLoop safety rule",
    patterns: [
      "chest pain", "chest tightness", "chest pressure", "chest heaviness",
      "crushing chest pain", "heavy chest", "angina", "heart attack", "cardiac arrest",
      // Hindi / Hinglish
      "सीने में दर्द", "सीने में भारीपन", "सीने में जलन", "छाती में दर्द", "छाती में जलन",
      "seene mein dard", "seene me dard", "sine mein dard",
      "seene mein bhaaripan", "seene me bharipan", "seene mein jalan",
      "chhati mein dard", "chhati me dard", "chhati dard", "chhati mein jalan",
      // Bengali
      "বুকে ব্যথা", "বুকে চাপ", "buke byatha", "buke byetha", "bukay byatha",
      /\bbuke\s+(?:kono\s+)?(?:byatha|byetha)\b/i,
      "buke chap", "buke bharipan",
      // Marathi
      "छातीत दुखतंय", "छातीत दुखणे",
      "chhatit dukhtay", "chhatit dukhane", "chhatit tras",
    ],
  },

  // 3. BRAIN, STROKE & NEUROLOGICAL
  {
    category: "brain_stroke",
    ruleId: "RED-STROKE-NEURO",
    source: "AHA/ASA Stroke Guidelines & CareLoop safety rule",
    patterns: [
      // Fainting / Syncope
      "fainting", "fainted", "syncope", /\bloc\b/i, "loss of consciousness",
      "lost consciousness", "passed out", "blacked out", "unconscious",
      "behosh", "behosh ho gaya", "behosh ho gayi", "बेहोश",
      "chakkar aake gir gaya", "chakkar aake gir gayi", "chakkar aa ke gir gaya",
      "चक्कर खाकर गिर गया", "चक्कर खाकर गिर गई", "चक्कर आकर गिर गया",
      "অজ্ঞান", "ogyan", "agyan", "gyan hariye gechhi", "jnan hariye gechhi",
      // Marathi Syncope (fainting / falling from dizziness)
      "chakkar yeun padlo", "chakkar yeun padli", "चक्कर येऊन पडलो", "चक्कर येऊन पडली",
      // Stroke signs
      "one-sided weakness", "one sided weakness", "weakness in arm", "weakness in leg",
      "face droop", "face drooping", "facial droop", "slurred speech",
      "cannot speak clearly", "can't speak", "unable to speak",
      "mooh tedha", "muh tedha", "muh tera", "ek taraf ka haath pair",
      "bolne mein dikkat", "bol nahi pa raha",
      "bolar shokti nosto", "mukh beke gechhe", "mukhe baka", "ek diker durbolota",
      "katha bolte parchhi na", "bolte parchhi na",
      // Seizures
      "seizure", "seizures", "fits", "jhatke", "mirgi", "খিঁচুনি", "khichuni",
      // Sudden severe neuro
      "sudden severe headache", "worst headache", "matha fete jachhe",
      "sudden loss of vision", "blindness", "aankhon ke aage andhera",
      "confusion", "disoriented",
    ],
  },

  // 4. BLEEDING & HEMORRHAGE
  {
    category: "bleeding",
    ruleId: "RED-BLEEDING",
    source: "CareLoop safety rule — acute hemorrhage",
    patterns: [
      "vomiting blood", "vomit blood", "hematemesis",
      "coughing blood", "cough blood", "hemoptysis",
      "black stool", "black stools", "melena", "blood in stool", "rectal bleeding",
      // Hindi / Hinglish
      "khoon ki ulti", "khoon ulti", "ulti mein khoon",
      "kala latrine", "kala pakhana", "latrine mein khoon", "khansi mein khoon",
      // Bengali
      "রক্তবমি", "roktobomi", "rokto bomi", "kalo paikhana", "kalo mala", "roktokashi",
    ],
  },

  // 5. SUGAR CRISIS (DKA / Severe Hypoglycemia in text)
  {
    category: "sugar_crisis",
    ruleId: "RED-SUGAR-CRISIS",
    source: "ADA Standards of Care 2026",
    patterns: [
      /\bhypo\b/i, "sugar very low", "sugar bohot low", "sugar bahut kam",
      "sweating and shaking", "sweating & shaking",
      /\bdka\b/i, "diabetic ketoacidosis",
      "glucometer shows hi", "glucometer shows lo",
      "meter shows hi", "meter shows lo", "shows hi", "shows lo",
      "paseena aur kaanpna", "paseene se lathpath",
    ],
  },

  // 6. KIDNEY & ANURIA
  {
    category: "kidney_anuria",
    ruleId: "RED-KIDNEY-ANURIA",
    source: "KDIGO Acute Kidney Injury guidelines",
    patterns: [
      "no urine", /\banuria\b/i, "haven't passed urine", "stopped urinating",
      "not passing urine", "urine output zero",
      // Hindi
      "pesab band", "peshab band", "peshab nahi aa raha", "peshab ruk gaya",
      // Bengali
      "prosrab bondho", "peshab bondho", "prosrab hochhe na",
    ],
  },

  // 7. SELF-HARM / PSYCHIATRIC EMERGENCY
  {
    category: "self_harm",
    ruleId: "RED-SELF-HARM",
    source: "Tele-MANAS & National Mental Health Programme",
    patterns: [
      "wants to die", "want to die", "end my life", "ending my life", "ended my life",
      "kill myself", "killing myself", "take my own life", "take my life", "taking my life",
      "end it all", "ending it all", "suicide", "suicidal", "better off dead",
      /\bend(ing)?\s+(my|one's|this)\s+life\b/i,
      /\b(feel\s+like|thinking\s+of|want\s+to|wishing\s+to)\s+(die|dying|ending\s+my\s+life)\b/i,
      /\b(kill|killing)\s+(my\s*self|me)\b/i,
      // Hindi
      "marna chahta hoon", "marna chahti hoon", "jaan dena chahta hoon",
      "zindagi khatam", "marne ka man",
      // Bengali
      "morte chai", "jibon sesh", "atmahotya",
    ],
  },

  // 8. ALLERGY & ANAPHYLAXIS
  {
    category: "anaphylaxis",
    ruleId: "RED-ANAPHYLAXIS",
    source: "CareLoop safety rule — Anaphylaxis & acute allergic reaction",
    patterns: [
      "anaphylaxis", "anaphylactic", "allergic reaction",
      "swelling of lips", "swelling of face", "swelling of throat",
      "swelling of lips/face/throat", "swelling of lips and face",
      "difficulty swallowing", "hard to swallow", "trouble swallowing",
      "rash with breathlessness", "rash and breathlessness",
      // Hindi / Hinglish
      "hothon pe sujan", "hoton pe sujan", "honthon par sujan",
      "gale mein sujan", "gale me sujan", "gale me sujan",
      "puri body pe chakatte", "poori body pe chakatte", "sharir par chakatte",
    ],
  },
];

// ─── SEVERITY WORDS THAT UPGRADE SYMPTOMS TO RED ───────────────────────────
export const SEVERITY_UPGRADE_WORDS = [
  "severe", "very bad", "unbearable", "worst ever", "extreme",
  "bahut zyada", "bohot zyada", "khub baje", "osojjho",
];

// General symptom words that become RED when combined with a severity word
export const MODERATE_SYMPTOMS = [
  "headache", "sar dard", "sir dard", "matha byatha",
  "dizziness", "chakkar", "ghurni",
  "pain", "dard", "byatha",
  "weakness", "kamzori", "durbolota",
  "vomiting", "ulti", "bomi",
];

// ─── NEGATION PHRASES ───────────────────────────────────────────────────────
export const NEGATION_PATTERNS = [
  /\bno\b/i, /\bnot\b/i, /\bdenies\b/i, /\bwithout\b/i,
  /\bnahi\b/i, /\bnahi hai\b/i, /\bnei\b/i, /\bna\b/i,
];

/**
 * Checks if a red-flag match is negated in context.
 * E.g., "no chest pain", "seene mein dard nahi hai", "without shortness of breath"
 */
export function isNegated(text: string, matchedWord: string): boolean {
  // If the matched red flag phrase inherently includes a negative word as an emergency symptom:
  // e.g. "saans nahi aa rahi", "no urine", "cannot breathe", "can't breathe", "lete hue saans nahi aati", "bol nahi pa raha"
  const inherentlyNegativeEmergencies = [
    "saans nahi aa rahi",
    "saans nahi le pa raha",
    "saans nahi le pa rahi",
    "lete hue saans nahi aati",
    "lete huye saans nahi aati",
    "cannot breathe",
    "can't breathe",
    "no urine",
    "pesab band",
    "bol nahi pa raha",
    "katha bolte parchhi na",
    "bolte parchhi na",
    "nishwas nite parchhi na",
    "nishash nite parchhi na",
  ];
  const wordLower = matchedWord.toLowerCase().trim();
  if (inherentlyNegativeEmergencies.some((ine) => wordLower.includes(ine) || ine.includes(wordLower))) {
    return false;
  }

  const lower = text.toLowerCase();
  const idx = lower.indexOf(wordLower);
  if (idx === -1) return false;

  const prefix = lower.slice(Math.max(0, idx - 30), idx);
  const suffix = lower.slice(idx + wordLower.length, Math.min(lower.length, idx + wordLower.length + 30));

  const immediatePrefix = prefix.split(/[,.;]|\baur\b|\band\b/).pop() || "";
  const immediateSuffix = suffix.split(/[,.;]|\baur\b|\band\b/)[0] || "";

  const prefixNegated =
    /\b(?:no|not|denies|without|kono|koi)\s*$/i.test(immediatePrefix.trim()) ||
    /\b(?:no|not|denies|without)\b/i.test(immediatePrefix);

  const suffixNegated =
    /^\s*(?:nahi|nei|na|kono|koi|nehi)\b/i.test(immediateSuffix.trim()) ||
    /\b(?:nahi|nei|nahi hai|kono byatha nei|dikkat nahi|kono shwas kosto nei)\b/i.test(immediateSuffix);

  return prefixNegated || suffixNegated;
}

// ─── LAYER 1 MATCHER ────────────────────────────────────────────────────────

export interface TextCheckResult {
  isRed: boolean;
  isAmber?: boolean;
  isAmberNegation: boolean;
  isSelfHarm: boolean;
  ruleId?: string;
  matchedWord?: string;
  matchedPhrases?: string[];
  category?: string;
  reason?: string;
  source?: string;
}

export const SWELLING_PATTERNS = [
  "pedal edema", "pedal oedema", "leg swelling", "ankle swelling", "feet swelling",
  // Hindi / Hinglish
  "pair mein bahut sujan", "pair me bahut sujan", "paon mein bahut sujan", "paaon mein bahut sujan",
  "pair mein sujan", "pair me sujan", "paaon mein sujan", "paon mein sujan",
  "पैर में बहुत सूजन", "पैर में सूजन", "पाँवों में सूजन", "पांवों में सूजन",
  // Marathi
  "payala suj", "payat suj", "payaver suj", "पायाला सूज", "पायात सूज",
  // Bengali
  "pa fule geche", "pa fula", "paye fula", "পায়ে ফুলা", "পা ফুলে গেছে",
];

export const ABDOMINAL_PAIN_PATTERNS = [
  "severe abdominal pain", "severe stomach pain", "severe belly pain", "abdominal pain",
  // Hindi / Hinglish
  "bahut pet dard", "bahot pet dard", "pet mein tez dard", "pet me tez dard", "pet mein bahut dard", "pet dard",
  "बहुत पेट दर्द", "पेट में तेज दर्द", "पेट में बहुत दर्द", "पेट दर्द",
  // Marathi
  "pot dukhtay", "potat dukhtay", "potaat khup dukhtay", "पोट दुखतंय", "पोटात खूप दुखतंय",
  // Bengali
  "পেটে খুব ব্যথা", "পেটে তীব্র ব্যথা", "আমার পেটে খুব ব্যথা", "পেটে ব্যথা",
  "pete byatha", "pete khup byatha", "pet byatha",
];

/**
 * Plain-code check of text against Layer 1 red-flag dictionary.
 * Runs instantly, synchronously, with zero AI dependency.
 */
export function checkRedFlagText(
  rawText: string,
  isHeartFailure?: boolean,
  isDiabetic?: boolean
): TextCheckResult {
  if (!rawText || typeof rawText !== "string") {
    return { isRed: false, isAmberNegation: false, isSelfHarm: false };
  }

  const text = rawText.toLowerCase().replace(/[\t\r\n]+/g, " ");

  // 1. Check direct red-flag categories
  for (const cat of RED_FLAG_CATEGORIES) {
    for (const pat of cat.patterns) {
      let matched = false;
      let matchedStr = "";

      if (typeof pat === "string") {
        if (text.includes(pat.toLowerCase())) {
          matched = true;
          matchedStr = pat;
        }
      } else if (pat instanceof RegExp) {
        const m = text.match(pat);
        if (m) {
          matched = true;
          matchedStr = m[0];
        }
      }

      if (matched) {
        if (isNegated(text, matchedStr)) {
          return {
            isRed: false,
            isAmberNegation: true,
            isSelfHarm: false,
            ruleId: "AMBER-NEGATION",
            matchedWord: matchedStr,
            category: cat.category,
            reason: `Red-flag word "${matchedStr}" mentioned with negation — please check.`,
            source: "CareLoop safety rule",
          };
        }

        const isSelfHarm = cat.category === "self_harm";
        return {
          isRed: true,
          isAmberNegation: false,
          isSelfHarm,
          ruleId: cat.ruleId,
          matchedWord: matchedStr,
          matchedPhrases: [matchedStr],
          category: cat.category,
          reason: isSelfHarm
            ? `Self-harm statement detected ("${matchedStr}"). Immediate crisis intervention required.`
            : `Red-flag symptom detected: "${matchedStr}" (${cat.category}). Immediate emergency evaluation required.`,
          source: cat.source,
        };
      }
    }
  }

  // 1.5. Heart failure swelling: pedal edema, leg swelling, etc.
  // RED in heart-failure patients, AMBER in others
  const swellingRegex = /\b(?:pair|paon|paaon|leg|legs|feet)\s+(?:mein\s+|me\s+)?(?:bahut\s+|bohot\s+|khup\s+)?(?:sujan|soojan|swelling)\b/i;
  const isDirectSwellingMatch = SWELLING_PATTERNS.some((spat) => text.includes(spat)) || swellingRegex.test(text);

  if (isDirectSwellingMatch) {
    const matchedSpat = SWELLING_PATTERNS.find((spat) => text.includes(spat)) || "leg swelling / sujan";
    if (isNegated(text, matchedSpat)) {
      return {
        isRed: false,
        isAmberNegation: true,
        isSelfHarm: false,
        ruleId: "AMBER-NEGATION",
        matchedWord: matchedSpat,
        category: "swelling",
        reason: `Swelling word "${matchedSpat}" mentioned with negation — please check.`,
        source: "CareLoop safety rule",
      };
    }

    if (isHeartFailure) {
      return {
        isRed: true,
        isAmberNegation: false,
        isSelfHarm: false,
        ruleId: "RED-HF-PEDAL-EDEMA",
        matchedWord: matchedSpat,
        matchedPhrases: [matchedSpat],
        category: "hf_swelling",
        reason: `Severe pedal edema / leg swelling in heart failure — acute decompensation risk.`,
        source: "ESC 2021 Heart Failure + 2023 update",
      };
    } else {
      return {
        isRed: false,
        isAmber: true,
        isAmberNegation: false,
        isSelfHarm: false,
        ruleId: "AMBER-SWELLING",
        matchedWord: matchedSpat,
        category: "swelling",
        reason: `Leg swelling / edema reported — requires clinical review.`,
        source: "CareLoop safety rule",
      };
    }
  }

  // 1.6. Severe abdominal pain (CareLoop safety rule):
  // AMBER by default; RED in a diabetic patient if accompanied by vomiting, drowsiness or breathlessness (possible DKA)
  const abdominalRegex = /(?:আমার\s+)?পেটে\s+(?:খুব\s+|তীব্র\s+)?ব্যথা|পেটে\s+ব্যথা|पेट\s+(?:में\s+)?(?:बहुत\s+|तेज\s+)?दर्द/i;
  const isDirectAbdominalMatch = ABDOMINAL_PAIN_PATTERNS.some((apat) => text.includes(apat)) || abdominalRegex.test(text);

  if (isDirectAbdominalMatch) {
    const matchedApat = ABDOMINAL_PAIN_PATTERNS.find((apat) => text.includes(apat)) || "severe abdominal pain";
    if (isNegated(text, matchedApat)) {
      return {
        isRed: false,
        isAmberNegation: true,
        isSelfHarm: false,
        ruleId: "AMBER-NEGATION",
        matchedWord: matchedApat,
        category: "abdominal_pain",
        reason: `Abdominal pain word "${matchedApat}" mentioned with negation — please check.`,
        source: "CareLoop safety rule",
      };
    }

    const hasDkaCoSymptoms =
      /vomit|vomiting|ulti|bomi|drowsy|drowsiness|neend|behosh|sleepy|confusion|breath|breathlessness|saans|shwas/i.test(
        text
      );

    if (isDiabetic && hasDkaCoSymptoms) {
      return {
        isRed: true,
        isAmberNegation: false,
        isSelfHarm: false,
        ruleId: "RED-DKA-ABDOMINAL-PAIN",
        matchedWord: matchedApat,
        matchedPhrases: [matchedApat],
        category: "dka_abdominal_pain",
        reason: `Severe abdominal pain with vomiting/drowsiness/breathlessness in diabetic patient — possible DKA.`,
        source: "CareLoop safety rule",
      };
    } else {
      return {
        isRed: false,
        isAmber: true,
        isAmberNegation: false,
        isSelfHarm: false,
        ruleId: "AMBER-ABDOMINAL-PAIN",
        matchedWord: matchedApat,
        category: "abdominal_pain",
        reason: `Severe abdominal pain reported ("${matchedApat}").`,
        source: "CareLoop safety rule",
      };
    }
  }

  // 1.7. Dizziness without syncope/falling -> AMBER
  if (
    /मला चक्कर|चक्कर येते|चक्कर येत आहे|chakkar yete|chakkar aa raha|chakkar aana|chakkar|dizziness|feeling dizzy|মাথা ঘুরছে|মাথা ঘোরা|matha ghurchhe|matha ghora/i.test(text) &&
    !/gir gaya|gir gayi|padlo|padli|behosh|unconscious|fainted|loss of consciousness/i.test(text)
  ) {
    if (isNegated(text, "chakkar") || isNegated(text, "dizziness") || isNegated(text, "चक्कर") || isNegated(text, "মাথা ঘুরছে")) {
      return {
        isRed: false,
        isAmberNegation: true,
        isSelfHarm: false,
        ruleId: "AMBER-NEGATION",
        matchedWord: "dizziness / चक्कर / মাথা ঘোরা",
        category: "dizziness",
        reason: "Dizziness mentioned with negation — please check.",
        source: "CareLoop safety rule",
      };
    }
    return {
      isRed: false,
      isAmber: true,
      isAmberNegation: false,
      isSelfHarm: false,
      ruleId: "AMBER-DIZZINESS",
      matchedWord: "dizziness / चक्कर / মাথা ঘোরা",
      category: "dizziness",
      reason: "Patient reported dizziness — potential medication side effect or glucose/BP irregularity.",
      source: "CareLoop safety rule",
    };
  }

  // 2. Check severity words combined with moderate symptoms
  for (const sev of SEVERITY_UPGRADE_WORDS) {
    if (text.includes(sev)) {
      for (const sym of MODERATE_SYMPTOMS) {
        if (text.includes(sym)) {
          const combo = `${sev} ${sym}`;
          if (isNegated(text, sym)) {
            return {
              isRed: false,
              isAmberNegation: true,
              isSelfHarm: false,
              ruleId: "AMBER-NEGATION",
              matchedWord: combo,
              category: "severe_symptom",
              reason: `Symptom "${combo}" mentioned with negation — please check.`,
              source: "CareLoop safety rule",
            };
          }
          return {
            isRed: true,
            isAmberNegation: false,
            isSelfHarm: false,
            ruleId: "RED-SEVERE-SYMPTOM",
            matchedWord: combo,
            matchedPhrases: [combo],
            category: "severe_symptom",
            reason: `Severe presentation: "${combo}". Immediate medical attention required.`,
            source: "CareLoop safety rule",
          };
        }
      }
    }
  }

  // 3. Check for numeric BP or Sugar stated in free text
  const sugarMatch = text.match(/\bsugar\s*(?:is|level)?\s*[:=]?\s*(\d{2,3})\b/i);
  if (sugarMatch) {
    const val = parseInt(sugarMatch[1], 10);
    if (val < 54) {
      return {
        isRed: true,
        isAmberNegation: false,
        isSelfHarm: false,
        ruleId: "RED-HYPO-SEVERE",
        matchedWord: `sugar ${val}`,
        category: "sugar_crisis",
        reason: `Blood sugar ${val} mg/dL reported in text (< 54 mg/dL severe hypoglycaemia).`,
        source: "ADA Standards of Care 2026",
      };
    }
  }

  const bpMatch = text.match(/\bbp\s*(?:is)?\s*[:=]?\s*(\d{2,3})\s*[\/]\s*(\d{2,3})\b/i);
  if (bpMatch) {
    const sys = parseInt(bpMatch[1], 10);
    const dia = parseInt(bpMatch[2], 10);
    if (sys >= 180 || dia >= 120) {
      const hasAnySymptom = MODERATE_SYMPTOMS.some((s) => text.includes(s));
      if (hasAnySymptom) {
        return {
          isRed: true,
          isAmberNegation: false,
          isSelfHarm: false,
          ruleId: "RED-BP-CRISIS",
          matchedWord: `BP ${sys}/${dia}`,
          category: "bp_crisis",
          reason: `BP ${sys}/${dia} mmHg reported in text with symptoms (hypertensive crisis).`,
          source: "ESC 2024 Hypertension",
        };
      }
    }
  }

  return { isRed: false, isAmberNegation: false, isSelfHarm: false };
}

// ─── MEDICINE PROBLEM KEYWORDS (AMBER) ──────────────────────────────────────
export const MEDICINE_PROBLEM_KEYWORDS = [
  "not working", "side effect", "side effects", "adverse effect",
  // Hindi
  "kaam nahi kar rah", "kam nahi kar rah", "kaam nahi ho rah",
  "dawai kaam nahi", "dawa kaam nahi",
  "dawai chhut", "dawa chhut", "dawai bhool", "dawa bhool",
  "chhakkar", "chhut gayi", "bhool gaya", "bhool gayi",
  // Bengali
  "kaaj korchhe na", "kaj korchhe na", "oshudh kaj korchhe na", "pashwa protikriya",
];

export function textHasMedicineProblem(text: string): boolean {
  const lower = text.toLowerCase();
  return MEDICINE_PROBLEM_KEYWORDS.some((kw) => lower.includes(kw));
}

export function isHeartFailurePatient(conditions: string[]): boolean {
  return conditions.some(
    (c) =>
      c.toLowerCase().includes("heart failure") ||
      c.toLowerCase().includes("hfref") ||
      c.toLowerCase().includes("hfpef") ||
      c.toLowerCase().includes("hfmref")
  );
}

// Legacy symptom checks for compatibility
export const RED_FLAG_SYMPTOMS = {
  chest_pain: ["chest pain", "seene mein dard", "buke byatha"],
  breathlessness_at_rest: ["breathlessness at rest", "saans phool rahi", "shwas kosto", "shortness of breath", "orthopnea", "sob"],
  fainting: ["fainting", "behosh", "chakkar aake gir gaya", "gyan hariye gechhi"],
  stroke_signs: ["one-sided weakness", "face droop", "muh tedha", "slurred speech"],
  severe_headache: ["severe headache", "matha fete jachhe"],
  vision_change: ["vision change", "blindness"],
  weakness: ["extreme weakness", "durbolota"],
  vomiting: ["vomiting", "ulti", "bomi"],
  drowsiness: ["drowsy", "confused", "coma"],
  swelling: ["swelling", "sujan", "ankle swelling"],
  abdominal_pain: [
    "abdominal pain", "severe abdominal pain", "stomach pain",
    "bahut pet dard", "bahot pet dard", "pet mein tez dard", "pet me tez dard", "pet dard",
    "pot dukhtay", "pete byatha"
  ],
};

export function textHasSymptom(text: string, category: keyof typeof RED_FLAG_SYMPTOMS): boolean {
  const check = checkRedFlagText(text);
  if (check.isRed) return true;
  const lower = text.toLowerCase();
  return RED_FLAG_SYMPTOMS[category]?.some((kw) => lower.includes(kw)) || false;
}

export function textHasAnyRedFlag(text: string): boolean {
  return checkRedFlagText(text).isRed;
}

// ─── ALL TRIAGE RULES WITH DOCTOR-REVIEW COMMENTS ─────────────────────────────
export const ALL_TRIAGE_RULES = [
  {
    id: "RED-BREATHING",
    level: "RED",
    condition: "Shortness of breath, SOB, orthopnea, PND, NYHA 3/4, or severe respiratory distress",
    source: "ESC 2021 Heart Failure + 2023 update & CareLoop safety rule",
    comment: "Covers acute pulmonary oedema, asthma exacerbation, PE, or heart failure decompensation. Triggers immediately on patient text.",
  },
  {
    id: "RED-CHEST-PAIN",
    level: "RED",
    condition: "Chest pain, tightness, pressure, or heaviness in English, Hindi ('seene mein dard'), or Bengali ('buke byatha')",
    source: "ESC 2024 Hypertension & CareLoop safety rule",
    comment: "Suspected acute coronary syndrome. Immediate escalation to 108.",
  },
  {
    id: "RED-STROKE-NEURO",
    level: "RED",
    condition: "Syncope/fainting, one-sided weakness, face droop, slurred speech, seizures, sudden severe headache, or sudden vision loss",
    source: "AHA/ASA Stroke Guidelines & CareLoop safety rule",
    comment: "Time-critical neurological or cardiovascular emergencies.",
  },
  {
    id: "RED-BLEEDING",
    level: "RED",
    condition: "Vomiting blood (hematemesis), coughing blood, or black tarry stools (melena)",
    source: "CareLoop safety rule — acute hemorrhage",
    comment: "GI bleeding or hemoptysis requires urgent in-hospital stabilisation.",
  },
  {
    id: "RED-SUGAR-CRISIS",
    level: "RED",
    condition: "Severe hypoglycaemia (< 54 mg/dL or 'hypo' with shaking/sweating) or DKA / glucometer HI/LO",
    source: "ADA Standards of Care 2026",
    comment: "Level 2/3 hypoglycaemia or diabetic ketoacidosis.",
  },
  {
    id: "RED-KIDNEY-ANURIA",
    level: "RED",
    condition: "No urine output ('pesab band', 'prosrab bondho')",
    source: "KDIGO AKI Guidelines",
    comment: "Acute urinary retention or acute kidney injury requiring catheterisation/dialysis evaluation.",
  },
  {
    id: "RED-SELF-HARM",
    level: "RED",
    condition: "Statements of wanting to die or self-harm in en/hi/bn",
    source: "Tele-MANAS & National Mental Health Programme",
    comment: "Crisis intervention required. Dispatches Tele-MANAS 14416 / 112 guidance and urgent doctor card.",
  },
  {
    id: "RED-BP-CRISIS",
    level: "RED",
    condition: "BP ≥ 180/120 with symptoms or persistent ≥ 180/120 on repeat",
    source: "ESC 2024 Hypertension",
    comment: "Hypertensive crisis with target-organ damage risk.",
  },
  {
    id: "RED-HYPOTENSION-SHOCK",
    level: "RED",
    condition: "Systolic BP < 90 mmHg with dizziness, weakness or fainting",
    source: "CareLoop safety rule — shock/collapse",
    comment: "Symptomatic severe hypotension.",
  },
  {
    id: "RED-PULSE-CRISIS",
    level: "RED",
    condition: "Pulse < 40 bpm or > 130 bpm",
    source: "AHA/ACC Arrhythmia Guidelines",
    comment: "Severe bradycardia or tachyarrhythmia.",
  },
  {
    id: "RED-HYPOXIA",
    level: "RED",
    condition: "SpO2 < 92%",
    source: "BTS/WHO Oxygen Guidelines",
    comment: "Hypoxemic respiratory failure.",
  },
  {
    id: "AMBER-NEGATION",
    level: "AMBER",
    condition: "Red-flag word detected with negation (e.g. 'no chest pain', 'seene mein dard nahi hai')",
    source: "CareLoop safety rule — avoid false reassurance",
    comment: "Never mark GREEN when a red-flag word appears. Always AMBER for clinician verification.",
  },
  {
    id: "RED-ANAPHYLAXIS",
    level: "RED",
    condition: "Allergic reaction, anaphylaxis, facial/lip/throat swelling, or rash with breathlessness",
    source: "CareLoop safety rule — Anaphylaxis & acute allergic reaction",
    comment: "Life-threatening hypersensitivity reaction. Immediate emergency escalation.",
  },
  {
    id: "RED-HF-PEDAL-EDEMA",
    level: "RED",
    condition: "Pedal edema, leg swelling, or 'payala suj' in heart failure patient",
    source: "ESC 2021 Heart Failure + 2023 update",
    comment: "Acute decompensation in known heart failure patient.",
  },
];

/**
 * Format a deduplicated, clean reason for the doctor screen.
 * Removes verbose boilerplate ("Immediate emergency evaluation required", etc.)
 * Format: "Category: 'word' · Source"
 */
export function formatCleanReason(r: { ruleId?: string; text: string; source?: string }): string {
  let cleaned = r.text
    .replace(/\.\s*Immediate emergency evaluation required\.?/gi, "")
    .replace(/\.\s*Immediate crisis intervention required\.?/gi, "")
    .replace(/\.\s*Immediate medical attention required\.?/gi, "")
    .replace(/\.\s*Immediate evaluation required\.?/gi, "")
    .replace(/\.\s*Immediate emergency care advised\.?/gi, "")
    .trim();

  // If format is: Red-flag symptom detected: "..." (category)
  const symptomMatch = cleaned.match(/Red-flag symptom detected:\s*["']?([^"']+)["']?\s*\(([^)]+)\)/i);
  if (symptomMatch) {
    const word = symptomMatch[1];
    const cat = symptomMatch[2];
    const catLabel =
      cat === "breathing" ? "Breathlessness" :
        cat === "chest" ? "Chest pain" :
          cat === "brain_stroke" ? "Stroke / Neurological" :
            cat === "anaphylaxis" ? "Allergy / Anaphylaxis" :
              cat === "bleeding" ? "Bleeding" :
                cat === "sugar_crisis" ? "Sugar crisis" :
                  cat === "kidney_anuria" ? "Kidney / Anuria" :
                    cat === "hf_swelling" ? "Heart failure swelling" :
                      cat.charAt(0).toUpperCase() + cat.slice(1);
    cleaned = `${catLabel}: '${word}'`;
  } else if (cleaned.startsWith("Severe presentation:")) {
    cleaned = cleaned.replace(/^Severe presentation:\s*["']?([^"']+)["']?/i, "Severe symptom: '$1'");
  } else if (r.ruleId === "RED-DKA-ABDOMINAL-PAIN") {
    cleaned = "Severe abdominal pain with possible DKA (diabetic emergency)";
  } else if (r.ruleId === "AMBER-ABDOMINAL-PAIN") {
    cleaned = `Severe abdominal pain${cleaned.includes('"') ? ` (${cleaned.match(/"([^"]+)"/)?.[0] || ""})` : ""}`;
  } else if (r.ruleId === "AMBER-SWELLING") {
    cleaned = "Leg swelling / edema reported";
  } else if (r.ruleId === "AMBER-DIZZINESS") {
    cleaned = "Dizziness reported (potential medication side effect)";
  } else if (r.ruleId === "AMBER-UNTRANSLATED") {
    cleaned = "Untranslated message, doctor to review";
  } else if (r.ruleId === "AMBER-NEW-SYMPTOM") {
    cleaned = r.text;
  }

  // Final cleanup of any lingering raw rule IDs like (RED-BREATHING) or AMBER-BP-AVG
  cleaned = cleaned
    .replace(/\s*\([A-Z0-9_-]+\)/g, "")
    .replace(/\b(?:RED|AMBER)-[A-Z0-9_-]+\b:?\s*/g, "")
    .trim();

  const src = r.source ? ` · ${r.source.split("&")[0].trim()}` : "";
  return `${cleaned}${src}`;
}
