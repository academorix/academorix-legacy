import { describe, expect, it } from "vitest";

import { canonical, etagOf, notModified } from "../functions/etag.function";

/* Property 5: the ETag is a function of content (Requirements 5.1, 5.2, 4.7). */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function genValue(r: () => number, depth = 0): unknown {
  const pick = r();
  if (depth > 2 || pick < 0.3)
    return [true, false, null, 1, 2.5, "a", "b", ""][Math.floor(r() * 8)];
  if (pick < 0.6) return Array.from({ length: Math.floor(r() * 3) }, () => genValue(r, depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = 0; i < 1 + Math.floor(r() * 4); i++)
    o[`k${Math.floor(r() * 6)}`] = genValue(r, depth + 1);
  return o;
}

/** The same object with every key order reversed. */
function shuffled(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(shuffled);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v)
        .reverse()
        .map(([k, x]) => [k, shuffled(x)]),
    );
  return v;
}

describe("Property 5: ETag is a function of content", () => {
  it("equal canonical JSON ⇔ equal ETag; key order never matters", () => {
    const r = rng(5);
    for (let i = 0; i < 400; i++) {
      const p = { generatedAt: "x", body: genValue(r) };
      const q = { generatedAt: "y", body: genValue(r) };
      expect(etagOf(p)).toBe(etagOf(shuffled(p) as typeof p));
      expect(etagOf(p) === etagOf(q)).toBe(canonical(p.body) === canonical(q.body));
    }
  });

  it("generatedAt is not content; any other change is", () => {
    const base = { generatedAt: "2026-10-04T00:00:00.000Z", flags: { studio: false } };
    expect(etagOf({ ...base, generatedAt: "2026-10-05T00:00:00.000Z" })).toBe(etagOf(base));
    expect(etagOf({ ...base, flags: { studio: true } })).not.toBe(etagOf(base));
    expect(etagOf(base)).toMatch(/^"[0-9a-f]{32}"$/);
  });

  it("If-None-Match matches exact, weak, listed and wildcard tags only", () => {
    const tag = etagOf({ generatedAt: "", a: 1 });
    expect(notModified(tag, tag)).toBe(true);
    expect(notModified(`W/${tag}`, tag)).toBe(true);
    expect(notModified(`"nope", ${tag}`, tag)).toBe(true);
    expect(notModified("*", tag)).toBe(true);
    expect(notModified('"nope"', tag)).toBe(false);
    expect(notModified(undefined, tag)).toBe(false);
  });
});
