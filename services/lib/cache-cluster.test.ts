import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Where the counters live (ADR 0019). A rate limit that sits on the shared `allkeys-lru` cluster
 * can lose its count to eviction under memory pressure, so every fixed-window counter must be on
 * the `noeviction` `strictCluster`, and nothing but counters may be. Source scan, no
 * infrastructure.
 */

const SERVICES = join(import.meta.dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name.startsWith(".")) return [];
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
  });
}

/** Every `new IntKeyspace<Key>(<cluster>, …)` in the services: its file, key type and cluster. */
function counters() {
  const out: { file: string; name: string; key: string; cluster: string }[] = [];
  for (const file of sources(SERVICES)) {
    const text = readFileSync(file, "utf8");
    const re = /(?:const|let)\s+(\w+)\s*=\s*new IntKeyspace<([^>]+)>\(\s*(\w+)/g;
    for (const m of text.matchAll(re))
      out.push({
        file: relative(SERVICES, file),
        name: m[1]!,
        key: m[2]!.trim(),
        cluster: m[3]!,
      });
  }
  return out;
}

describe("cache cluster placement", () => {
  const all = counters();

  it("finds the counters (the scan itself works)", () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(all.map((c) => c.name)).toContain("signupCounters");
  });

  it("every rate-limit counter is on the no-eviction strictCluster", () => {
    const limits = all.filter((c) => /RateLimitKey|caller: string/.test(c.key));
    expect(limits.length).toBeGreaterThanOrEqual(10);
    expect(limits.filter((c) => c.cluster !== "strictCluster")).toEqual([]);
  });

  it("only counters sit on the strictCluster (it must stay small and self-expiring)", () => {
    for (const f of sources(SERVICES)) {
      const rel = relative(SERVICES, f);
      if (rel === join("lib", "cache-cluster.ts")) continue;
      const text = readFileSync(f, "utf8");
      const kinds = [...text.matchAll(/new (\w+)(?:<[^(]*>)?\(\s*strictCluster/g)].map((m) => m[1]);
      expect({ rel, others: kinds.filter((k) => k !== "IntKeyspace") }).toEqual({
        rel,
        others: [],
      });
    }
  });

  it("strictCluster is declared noeviction and the shared cluster stays LRU", () => {
    const text = readFileSync(join(SERVICES, "lib", "cache-cluster.ts"), "utf8");
    expect(text).toMatch(
      /strictCluster\s*=\s*new CacheCluster\("academorix-strict",\s*\{\s*evictionPolicy:\s*"noeviction"/,
    );
    expect(text).toMatch(
      /cluster\s*=\s*new CacheCluster\("academorix",\s*\{\s*evictionPolicy:\s*"allkeys-lru"/,
    );
  });
});
