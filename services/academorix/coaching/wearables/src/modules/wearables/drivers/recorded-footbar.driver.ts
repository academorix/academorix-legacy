// Academorix file contract:
// Purpose: A recorded-fixture Footbar fetch (fake tokens, no network) used by tests and by preview environments.
// Boundary: what recorded-footbar.driver declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import {
  EPTS_EVENTS,
  EPTS_TRACKING,
  REFRESHED_TOKEN_RESPONSE,
  SESSION_DETAIL,
  SESSION_DETAIL_SPARSE,
  SESSION_LIST,
  TOKEN_RESPONSE,
} from "../../../../../../../../packages/shared/integrations/footbar/src/core/__recorded__/recorded";

/*
 * A recorded-fixture Footbar (token, session list / detail, EPTS streams; fake tokens, zero
 * network). Used by the tests (test-world.ts `fakeFootbar`) and — selected by
 * services/platform/service-kit/provider-mode.ts — by a preview environment, whose replayed session-upload
 * webhook (apps/academorix/journeys/src/__tests__/preview) the worker then re-fetches from here. Fixtures hold fake data only.
 */

export interface FakeFootbar {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  calls: { path: string; body: string }[];
  /** Next token-endpoint answers (FIFO); default: the recorded token response. */
  tokenAnswers: (() => Response)[];
}

export const footbarJson = (b: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** The recorded answers, with every call kept in `calls` (tests read them). */
export function recordedFootbar(): FakeFootbar {
  const f: FakeFootbar = {
    calls: [],
    tokenAnswers: [],
    fetch: async (input, init) => {
      const url = new URL(input);
      f.calls.push({ path: url.pathname, body: typeof init?.body === "string" ? init.body : "" });
      if (url.pathname === "/oauth/token/") {
        const next = f.tokenAnswers.shift();
        if (next) return next();
        return footbarJson(
          String(init?.body ?? "").includes("grant_type=refresh_token")
            ? REFRESHED_TOKEN_RESPONSE
            : TOKEN_RESPONSE,
        );
      }
      if (url.pathname === "/v1/session/list/") return footbarJson(SESSION_LIST);
      if (url.pathname === "/v1/session/detail/")
        return footbarJson(
          url.searchParams.get("id") === "90311" ? SESSION_DETAIL_SPARSE : SESSION_DETAIL,
        );
      if (url.pathname === "/v1/session/epts-tracking/") return new Response(EPTS_TRACKING);
      if (url.pathname === "/v1/session/epts-events/") return new Response(EPTS_EVENTS);
      return footbarJson({ detail: "not found" }, 404);
    },
  };
  return f;
}

/** A preview's Footbar: the recorded answers without keeping calls (a long-lived process). */
export const previewFootbarFetch: FakeFootbar["fetch"] = (input, init) => {
  const f = recordedFootbar();
  return f.fetch(input, init);
};
