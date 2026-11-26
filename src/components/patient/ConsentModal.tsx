"use client";

import React, { useState } from "react";
import {
  ShieldCheck,
  AlertTriangle,
  FileText,
  UserCheck,
  PhoneCall,
  CheckCircle2,
  Lock,
} from "lucide-react";
import { Patient, Language } from "@/types/careloop";
import { authenticatedFetch } from "@/lib/api-client";

interface ConsentModalProps {
  patient: Patient;
  onConsentSuccess: () => void;
  onDecline: () => void;
}

export function ConsentModal({ patient, onConsentSuccess, onDecline }: ConsentModalProps) {
  const [researchUse, setResearchUse] = useState(false);
  const [familyContact, setFamilyContact] = useState(false);
  const [isAdultOrGuardian, setIsAdultOrGuardian] = useState(
    patient.age ? patient.age >= 18 : false
  );
  const [isGuardian, setIsGuardian] = useState(false);
  const [guardianName, setGuardianName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lang: Language = patient.language || "English";
  // Button words in the patient's own language (previously Marathi was shown to everyone)
  const consentButtonWords: Partial<Record<string, { agree: string; decline: string }>> = {
    Hindi: { agree: "सहमति दें", decline: "सहमति नहीं" },
    Bengali: { agree: "সম্মতি দিন", decline: "সম্মতি দিচ্ছি না" },
    Marathi: { agree: "सहमती द्या", decline: "सहमती नाही" },
  };

  const getBilingualNotice = () => {
    switch (lang) {
      case "Hindi":
        return {
          title: "डेटा गोपनीयता और सहमति सूचना (Data Privacy & Consent Notice)",
          subtitle: "डिजिटल पर्सनल डेटा प्रोटेक्शन (DPDP) अधिनियम, 2023 के तहत सूचना",
          whatDataHeading: "1. हम कौन सा डेटा एकत्र करते हैं? (What Data We Process)",
          whatDataList: [
            "दैनिक स्वास्थ्य माप (ब्लड प्रेशर, शुगर, वजन, पल्स) — Daily readings",
            "दवा की पुष्टि (कौन सी खुराक ली या छूटी) — Medicine adherence ticks",
            "स्वास्थ्य संदेश और चेक-इन नोट्स — Messages and notes",
            "वॉइस चेक-इन का लिखित रूप (ऑडियो नहीं, केवल ट्रांसक्रिप्ट) — Voice transcripts",
            "आपके द्वारा अपलोड किए गए मेडिकल टेस्ट और पर्चे — Medical reports & lab tests",
          ],
          whyHeading: "2. उद्देश्य (Purpose)",
          whyText:
            "यह डेटा केवल दो क्लीनिक विज़िट के बीच आपके अपने डॉक्टर द्वारा निरंतर देखभाल और निगरानी के लिए उपयोग किया जाता है। (Strictly for continuous follow-up care by your own treating physician).",
          whoHeading: "3. आपका डेटा कौन देखता है? (Who Sees Your Data)",
          whoText:
            "केवल आपके इलाज कर रहे डॉक्टर। स्वचालित क्लिनिकल प्रोसेसिंग और अनुवाद सुरक्षित सर्वर पर Google Gemini द्वारा डॉक्टर की सीधी निगरानी में किया जाता है। (Only your treating physician and server-side clinical AI processing under doctor oversight).",
          retentionHeading: "4. डेटा कितने समय तक सुरक्षित रहता है? (Retention Period)",
          retentionText:
            "आपकी देखभाल की अवधि तक, तथा भारतीय चिकित्सा रिकॉर्ड नियमों (एनएमसी / क्लीनिकल प्रतिष्ठान अधिनियम, सामान्यतः 3 वर्ष) के अनुसार सुरक्षित रखा जाएगा। (Duration of clinical care + statutory medical retention period).",
          rightsHeading: "5. आपके अधिकार (Your Rights under DPDP Act, 2023)",
          rightsList: [
            "अपना डेटा देखने व डाउनलोड करने का अधिकार (Right to access & download data)",
            "गलत जानकारी में सुधार का अनुरोध (Right to request correction)",
            "सहमति कभी भी वापस लेने का अधिकार (Right to withdraw consent at any time)",
            "कानूनी नियमों के अधीन डेटा हटाने का अनुरोध (Right to request erasure)",
            "शिकायत निवारण अधिकारी: grievance@careloop.in (Grievance Officer placeholder)",
          ],
        };
      case "Bengali":
        return {
          title: "ডেটা গোপনীয়তা এবং সম্মতি বিজ্ঞপ্তি (Data Privacy & Consent Notice)",
          subtitle: "ডিজিটাল ব্যক্তিগত ডেটা সুরক্ষা (DPDP) আইন, ২০২৩-এর অধীনে বিজ্ঞপ্তি",
          whatDataHeading: "১. আমরা কোন তথ্য প্রক্রিয়া করি? (What Data We Process)",
          whatDataList: [
            "দৈনন্দিন স্বাস্থ্য মাপ (রক্তচাপ, সুগার, ওজন, নাড়ি) — Daily vitals",
            "ওষুধ খাওয়ার হিসেব (কোন ডোজ খাওয়া হয়েছে বা বাদ পড়েছে) — Dose tracking",
            "স্বাস্থ্য বার্তা এবং নোট — Messages and check-in notes",
            "ভয়েস চেক-ইন কথোপকথনের প্রতিলিপি — Voice transcripts",
            "আপনার আপলোড করা ল্যাব ও মেডিকেল রিপোর্ট — Reports and lab tests",
          ],
          whyHeading: "২. উদ্দেশ্য (Purpose)",
          whyText:
            "কেবলমাত্র আপনার নিজস্ব চিকিত্সক দ্বারা ফলো-আপ স্বাস্থ্যসেবার জন্য। (Strictly for continuous follow-up care by your own treating physician).",
          whoHeading: "৩. কে আপনার তথ্য দেখতে পারেন? (Who Sees Your Data)",
          whoText:
            "শুধুমাত্র আপনার নিজস্ব ডাক্তার। ডাক্তারের তত্ত্বাবধানে সুরক্ষিত সার্ভারে Google Gemini দ্বারা অনুবাদ ও প্রসেসিং হয়।",
          retentionHeading: "৪. সংরক্ষণের সময়কাল (Retention Period)",
          retentionText:
            "চিকিৎসাকালীন সময় এবং ভারতীয় চিকিৎসা আইনানুযায়ী (সাধারণত ৩ বছর) সংরক্ষিত থাকবে।",
          rightsHeading: "৫. আপনার অধিকারসমূহ (Your Rights)",
          rightsList: [
            "তথ্য ডাউনলোড করার অধিকার (Right to access/download)",
            "সংশোধনের অনুরোধের অধিকার (Right to correction)",
            "সম্মতি প্রত্যাহারের অধিকার (Right to withdraw consent)",
            "মুছে ফেলার অনুরোধের অধিকার (Right to request erasure)",
            "অভিযোগ কর্মকর্তা: grievance@careloop.in",
          ],
        };
      case "Marathi":
        return {
          title: "डेटा गोपनीयता आणि संमती सूचना (Data Privacy & Consent Notice)",
          subtitle: "डिजिटल वैयक्तिक डेटा संरक्षण (DPDP) कायदा, २०२३ अंतर्गत सूचना",
          whatDataHeading: "१. आम्ही कोणता डेटा गोळा करतो? (What Data We Process)",
          whatDataList: [
            "दैनिक आरोग्य नोंदी (रक्तदाब, साखर, वजन, नाडी) — Daily vitals",
            "औषधे वेळेवर घेतल्याची नोंद — Dose adherence",
            "आरोग्य संदेश आणि नोंदी — Messages and notes",
            "व्हॉइस चेक-इनचा लिखित मजकूर — Voice transcripts",
            "अपलोड केलेले वैद्यकीय अहवाल आणि लॅब चाचण्या — Medical reports",
          ],
          whyHeading: "२. हेतू (Purpose)",
          whyText:
            "फक्त तुमच्या उपचार करणाऱ्या डॉक्टरांकडून नियमित देखभालीसाठी. (Strictly for continuous care by your treating physician).",
          whoHeading: "३. तुमचा डेटा कोण पाहू शकते? (Who Sees Your Data)",
          whoText:
            "फक्त तुमचे उपचार करणारे डॉक्टर. सुरक्षित सर्व्हरवर Google Gemini द्वारे क्लिनिकल प्रक्रिया.",
          retentionHeading: "४. डेटा साठवणूक कालावधी (Retention Period)",
          retentionText:
            "उपचारांच्या कालावधीत आणि वैद्यकीय कायद्यानुसार (साधारणपणे ३ वर्षे) सुरक्षित ठेवला जातो.",
          rightsHeading: "५. तुमचे हक्क (Your Rights)",
          rightsList: [
            "डेटा डाउनलोड करण्याचा अधिकार (Right to access/download)",
            "दुरुस्तीची विनंती करण्याचा अधिकार (Right to correction)",
            "संमती मागे घेण्याचा अधिकार (Right to withdraw consent)",
            "हटवण्याची विनंती करण्याचा अधिकार (Right to erasure)",
            "तक्रार निवारण अधिकारी: grievance@careloop.in",
          ],
        };
      default:
        return {
          title: "Data Privacy & Consent Notice",
          subtitle: "Notice under the Digital Personal Data Protection (DPDP) Act, 2023",
          whatDataHeading: "1. What Personal Data We Process",
          whatDataList: [
            "Daily health readings (Blood pressure, blood sugar, weight, pulse)",
            "Medication adherence records (confirming doses taken or missed)",
            "Messages, symptoms, and clinical check-in notes",
            "Voice check-in written transcripts (audio is processed in real time and not stored)",
            "Medical reports, prescription photos, and laboratory test results",
          ],
          whyHeading: "2. Specified Purpose",
          whyText:
            "Strictly to enable continuous, proactive follow-up care for chronic conditions between visits by your own treating physician.",
          whoHeading: "3. Authorized Recipients & Processors",
          whoText:
            "Accessible exclusively by your treating clinic doctor. Technical translation and clinical extraction are performed server-side via Google Gemini under strict medical safety guardrails. Zero data is shared with third parties or insurers.",
          retentionHeading: "4. Retention Period",
          retentionText:
            "Maintained for the duration of your clinical care relationship, and preserved in accordance with statutory Indian medical record regulations (typically 3 years from your last clinic consultation).",
          rightsHeading: "5. Your Data Principal Rights",
          rightsList: [
            "Right to access and download a complete copy of your data (JSON / PDF)",
            "Right to request correction of inaccurate measurements or records",
            "Right to withdraw consent at any time from your patient dashboard",
            "Right to request erasure, subject to mandatory medical retention laws",
            "Grievance Officer Contact: grievance@careloop.in (Placeholder / DPO Office)",
          ],
        };
    }
  };

  const notice = getBilingualNotice();

  const handleGrantConsent = async () => {
    if (!isAdultOrGuardian) {
      setError("Please confirm age verification (18+ or lawful guardian) before proceeding.");
      return;
    }
    if (isGuardian && !guardianName.trim()) {
      setError("Please enter the name of the consenting parent or guardian.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await authenticatedFetch("/api/patient/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          action: "grant",
          version: "1.0",
          language: patient.language || "English",
          choices: {
            careProcessing: true,
            researchUse,
            familyContact,
            isAdultOrGuardian: true,
            guardianName: isGuardian ? guardianName.trim() : undefined,
          },
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to record consent.");
      }

      onConsentSuccess();
    } catch (err: any) {
      setError(err.message || "An error occurred while saving consent. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm animate-in fade-in">
      <div className="max-w-2xl w-full bg-white rounded-3xl border border-[#E3DACD] shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-[#2A2119]">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-[#F7F2E8] border-b border-[#E3DACD] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-[#0B7A68] text-white shadow-sm">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#2A2119]">
                {notice.title}
              </h2>
              <p className="text-xs text-stone-500 font-medium">{notice.subtitle}</p>
            </div>
          </div>
        </div>

        {/* Scrollable Notice Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs sm:text-sm text-stone-700 leading-relaxed">
          {/* ALWAYS VISIBLE EMERGENCY BANNER */}
          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-3 text-rose-900">
            <PhoneCall className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs">
              <span className="font-bold">
                🚨 Emergency Numbers Always Active (आपातकालीन नंबर हमेशा चालू):
              </span>{" "}
              Even without consent or if consent is withdrawn, emergency services (
              <span className="font-bold underline">Ambulance 108</span>,{" "}
              <span className="font-bold underline">National Emergency 112</span>) remain accessible
              at all times. CareLoop is not for acute emergency care.
            </div>
          </div>

          {/* 1. What data */}
          <div className="bg-[#FAF7F0] p-4 rounded-2xl border border-[#E8E1D5]">
            <h3 className="font-bold text-[#0B7A68] text-sm flex items-center gap-2 mb-2">
              <FileText className="w-4 h-4" /> {notice.whatDataHeading}
            </h3>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              {notice.whatDataList.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          {/* 2 & 3. Purpose & Recipients */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl border border-stone-200 bg-stone-50/60">
              <h4 className="font-bold text-stone-900 text-xs mb-1">{notice.whyHeading}</h4>
              <p className="text-xs text-stone-600">{notice.whyText}</p>
            </div>
            <div className="p-3.5 rounded-2xl border border-stone-200 bg-stone-50/60">
              <h4 className="font-bold text-stone-900 text-xs mb-1">{notice.whoHeading}</h4>
              <p className="text-xs text-stone-600">{notice.whoText}</p>
            </div>
          </div>

          {/* 4 & 5. Retention & Rights */}
          <div className="p-3.5 rounded-2xl border border-stone-200 bg-stone-50/60">
            <h4 className="font-bold text-stone-900 text-xs mb-1">{notice.retentionHeading}</h4>
            <p className="text-xs text-stone-600">{notice.retentionText}</p>
          </div>

          <div>
            <h4 className="font-bold text-stone-900 text-xs mb-1.5">{notice.rightsHeading}</h4>
            <ul className="list-disc pl-5 space-y-1 text-xs text-stone-600">
              {notice.rightsList.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          {/* ─── MANDATORY AGE VERIFICATION ──────────────────────────────── */}
          <div className="pt-2 border-t border-stone-200 space-y-3">
            <h4 className="font-bold text-stone-900 text-xs uppercase tracking-wider">
              Age & Legal Capacity (वय आणि कायदेशीर पात्रता)
            </h4>

            <label className="flex items-start gap-3 p-3 rounded-2xl border border-stone-200 bg-white hover:bg-stone-50 cursor-pointer">
              <input
                type="checkbox"
                checked={isAdultOrGuardian}
                onChange={(e) => setIsAdultOrGuardian(e.target.checked)}
                className="mt-0.5 w-4 h-4 text-[#0B7A68] rounded accent-[#0B7A68]"
              />
              <span className="text-xs text-stone-800">
                <span className="font-bold">Age Verification *:</span> I confirm that I am 18 years
                of age or older, OR I am a lawful parent/guardian consenting on behalf of this patient.
                <div className="text-[11px] text-stone-500 mt-0.5">
                  (मी पुष्टी करतो/करते की माझे वय १८ किंवा अधिक आहे, किंवा मी कायदेशीर पालक म्हणून संमती देत आहे).
                </div>
              </span>
            </label>

            <div className="pl-6 flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isGuardian}
                  onChange={(e) => setIsGuardian(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#0B7A68]"
                />
                Consenting as Parent / Legal Guardian for a minor or dependent
              </label>
            </div>

            {isGuardian && (
              <div className="pl-6">
                <input
                  type="text"
                  placeholder="Parent / Guardian Full Name *"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-stone-300 text-xs"
                />
              </div>
            )}
          </div>

          {/* ─── OPTIONAL PREFERENCES (DEFAULT OFF) ───────────────────────── */}
          <div className="pt-2 border-t border-stone-200 space-y-2">
            <h4 className="font-bold text-stone-900 text-xs uppercase tracking-wider">
              Optional Preferences — Default OFF (पर्यायी संमती — बंद)
            </h4>

            {/* Box 1: Research use (Default OFF) */}
            <label className="flex items-start gap-3 p-3 rounded-2xl border border-stone-200 bg-stone-50/50 hover:bg-stone-50 cursor-pointer">
              <input
                type="checkbox"
                checked={researchUse}
                onChange={(e) => setResearchUse(e.target.checked)}
                className="mt-0.5 w-4 h-4 text-[#0B7A68] rounded accent-[#0B7A68]"
              />
              <div className="text-xs">
                <span className="font-semibold text-stone-900">
                  Anonymised Research & Quality Improvement (अनाम संशोधन):
                </span>{" "}
                Allow anonymised, de-identified clinical patterns to be used for clinical safety and quality audits.
                <span className="block text-[11px] text-stone-500">
                  (Default: OFF. You can change this anytime).
                </span>
              </div>
            </label>

            {/* Box 2: Family contact (Default OFF) */}
            <label className="flex items-start gap-3 p-3 rounded-2xl border border-stone-200 bg-stone-50/50 hover:bg-stone-50 cursor-pointer">
              <input
                type="checkbox"
                checked={familyContact}
                onChange={(e) => setFamilyContact(e.target.checked)}
                className="mt-0.5 w-4 h-4 text-[#0B7A68] rounded accent-[#0B7A68]"
              />
              <div className="text-xs">
                <span className="font-semibold text-stone-900">
                  Family Member Notifications (कुटुंब संपर्क):
                </span>{" "}
                Share clinic visit summaries and critical red-flag alerts with my registered family contact (
                <span className="font-medium text-stone-700">
                  {patient.familyContact?.name || "Registered Contact"}
                </span>
                ).
                <span className="block text-[11px] text-stone-500">
                  (Default: OFF. You can change this anytime).
                </span>
              </div>
            </label>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-[#F7F2E8] border-t border-[#E3DACD] flex flex-col sm:flex-row items-center justify-between gap-3">
          <button
            type="button"
            onClick={onDecline}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-stone-300 text-stone-700 font-semibold text-xs hover:bg-stone-100 transition cursor-pointer"
          >
            Decline & Exit{consentButtonWords[lang] ? ` (${consentButtonWords[lang]!.decline})` : ""}
          </button>

          <button
            type="button"
            disabled={isSubmitting || !isAdultOrGuardian}
            onClick={handleGrantConsent}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#0B7A68] hover:bg-[#086153] disabled:opacity-50 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSubmitting ? (
              "Recording Consent..."
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                Agree & Continue to My CareLoop{consentButtonWords[lang] ? ` (${consentButtonWords[lang]!.agree})` : ""}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
