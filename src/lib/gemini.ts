import "server-only";
import { GoogleGenAI } from "@google/genai";

let genAIInstance: GoogleGenAI | null = null;

/**
 * Returns an instance of the Google Gen AI client.
 * Enforced to run strictly on the server (never exposed to client bundles).
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY environment variable is missing. Please set it in .env.local"
    );
  }

  if (!genAIInstance) {
    genAIInstance = new GoogleGenAI({ apiKey });
  }

  return genAIInstance;
}
