import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import { edgeForwardHeaders } from "../edge-headers.function";
import type { IdentityReply } from "./state.function";

/**
 * Account deletion from the website (ACA-2557). Server only: `/api/account-deletion` and
 * `/api/account-deletion/confirm` call identity's public endpoints on this environment's API with
 * the visitor's address (the edge proof) and nothing else, the way the pay link does
 * (`lib/pay/api.ts`). Never cached, never followed through a redirect; `null` when there is no API
 * or no answer.
 */

function apiOrigin(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

async function post(path: string, payload: Record<string, string>): Promise<IdentityReply | null> {
  const origin = apiOrigin();
  if (!origin) return null;
  try {
    const res = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: { ...(await edgeForwardHeaders()), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    const body: unknown = await res.json().catch(() => null);
    return { status: res.status, body, retryAfter: res.headers.get("Retry-After") };
  } catch {
    return null;
  }
}

/** Ask identity to email the deletion link (the same answer for every address). */
export const requestDeletionLink = (email: string, locale: string) =>
  post("/identity/deletion-requests", { email, locale });

/** Spend the emailed link: identity marks the account, or says why not. */
export const confirmDeletionLink = (token: string) =>
  post("/identity/deletion-requests/confirm", { token });
