import { newPublicId } from "@academorix/db";
import { createFootbarClient, type FootbarClient } from "@academorix/footbar";

import {
  EPTS_EVENTS,
  EPTS_TRACKING,
  REFRESHED_TOKEN_RESPONSE,
  SESSION_DETAIL,
  SESSION_DETAIL_SPARSE,
  SESSION_LIST,
  TOKEN_RESPONSE,
} from "../../../packages/academorix/footbar/src/__recorded__/recorded";
import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, testSlug } from "../../lib/testing";
import { applyEnrollment } from "./readmodel";

/*
 * Test world for wearables: a tenant with one football team, an athlete placed on it, an
 * owner and a coach — plus a scripted Footbar (recorded responses, fake tokens, zero network).
 * Tests only; never imported by a handler.
 */

export interface WearablesWorld {
  tenantId: string;
  teamId: string;
  teamPath: string;
  athleteId: string;
  owner: AuthData;
  coach: AuthData;
  stranger: AuthData;
}

export async function wearablesWorld(label = "wr"): Promise<WearablesWorld> {
  const tenantId = newPublicId("tenant");
  const root = testSlug(label);
  const teamId = newPublicId("team");
  const teamPath = `${root}.u12`;
  const athleteId = newPublicId("athlete");
  await applyEnrollment({
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId,
    scopePath: teamPath,
    kind: "started",
    enrollmentId: newPublicId("enrollment"),
    athleteId,
    teamId,
    seasonId: newPublicId("season"),
    sportKey: "football",
    on: "2026-09-01",
    endReason: null,
    transferId: null,
    occurredAt: new Date().toISOString(),
  });
  return {
    tenantId,
    teamId,
    teamPath,
    athleteId,
    owner: authAs({ tenantID: tenantId, grants: [grant("owner", root)], name: "Olivia Owner" }),
    coach: authAs({ tenantID: tenantId, grants: [grant("coach", teamPath)], name: "Carl Coach" }),
    stranger: authAs({
      tenantID: tenantId,
      grants: [grant("coach", `${root}.u8`)],
      name: "Other Coach",
    }),
  };
}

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

/** A client over a scripted fetch with a fixed fake token (EPTS job / webhook worker tests). */
export function scriptedClient(fetch: FakeFootbar["fetch"]): FootbarClient {
  return createFootbarClient({
    fetch,
    getAccessToken: async () => "fixture-access-1",
    retry: { maxAttempts: 1 },
  });
}

export { SESSION_DETAIL, TOKEN_RESPONSE };
