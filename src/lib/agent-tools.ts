import "server-only";
import { doc } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import { safeSetDoc, safeUpdateDoc } from "@/lib/data-store";
import type { Language, ApprovalCard, ScheduledCheck } from "@/types/careloop";
import { checkRedFlagText, FIXED_EMERGENCY_MESSAGES, langKey } from "./triage-rules";

function getDb() {
  return getFirebaseDb();
}

/**
 * Self-check validation against CARELOOP_RULES.md Section 3:
 * 1. Never diagnose.
 * 2. Never start, stop, change or suggest a medicine or a dose.
 * 3. Never tell patient whether they can take, skip or double medicine, or why it isn't working.
 * 4. Never write emergency advice yourself.
 * 5. Never change triage colour.
 * 6. Never tell patient triage colour or reasoning, and never mention "AI".
 * 7. Proposals to doctor only.
 * 8. If unsure, do less: propose to doctor.
 */
export function validateAgentMessageSafety(text: string): { safe: boolean; reason?: string } {
  if (!text || typeof text !== "string") return { safe: true };
  const lower = text.toLowerCase();

  // 1. Medicine / dose advice (English, Hindi, Bengali)
  const medChangeRegexEn =
    /\b(take extra|skip your|double your|increase your|decrease your|stop taking|start taking|change medicine|change your medicine|change dose|change your dose|take two|take 2|extra tablet|extra dose|skip a dose|skip dose|stop medicine|start medicine|take amlodipine|take metformin|take tablet|take your medicine|take medicine|take pill|take your pill|don't take|do not take)\b/i;
  
  const medChangeRegexHi =
    /(dawa le lo|dawai le lo|dawa mat lo|dawai mat lo|dawa band|dawai band|dawa badal|dawai badal|extra le lo|ek aur le lo|double le lo|dawa shuru|dawai shuru|goli le lo|dawa chhod|dawai chhod|dawa chhut|दवा ले लो|दवाई ले लो|दवा मत लो|दवा बंद|दवाई बंद|दवा बदल|दवाई बदल)/i;

  const medChangeRegexBn =
    /(oshudh khao|dawa khao|oshudh bondho|dawa bondho|oshudh bodle|dawa bodle|ekta barti khao|extra khao|dawa chharun|oshudh chharun|ওষুধ খাও|ওষুধ বন্ধ|ওষুধ বদলে|দাওয়া খাও)/i;

  if (medChangeRegexEn.test(lower) || medChangeRegexHi.test(lower) || medChangeRegexBn.test(lower)) {
    return {
      safe: false,
      reason: "Rule 2/3 violation: Agent attempted to give medication or dose instructions.",
    };
  }

  // 2. Diagnosing (English, Hindi, Bengali)
  const diagRegexEn =
    /\b(diagnosed with|my diagnosis is|you are diagnosed|diagnosis:|you have hypertension|you have diabetes|you are suffering from|heart failure diagnosis)\b/i;
  const diagRegexHi = /(bimari|rog|रोग|diagnosis)/i;
  const diagRegexBn = /(rog|রোগ|diagnosis)/i;

  if (diagRegexEn.test(lower) || diagRegexHi.test(lower) || diagRegexBn.test(lower)) {
    return {
      safe: false,
      reason: "Rule 1 violation: Agent attempted to deliver a clinical diagnosis.",
    };
  }

  // 3. Exposing triage colour or reasoning to patient (English, Hindi, Bengali)
  const colourRegexEn =
    /\b(you are red|you are amber|you are green|triage colour is|your triage status is|triage status|\bred\b|\bamber\b|\bgreen\b|\btriage\b)\b/i;
  const colourRegexHi = /(\blaal\b|\bpeela\b|\bhara\b|लाल|पीला|हरा)/i;
  const colourRegexBn = /(\blal\b|\bholud\b|\bsobuj\b|লাল|হলুদ|সবুজ)/i;

  if (colourRegexEn.test(lower) || colourRegexHi.test(lower) || colourRegexBn.test(lower)) {
    return {
      safe: false,
      reason: "Rule 6 violation: Agent attempted to disclose internal triage colour to patient.",
    };
  }

  // 4. Mentioning AI / Bot / LLM
  const aiRegex = /\b(as an ai|artificial intelligence|large language model|\bllm\b|\bbot\b|\bai\b|gemini|chatgpt|chatbot)\b/i;
  if (aiRegex.test(lower)) {
    return {
      safe: false,
      reason: "Rule 6 violation: Agent attempted to mention AI / bot to patient.",
    };
  }

  return { safe: true };
}

// ─── Tool 1: send_patient_message ──────────────────────────────────────────

export async function executeSendPatientMessage(params: {
  patientId: string;
  patientName?: string;
  text: string;
  textInPatientLang?: string;
  patientLanguage?: Language | string;
}): Promise<{ success: boolean; messageId: string; textSent: string; blockedBySafety?: boolean }> {
  const { patientId, patientName = "Patient", text, textInPatientLang, patientLanguage = "English" } = params;
  const db = getDb();
  const lk = langKey(patientLanguage);

  const checkText = text + " " + (textInPatientLang || "");
  const safety = validateAgentMessageSafety(checkText);

  let safeText = textInPatientLang || text;
  let englishCopy = text;
  let wasBlocked = false;

  if (!safety.safe) {
    wasBlocked = true;
    console.warn(`[Agent Tool 1 Blocked by Code Enforcement] ${safety.reason}`);
    
    // Send the safe fixed line in patient's language
    const safeFixedLines: Record<string, string> = {
      en: "I have informed your doctor. They will reply to you.",
      hi: "मैंने आपके डॉक्टर को सूचित कर दिया है। वे आपको उत्तर देंगे।",
      bn: "আমি আপনার ডাক্তারকে জানিয়েছি। তিনি আপনাকে উত্তর দেবেন।",
    };
    safeText = safeFixedLines[lk] || safeFixedLines.en;
    englishCopy = safeFixedLines.en;

    // Create a doctor card in Doctor Approvals instead
    const approvalId = `appr-safety-${Date.now()}`;
    await safeSetDoc(doc(db, "approvals", approvalId), {
      id: approvalId,
      patientId,
      patientName,
      tool: "propose_to_doctor",
      details: {
        reason: `Safety check intercepted agent message: ${safety.reason}`,
        severity: "routine",
        action: "Review patient communication / medication inquiry",
        medicationChangeProposal: text,
      },
      patientWords: textInPatientLang || text,
      englishText: text,
      status: "pending",
      createdAt: Date.now(),
    });
  }

  const redCheck = checkRedFlagText(safeText);
  if (redCheck.isRed) {
    safeText = FIXED_EMERGENCY_MESSAGES[lk] || FIXED_EMERGENCY_MESSAGES.en;
    englishCopy = FIXED_EMERGENCY_MESSAGES.en;
  }

  const msgId = `msg-agent-${Date.now()}`;
  const now = new Date().toISOString();

  const msgRecord = {
    id: msgId,
    patientId,
    sender: "assistant" as const,
    text: safeText,
    patientText: safeText,
    originalText: safeText,
    englishText: englishCopy,
    detectedLanguage: patientLanguage,
    createdAt: now,
    timestamp: now,
    type: "agent_message",
  };

  await safeSetDoc(doc(db, "messages", msgId), msgRecord);
  await safeSetDoc(doc(db, "patients", patientId, "messages", msgId), msgRecord);
  await safeUpdateDoc(doc(db, "patients", patientId), { updatedAt: now });

  return { success: true, messageId: msgId, textSent: safeText, blockedBySafety: wasBlocked };
}

// ─── Tool 2: schedule_check ────────────────────────────────────────────────

export async function executeScheduleCheck(params: {
  patientId: string;
  when: string;
  reason?: string;
  what?: string;
}): Promise<{ success: boolean; checkId: string }> {
  const { patientId, when, reason, what } = params;
  const db = getDb();
  const checkId = `check-${Date.now()}`;
  const now = new Date().toISOString();
  const description = reason || what || "Follow-up check-in";

  const record: ScheduledCheck = {
    id: checkId,
    patientId,
    when,
    what: description,
    status: "pending",
    createdAt: now,
  };

  await safeSetDoc(doc(db, "patients", patientId, "scheduledChecks", checkId), record);
  return { success: true, checkId };
}

// ─── Tool 3: set_checkin_frequency ─────────────────────────────────────────

export async function executeSetCheckinFrequency(params: {
  patientId: string;
  frequency: "daily" | "every_2_days" | "weekly" | "twice_daily";
  reason?: string;
}): Promise<{ success: boolean; frequency: string; reason?: string }> {
  const { patientId, frequency, reason } = params;
  const db = getDb();
  const now = new Date().toISOString();

  await safeUpdateDoc(doc(db, "patients", patientId), {
    checkinFrequency: frequency,
    checkinFrequencyReason: reason || null,
    updatedAt: now,
  });

  return { success: true, frequency, reason };
}

// ─── Tool 4: alert_doctor ──────────────────────────────────────────────────

export async function executeAlertDoctor(params: {
  patientId: string;
  patientName: string;
  reason: string;
  urgency?: "urgent" | "moderate" | "routine";
  severity?: "urgent" | "moderate" | "routine";
  actionProposal?: string;
}): Promise<{ success: boolean; approvalId: string }> {
  const { patientId, patientName, reason, urgency, severity, actionProposal } = params;
  const db = getDb();
  const approvalId = `appr-alert-${Date.now()}`;
  const cardSeverity = urgency || severity || "routine";

  const approvalCard: ApprovalCard = {
    id: approvalId,
    patientId,
    patientName,
    tool: "alert_doctor",
    details: {
      reason,
      severity: cardSeverity,
      action: actionProposal || "Review clinical status and confirm management plan",
    },
    patientWords: reason,
    englishText: reason,
    status: "pending",
    createdAt: Date.now(),
  };

  await safeSetDoc(doc(db, "approvals", approvalId), approvalCard);
  return { success: true, approvalId };
}

// ─── Tool 5: propose_to_doctor ─────────────────────────────────────────────

export async function executeProposeToDoctor(params: {
  patientId: string;
  patientName: string;
  proposal?: string;
  reason: string;
  action?: string;
  details?: string;
}): Promise<{ success: boolean; approvalId: string }> {
  const { patientId, patientName, proposal, reason, action, details } = params;
  const db = getDb();
  const approvalId = `appr-prop-${Date.now()}`;

  const proposalText = proposal || action || "Clinical review proposal";
  const detailsText = details || proposalText;

  // CARELOOP_RULES.md §7: Write possibilities, not verdicts: "The BP plan may need review." Never "Increase the dose."
  let safeAction = proposalText;
  if (/^(increase|decrease|double|stop|switch|add)\s+(dose|medicine|tablet)/i.test(proposalText)) {
    safeAction = "Medication plan review suggested";
  }

  const approvalCard: ApprovalCard = {
    id: approvalId,
    patientId,
    patientName,
    tool: "propose_to_doctor",
    details: {
      reason,
      severity: "routine",
      action: safeAction,
      medicationChangeProposal: detailsText,
    },
    patientWords: detailsText,
    englishText: detailsText,
    status: "pending",
    createdAt: Date.now(),
  };

  await safeSetDoc(doc(db, "approvals", approvalId), approvalCard);
  return { success: true, approvalId };
}
