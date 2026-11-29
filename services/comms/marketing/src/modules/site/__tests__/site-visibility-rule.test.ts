import { describe, expect, it } from "vitest";

import { limitNetworkOf } from "../../../../../../lib/ip-network";
import { attemptOnce, type AttemptStore } from "../../../../../../lib/rate-attempt";
import {
  SITE_ACCESS_IP,
  SITE_ACCESS_IP_SITE,
  SITE_ACCESS_SITE,
  SITE_ACCESS_VALUE,
  accessLimitKey,
  formConfigProgrammes,
  newAccessKey,
  signSiteAccess,
  siteAccessValid,
  visibilityAuditChanges,
} from "../functions/site-visibility-rule";

/*
 * The pure half of website visibility: the signed access value a right password earns (its
 * signature, expiry and binding to one academy and one key), the password limits and the audit
 * lines (enums only). Pure: runs without the Encore runtime.
 */

const T = "ten_01jvisibility0000000000000";
const NOW = Date.parse("2026-11-27T12:00:00Z");

describe("the access value", () => {
  it("is `<expiry>.<signature>` and checks for its academy and key until it expires", () => {
    const key = newAccessKey();
    const { token, maxAgeSeconds } = signSiteAccess(key, T, NOW);
    expect(token).toMatch(SITE_ACCESS_VALUE);
    expect(maxAgeSeconds).toBe(168 * 3600);
    expect(Number(token.split(".")[0])).toBe(Math.floor(NOW / 1000) + maxAgeSeconds);
    expect(siteAccessValid(key, T, token, NOW)).toBe(true);
    expect(siteAccessValid(key, T, token, NOW + (maxAgeSeconds - 1) * 1000)).toBe(true);
  });

  it("ends at its expiry", () => {
    const key = newAccessKey();
    const { token, maxAgeSeconds } = signSiteAccess(key, T, NOW);
    expect(siteAccessValid(key, T, token, NOW + maxAgeSeconds * 1000)).toBe(false);
    expect(siteAccessValid(key, T, token, NOW + (maxAgeSeconds + 3600) * 1000)).toBe(false);
  });

  it("opens nothing with another key (a new password), another academy or an altered value", () => {
    const key = newAccessKey();
    const { token } = signSiteAccess(key, T, NOW);
    expect(siteAccessValid(newAccessKey(), T, token, NOW)).toBe(false);
    expect(siteAccessValid(key, "ten_01jotheracademy00000000000", token, NOW)).toBe(false);
    const [exp, sig] = token.split(".");
    expect(siteAccessValid(key, T, `${Number(exp) + 1}.${sig}`, NOW)).toBe(false);
    expect(siteAccessValid(key, T, `${exp}.${"A".repeat(43)}`, NOW)).toBe(false);
  });

  it("refuses a value that claims a longer life than any this server gives", () => {
    const key = newAccessKey();
    const far = signSiteAccess(key, T, NOW, 24 * 365);
    expect(siteAccessValid(key, T, far.token, NOW)).toBe(false);
  });

  it("is false, never a throw, for anything malformed or missing", () => {
    const key = newAccessKey();
    for (const bad of [
      undefined,
      null,
      "",
      "abc",
      "123.456",
      `${"9".repeat(10)}.short`,
      "x".repeat(80),
    ])
      expect(siteAccessValid(key, T, bad, NOW)).toBe(false);
    const { token } = signSiteAccess(key, T, NOW);
    expect(siteAccessValid(null, T, token, NOW)).toBe(false);
    expect(siteAccessValid("", T, token, NOW)).toBe(false);
  });

  it("each key is fresh: 32 random bytes", () => {
    const a = newAccessKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newAccessKey()).not.toBe(a);
  });
});

describe("the password limits", () => {
  it("count per network and site, and per site", () => {
    expect(SITE_ACCESS_IP_SITE).toMatchObject({ max: 10, windowMs: 15 * 60_000 });
    expect(SITE_ACCESS_SITE.max).toBeGreaterThan(SITE_ACCESS_IP_SITE.max);
    expect(SITE_ACCESS_IP_SITE.bucket).not.toBe(SITE_ACCESS_SITE.bucket);
    // The site comes first, so the same network on two sites is two counters.
    expect(accessLimitKey(T, "203.0.113.0")).toBe(`${T}:203.0.113.0`);
    expect(accessLimitKey(T, "203.0.113.0")).not.toBe(accessLimitKey("ten_other", "203.0.113.0"));
  });

  it("cap every try per visitor address across all sites too, on a counter of its own", () => {
    expect(SITE_ACCESS_IP).toMatchObject({ max: 30, windowMs: 15 * 60_000 });
    expect(SITE_ACCESS_IP.max).toBeGreaterThan(SITE_ACCESS_IP_SITE.max);
    expect(
      new Set([SITE_ACCESS_IP.bucket, SITE_ACCESS_IP_SITE.bucket, SITE_ACCESS_SITE.bucket]).size,
    ).toBe(3);
  });
});

/** A counter keyed by the value a limit counts (what the cache keyspace holds), optionally down. */
function memoryStore(opts: { broken?: boolean } = {}) {
  const counts = new Map<string, number>();
  const down = () => {
    if (opts.broken) throw new Error("cache down");
  };
  const store: AttemptStore<string> = {
    async increment(key, by = 1) {
      down();
      const n = (counts.get(key) ?? 0) + by;
      counts.set(key, n);
      return n;
    },
    async decrement(key, by = 1) {
      down();
      const n = (counts.get(key) ?? 0) - by;
      counts.set(key, n);
      return n;
    },
    async get(key) {
      down();
      return counts.get(key);
    },
  };
  return { counts, store };
}

/**
 * One try on the cross-site cap as `takeNetworkAttempt` takes it (rate-limit.ts): one atomic
 * increment on the visitor's network under `SITE_ACCESS_IP`. The Encore tests drive the real
 * keyspace (site-visibility.test.ts); this pins the counting with explicit addresses.
 */
const anyTry = (store: AttemptStore<string>, ip: string, now = NOW) =>
  attemptOnce(store, SITE_ACCESS_IP, limitNetworkOf(ip), null, now);

describe("the cross-site cap, counted per network", () => {
  const inOneSlash64 = (i: number) =>
    `2001:db8:5:6:${(i + 1).toString(16)}:aa:bb:${i.toString(16)}`;

  it("an IPv6 client rotating inside one /64 shares one allowance", async () => {
    const { counts, store } = memoryStore();
    for (let i = 0; i < SITE_ACCESS_IP.max; i++)
      expect((await anyTry(store, inOneSlash64(i))).allowed).toBe(true);
    // Every further address of the same /64 is refused, however fresh it is.
    for (let i = SITE_ACCESS_IP.max; i < SITE_ACCESS_IP.max + 5; i++)
      expect((await anyTry(store, inOneSlash64(i))).allowed).toBe(false);
    // One counter, and the refused tries were taken back off it.
    expect([...counts.entries()]).toEqual([["2001:db8:5:6::/64", SITE_ACCESS_IP.max]]);
    // Another /64 is another visitor with an allowance of its own.
    expect((await anyTry(store, "2001:db8:5:7::1")).allowed).toBe(true);
  });

  it("an IPv4 address and its IPv4-mapped IPv6 form are one visitor", async () => {
    const { store } = memoryStore();
    for (let i = 0; i < SITE_ACCESS_IP.max; i++)
      expect((await anyTry(store, i % 2 ? "203.0.113.9" : "::ffff:203.0.113.9")).allowed).toBe(
        true,
      );
    expect((await anyTry(store, "::FFFF:cb00:7109")).allowed).toBe(false);
  });

  it("concurrent tries from one /64 pass the allowance only, never more", async () => {
    const { store } = memoryStore();
    const burst = await Promise.all(
      Array.from({ length: SITE_ACCESS_IP.max + 12 }, (_, i) => anyTry(store, inOneSlash64(i))),
    );
    expect(burst.filter((a) => a.allowed)).toHaveLength(SITE_ACCESS_IP.max);
  });

  it("fails CLOSED: a counter that errors refuses the try, with a wait", async () => {
    const { store } = memoryStore({ broken: true });
    const t = await anyTry(store, "2001:db8:5:6::1");
    expect(t.allowed).toBe(false);
    expect(t.retryAfter).toBeGreaterThan(0);
  });
});

describe("the coming soon page's notify form", () => {
  const key = (ref: string) => `pk_${ref}`;

  it("offers no programmes, whatever the academy made bookable", () => {
    expect(formConfigProgrammes(true, "chosen", ["tea_a", "tea_b"], key)).toBeNull();
    expect(formConfigProgrammes(true, "all", ["tea_a"], key)).toBeNull();
  });

  it("an open site's form offers the chosen programmes as public keys, as before", () => {
    expect(formConfigProgrammes(false, "chosen", ["tea_a", "tea_b"], key)).toEqual([
      "pk_tea_a",
      "pk_tea_b",
    ]);
    expect(formConfigProgrammes(false, "all", ["tea_a"], key)).toBeNull();
  });
});

describe("the audit lines", () => {
  const ENUMS = new Set([
    "coming_soon",
    "password",
    "live",
    "maintenance",
    "coming_soon (default)",
    "live (default)",
    "set",
    "none",
    "changed",
  ]);
  const enumsOnly = (changes: ReturnType<typeof visibilityAuditChanges>) =>
    changes.every(
      (c) =>
        (c.before === undefined || ENUMS.has(String(c.before))) &&
        (c.after === undefined || ENUMS.has(String(c.after))) &&
        c.class === "public",
    );

  it("name the modes, a new password and a set end time with enums only", () => {
    const changes = visibilityAuditChanges({
      before: { mode: "coming_soon", chosen: false, hasPassword: false },
      after: { mode: "password", maintenanceEnd: false },
      passwordChanged: true,
      contactChanged: true,
    });
    expect(changes).toEqual([
      { field: "mode", before: "coming_soon (default)", after: "password", class: "public" },
      { field: "password", before: "none", after: "changed", class: "public" },
      { field: "holdingContact", after: "changed", class: "public" },
    ]);
    expect(enumsOnly(changes)).toBe(true);
  });

  it("say only whether maintenance has an end, never the time", () => {
    const changes = visibilityAuditChanges({
      before: { mode: "live", chosen: true, hasPassword: true },
      after: { mode: "maintenance", maintenanceEnd: true },
      passwordChanged: false,
      contactChanged: false,
    });
    expect(changes).toEqual([
      { field: "mode", before: "live", after: "maintenance", class: "public" },
      { field: "maintenanceEnd", after: "set", class: "public" },
    ]);
    expect(enumsOnly(changes)).toBe(true);
  });
});
