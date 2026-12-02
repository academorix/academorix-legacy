import { resolveScoreboard, SCOREBOARD_TOKEN } from "@/src/functions/scoreboard/resolve.function";

/**
 * PUBLIC BY DESIGN — the live score page's read (`/live#token=…`, L-C1; ACA-2952 u5). The page reads
 * the token from the fragment and POSTs it here in the BODY, so it never rides a URL this Worker or
 * the API logs. This only forwards it to the competition service (`POST /public/scoreboard`), which
 * answers the person-free view or null. Never cached; the token is never logged.
 */
export async function POST(req: Request) {
  const headers = { "cache-control": "no-store", "referrer-policy": "no-referrer" };
  const raw: unknown = await req.json().catch(() => null);
  const token =
    raw && typeof raw === "object" && "token" in raw ? (raw as { token: unknown }).token : null;
  if (typeof token !== "string" || !SCOREBOARD_TOKEN.test(token))
    return Response.json({ scoreboard: null }, { headers });
  return Response.json({ scoreboard: await resolveScoreboard(token) }, { headers });
}
