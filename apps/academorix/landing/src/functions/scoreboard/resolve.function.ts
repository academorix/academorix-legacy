import { resolveAppEnv, type PublicScoreboard } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import { edgeForwardHeaders } from "../edge-headers.function";

/**
 * Resolves a live scoreboard token (L-C1, ACA-1452) to its public view. Server only: the page's
 * own `POST /api/live` (app/api/live/route.ts) calls it with the token the browser read from the
 * fragment.
 *
 * It calls the competition service's public endpoint `POST /public/scoreboard` on the API of this
 * environment with the token in the BODY (ACA-2952 u5: never an API path, which request logs keep):
 * no credentials, nothing but the token leaves this server (the same API address rules as
 * `src/functions/share/resolve.function.ts`). Unknown, expired and stopped tokens, and a scoreboard the academy
 * switched off, all resolve to `null`. Never cached here: the page asks again about every 20 seconds and
 * a stopped link disappears at its next read.
 */
export const SCOREBOARD_TOKEN = /^[\w-]{43}$/;

function isView(v: unknown): v is PublicScoreboard {
  return (
    typeof v === "object" &&
    v !== null &&
    "teamName" in v &&
    typeof v.teamName === "string" &&
    "goals" in v &&
    Array.isArray(v.goals)
  );
}

export async function resolveScoreboard(token: string): Promise<PublicScoreboard | null> {
  if (!SCOREBOARD_TOKEN.test(token)) return null;
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http") return null;
  try {
    const res = await fetch(`${mode.baseURL}/public/scoreboard`, {
      method: "POST",
      headers: { ...(await edgeForwardHeaders()), "content-type": "application/json" },
      body: JSON.stringify({ token }),
      // A redirect must never carry the proof header (or the token) to another host.
      redirect: "manual",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const view =
      typeof body === "object" && body !== null && "scoreboard" in body ? body.scoreboard : null;
    return isView(view) ? view : null;
  } catch {
    return null;
  }
}
