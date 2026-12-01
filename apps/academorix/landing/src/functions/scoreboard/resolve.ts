import { resolveAppEnv, type PublicScoreboard } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import { edgeForwardHeaders } from "../edge-headers.function";

/**
 * Resolves a live scoreboard token (L-C1, ACA-1452) to its public view. Server only.
 *
 * It calls the competition service's public endpoint `GET /public/scoreboard/:token` on the API
 * of this environment: no credentials, nothing but the token leaves this server (the same API
 * address rules as `lib/share/resolve.ts`). Unknown, expired and stopped tokens, and a scoreboard
 * the academy switched off, all resolve to `null`. Answers are cached for ten seconds, so the page
 * stays live and a stopped link disappears within that window.
 */
const TOKEN = /^[\w-]{43}$/;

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
  if (!TOKEN.test(token)) return null;
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http") return null;
  try {
    const res = await fetch(`${mode.baseURL}/public/scoreboard/${encodeURIComponent(token)}`, {
      headers: await edgeForwardHeaders(),
      // A redirect must never carry the proof header to another host.
      redirect: "manual",
      next: { revalidate: 10, tags: [`scoreboard:${token}`] },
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
