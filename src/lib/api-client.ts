import { getClientAuthToken } from "@/lib/firebase";

/**
 * Universal authenticated fetch for CareLoop client components.
 * Automatically injects the Authorization Bearer header from Firebase Auth or demo session.
 */
export async function authenticatedFetch(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const token = await getClientAuthToken();
  const headers = new Headers(init.headers || {});

  if (!headers.has("Content-Type") && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return fetch(url, { ...init, headers });
}
