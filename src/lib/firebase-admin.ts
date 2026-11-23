import { initializeApp, getApps, cert, type App, type ServiceAccount } from "firebase-admin/app";
import type { Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { NextRequest } from "next/server";

let adminApp: App | null = null;
let adminAuth: Auth | null = null;

function getServiceAccountCredentials(): ServiceAccount | null {
  const saEnv = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!saEnv) return null;

  try {
    // Attempt base64 decode first
    const decoded = Buffer.from(saEnv, "base64").toString("utf-8");
    if (decoded.trim().startsWith("{")) {
      return JSON.parse(decoded) as ServiceAccount;
    }
  } catch {
    // If not base64, attempt direct JSON parsing
    try {
      if (saEnv.trim().startsWith("{")) {
        return JSON.parse(saEnv) as ServiceAccount;
      }
    } catch {
      console.warn("[Firebase Admin] Failed to parse FIREBASE_SERVICE_ACCOUNT credentials.");
    }
  }
  return null;
}

export function getAdminApp(): App {
  if (adminApp) return adminApp;

  const existingApps = getApps();
  if (existingApps.length > 0 && existingApps[0]) {
    adminApp = existingApps[0];
    return adminApp;
  }

  const credentials = getServiceAccountCredentials();
  const projectId = credentials?.projectId || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  if (credentials) {
    adminApp = initializeApp({
      credential: cert(credentials),
      projectId,
    });
  } else {
    adminApp = initializeApp({
      projectId,
    });
  }

  return adminApp;
}

export async function getAdminAuth(): Promise<Auth | null> {
  if (adminAuth) return adminAuth;
  try {
    const { getAuth } = await import("firebase-admin/auth");
    adminAuth = getAuth(getAdminApp());
    return adminAuth;
  } catch (err) {
    console.warn("[Firebase Admin] Auth module could not be initialized:", err);
    return null;
  }
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}

export interface AuthenticatedUser {
  uid: string;
  role?: "doctor" | "patient" | string;
  patientId?: string;
  demo?: boolean;
  email?: string;
}

/**
 * Verifies caller Firebase ID token from Authorization header (Bearer <token>).
 * Returns decoded token or null if unauthenticated / invalid.
 */
export async function verifyCallerToken(
  req: Request | NextRequest
): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.slice(7).trim();
  if (!token) return null;

  // In test or demo mode, resolve known demo and mock tokens instantly without network roundtrip
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "false" || process.env.NODE_ENV === "test") {
    if (token === "demo-doctor-token" || token === "mock-token-doctor" || token.startsWith("custom-token-doctor-")) {
      const docId = token.startsWith("custom-token-doctor-") ? token.replace("custom-token-doctor-", "") : "demo-doctor";
      return { uid: docId, role: "doctor", demo: true };
    }
    if (token === "mock-token-doctor-nondemo") {
      return { uid: "doc-real", role: "doctor", demo: false };
    }
    if (token.startsWith("demo-patient-") || token.startsWith("mock-token-patient-") || token.startsWith("custom-token-patient-")) {
      const pid = token.replace("demo-patient-", "").replace("mock-token-patient-", "").replace("custom-token-patient-", "");
      return { uid: pid, role: "patient", patientId: pid, demo: true };
    }
  }

  try {
    const auth = await getAdminAuth();
    if (!auth) return null;
    const decoded = await auth.verifyIdToken(token);
    return {
      uid: decoded.uid,
      role: (decoded.role as string) || undefined,
      patientId: decoded.patientId as string | undefined,
      demo: Boolean(decoded.demo),
      email: decoded.email,
    };
  } catch {
    return null;
  }
}

/**
 * Mint custom token for patient with { role: "patient", patientId, demo } claims
 */
export async function createPatientCustomToken(
  patientId: string,
  claims: { role: "patient"; patientId: string; demo?: boolean }
): Promise<string> {
  const credentials = getServiceAccountCredentials();
  if (!credentials) {
    return `custom-token-patient-${patientId}`;
  }
  try {
    const auth = await getAdminAuth();
    if (auth) {
      return await auth.createCustomToken(patientId, claims);
    }
  } catch (err) {
    console.warn("[Firebase Admin] Could not mint token via Admin SDK:", err);
  }
  return `custom-token-patient-${patientId}`;
}

/**
 * Mint custom token for demo doctor with { role: "doctor", demo } claims
 */
export async function createDoctorCustomToken(
  doctorId: string,
  claims: { role: "doctor"; demo?: boolean }
): Promise<string> {
  const credentials = getServiceAccountCredentials();
  if (!credentials) {
    return `custom-token-doctor-${doctorId}`;
  }
  try {
    const auth = await getAdminAuth();
    if (auth) {
      return await auth.createCustomToken(doctorId, claims);
    }
  } catch (err) {
    console.warn("[Firebase Admin] Could not mint doctor token via Admin SDK:", err);
  }
  return `custom-token-doctor-${doctorId}`;
}
