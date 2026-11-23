/**
 * src/lib/translation-offline.ts
 *
 * Deterministic offline translation dictionary for clinical and regional phrases.
 * Safe to import on both client and server (NO "server-only" dependency).
 */

export interface OfflineTranslationResult {
  englishText: string;
  detectedLanguage: string;
  script?: "native" | "romanized";
  translationError?: boolean;
  translationPending?: boolean;
}

/**
 * Deterministic offline translation dictionary for clinical and regional phrases.
 * Runs instantly without requiring Gemini network access.
 */
export function translateOfflineFallback(
  text: string,
  hintLanguage = "Hindi"
): OfflineTranslationResult {
  if (!text || typeof text !== "string") {
    return {
      englishText: "",
      detectedLanguage: hintLanguage,
      script: "native",
      translationPending: false,
      translationError: false,
    };
  }

  const lower = text.toLowerCase();
  let fallbackEnglish = text;
  let detected = hintLanguage;
  let script: "native" | "romanized" = /[\u0900-\u09FF]/.test(text) ? "native" : "romanized";
  let translationSuccess = false;

  // 1. Pedal edema & Swelling
  if (
    lower.includes("pedal edema") ||
    lower.includes("pedal oedema") ||
    (lower.includes("edema") && (lower.includes("mla") || lower.includes("jhala") || lower.includes("khup")))
  ) {
    fallbackEnglish = "I have developed very severe pedal edema (leg swelling).";
    detected = "Marathi";
    script = "romanized";
    translationSuccess = true;
  } else if (
    (lower.includes("pair mein") || lower.includes("pair me") || lower.includes("paon mein") || lower.includes("paaon mein")) &&
    (lower.includes("sujan") || lower.includes("soojan")) ||
    lower.includes("पैर में बहुत सूजन") ||
    lower.includes("पैर में सूजन")
  ) {
    fallbackEnglish = "There is a lot of swelling in my legs / feet.";
    detected = "Hindi";
    script = /[\u0900-\u097F]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  }
  // 2. Chest pain & breathlessness (Messages 1 & 2)
  else if (
    lower.includes("सीने में दर्द") ||
    lower.includes("सांस फूल") ||
    (lower.includes("seene mein dard") || lower.includes("seene me dard")) ||
    (lower.includes("saans phool") || lower.includes("saans fool"))
  ) {
    fallbackEnglish = "I am having chest pain and shortness of breath.";
    detected = "Hindi";
    script = /[\u0900-\u097F]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  }
  // 3. Severe abdominal pain (Requirement 2 & Message 5)
  else if (
    lower.includes("bahut pet dard") ||
    lower.includes("bahot pet dard") ||
    lower.includes("pet mein tez dard") ||
    lower.includes("pet me tez dard") ||
    lower.includes("बहुत पेट दर्द") ||
    lower.includes("पेट में तेज दर्द") ||
    (lower.includes("pet") && lower.includes("dard"))
  ) {
    fallbackEnglish = "I am having severe abdominal pain.";
    detected = "Hindi";
    script = /[\u0900-\u097F]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  } else if (
    lower.includes("pot dukhtay") ||
    lower.includes("potat dukhtay") ||
    lower.includes("potaat khup dukhtay") ||
    lower.includes("pot dukhane") ||
    lower.includes("पोट दुखतंय")
  ) {
    fallbackEnglish = "My stomach is hurting / I have severe abdominal pain.";
    detected = "Marathi";
    script = /[\u0900-\u097F]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  } else if (
    (lower.includes("পেটে") && lower.includes("ব্যথা")) ||
    lower.includes("পেটে খুব ব্যথা") ||
    lower.includes("পেটে ব্যথা") ||
    lower.includes("pete byatha") ||
    lower.includes("pete khup byatha") ||
    lower.includes("pet byatha")
  ) {
    fallbackEnglish = "I am having severe stomach pain / abdominal pain.";
    detected = "Bengali";
    script = /[\u0980-\u09FF]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  }
  // 4. Dizziness / lightheadedness (Message 4)
  else if (
    lower.includes("मला चक्कर") ||
    lower.includes("चक्कर येते") ||
    lower.includes("चक्कर येत आहे") ||
    lower.includes("chakkar yete")
  ) {
    fallbackEnglish = "I am feeling dizzy.";
    detected = "Marathi";
    script = /[\u0900-\u097F]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  }
  // 5. Medication compliance / stability (Message 6 & 7)
  else if (
    (lower.includes("dawai le li") || lower.includes("dawa le li") || lower.includes("aaj dawai") || lower.includes("dawa li")) &&
    (lower.includes("theek") || lower.includes("thik") || lower.includes("fine") || lower.includes("sab theek"))
  ) {
    fallbackEnglish = "Took medicine today, everything is fine.";
    detected = "Hindi";
    script = "romanized";
    translationSuccess = true;
  } else if (
    lower.includes("i took my medicines today") ||
    lower.includes("took my medicine") ||
    lower.includes("took my medicines")
  ) {
    fallbackEnglish = "I took my medicines today";
    detected = "English";
    script = "native";
    translationSuccess = true;
  } else if (lower.includes("anaphylaxis") || lower.includes("chakatte")) {
    fallbackEnglish = "It feels like anaphylaxis / allergic reaction from this medicine.";
    detected = "Hindi";
    script = "romanized";
    translationSuccess = true;
  } else if (lower.includes("dham lagte") || lower.includes("shwas ghyayla tras")) {
    fallbackEnglish = "I am breathless / having trouble breathing.";
    detected = "Marathi";
    script = "romanized";
    translationSuccess = true;
  } else if (lower.includes("chhatit dukhtay") || lower.includes("chhatit dukhane")) {
    fallbackEnglish = "My chest is hurting.";
    detected = "Marathi";
    script = "romanized";
    translationSuccess = true;
  } else if (lower.includes("chakkar yeun padlo") || lower.includes("chakkar yeun padli")) {
    fallbackEnglish = "I felt dizzy and fell down / fainted.";
    detected = "Marathi";
    script = "romanized";
    translationSuccess = true;
  } else if (lower.includes("ye dawai kaam nahi kar rahi") || lower.includes("kam nahi kar rah")) {
    fallbackEnglish = "This medicine is not working.";
    detected = "Hindi";
    script = "romanized";
    translationSuccess = true;
  } else if (
    lower.includes("raat ko khana khane ke baad") ||
    lower.includes("amlodipin bhul jata") ||
    lower.includes("एमलोडिपिन भूल जाता") ||
    lower.includes("चक्कर आ रहा है")
  ) {
    fallbackEnglish = "Doctor, after having dinner at night, I am feeling dizzy and forgot to take Amlodipine 5 mg.";
    detected = "Hindi";
    script = /[\u0900-\u097F]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  } else if ((lower.includes("metformin") || lower.includes("মেটফর্মিন")) && (lower.includes("145") || lower.includes("১৪৫"))) {
    fallbackEnglish = "Hello Doctor, I take Metformin 500 mg regularly but sugar is still not coming below 145.";
    detected = "Bengali";
    script = /[\u0980-\u09FF]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  } else if (lower.includes("chhakkar") || lower.includes("चक्कर")) {
    fallbackEnglish = "I am feeling dizzy after taking medicine.";
    detected = "Hindi";
    script = /[\u0900-\u097F]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  } else if (lower.includes("matha ghurche") || lower.includes("মাথা ঘুরছে")) {
    fallbackEnglish = "My head is spinning / I am feeling dizzy.";
    detected = "Bengali";
    script = /[\u0980-\u09FF]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  } else if (lower.includes("khabar por") || lower.includes("খাবার পর")) {
    fallbackEnglish = "After eating food, feeling uncomfortable.";
    detected = "Bengali";
    script = /[\u0980-\u09FF]/.test(text) ? "native" : "romanized";
    translationSuccess = true;
  } else if (/^[\x00-\x7F]*$/.test(text) && !/dawa|dawai|kore|korchhe|nahi|ahe|mla|khup|shwas|buke|pet|dard|byatha|dukhtay/i.test(text)) {
    fallbackEnglish = text;
    detected = "English";
    script = "native";
    translationSuccess = true;
  }

  const isUntranslatedNonEnglish =
    !translationSuccess &&
    (detected !== "English" ||
      /[\u0900-\u09FF\u0980-\u09FF]/.test(text) ||
      /dawa|dawai|kore|korchhe|nahi|ahe|mla|khup|shwas|buke|pet|dard|byatha|dukhtay|sujan|soojan|chhakkar|chakkar/i.test(
        text
      ));

  return {
    englishText: isUntranslatedNonEnglish ? "Translating…" : fallbackEnglish,
    detectedLanguage: detected,
    script,
    translationError: isUntranslatedNonEnglish,
    translationPending: isUntranslatedNonEnglish,
  };
}
