import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, type Auth, signInWithPopup, signOut } from "firebase/auth";
import { initializeFirestore, getFirestore, type Firestore } from "firebase/firestore";

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let firestoreInstance: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (appInstance) return appInstance;

  if (getApps().length > 0) {
    appInstance = getApp();
    return appInstance;
  }

  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
    throw new Error(
      "Firebase configuration missing. Please fill in NEXT_PUBLIC_FIREBASE_* variables in .env.local"
    );
  }

  appInstance = initializeApp(firebaseConfig);
  return appInstance;
}

export function getFirebaseAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(getFirebaseApp());
  }
  return authInstance;
}

export function getFirebaseDb(): Firestore {
  if (!firestoreInstance) {
    const app = getFirebaseApp();
    try {
      firestoreInstance = initializeFirestore(app, {
        ignoreUndefinedProperties: true,
      });
    } catch {
      firestoreInstance = getFirestore(app);
    }
  }
  return firestoreInstance;
}

export const googleProvider = new GoogleAuthProvider();

export async function signInWithGoogle() {
  const auth = getFirebaseAuth();
  return signInWithPopup(auth, googleProvider);
}

export async function logOut() {
  const auth = getFirebaseAuth();
  return signOut(auth);
}

/**
 * Helper for browser API client calls to obtain Authorization Bearer token.
 * Returns the active Firebase ID token, or demo token in demo mode.
 */
export async function getClientAuthToken(): Promise<string | null> {
  try {
    const auth = getFirebaseAuth();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) return token;
    }
  } catch {
    // fallback below
  }

  if (typeof window !== "undefined") {
    try {
      const sess = sessionStorage.getItem("careloop_user_session_v1");
      if (sess) {
        const parsed = JSON.parse(sess);
        if (parsed.role === "doctor") {
          return "demo-doctor-token";
        }
        if (parsed.role === "patient" && parsed.patientId) {
          return `demo-patient-${parsed.patientId}`;
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}
