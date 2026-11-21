import { NextResponse } from "next/server";
import { getGeminiClient } from "@/lib/gemini";

/**
 * Health check endpoint demonstrating Gemini client access from a server route.
 * Follows CareLoop rules: Gemini calls remain strictly on the server.
 */
export async function GET() {
  try {
    const ai = getGeminiClient();
    return NextResponse.json({
      status: "ok",
      serverConfigured: true,
      hasGeminiClient: !!ai,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      {
        status: "waiting_for_configuration",
        message: errorMessage,
      },
      { status: 503 }
    );
  }
}
