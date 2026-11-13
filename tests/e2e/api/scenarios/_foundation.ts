import { expect } from "@playwright/test";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { record, safeBody, safePath, scrub, type Severity } from "../support/findings";
import { PERSONA_KEYS, type PersonaKey } from "../support/personas";

/*
 * Local helpers for the identity / iam / tenancy / config / settings scenarios. Kept beside the
 * specs (not in support/) so no shared helper changes. `want` is the one assertion: when the
 * response is not what the scenario expects it appends a finding to the report (harness
 * findings.ts) and then fails the test with the same expectation, so the run is red AND the
 * FINDINGS.md lists it.
 */

export type Match = "2xx" | "4xx" | "denied" | number | readonly number[];

export interface Ctx {
  service: string;
  /** The Encore endpoint name (inventory.json `endpoint`). */
  endpoint: string;
  persona?: string;
  request?: { query?: unknown; body?: unknown };
  /** Severity when the status is a 4xx/2xx mismatch (a 5xx is always "5xx"). */
  severity?: Severity;
}

const label = (m: Match): string =>
  m === "denied"
    ? "401/403/404"
    : typeof m === "string"
      ? m
      : typeof m === "number"
        ? String(m)
        : m.join("/");

function passes(status: number, m: Match): boolean {
  if (m === "2xx") return status >= 200 && status < 300;
  if (m === "4xx") return status >= 400 && status < 500;
  if (m === "denied") return status === 401 || status === 403 || status === 404;
  return typeof m === "number" ? status === m : m.includes(status);
}

/** Assert `res` matches; record a finding first when it does not. Returns `res`. */
export function want(res: ApiResponse, m: Match, ctx: Ctx, why: string): ApiResponse {
  const ok = passes(res.status, m);
  if (!ok)
    record({
      severity: res.status >= 500 ? "5xx" : (ctx.severity ?? "wrong-status"),
      check: "scenario",
      service: ctx.service,
      endpoint: ctx.endpoint,
      method: res.method,
      path: res.path,
      persona: ctx.persona ?? "?",
      summary: `${why}: expected ${label(m)}, got ${res.status} ${res.code ?? ""}`.trim(),
      request: ctx.request ?? {},
      res,
    });
  expect(
    ok,
    scrub(
      `${why}: ${res.method} ${safePath(res.path)} expected ${label(m)}, got ${res.status} ${res.code ?? ""} ${res.message ?? safeBody(res.text, 160)}`,
    ),
  ).toBe(true);
  return res;
}

/** A check on a response body that is not a status (shape, visibility); same finding path. */
export function expectThat(
  res: ApiResponse,
  condition: boolean,
  ctx: Ctx,
  summary: string,
  severity: Severity = "schema-gap",
): void {
  if (!condition)
    record({
      severity,
      check: "scenario",
      service: ctx.service,
      endpoint: ctx.endpoint,
      method: res.method,
      path: res.path,
      persona: ctx.persona ?? "?",
      summary,
      request: ctx.request ?? {},
      res,
    });
  expect(
    condition,
    scrub(`${summary} (${res.method} ${safePath(res.path)} -> ${res.status})`),
  ).toBe(true);
}

export const ALL_PERSONAS: readonly PersonaKey[] = PERSONA_KEYS;

export const rec = (v: unknown): Record<string, unknown> => asRecord(v);
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Run `call` as every persona; those in `allowed` must succeed, the rest must be refused. */
export async function roleMatrix(
  as: (p: PersonaKey) => Promise<ApiClient>,
  allowed: readonly PersonaKey[],
  call: (c: ApiClient, p: PersonaKey) => Promise<ApiResponse>,
  ctx: Omit<Ctx, "persona">,
  what: string,
): Promise<void> {
  for (const p of ALL_PERSONAS) {
    const res = await call(await as(p), p);
    if (allowed.includes(p)) want(res, "2xx", { ...ctx, persona: p }, `${what}: ${p} is allowed`);
    else want(res, [403, 404], { ...ctx, persona: p }, `${what}: ${p} is refused`);
  }
}

/** Every persona in `refused` gets 403/404 (never 5xx, never 2xx). For writes: nothing is created. */
export async function denyMatrix(
  as: (p: PersonaKey) => Promise<ApiClient>,
  refused: readonly PersonaKey[],
  call: (c: ApiClient, p: PersonaKey) => Promise<ApiResponse>,
  ctx: Omit<Ctx, "persona">,
  what: string,
): Promise<void> {
  for (const p of refused)
    want(
      await call(await as(p), p),
      [403, 404],
      { ...ctx, persona: p },
      `${what}: ${p} is refused`,
    );
}

export const minus = (drop: readonly PersonaKey[]): PersonaKey[] =>
  ALL_PERSONAS.filter((p) => !drop.includes(p));

/** A plan limit is a legitimate refusal, not a bug: the scenario then skips. */
export const isPlanCap = (r: ApiResponse): boolean =>
  r.status >= 400 &&
  r.status < 500 &&
  (r.code === "resource_exhausted" || /plan|upgrade|limit|trial/i.test(r.message ?? ""));

/** An id with its last character changed: well formed, names nothing. */
export const missingId = (id: string): string =>
  `${id.slice(0, -1)}${id.endsWith("0") ? "1" : "0"}`;
