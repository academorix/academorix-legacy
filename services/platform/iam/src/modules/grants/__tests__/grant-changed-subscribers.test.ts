/**
 * @file grant-changed-subscribers.test.ts
 * @description The loud registration test for `iam.grant-changed` (ACA-2929). Encore finds a
 * subscription by reading the source of its service, and `encore test` delivers only to the ones
 * a suite loads, so this pins, from the source:
 *
 *   exactly the four subscriptions of GRANT_CHANGED_SUBSCRIBERS exist on grantChanged, each the
 *   named export of its listed file, inside its own service (its nearest encore.service.ts) · the
 *   topic is declared once · every publish goes through iam's outbox (no direct publish, no
 *   `publishGrant`) · every iam file that gives or revokes a grant stages the event · the Encore
 *   suites that wait on a subscriber load them all (`loadGrantChangedSubscribers`) · the message
 *   builder's shape and dedupe key.
 *
 * Purpose: a subscription renamed, moved, dropped or left unloaded fails here, by name, on any
 * runner (no Encore runtime needed), instead of a 30-second timeout in an Encore suite.
 * Boundary: reads files under services/ only; imports pure modules only.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-2929 (CTO addendum: all four subscriptions).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

import { GRANT_CHANGED_SUBSCRIBERS } from "../actions/grant-changed-subscribers";
import { grantChangedMessage } from "../actions/grant-message";

const SERVICES = join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
const SKIP = new Set(["node_modules", "encore.gen", ".encore", "dist"]);

/** Every non-test .ts file under services/, as [path from services/, text]. */
function sources(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts"))
        out.push([relative(SERVICES, p).split(sep).join("/"), readFileSync(p, "utf8")]);
    }
  };
  walk(SERVICES);
  return out;
}

const ALL = sources();
const read = (rel: string) => readFileSync(join(SERVICES, rel), "utf8");

/** The nearest folder at or above `rel`'s folder that holds an encore.service.ts. */
function serviceOf(rel: string): string | null {
  let d = dirname(join(SERVICES, rel));
  while (d.startsWith(SERVICES) && d !== SERVICES) {
    if (existsSync(join(d, "encore.service.ts"))) return relative(SERVICES, d).split(sep).join("/");
    d = dirname(d);
  }
  return null;
}

const SUBSCRIPTION = /new\s+Subscription\(\s*grantChanged\s*,\s*"([^"]+)"/g;

describe("iam.grant-changed: its four subscriptions (ACA-2929)", () => {
  it("exactly the listed subscriptions exist on grantChanged, each in its listed file", () => {
    const found = ALL.flatMap(([file, text]) =>
      [...text.matchAll(SUBSCRIPTION)].map((m) => ({ name: m[1], file })),
    ).sort((a, b) => a.name!.localeCompare(b.name!));
    const want = GRANT_CHANGED_SUBSCRIBERS.map((s) => ({ name: s.name, file: s.file })).sort(
      (a, b) => a.name.localeCompare(b.name),
    );
    expect(
      found,
      "grant-changed subscriptions in the source vs grant-changed-subscribers.ts",
    ).toEqual(want);
  });

  for (const s of GRANT_CHANGED_SUBSCRIBERS)
    it(`${s.name}: the export ${s.exportName} of ${s.file}, inside the ${s.service} service`, () => {
      const text = read(s.file);
      expect(
        new RegExp(
          `export const ${s.exportName}\\s*=\\s*new\\s+Subscription\\(\\s*grantChanged\\s*,\\s*"${s.name}"`,
        ).test(text),
        `${s.file} must export ${s.exportName} = new Subscription(grantChanged, "${s.name}", …)`,
      ).toBe(true);
      expect(serviceOf(s.file), `${s.file} must sit in the ${s.service} service`).toBe(s.service);
      // A handler, never a bare subscription: each passes one.
      expect(text).toMatch(new RegExp(`"${s.name}"\\s*,\\s*\\{[\\s\\S]{0,200}handler`));
    });

  it("the topic is declared once, in iam's events.ts", () => {
    const topics = ALL.filter(([, t]) => /new\s+Topic<GrantChangedV1>\(\s*"grant-changed"/.test(t));
    expect(topics.map(([f]) => f)).toEqual([
      "platform/iam/src/modules/grants/events/events.event.ts",
    ]);
  });

  it("every publish goes through iam's outbox: no direct publish and no publishGrant left", () => {
    const direct = ALL.filter(([, t]) => /grantChanged\.publish\(/.test(t)).map(([f]) => f);
    expect(direct).toEqual(["platform/iam/src/modules/grants/actions/grant-outbox.ts"]);
    expect(ALL.filter(([, t]) => /\bpublishGrant\(/.test(t)).map(([f]) => f)).toEqual([]);
  });

  it("every iam file that gives or revokes a grant stages its event in the same file", () => {
    const writes =
      /em\.create\(GrantRow|INSERT INTO grants|\.revokedAt = (?!null)|SET revoked_at = /;
    const writers = ALL.filter(
      ([f, t]) => f.startsWith("platform/iam/") && !f.endsWith("-testing.ts") && writes.test(t),
    );
    expect(writers.length).toBeGreaterThanOrEqual(8);
    for (const [f, t] of writers)
      expect(t.includes("stageGrantChange("), `${f} writes grants but stages no event`).toBe(true);
  });

  it("the Encore suites that wait on a subscriber load all four first", () => {
    for (const f of [
      "platform/iam/src/modules/grants/__tests__/dsl-drawer.test.ts",
      "platform/iam/src/modules/grants/__tests__/grant-changed-delivery.test.ts",
    ])
      expect(read(f), f).toMatch(/await loadGrantChangedSubscribers\(\)/);
  });
});

describe("grantChangedMessage (pure)", () => {
  it("ids, the role, the path and a dedupe key stable per grant and kind", () => {
    const at = new Date("2026-11-30T20:00:00.000Z");
    const g = { id: "grant_1", subjectUserId: "usr_1", role: "dsl", scopePath: "root" };
    expect(grantChangedMessage("ten_1", "given", g, at)).toEqual({
      version: 1,
      dedupeKey: "grant.given:grant_1",
      tenantId: "ten_1",
      kind: "given",
      grantId: "grant_1",
      userId: "usr_1",
      role: "dsl",
      permission: null,
      scopePath: "root",
      occurredAt: "2026-11-30T20:00:00.000Z",
    });
    expect(grantChangedMessage("ten_1", "revoked", g, at).dedupeKey).toBe("grant.revoked:grant_1");
    // A permission grant carries the permission and no role.
    expect(
      grantChangedMessage("ten_1", "given", { ...g, role: undefined, permission: "x.y" }, at),
    ).toMatchObject({ role: null, permission: "x.y" });
  });
});
