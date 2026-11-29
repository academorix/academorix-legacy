import { describe, expect, it } from "vitest";
import { ACADEMY_PLAN_IDS } from "@academorix/domain";

import {
  CONFIG_CACHE_MAX_AGE_MS,
  cacheAgeBucket,
  clientFlags,
  clientUpdateDecision,
  compareVersions,
  configRenderSource,
  defaultBootstrap,
  hasCapability,
  isVersion,
  memberModules,
  updateDecision,
  updateNoticeDue,
  type MemberConfig,
} from "../config";
import {
  FLAG_CATALOGUE,
  FLAG_KEYS,
  MODULE_FLAGS,
  MODULE_KEYS,
  defaultFlags,
  enabledModules,
  layerFlags,
  moduleFlags,
  overrideRefusal,
  planModules,
  type AppEnv,
  type FlagCatalogue,
  type FlagDefinition,
  type FlagType,
  type ModuleFlag,
} from "../flags";

/*
 * Spec 042 correctness properties that live in the shared contract. A tiny seeded generator
 * instead of a property-testing dependency: each property runs over a few hundred random cases.
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ENVS: AppEnv[] = ["development", "staging", "production"];
const TYPES: FlagType[] = ["boolean", "string", "number"];

function genValue(r: () => number, type: FlagType): boolean | string | number {
  if (type === "boolean") return r() < 0.5;
  if (type === "number") return Math.floor(r() * 100);
  return `v${Math.floor(r() * 5)}`;
}
/** Any JSON-ish value, sometimes of the wrong type. */
const anyValue = (r: () => number) => genValue(r, TYPES[Math.floor(r() * 3)]!);

function genCatalogue(r: () => number): FlagCatalogue {
  const out: Record<string, FlagDefinition> = {};
  const n = 1 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) {
    const type = TYPES[Math.floor(r() * 3)]!;
    out[`k${i}`] = {
      label: `k${i}`,
      kind: r() < 0.7 ? "module" : "capability",
      type,
      default: {
        development: genValue(r, type),
        staging: genValue(r, type),
        production: genValue(r, type),
      } as FlagDefinition["default"],
      tenantOverridable: r() < 0.6,
      userOverridable: r() < 0.4,
    };
  }
  return out;
}

function genOverrides(r: () => number, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of [...keys, "unknownKey"]) if (r() < 0.4) out[k] = anyValue(r);
  return out;
}

describe("flag catalogue", () => {
  it("holds every module flag with its pilot default, plus the capabilities", () => {
    for (const k of MODULE_KEYS) {
      const def = FLAG_CATALOGUE[k];
      expect(def.kind).toBe("module");
      expect(def.default.development).toBe(true);
      expect(def.default.production).toBe(MODULE_FLAGS[k].pilot);
      // A tenant override unless the module says otherwise (ACA-2583 D2 (b)); never a user one.
      const m: ModuleFlag = MODULE_FLAGS[k];
      expect(def.tenantOverridable).toBe(m.tenantOverridable ?? true);
      expect(def.userOverridable).toBe(false);
    }
    // Owner decision 2026-10-04: academy branding on every plan (row 20.40 reads the list from
    // the plan catalogue, so it stays gatable there).
    expect(FLAG_CATALOGUE.academyBranding.kind).toBe("capability");
    expect(FLAG_CATALOGUE.academyBranding.plans).toEqual([...ACADEMY_PLAN_IDS]);
    expect(FLAG_KEYS).toContain("academyBranding");
  });

  it("catalogue defaults match the build-time module predicate", () => {
    for (const env of ENVS) {
      const flags = defaultFlags(env);
      const build = moduleFlags(env);
      for (const k of MODULE_KEYS) expect(flags[k]).toBe(build(k));
    }
  });

  it("a remote module set replaces the build default; env off / on still win", () => {
    const remote = new Set(["studio"]);
    const on = moduleFlags("production", {}, () => remote);
    expect(on("studio")).toBe(true);
    expect(on("athletes")).toBe(false);
    expect(moduleFlags("production", { off: "studio" }, () => remote)("studio")).toBe(false);
    expect(moduleFlags("production", { on: "athletes" }, () => remote)("athletes")).toBe(true);
    expect(moduleFlags("production", {}, () => null)("athletes")).toBe(true);
  });
});

describe("Property 1: layering is deterministic and ordered", () => {
  it("equals the reference fold for random catalogues and override triples", () => {
    const r = rng(42);
    for (let i = 0; i < 400; i++) {
      const cat = genCatalogue(r);
      const keys = Object.keys(cat);
      const env = ENVS[Math.floor(r() * 3)]!;
      const layers = {
        global: genOverrides(r, keys),
        tenant: genOverrides(r, keys),
        user: genOverrides(r, keys),
      };
      const got = layerFlags(cat, env, layers);
      for (const k of keys) {
        const def = cat[k]!;
        const ok = (v: unknown) => v !== undefined && typeof v === def.type;
        let want: unknown = def.default[env];
        if (ok(layers.global[k])) want = layers.global[k];
        if (def.tenantOverridable && ok(layers.tenant[k])) want = layers.tenant[k];
        if (def.userOverridable && ok(layers.user[k])) want = layers.user[k];
        expect(got[k]).toBe(want);
      }
      expect(Object.keys(got).sort()).toEqual([...keys].sort());
      expect(layerFlags(cat, env, layers)).toEqual(got);
    }
  });
});

describe("Property 2: overrides are closed over the catalogue", () => {
  it("accepts a write iff the key exists, the layer is permitted and the type fits", () => {
    const r = rng(7);
    for (let i = 0; i < 400; i++) {
      const cat = genCatalogue(r);
      const key = r() < 0.2 ? "nope" : `k${Math.floor(r() * 9)}`;
      const layer = (["global", "tenant", "user"] as const)[Math.floor(r() * 3)]!;
      const value = r() < 0.1 ? null : anyValue(r);
      const def = cat[key];
      const want = !def
        ? "unknown_key"
        : (layer === "tenant" && !def.tenantOverridable) ||
            (layer === "user" && !def.userOverridable)
          ? "not_overridable"
          : value !== null && typeof value !== def.type
            ? "wrong_type"
            : null;
      expect(overrideRefusal(cat, key, layer, value)).toBe(want);
    }
  });

  it("no module flag is user-overridable", () => {
    expect(overrideRefusal(FLAG_CATALOGUE, "studio", "user", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, "studio", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "studio", "tenant", "yes")).toBe("wrong_type");
  });
});

describe("Property 3: enabled modules are the intersection of plan and flags", () => {
  it("holds for random plan module sets and flag maps", () => {
    const r = rng(3);
    for (let i = 0; i < 300; i++) {
      const plan: string[] = MODULE_KEYS.filter(() => r() < 0.6);
      const flags = Object.fromEntries(MODULE_KEYS.map((k) => [k, r() < 0.5]));
      const enabled = enabledModules(plan, flags);
      for (const k of enabled) expect(plan.includes(k) && flags[k] === true).toBe(true);
      expect(enabled).toEqual(expect.arrayContaining(plan.filter((k) => flags[k] === true)));
    }
  });

  it("every plan allows every module today", () => {
    for (const plan of ["starter", "pro", "business", "enterprise", null])
      expect(planModules(plan)).toEqual([...MODULE_KEYS]);
  });
});

describe("Property 11: update decisions are monotonic in version", () => {
  const v = (r: () => number) =>
    `${Math.floor(r() * 4)}.${Math.floor(r() * 4)}.${Math.floor(r() * 4)}`;
  const rank = { none: 0, notice: 1, force: 2 } as const;

  it("matches the thresholds and never gets stricter for a newer build", () => {
    const r = rng(11);
    const stricter: string[] = [];
    for (let i = 0; i < 500; i++) {
      const policy = { minimumVersion: v(r), forceUpdateBelow: v(r) };
      const a = v(r);
      const b = v(r);
      const d = updateDecision(a, policy);
      const want =
        compareVersions(a, policy.forceUpdateBelow) < 0
          ? "force"
          : compareVersions(a, policy.minimumVersion) < 0
            ? "notice"
            : "none";
      expect(d).toBe(want);
      if (compareVersions(a, b) <= 0 && rank[updateDecision(b, policy)] > rank[d])
        stricter.push(`${a} -> ${b} under ${JSON.stringify(policy)}`);
    }
    expect(stricter).toEqual([]);
  });

  it("compares semver, short versions, build numbers and suffixes", () => {
    expect(compareVersions("1.2.10", "1.2.9")).toBe(1);
    expect(compareVersions("1.2", "1.2.0")).toBe(0);
    expect(compareVersions("45", "44")).toBe(1);
    expect(compareVersions("1.0.0-beta.1", "1.0.0")).toBe(0);
    expect(isVersion("1.2.3")).toBe(true);
    expect(isVersion("45")).toBe(true);
    expect(isVersion("1.2.3-beta.1+build")).toBe(true);
    expect(isVersion("1.2.3+45")).toBe(true);
    expect(isVersion("1.2.3+")).toBe(false);
    expect(isVersion("latest")).toBe(false);
    expect(isVersion("1..2")).toBe(false);
  });
});

describe("Property 10: offline rendering follows the age rule", () => {
  it("cache ≤ 7 days offline, else defaults with the limited notice; force is kept", () => {
    const r = rng(10);
    const now = 1_800_000_000_000;
    for (let i = 0; i < 300; i++) {
      const online = r() < 0.3;
      const age = Math.floor(r() * 2 * CONFIG_CACHE_MAX_AGE_MS);
      const cachedAt = r() < 0.15 ? null : now - age;
      const got = configRenderSource({ online, cachedAt, now });
      const want = online
        ? { source: "network", limited: false }
        : cachedAt !== null && age <= CONFIG_CACHE_MAX_AGE_MS
          ? { source: "cache", limited: false }
          : { source: "defaults", limited: true };
      expect(got).toEqual(want);

      // A force recorded in the cache is honoured however old the cache is.
      const cached = {
        ...defaultBootstrap("production", "ios"),
        release: {
          platform: "ios" as const,
          minimumVersion: "2.0.0",
          forceUpdateBelow: "2.0.0",
          updateUrl: null,
        },
      };
      expect(clientUpdateDecision("1.0.0", null, cached)).toBe("force");
    }
  });

  it("buckets the cache age without a timestamp", () => {
    const now = 1_000_000_000_000;
    expect(cacheAgeBucket(null, now)).toBe("none");
    expect(cacheAgeBucket(now - 1000, now)).toBe("lt_1h");
    expect(cacheAgeBucket(now - 7_200_000, now)).toBe("lt_1d");
    expect(cacheAgeBucket(now - 3 * 86_400_000, now)).toBe("lt_7d");
    expect(cacheAgeBucket(now - 8 * 86_400_000, now)).toBe("gte_7d");
    expect(updateNoticeDue(null, now)).toBe(true);
    expect(updateNoticeDue(now - 1000, now)).toBe(false);
  });
});

describe("client helpers", () => {
  it("built-in defaults are operational, permissive and catalogue-default", () => {
    const d = defaultBootstrap("staging", "web");
    expect(d.status.state).toBe("operational");
    expect(d.updateDecision).toBe("none");
    expect(d.releases).toHaveLength(3);
    expect(d.flags.values).toEqual(defaultFlags("staging"));
    expect(d.academy).toBeNull();
  });

  it("clientFlags keeps known keys of the right type and fills the rest", () => {
    const f = clientFlags("production", {
      source: "store",
      values: { studio: true, athletes: "no", fromTheFuture: true },
    });
    expect(f.studio).toBe(true);
    expect(f.athletes).toBe(defaultFlags("production").athletes);
    expect("fromTheFuture" in f).toBe(false);
  });

  it("module set and capabilities come only from an available section", () => {
    const base = { status: "ok" as const, enabled: ["studio", "nope"], capabilities: [] };
    const cfg = { modules: base } as unknown as MemberConfig;
    expect([...memberModules(cfg)!]).toEqual(["studio"]);
    expect(hasCapability(cfg, "academyBranding", "production")).toBe(false);
    const down = { modules: { ...base, status: "unavailable" } } as unknown as MemberConfig;
    expect(memberModules(down)).toBeNull();
    expect(hasCapability(down, "academyBranding", "production")).toBe(true);
  });
});
