import { expect, request, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";

import { API_URL } from "./env";

/*
 * A small, typed client for the Encore API, for journeys that set up or verify state without
 * the UI (and for permission checks that must not depend on what the UI hides).
 *
 * Two ways in:
 *   - `apiAs(email)`      a bearer session minted by the local-only `POST /dev/sign-in` (no
 *                         password) — a persona's own view of the API;
 *   - `LiveApi.over(ctx)` any Playwright request context, e.g. `page.context().request`, which
 *                         carries the browser's Better Auth cookies.
 * Tenant and scope are never sent as parameters: the session decides (AGENTS.md rule 10).
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** Narrow an unknown parsed JSON value to `Json` (anything else becomes undefined). */
export function toJson(v: unknown): Json | undefined {
  if (v === null || typeof v === "boolean" || typeof v === "number" || typeof v === "string")
    return v;
  if (Array.isArray(v)) return v.map((x) => toJson(x) ?? null);
  if (typeof v === "object") {
    const out: JsonObject = {};
    for (const [k, x] of Object.entries(v)) out[k] = toJson(x) ?? null;
    return out;
  }
  return undefined;
}

export const isObject = (v: Json | undefined): v is JsonObject =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Walk `keys` into a JSON value; undefined if any step is missing. */
export function dig(v: Json | undefined, ...keys: (string | number)[]): Json | undefined {
  let cur: Json | undefined = v;
  for (const k of keys) {
    if (typeof k === "number") cur = Array.isArray(cur) ? cur[k] : undefined;
    else cur = isObject(cur) ? cur[k] : undefined;
  }
  return cur;
}

export const asArray = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : []);
export const asString = (v: Json | undefined): string | undefined =>
  typeof v === "string" ? v : undefined;
export const asNumber = (v: Json | undefined): number | undefined =>
  typeof v === "number" ? v : undefined;

export interface ApiResult {
  status: number;
  ok: boolean;
  body: Json | undefined;
  /** Encore's error code (`failed_precondition`, `not_found`, …) when the call failed. */
  code: string | undefined;
  message: string | undefined;
}

export class LiveApi {
  private constructor(
    private readonly ctx: APIRequestContext,
    private readonly bearer: string | null,
  ) {}

  static over(ctx: APIRequestContext, bearer: string | null = null): LiveApi {
    return new LiveApi(ctx, bearer);
  }

  private headers(write: boolean): Record<string, string> {
    return {
      ...(this.bearer ? { Authorization: `Bearer ${this.bearer}` } : {}),
      ...(write ? { "Idempotency-Key": randomUUID() } : {}),
    };
  }

  private async finish(res: Awaited<ReturnType<APIRequestContext["fetch"]>>): Promise<ApiResult> {
    let body: Json | undefined;
    try {
      body = toJson(await res.json());
    } catch {
      body = undefined;
    }
    return {
      status: res.status(),
      ok: res.ok(),
      body,
      code: asString(dig(body, "code")),
      message: asString(dig(body, "message")),
    };
  }

  async get(path: string, query?: Record<string, string | number>): Promise<ApiResult> {
    const res = await this.ctx.get(`${API_URL}${path}`, {
      headers: this.headers(false),
      params: query,
    });
    return this.finish(res);
  }

  async send(
    method: "POST" | "PUT" | "PATCH",
    path: string,
    data: JsonObject = {},
  ): Promise<ApiResult> {
    const res = await this.ctx.fetch(`${API_URL}${path}`, {
      method,
      headers: this.headers(true),
      data,
    });
    return this.finish(res);
  }

  post(path: string, data: JsonObject = {}): Promise<ApiResult> {
    return this.send("POST", path, data);
  }

  /** A write with the key in the query (settings: `DELETE /settings/values?scope=…&key=…`). */
  async remove(path: string, query?: Record<string, string | number>): Promise<ApiResult> {
    const res = await this.ctx.fetch(`${API_URL}${path}`, {
      method: "DELETE",
      headers: this.headers(true),
      params: query,
    });
    return this.finish(res);
  }
}

/** Throws a readable error unless the call succeeded; returns the body. */
export function expectOk(r: ApiResult, what: string): Json {
  expect(r.ok, `${what}: ${r.status} ${r.code ?? ""} ${r.message ?? ""}`).toBe(true);
  return r.body ?? null;
}

export interface Session {
  api: LiveApi;
  email: string;
  /** The academy the session is acting in (public id), once one is active. */
  tenantId: string | null;
  dispose: () => Promise<void>;
}

/** The demo accounts the backend's local-only listing says are seeded (emails, lower-cased). */
export async function listedDemoEmails(): Promise<string[]> {
  const ctx = await request.newContext();
  try {
    const r = await LiveApi.over(ctx).get("/dev/demo-accounts");
    if (!r.ok) return [];
    return asArray(dig(r.body, "accounts"))
      .map((a) => asString(dig(a, "email")))
      .filter((e): e is string => e !== undefined);
  } finally {
    await ctx.dispose();
  }
}

/**
 * A bearer session for a seeded account (local backend only). `academy` selects which of the
 * account's academies is active, by display name — a hint the server checks against memberships.
 */
export async function apiAs(email: string, academy?: string): Promise<Session> {
  const anon = await request.newContext();
  // Counts as signed in with a second factor (local only), as the money moments need (row 20.7).
  const minted = await LiveApi.over(anon).post("/dev/sign-in", { email, secondFactor: true });
  await anon.dispose();
  const token = asString(dig(expectOk(minted, `dev sign-in as ${email}`), "token"));
  expect(token, `a session token for ${email}`).toBeTruthy();

  const ctx = await request.newContext();
  const api = LiveApi.over(ctx, token ?? null);
  const me = expectOk(await api.get("/identity/me"), `/identity/me for ${email}`);
  const memberships = asArray(dig(me, "memberships"));
  let tenantId = asString(dig(me, "activeTenantId")) ?? null;

  const wanted = academy
    ? memberships.find((m) => asString(dig(m, "tenant", "name")) === academy)
    : tenantId
      ? undefined
      : memberships[0];
  const wantedId = wanted ? asString(dig(wanted, "tenant", "id")) : undefined;
  if (academy) expect(wantedId, `${email} is a member of ${academy}`).toBeTruthy();
  if (wantedId && wantedId !== tenantId) {
    expectOk(
      await api.post("/identity/switch-tenant", { tenantId: wantedId }),
      `switch ${email} to ${academy ?? wantedId}`,
    );
    tenantId = wantedId;
  }
  return { api, email, tenantId, dispose: () => ctx.dispose() };
}
