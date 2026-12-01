import { readFileSync } from "node:fs";

import type { ApiClient, ApiResponse } from "./support/api-client";
import { denied } from "./support/denylist";
import { gapKey, isRuntimeRejection, parseBaseline } from "./support/error-code";
import { API_URL, sweepServices, sweepWrites, writeBaseline } from "./support/env";
import { expect, test } from "./support/fixtures";
import { BASELINE_PATH, record, type Finding, type Severity } from "./support/findings";
import { type Endpoint, isWrite, label, loadInventory, primaryMethod } from "./support/inventory";
import { build, malformedVariants, pickId, type Built } from "./support/synth";
import { validate } from "./support/validate";

/*
 * Generated sweeps over apps/academorix/journeys/src/__tests__/api/inventory.json, one test per endpoint (tag @sweep):
 *   [auth]      no credentials / a bad token -> 401 or 403, never 5xx and never data
 *   [malformed] invalid input as the owner -> 4xx with a stable code, never 5xx
 *   [valid]     a schema-valid request as the owner -> not 5xx; 2xx matches the response schema
 *   [tenant]    GET-by-id: the other academy's owner asks for Elite's id -> 404, never data
 * Every unexpected result is recorded (support/findings.ts); the reporter writes FINDINGS.md.
 * Endpoints in support/denylist.ts are skipped by the synthesized-request sweeps only.
 *
 * "Stable code" is the service's own code in `details.fields[{ field: "code" }]`
 * (support/error-code.ts), not Encore's coarse top-level code, which every error has. A 4xx without
 * one fails unless it is listed in stable-code-baseline.json (then it is still reported, as known);
 * the Encore runtime's own refusals (request decoding, a plain GET to a streaming endpoint, an
 * empty-body refusal of an oversized request line) are not counted: no handler ran.
 * API_SWEEP_BASELINE=write accepts every gap and rewrites the baseline from the run.
 */
const inventory = loadInventory();
const exposed = inventory.endpoints.filter(
  (e) => e.expose && !e.raw && (!sweepServices || sweepServices.includes(e.service)),
);
const authed = exposed.filter((e) => e.auth);
const eligible = (e: Endpoint) => (sweepWrites || !isWrite(e)) && !denied(e);

const rejected = (s: number) => s >= 400 && s < 500;

const baseline = parseBaseline(
  (() => {
    try {
      return readFileSync(BASELINE_PATH, "utf8");
    } catch {
      return null;
    }
  })(),
);

/** A refusal the service should have named: 4xx (not a size / rate limit), no stable code. */
const missingCode = (res: ApiResponse) =>
  rejected(res.status) &&
  ![413, 414, 429].includes(res.status) &&
  !res.errorCode &&
  !isRuntimeRejection(res.json);

interface Ctx {
  e: Endpoint;
  persona: string;
  check: string;
}

function note(
  c: Ctx,
  severity: Severity,
  summary: string,
  built: Built,
  res: ApiResponse,
  notes: string[],
): void {
  record({
    severity,
    check: c.check,
    service: c.e.service,
    endpoint: c.e.endpoint,
    method: primaryMethod(c.e),
    path: c.e.path,
    persona: c.persona,
    summary,
    request: {
      query: built.opts.query,
      body: built.opts.rawBody ?? built.opts.body,
      headers: built.opts.headers,
    },
    res,
    source: c.e.source,
  } satisfies Omit<Finding, "response" | "traceId"> & { res: ApiResponse });
  notes.push(`[${severity}] ${summary} (${res.status} ${res.code ?? ""})`);
}

/** Record a 4xx without a stable code: a failure unless the baseline lists it. */
function noteGap(c: Ctx, variant: string, built: Built, res: ApiResponse, notes: string[]): void {
  const gap = gapKey({
    service: c.e.service,
    method: primaryMethod(c.e),
    path: c.e.path,
    check: c.check,
    variant,
  });
  const known = writeBaseline || baseline.has(gap);
  const summary = `4xx without a stable error code${variant === "valid" ? "" : ` (${variant})`}`;
  record({
    severity: "schema-gap",
    check: c.check,
    service: c.e.service,
    endpoint: c.e.endpoint,
    method: primaryMethod(c.e),
    path: c.e.path,
    persona: c.persona,
    summary: known ? `${summary} [known]` : summary,
    request: {
      query: built.opts.query,
      body: built.opts.rawBody ?? built.opts.body,
      headers: built.opts.headers,
    },
    res,
    source: c.e.source,
    gap,
    known,
  });
  if (!known)
    notes.push(
      `[schema-gap] ${summary} (${res.status} ${res.code ?? ""}); not in stable-code-baseline.json`,
    );
}

async function send(client: ApiClient, e: Endpoint, b: Built): Promise<ApiResponse> {
  return client.call(primaryMethod(e) as Parameters<ApiClient["call"]>[0], b.path, b.opts);
}

const by = (list: Endpoint[]) => [...new Set(list.map((e) => e.service))].sort();

for (const service of by(authed)) {
  const mine = (list: Endpoint[]) => list.filter((e) => e.service === service);

  test.describe(`sweep ${service}`, () => {
    // ---- a) auth --------------------------------------------------------------------------
    for (const e of mine(authed)) {
      test(
        `[auth] ${label(e)} -> 401/403 without credentials`,
        { tag: "@sweep" },
        async ({ anon, ids }) => {
          const c: Ctx = { e, persona: "anonymous", check: "auth" };
          const notes: string[] = [];
          const b = build(e, ids);
          const bad = `sentinel-badtoken-${"ab12cd34"}-never-printed`;
          for (const [persona, headers] of [
            ["anonymous", {}],
            ["bad-bearer", { Authorization: `Bearer ${bad}` }],
          ] as const) {
            const built: Built = {
              ...b,
              opts: { ...b.opts, headers: { ...b.opts.headers, ...headers } },
            };
            const res = await send(anon, e, built);
            const cc = { ...c, persona };
            if (res.status >= 500)
              note(cc, "5xx", "server error without credentials", built, res, notes);
            else if (res.status !== 401 && res.status !== 403 && res.status !== 429)
              note(
                cc,
                "wrong-status",
                `auth:true endpoint answered ${res.status} without valid credentials`,
                built,
                res,
                notes,
              );
          }
          expect(notes, notes.join("\n")).toEqual([]);
        },
      );
    }

    // ---- b) malformed ---------------------------------------------------------------------
    for (const e of mine(authed).filter(eligible)) {
      test(
        `[malformed] ${label(e)} -> 4xx, never 5xx`,
        { tag: "@sweep" },
        async ({ sweepOwner, ids }) => {
          const variants = malformedVariants(e, ids);
          test.skip(variants.length === 0, "no input to corrupt");
          const c: Ctx = { e, persona: "owner", check: "malformed" };
          const notes: string[] = [];
          for (const v of variants) {
            const res = await send(sweepOwner, e, v.built);
            const what = `${v.name}`;
            if (res.status >= 500) note(c, "5xx", `server error on ${what}`, v.built, res, notes);
            else if (res.ok && v.mustReject)
              note(c, "wrong-status", `accepted invalid input (${what})`, v.built, res, notes);
            else if (missingCode(res)) noteGap(c, what, v.built, res, notes);
          }
          expect(notes, notes.join("\n")).toEqual([]);
        },
      );
    }

    // ---- c) valid -------------------------------------------------------------------------
    for (const e of mine(authed).filter(eligible)) {
      test(`[valid] ${label(e)} -> no 5xx`, { tag: "@sweep" }, async ({ sweepOwner, ids }) => {
        const c: Ctx = { e, persona: "owner", check: "valid" };
        const notes: string[] = [];
        const built = build(e, ids);
        const res = await send(sweepOwner, e, built);
        if (res.status >= 500)
          note(c, "5xx", "server error on a schema-valid request", built, res, notes);
        else if (missingCode(res)) noteGap(c, "valid", built, res, notes);
        else if (res.ok && e.response) {
          const problems = validate(e.response, res.json);
          if (problems.length)
            note(
              c,
              "schema-gap",
              `response differs from its declared type: ${problems.slice(0, 5).join("; ")}`,
              built,
              res,
              notes,
            );
        }
        expect(notes, notes.join("\n")).toEqual([]);
      });
    }

    // ---- d) cross-tenant GET-by-id --------------------------------------------------------
    for (const e of mine(authed).filter(
      (x) => primaryMethod(x) === "GET" && x.pathParams.length > 0 && !denied(x),
    )) {
      test(
        `[tenant] ${label(e)} -> 404 from another academy`,
        { tag: "@sweep" },
        async ({ sweepOwner, tenantB, ids }) => {
          const missing = e.pathParams.filter((p) => pickId(p, ids) === undefined);
          test.skip(
            missing.length > 0,
            `no seeded id for ${missing.join(", ")} (see harvest.setup.ts)`,
          );
          const c: Ctx = { e, persona: "tenant-b-owner", check: "cross-tenant" };
          const notes: string[] = [];
          const built = build(e, ids);
          const own = await send(sweepOwner, e, built);
          test.skip(
            !own.ok,
            `the seeded id does not fit this endpoint in tenant A (${own.status})`,
          );
          const res = await send(tenantB, e, built);
          if (res.status >= 500)
            note(c, "5xx", "server error on a cross-tenant read", built, res, notes);
          else if (res.ok)
            note(c, "isolation", "another academy read tenant A's record", built, res, notes);
          else if (res.status !== 404 && res.status !== 429)
            note(
              c,
              "wrong-status",
              `cross-tenant miss answered ${res.status}, expected 404 (no existence leak)`,
              built,
              res,
              notes,
            );
          expect(notes, notes.join("\n")).toEqual([]);
        },
      );
    }
  });
}

test("inventory is loaded", { tag: "@sweep" }, () => {
  expect(
    inventory.total,
    `inventory.json is empty (${API_URL}); run pnpm academorix api inventory`,
  ).toBeGreaterThan(0);
});
