import {
  EPTS_EVENTS,
  EPTS_TRACKING,
  REFRESHED_TOKEN_RESPONSE,
  SESSION_DETAIL,
  SESSION_DETAIL_SPARSE,
  SESSION_LIST,
  TOKEN_RESPONSE,
} from "../../../packages/academorix/footbar/src/__recorded__/recorded";

/*
 * Recorded Footbar responses (token, session list / detail, EPTS streams; fake ids and tokens)
 * behind a `fetch`: the Footbar of `encore test` (`fakeFootbar()` in test-world.ts, installed with
 * `setFootbarFetchForTests`) and of a PR preview (`config.ts` routes every call here).
 * Imports nothing from the service, so config.ts can use it.
 */

export interface FakeFootbar {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  calls: { path: string; body: string }[];
  /** Next token-endpoint answers (FIFO); default: the recorded token response. */
  tokenAnswers: (() => Response)[];
}

const json = (b: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** A recorded-fixture Footbar: token, session list / detail, EPTS streams. */
export function fakeFootbar(): FakeFootbar {
  const f: FakeFootbar = {
    calls: [],
    tokenAnswers: [],
    fetch: async (input, init) => {
      const url = new URL(input);
      f.calls.push({ path: url.pathname, body: typeof init?.body === "string" ? init.body : "" });
      if (url.pathname === "/oauth/token/") {
        const next = f.tokenAnswers.shift();
        if (next) return next();
        return json(
          String(init?.body ?? "").includes("grant_type=refresh_token")
            ? REFRESHED_TOKEN_RESPONSE
            : TOKEN_RESPONSE,
        );
      }
      if (url.pathname === "/v1/session/list/") return json(SESSION_LIST);
      if (url.pathname === "/v1/session/detail/")
        return json(
          url.searchParams.get("id") === "90311" ? SESSION_DETAIL_SPARSE : SESSION_DETAIL,
        );
      if (url.pathname === "/v1/session/epts-tracking/") return new Response(EPTS_TRACKING);
      if (url.pathname === "/v1/session/epts-events/") return new Response(EPTS_EVENTS);
      return json({ detail: "not found" }, 404);
    },
  };
  return f;
}

export const tokenJson = json;
