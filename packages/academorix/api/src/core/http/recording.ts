/*
 * Recorded wire exchanges (`smoke:http --record`) and their replay as a `fetch`, for the
 * contract test. A recording holds response BODIES of API endpoints only — never `/auth/*`
 * (sessions, tokens) or `/dev/*` — from the local dev seed (the fixture world's demo people).
 */

export interface Exchange {
  method: string;
  /** Path without the query string (queries carry clock-relative ranges). */
  path: string;
  status: number;
  body: unknown;
}

export interface Recording {
  scenario: string;
  persona: string;
  /** The clock the scenario ran with (`Date.now()` at recording). */
  now: number;
  exchanges: Exchange[];
}

/**
 * A `fetch` that answers from a recording: each request takes the next unused exchange with
 * the same method and path (so a scenario replays in its recorded order). An unknown request
 * is a 404 with the path in the message — the scenario drifted from its recording.
 */
/**
 * ACA-2769: the endpoints whose answers always carry a `Set-Cookie` (the session's new cookie, or a
 * harmless expired one): a recording keeps bodies only, so the replay adds the header the server
 * always sends (the generated client of a non-browser caller refuses an answer without it).
 */
const ALWAYS_SETS_COOKIE =
  /^\/identity\/(switch-tenant|me\/step-up(\/passkey\/verify)?|me\/session\/rotate)$/;
const NO_ROTATION_COOKIE = "academorix-rotation-none=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax";

export function replayFetch(rec: Recording): typeof fetch {
  const used = new Set<number>();
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const i = rec.exchanges.findIndex(
      (x, n) => !used.has(n) && x.method === method && x.path === url.pathname,
    );
    if (i < 0)
      return new Response(
        JSON.stringify({ code: "not_found", message: `not recorded: ${method} ${url.pathname}` }),
        { status: 404, headers: { "content-type": "application/json" } },
      );
    used.add(i);
    const x = rec.exchanges[i]!;
    return new Response(x.body === null ? "null" : JSON.stringify(x.body), {
      status: x.status,
      headers: {
        "content-type": "application/json",
        ...(ALWAYS_SETS_COOKIE.test(url.pathname) ? { "set-cookie": NO_ROTATION_COOKIE } : {}),
      },
    });
  }) as typeof fetch;
}
