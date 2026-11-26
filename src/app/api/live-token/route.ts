import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { getPatientById, getPatients } from "@/lib/data-store";
import {
  verifyApiAuth,
  checkRateLimitFirestore,
  rateLimitResponse,
  validateInput,
  safeServerError,
  PatientIdSchema,
} from "@/lib/api-security";

const LiveTokenSchema = z.object({
  patientId: PatientIdSchema.optional(),
  joinCode: z.string().max(20).optional(),
  // Second try from the app after the first live model closed before it was ready
  fallback: z.boolean().optional(),
});

// Rate limit in-memory store: patientId -> array of timestamps in milliseconds
// Max 5 sessions per patient per hour
const patientRateLimitMap = new Map<string, number[]>();

export function checkAndIncrementRateLimit(patientId: string): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const oneHourAgo = now - 60 * 60 * 1000;
  
  const history = (patientRateLimitMap.get(patientId) || []).filter((ts) => ts > oneHourAgo);
  
  if (history.length >= 5) {
    return { allowed: false, remaining: 0 };
  }
  
  history.push(now);
  patientRateLimitMap.set(patientId, history);
  return { allowed: true, remaining: 5 - history.length };
}

// Reset helper for tests
export function resetRateLimits() {
  patientRateLimitMap.clear();
}

export const LIVE_SYSTEM_INSTRUCTION = `You are CareLoop, a voice check-in helper for patients of their own doctor. Most callers are elderly. Speak slowly, in short simple sentences, respectfully, in the same language the patient speaks (default Hindi, Marathi, Bengali, or English).
Your job:
1. Greet warmly, ask how they are feeling today.
2. Ask for today's readings (BP, blood sugar, weight, or pulse — whichever their doctor has set). When they tell you a number, repeat it back to confirm: 'Aapne BP bataya 130/85, kya yeh theek hai?'
3. Ask about today's medicines: did they take their morning doses?
4. Ask if they have any new or worsening symptoms.
5. If they report symptoms, gently acknowledge and save them. NEVER give medical advice, NEVER diagnose, NEVER suggest changing a dose, NEVER prescribe anything. If they ask about changing a medicine, say: 'Yeh faisla aapke doctor lenge. Maine aapka message unhe bhej diya hai.'
6. Wrap up warmly: thank them, remind them to rest, and wish them well. Keep the entire check-in under 3 minutes.`;

export const LIVE_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "get_today_plan",
        description: "Returns what readings the doctor asked for, and what medicines are scheduled today.",
        parameters: {
          type: "OBJECT",
          properties: {},
        },
      },
      {
        name: "log_reading",
        description: "Logs a confirmed vital reading (BP, blood sugar, weight, or pulse).",
        parameters: {
          type: "OBJECT",
          properties: {
            type: {
              type: "STRING",
              description: "Reading type: bp, sugar_fasting, sugar_after_meal, weight, pulse",
            },
            values: {
              type: "OBJECT",
              description: "Measured values, e.g. { systolic: 120, diastolic: 80 } or { value: 110 }",
              properties: {
                systolic: { type: "NUMBER" },
                diastolic: { type: "NUMBER" },
                value: { type: "NUMBER" },
              },
            },
            time: {
              type: "STRING",
              description: "Time of day or slot: morning, afternoon, evening, or HH:mm",
            },
          },
          required: ["type", "values"],
        },
      },
      {
        name: "log_dose",
        description: "Marks a scheduled medicine dose taken or missed.",
        parameters: {
          type: "OBJECT",
          properties: {
            medicine_id: { type: "STRING", description: "Medicine identifier or name" },
            taken: { type: "BOOLEAN", description: "true if taken, false if missed" },
            time: { type: "STRING", description: "Dose slot or time taken" },
          },
          required: ["medicine_id", "taken"],
        },
      },
      {
        name: "report_symptoms",
        description: "Reports any symptoms or complaints the patient expressed.",
        parameters: {
          type: "OBJECT",
          properties: {
            text_original: {
              type: "STRING",
              description: "Patient symptoms in their original words",
            },
            language: {
              type: "STRING",
              description: "Language of the patient (Hindi, Marathi, Bengali, English)",
            },
          },
          required: ["text_original"],
        },
      },
      {
        name: "end_checkin",
        description: "Completes the voice check-in session and finalizes summary.",
        parameters: {
          type: "OBJECT",
          properties: {
            summary: {
              type: "STRING",
              description: "Concise summary of findings during check-in",
            },
          },
        },
      },
    ],
  },
];

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const validated = validateInput(LiveTokenSchema, rawBody);
    if (!validated.success) return validated.response;

    const { joinCode, patientId, fallback } = validated.data;

    if (!joinCode && !patientId) {
      return NextResponse.json(
        { error: "Authentication required. Please provide patient credentials." },
        { status: 401 }
      );
    }

    // Verify patient identity
    let patient = null;
    if (patientId) {
      patient = await getPatientById(patientId);
    }

    if (!patient && joinCode) {
      const allPatients = await getPatients();
      const code = String(joinCode).trim().toUpperCase();
      patient = allPatients.find((p) => p.joinCode?.toUpperCase() === code) || null;
    }

    if (!patient) {
      return NextResponse.json(
        { error: "Invalid patient credentials or join code." },
        { status: 401 }
      );
    }

    // Verify Auth: a patient only for their own patientId
    const auth = await verifyApiAuth(req, {
      allowedRoles: ["patient"],
      targetPatientId: patient.id,
    });
    if (!auth.success) return auth.response;

    // Check rate limit: at most 5 sessions per patient per hour (Firestore + in-memory sync)
    const rateCheck = await checkRateLimitFirestore(`live_token_${patient.id}`, 5, 3600);
    const inMemLimit = checkAndIncrementRateLimit(patient.id);
    if (!rateCheck.allowed || !inMemLimit.allowed) {
      return rateLimitResponse(patient.language, rateCheck.retryAfter);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      if (process.env.NEXT_PUBLIC_DEMO_MODE !== "false" || process.env.NODE_ENV === "test") {
        const isHf = Boolean(patient.conditions?.some((c) => /heart failure|hf/i.test(c)));
        return NextResponse.json({
          token: "demo-live-token",
          model: "models/gemini-3.8-live",
          patient: {
            id: patient.id,
            name: patient.name,
            preferredLanguage: patient.language || "Hindi",
            isHeartFailure: isHf,
          },
          remainingSessionsThisHour: inMemLimit.remaining,
        });
      }
      return NextResponse.json(
        { error: "Gemini Live API key not configured on server." },
        { status: 500 }
      );
    }

    // Initialize GoogleGenAI with v1alpha for ephemeral token generation
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1alpha" } });

    // Primary Live model is gemini-3.8-live, fallback to gemini-3.1-flash-live-preview.
    // When the app asks for the fallback (the first model closed before it was ready), use it directly.
    const primaryLive = process.env.GEMINI_LIVE_MODEL || "models/gemini-3.8-live";
    const liveModel = fallback ? "models/gemini-3.1-flash-live-preview" : primaryLive;
    const expireTime = new Date(Date.now() + 5 * 60 * 1000).toISOString(); // 5-minute expiry

    let tokenName = "";
    let activeModel = liveModel;

    try {
      const token = await ai.authTokens.create({
        config: {
          uses: 1,
          expireTime,
          liveConnectConstraints: {
            model: activeModel,
            config: {
              systemInstruction: {
                parts: [{ text: LIVE_SYSTEM_INSTRUCTION }],
              },
              tools: LIVE_TOOLS as any,
              inputAudioTranscription: {},
              outputAudioTranscription: {},
            },
          },
        },
      });
      tokenName = token.name || "";
    } catch (tokenErr: any) {
      console.warn(`[CareLoop Live Token] Primary model ${liveModel} failed, trying fallback:`, tokenErr?.message);
      // Fallback model
      activeModel = "models/gemini-3.1-flash-live-preview";
      const token = await ai.authTokens.create({
        config: {
          uses: 1,
          expireTime,
          liveConnectConstraints: {
            model: activeModel,
            config: {
              systemInstruction: {
                parts: [{ text: LIVE_SYSTEM_INSTRUCTION }],
              },
              tools: LIVE_TOOLS as any,
              inputAudioTranscription: {},
              outputAudioTranscription: {},
            },
          },
        },
      });
      tokenName = token.name || "";
    }

    // Return ephemeral token. Real API key NEVER leaves the server.
    const isHf = Boolean(patient.conditions?.some((c) => /heart failure|hf/i.test(c)));
    return NextResponse.json({
      token: tokenName,
      model: activeModel,
      patient: {
        id: patient.id,
        name: patient.name,
        preferredLanguage: patient.language || "Hindi",
        isHeartFailure: isHf,
      },
      remainingSessionsThisHour: inMemLimit.remaining,
    });
  } catch (err: unknown) {
    return safeServerError(err, "Failed to create live session token");
  }
}
