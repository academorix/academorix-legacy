import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { FixtureRuntime, type StorageLike } from "../core/fixture/runtime";
import { OVERSIGHT_DOMAINS, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

/*
 * The registries of the package agree with the adapter: every call the fixture implements is
 * mapped to a domain the switches know, every write is listed, every listed call exists. And the
 * demo's reset forgets every domain's writes (one state, cleared whole).
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `registry-test-${(n += 1)}`;
})();

describe.each(AUTHORITIES)("registries (%s)", (authorityId) => {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const calls = Object.keys(api).filter((k) => k !== "demo" && k !== "buildSignInRedirect");

  it("maps every call of the adapter to a domain", () => {
    const unmapped = calls.filter((c) => !(c in OVERSIGHT_METHOD_DOMAINS));
    expect(unmapped).toEqual([]);
  });

  it("maps no call the adapter does not have, and only to a known domain", () => {
    const mapped = Object.keys(OVERSIGHT_METHOD_DOMAINS);
    expect(mapped.filter((m) => !calls.includes(m))).toEqual([]);
    const domains = new Set<string>(OVERSIGHT_DOMAINS);
    const unknown = Object.entries(OVERSIGHT_METHOD_DOMAINS).filter(([, d]) => !domains.has(d));
    expect(unknown).toEqual([]);
  });

  it("gives every domain at least one call", () => {
    const used = new Set<string>(Object.values(OVERSIGHT_METHOD_DOMAINS));
    expect(OVERSIGHT_DOMAINS.filter((d) => !used.has(d))).toEqual([]);
  });

  it("lists only calls that exist as writes, each once", () => {
    expect(OVERSIGHT_WRITES.filter((w) => !calls.includes(w))).toEqual([]);
    expect(new Set(OVERSIGHT_WRITES).size).toBe(OVERSIGHT_WRITES.length);
  });

  it("keeps a read out of the writes", () => {
    expect(OVERSIGHT_WRITES.filter((w) => /^(get|list|search)[A-Z]/.test(w))).toEqual([]);
  });
});

describe("the demo reset", () => {
  const memory = (): StorageLike & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k),
    };
  };

  it.each(AUTHORITIES)("returns every kept write of %s to the fresh state", async (authorityId) => {
    const storage = memory();
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId, storage });
    const demo = api.demo!;
    const fresh = JSON.stringify(
      new FixtureRuntime({ latencyMs: 0, authorityId, storage: null }).state,
    );

    const officials = await demo.listDemoOfficials();
    const licensing = officials.find((o) => o.role === "head_of_licensing")!;
    await demo.signInAs({ officialId: licensing.id, idempotencyKey: key() });
    for (const show of [
      "firstRun",
      "safeguardingWithoutTriage",
      "registerBeforeFirstCycle",
      "brandNotPublished",
      "betaGate",
      "connectionLost",
    ] as const)
      await demo.setDemoShow({ show, on: true, idempotencyKey: key() });
    const stored = [...storage.map.values()][0]!;
    expect(stored).not.toBe(fresh);

    await demo.resetDemoData({ idempotencyKey: key() });
    expect([...storage.map.values()][0]).toBe(fresh);
    await expect(api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
  });
});
