import { describe, expect, it } from "vitest";

import { defineSettings, type Scope, type SettingDefinition } from "../define";
import { resolve, resolveKey, type Layer } from "../resolve";
import { lessStrict } from "../stricter";

/*
 * Properties 1–3 of spec 049 over randomised registries and layer stacks (a seeded generator,
 * so a failure reproduces).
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

const base = {
  scopes: ["platform", "tenant", "node", "user"] as const,
  permission: { tenant: "p.edit", node: "p.edit" },
  sensitivity: "public" as const,
  page: "p",
  group: "g",
  surfaces: ["console"] as const,
};

const DEFS = defineSettings("test", {
  "t.plain": { ...base, type: "integer", default: 1, i18n: { label: "l" } },
  "t.lock": { ...base, type: "integer", default: 1, lockable: true, i18n: { label: "l" } },
  "t.min": {
    ...base,
    type: "integer",
    default: 8,
    stricterOnly: { kind: "min" },
    i18n: { label: "l" },
  },
  "t.max": {
    ...base,
    type: "integer",
    default: 720,
    stricterOnly: { kind: "max" },
    i18n: { label: "l" },
  },
  "t.set": {
    ...base,
    type: "string[]",
    default: [],
    stricterOnly: { kind: "superset" },
    i18n: { label: "l" },
  },
  "t.true": {
    ...base,
    type: "boolean",
    default: true,
    stricterOnly: { kind: "true" },
    i18n: { label: "l" },
  },
});
const REG: Record<string, SettingDefinition> = { ...DEFS };

const SCOPES: Scope[] = ["platform", "plan", "tenant", "node", "node", "user"];
const ROLES = ["owner", "admin", "coach", "finance"];

function randomValue(def: SettingDefinition, r: () => number): unknown {
  if (def.type === "boolean") return r() < 0.5;
  if (def.type === "string[]") return ROLES.filter(() => r() < 0.4);
  return Math.floor(r() * 1000);
}

function randomLayers(r: () => number): Layer[] {
  let seq = 0;
  return SCOPES.map((scope, i) => {
    const values: Record<string, Layer["values"][string]> = {};
    for (const def of Object.values(REG))
      if (scope !== "plan" && r() < 0.5)
        values[def.key] = { value: randomValue(def, r), enforced: r() < 0.2, seq: ++seq };
    return { scope, ref: scope === "node" ? `n${i}` : null, values };
  });
}

describe("resolve", () => {
  it("returns the default with source 'default' when no layer holds the key", () => {
    const e = resolveKey(REG["t.plain"]!, []);
    expect(e).toMatchObject({ value: 1, source: "default", locked: null, clamped: false });
  });

  it("Property 1: most specific wins, deterministic, version = max seq", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const layers = randomLayers(rng(seed));
      const a = resolve(REG, layers);
      expect(resolve(REG, layers)).toEqual(a);
      const holding = layers.filter((l) => l.values["t.plain"]);
      const last = holding.at(-1);
      expect(a.entries["t.plain"]!.value).toEqual(last ? last.values["t.plain"]!.value : 1);
      expect(a.entries["t.plain"]!.source).toBe(last ? last.scope : "default");
      const seqs = layers.flatMap((l) => Object.values(l.values).map((v) => v.seq ?? 0));
      expect(a.version).toBe(Math.max(0, ...seqs));
    }
  });

  it("Property 2: the nearest enforced ancestor of a lockable key wins and locks", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const layers = randomLayers(rng(seed));
      const e = resolve(REG, layers).entries["t.lock"]!;
      const l = layers.find((x) => x.values["t.lock"]?.enforced);
      const holding = layers.filter((x) => x.values["t.lock"]);
      const want = l ?? holding.at(-1);
      expect(e.value).toEqual(want ? want.values["t.lock"]!.value : 1);
      expect(e.locked).toEqual(l ? { scope: l.scope, ref: l.ref } : null);
    }
  });

  it("enforced on a key that is not lockable does not lock", () => {
    const layers: Layer[] = [
      { scope: "tenant", ref: null, values: { "t.plain": { value: 5, enforced: true } } },
      { scope: "user", ref: "u", values: { "t.plain": { value: 7, enforced: false } } },
    ];
    expect(resolve(REG, layers).entries["t.plain"]).toMatchObject({ value: 7, locked: null });
  });

  it("Property 3: stricter-only keys never loosen down the chain", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const layers = randomLayers(rng(seed));
      for (const key of ["t.min", "t.max", "t.set", "t.true"]) {
        const def = REG[key]!;
        let parent = resolve(REG, []).entries[key]!.value;
        for (let i = 1; i <= layers.length; i++) {
          const v = resolve(REG, layers.slice(0, i)).entries[key]!.value;
          expect(lessStrict(def.stricterOnly!.kind, v, parent)).toBe(false);
          parent = v;
        }
      }
    }
  });

  it("clamps a child that a stricter parent overtook, naming the parent as source", () => {
    const layers: Layer[] = [
      { scope: "platform", ref: null, values: { "t.min": { value: 12, enforced: false } } },
      { scope: "tenant", ref: null, values: { "t.min": { value: 10, enforced: false } } },
    ];
    expect(resolve(REG, layers).entries["t.min"]).toMatchObject({
      value: 12,
      source: "platform",
      clamped: true,
    });
  });

  it("a plan-gated key the plan lacks resolves to its default", () => {
    const gated = { ...REG["t.plain"]!, key: "t.gated", planGate: "pro" };
    const layers: Layer[] = [
      { scope: "tenant", ref: null, values: { "t.gated": { value: 9, enforced: false } } },
    ];
    expect(resolveKey(gated, layers, { planHas: () => false })).toMatchObject({
      value: 1,
      planBlocked: true,
    });
    expect(resolveKey(gated, layers, { planHas: () => true })).toMatchObject({ value: 9 });
  });
});

describe("a stored number outside a tightened range (step 5, G-1)", () => {
  const D = defineSettings("test", {
    "t.age": {
      ...base,
      type: "integer",
      default: 13,
      ui: { min: 13, max: 18 },
      i18n: { label: "l" },
    },
    "t.text": { ...base, type: "string", default: "", ui: { min: 13 }, i18n: { label: "l" } },
  });
  const at = (value: unknown, scope: Scope = "tenant"): Layer[] => [
    { scope, ref: null, values: { "t.age": { value, enforced: false } } },
  ];

  it("reads a value below the minimum as the minimum, and one above the maximum as the maximum", () => {
    expect(resolveKey(D["t.age"], at(8)).value).toBe(13);
    expect(resolveKey(D["t.age"], at(12)).value).toBe(13);
    expect(resolveKey(D["t.age"], at(25)).value).toBe(18);
    const e = resolveKey(D["t.age"], at(8));
    // Where it came from is unchanged, and it is not the "held at the parent's value" clamp.
    expect(e.source).toBe("tenant");
    expect(e.clamped).toBe(false);
  });

  it("leaves values inside the range, the default and non-numeric keys alone", () => {
    expect(resolveKey(D["t.age"], at(13)).value).toBe(13);
    expect(resolveKey(D["t.age"], at(16)).value).toBe(16);
    expect(resolveKey(D["t.age"], []).value).toBe(13);
    const text: Layer[] = [
      { scope: "tenant", ref: null, values: { "t.text": { value: "8", enforced: false } } },
    ];
    expect(resolveKey(D["t.text"], text).value).toBe("8");
  });
});
