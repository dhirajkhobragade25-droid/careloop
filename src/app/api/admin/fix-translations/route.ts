import { NextRequest, NextResponse } from "next/server";
import { getFirebaseDb } from "@/lib/firebase";
import { collection, getDocs, doc } from "firebase/firestore";
import { safeUpdateDoc } from "@/lib/data-store";
import { translateOfflineFallback } from "@/lib/translation-offline";
import { runTriageForAllPatients } from "@/lib/run-triage";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  safeServerError,
} from "@/lib/api-security";

export async function POST(req: NextRequest) {
  // Doctor only
  const auth = await verifyApiAuth(req, { allowedRoles: ["doctor"] });
  if (!auth.success) return auth.response;

  const rateCheck = await checkRateLimitFirestore(`fix_translations_${auth.user.uid}`, 10, 3600);
  if (!rateCheck.allowed) {
    return rateLimitResponse("English", rateCheck.retryAfter);
  }

  const db = getFirebaseDb();
  const updatedMessages: string[] = [];
  const updatedNotes: string[] = [];

  try {
    // 1. Fix root messages collection
    const msgsSnap = await getDocs(collection(db, "messages"));
    for (const d of msgsSnap.docs) {
      const data = d.data();
      const orig = data.originalText || data.text || "";
      const currentEng = data.englishText || "";

      if (data.sender === "patient") {
        const tr = translateOfflineFallback(orig, data.detectedLanguage || data.originalLanguage);
        if (tr.englishText && (currentEng === orig || !currentEng || currentEng === data.text || currentEng.includes("mla khup"))) {
          await safeUpdateDoc(doc(db, "messages", d.id), {
            englishText: tr.englishText,
            detectedLanguage: tr.detectedLanguage,
            script: tr.script,
            translationError: false,
            translationPending: false,
          });
          updatedMessages.push(`messages/${d.id}`);

          // Also update in patient subcollection if patientId exists
          if (data.patientId) {
            await safeUpdateDoc(doc(db, "patients", data.patientId, "messages", d.id), {
              englishText: tr.englishText,
              detectedLanguage: tr.detectedLanguage,
              script: tr.script,
              translationError: false,
              translationPending: false,
            }).catch(() => {});
          }
        }
      }
    }

    // 2. Fix patient subcollections (notes & messages)
    const ptsSnap = await getDocs(collection(db, "patients"));
    for (const pDoc of ptsSnap.docs) {
      const pid = pDoc.id;

      // Check subcollection messages
      const pMsgsSnap = await getDocs(collection(db, "patients", pid, "messages"));
      for (const d of pMsgsSnap.docs) {
        const data = d.data();
        const orig = data.originalText || data.text || "";
        const currentEng = data.englishText || "";
        if (data.sender === "patient") {
          const tr = translateOfflineFallback(orig, data.detectedLanguage || data.originalLanguage);
          if (tr.englishText && (currentEng === orig || !currentEng || currentEng === data.text || currentEng.includes("mla khup"))) {
            await safeUpdateDoc(doc(db, "patients", pid, "messages", d.id), {
              englishText: tr.englishText,
              detectedLanguage: tr.detectedLanguage,
              script: tr.script,
              translationError: false,
              translationPending: false,
            });
            updatedMessages.push(`patients/${pid}/messages/${d.id}`);
          }
        }
      }

      // Check subcollection notes
      const pNotesSnap = await getDocs(collection(db, "patients", pid, "notes"));
      for (const d of pNotesSnap.docs) {
        const data = d.data();
        const orig = data.originalText || data.text || "";
        const currentEng = data.englishText || "";
        const tr = translateOfflineFallback(orig, data.originalLanguage);
        if (tr.englishText && (currentEng === orig || !currentEng || currentEng === data.text || currentEng.includes("mla khup") || currentEng.includes("bahut pet dard"))) {
          await safeUpdateDoc(doc(db, "patients", pid, "notes", d.id), {
            englishText: tr.englishText,
            originalLanguage: tr.detectedLanguage,
            translationError: false,
          });
          updatedNotes.push(`patients/${pid}/notes/${d.id}`);
        }
      }
    }

    // 3. Re-run triage for all patients so reasons and colors are fresh
    const triageResults = await runTriageForAllPatients();

    return NextResponse.json({
      success: true,
      updatedMessagesCount: updatedMessages.length,
      updatedNotesCount: updatedNotes.length,
      updatedMessages,
      updatedNotes,
      triageResults,
    });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to fix translations");
  }
}
