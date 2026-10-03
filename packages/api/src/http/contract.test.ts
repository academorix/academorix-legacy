import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { createFixtureClient } from "../fixtures";
import { createHttpClient } from "./client";
import { PERSONA_EMAIL, SCENARIOS } from "./contract-scenarios";
import { replayFetch, type Recording } from "./recording";

/*
 * Fixture ↔ http contract test. Each scenario (`contract-scenarios.ts`) runs twice:
 *
 *   - against the fixture adapter, signed in as the scenario's demo person;
 *   - against the http adapter (routes, composition, unwrapping — the real code path), whose
 *     fetch replays what the real backend answered when `smoke:http --record` last ran.
 *
 * Every field the fixture returns must exist over http with the same kind of value (string,
 * number, boolean, array, object); null on either side, or an empty array, proves nothing and
 * is skipped. Extra wire fields are fine. So the fixture and the backend can't drift apart
 * silently: a backend change shows up when the recordings are refreshed, a contract / fixture
 * change shows up immediately.
 *
 * Refresh the recordings after a backend change:  pnpm --filter @academorix/api smoke:http --record
 */

const here = dirname(fileURLToPath(import.meta.url));
const recorded = (name: string) => resolve(here, "__recorded__", `${name}.json`);
const noSleep = { sleep: async () => undefined, random: () => 0.5 };

type Shape =
  | { k: "null" }
  | { k: "string" | "number" | "boolean" }
  | { k: "array"; of: Shape }
  | { k: "object"; keys: Map<string, { shape: Shape; optional: boolean }> }
  | { k: "mixed" };

function shapeOf(v: unknown): Shape {
  if (v === null || v === undefined) return { k: "null" };
  if (Array.isArray(v)) return { k: "array", of: v.map(shapeOf).reduce(merge, { k: "null" }) };
  if (typeof v === "object") {
    const keys = new Map<string, { shape: Shape; optional: boolean }>();
    for (const [key, x] of Object.entries(v))
      if (x !== undefined) keys.set(key, { shape: shapeOf(x), optional: false });
    return { k: "object", keys };
  }
  const t = typeof v;
  return t === "string" || t === "number" || t === "boolean" ? { k: t } : { k: "mixed" };
}

/** The union of two shapes (list elements): a key some elements lack becomes optional. */
function merge(a: Shape, b: Shape): Shape {
  if (a.k === "null") return b;
  if (b.k === "null") return a;
  if (a.k === "array" && b.k === "array") return { k: "array", of: merge(a.of, b.of) };
  if (a.k === "object" && b.k === "object") {
    const keys = new Map<string, { shape: Shape; optional: boolean }>();
    for (const key of new Set([...a.keys.keys(), ...b.keys.keys()])) {
      const x = a.keys.get(key);
      const y = b.keys.get(key);
      keys.set(key, {
        shape: x && y ? merge(x.shape, y.shape) : (x ?? y)!.shape,
        optional: !x || !y || x.optional || y.optional,
      });
    }
    return { k: "object", keys };
  }
  return a.k === b.k ? a : { k: "mixed" };
}

/**
 * Objects keyed by data rather than by the contract — compared as "an object", not key by key:
 * settings values (page-specific keys the two worlds fill differently) and an enrollment's
 * skill-card `attributes` (keys come from the sport's attribute set and what a coach recorded),
 * a team test board's `cells` (keyed by the team's battery — its sport and age group), and the
 * finance overview's `branchNames` (keyed by the academy's branch ids).
 */
const OPEN_RECORDS = (path: string) =>
  path === "scopeSettings" ||
  path.endsWith(".attributes") ||
  path.endsWith(".cells") ||
  path.endsWith(".branchNames");

/** Where the http shape fails to cover the fixture's: `path: problem` lines. */
function drift(fx: Shape, http: Shape, path: string): string[] {
  if (fx.k === "null" || http.k === "null" || fx.k === "mixed" || http.k === "mixed") return [];
  if (fx.k !== http.k) return [`${path}: fixture ${fx.k}, http ${http.k}`];
  if (fx.k === "array" && http.k === "array") return drift(fx.of, http.of, `${path}[]`);
  if (fx.k === "object" && http.k === "object") {
    if (OPEN_RECORDS(path)) return [];
    const out: string[] = [];
    for (const [key, f] of fx.keys) {
      const h = http.keys.get(key);
      if (!h) {
        if (!f.optional) out.push(`${path}.${key}: missing over http`);
        continue;
      }
      out.push(...drift(f.shape, h.shape, `${path}.${key}`));
    }
    return out;
  }
  return [];
}

describe("fixture ↔ http contract (recorded backend)", () => {
  for (const sc of SCENARIOS) {
    const file = recorded(sc.name);
    it.skipIf(!existsSync(file))(`${sc.name}: same shapes on both adapters`, async () => {
      const rec = JSON.parse(readFileSync(file, "utf8")) as Recording;

      const fixture = createFixtureClient({ latencyMs: 0 });
      await fixture.signIn({ email: PERSONA_EMAIL[sc.persona] });
      const fx = await sc.run(fixture, { now: Date.now() });

      const http = createHttpClient({
        baseURL: "http://recorded.test",
        auth: { kind: "bearer", token: async () => "recorded" },
        fetch: replayFetch(rec),
        fixture: createFixtureClient({ latencyMs: 0 }),
        retry: noSleep,
        now: () => rec.now,
      });
      const hx = await sc.run(http, { now: rec.now });

      for (const method of Object.keys(fx)) {
        expect(http.backing[method], `${method} is served over http`).toBe("http");
        expect(drift(shapeOf(fx[method]), shapeOf(hx[method]), method)).toEqual([]);
      }
    });
  }

  it("the drift check catches a missing or retyped field", () => {
    const fx = shapeOf({ a: 1, b: [{ c: "x", d: true }], e: null });
    expect(drift(fx, shapeOf({ a: 1, b: [{ c: "y", d: true }], e: "z", extra: 1 }), "m")).toEqual(
      [],
    );
    // A contract field the fixture fills with null must still be on the wire (as null).
    expect(drift(fx, shapeOf({ a: "1", b: [{ c: "y" }] }), "m")).toEqual([
      "m.a: fixture number, http string",
      "m.b[].d: missing over http",
      "m.e: missing over http",
    ]);
  });
});
