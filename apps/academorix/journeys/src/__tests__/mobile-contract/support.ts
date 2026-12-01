import { expect, request, test } from "@playwright/test";

import {
  asRecord,
  type ApiClient,
  type ApiResponse,
  type QueryValue,
} from "../api/support/api-client";
import { API_URL, ELITE, isLocalApi } from "../api/support/env";
import { loadInventory, type Endpoint } from "../api/support/inventory";
import { sessionFor, signInAs, type Session } from "../api/support/personas";
import { validate } from "../api/support/validate";

/*
 * Spec 050 tasks 10.1–10.3: the mobile app's read contract, per persona, without a browser.
 *
 * Sign-in: locally the dev-only POST /dev/sign-in mints a session; anywhere else (staging,
 * `E2E_API_URL`) the demo password from ACADEMORIX_DEMO_PASSWORD goes through Better Auth's
 * POST /auth/sign-in/email (the bearer plugin answers with `set-auth-token`). Tenant is switched
 * through identity, never sent as a parameter.
 */

/** The three mobile journey personas (design §"Persona Accounts"; demo-accounts.ts). */
export const MOBILE = {
  sara: "sara@elite.academy", // guardian of Adam + Layla
  lina: "lina@elite.academy", // head coach, Advanced Swim Squad
  zain: "zain@student.elite.academy", // athlete, 15
  /** A second family (Yousef's dad) for the cross-family negatives. */
  omar: "omar@elite.academy",
} as const;

const DAY_MS = 86_400_000;

/** A session for `email` in Elite: dev sign-in locally, the demo password elsewhere. */
export async function mobileSignIn(email: string): Promise<Session> {
  if (isLocalApi) return signInAs(email, ELITE);
  const password = process.env.ACADEMORIX_DEMO_PASSWORD;
  test.skip(!password, "remote API: export ACADEMORIX_DEMO_PASSWORD (never committed)");
  const anon = await request.newContext({ baseURL: API_URL });
  const res = await anon.post("/auth/sign-in/email", {
    data: { email, password },
    failOnStatusCode: false,
  });
  const token =
    res.headers()["set-auth-token"] ?? asRecord(await res.json().catch(() => ({}))).token;
  await anon.dispose();
  if (typeof token !== "string" || !token)
    throw new Error(`password sign-in as ${email} failed (${res.status()}): is the env seeded?`);
  return sessionFor(email, token, ELITE);
}

const byRoute = new Map<string, Endpoint>();
function endpoint(route: string): Endpoint {
  if (byRoute.size === 0)
    for (const e of loadInventory().endpoints)
      for (const m of e.methods) byRoute.set(`${m === "*" ? "GET" : m} ${e.path}`, e);
  const e = byRoute.get(route);
  if (!e)
    throw new Error(
      `${route} is not in apps/academorix/journeys/src/__tests__/api/inventory.json (pnpm academorix api inventory)`,
    );
  return e;
}

/** The read window the mobile schedule screens use: a week either side of today. */
export function week(now = Date.now()): { from: string; to: string } {
  return {
    from: new Date(now - 7 * DAY_MS).toISOString(),
    to: new Date(now + 8 * DAY_MS).toISOString(),
  };
}

/**
 * Call one read endpoint (`"GET /path/:id"`) as `client`, assert 200 and that the body fits the
 * endpoint's response type (the generated inventory schema), and return the body. A module that
 * is off answers `unimplemented`: the test skips with the reason instead of failing.
 */
export async function read(
  client: ApiClient,
  route: string,
  params: Record<string, string> = {},
  query?: Record<string, QueryValue | undefined>,
): Promise<Record<string, unknown>> {
  const e = endpoint(route);
  const path = e.path.replace(/:(\w+)/g, (_, k: string) => {
    const v = params[k];
    if (!v) throw new Error(`${route}: missing path param ${k}`);
    return encodeURIComponent(v);
  });
  const res = await client.get(path, { query });
  test.skip(res.code === "unimplemented", `${route}: module off in this build (${res.message})`);
  expect(
    res.status,
    `${route} as ${client.label}: ${res.status} ${res.code ?? ""} ${res.message ?? ""}`,
  ).toBe(200);
  expect(validate(e.response, res.json), `${route}: response does not fit its type`).toEqual([]);
  return asRecord(res.json);
}

/** A refused read: `not_found` (or one of `codes`), never 2xx, never 5xx. */
export function expectRefused(res: ApiResponse, codes: readonly string[] = ["not_found"]): void {
  expect(res.ok, `${res.path} must be refused, got ${res.status}`).toBe(false);
  expect(codes, `${res.path}: ${res.status} ${res.code ?? ""} ${res.message ?? ""}`).toContain(
    res.code,
  );
}

export const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.map(asRecord) : [];

/** The reads every signed-in persona's Me / Family tab and root make (`/x/me`, `/`). */
export async function sharedReads(client: ApiClient): Promise<Record<string, unknown>> {
  const me = await read(client, "GET /identity/me");
  expect(me.activeTenantId, "an active academy").toEqual(expect.any(String));
  for (const route of [
    "GET /identity/me/security",
    "GET /onboarding/summary",
    "GET /onboarding/sample",
    "GET /notifications/announcements",
    "GET /notifications/counts",
    "GET /notifications/preferences",
    "GET /messages",
    "GET /documents/mine",
    "GET /tenancy/my-teams",
    "GET /tenancy/tenant-context",
    "GET /people/family",
    "GET /commerce/family",
  ])
    await read(client, route);
  await read(client, "GET /events", {}, week());
  return me;
}

/** The per-athlete reads behind progress / pickup screens (`/x/progress`, `/safety/pickup/…`). */
export async function athleteReads(client: ApiClient, athleteId: string): Promise<void> {
  const p = { athleteId };
  await read(client, "GET /people/athletes/:id/profile", { id: athleteId });
  await read(client, "GET /development/athletes/:athleteId/goals", p);
  await read(client, "GET /development/athletes/:athleteId/performance", p);
  await read(client, "GET /development/athletes/:athleteId/card-extras", p);
  await read(client, "GET /wearables/footbar/status/:athleteId", p);
  await read(client, "GET /development/awards", {}, { athleteId });
  await read(client, "GET /competition/fixtures");
}
