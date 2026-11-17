import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { refusedForPrincipal } from "./principal-guard";

/*
 * Sign-in by realm, step c: an authority principal reaches only endpoints tagged `authority` or
 * `personal`, and every service mounts the guard (a new service without it would be a way in).
 */

const ROOT = join(__dirname, "..");

function serviceFiles(): string[] {
  const out: string[] = [];
  for (const group of readdirSync(ROOT)) {
    const g = join(ROOT, group);
    if (!statSync(g).isDirectory() || group === "node_modules" || group.startsWith(".")) continue;
    for (const svc of readdirSync(g)) {
      const f = join(g, svc, "encore.service.ts");
      try {
        if (statSync(f).isFile()) out.push(f);
      } catch {
        /* not a service */
      }
    }
  }
  return out;
}

describe("principal guard", () => {
  it("refuses an authority principal everywhere but authority and personal endpoints", () => {
    expect(refusedForPrincipal({ principal: "authority", tags: [] })).toBe(true);
    expect(refusedForPrincipal({ principal: "authority", tags: ["read-only-exempt"] })).toBe(true);
    expect(refusedForPrincipal({ principal: "authority", tags: ["authority"] })).toBe(false);
    expect(refusedForPrincipal({ principal: "authority", tags: ["personal"] })).toBe(false);
    expect(refusedForPrincipal({ principal: "member", tags: [] })).toBe(false);
    expect(refusedForPrincipal({ principal: undefined, tags: [] })).toBe(false);
  });

  it("is mounted by every service", () => {
    const files = serviceFiles();
    expect(files.length).toBeGreaterThan(30);
    const missing = files.filter(
      (f) => !/middlewares:\s*\[\s*principalGuard\b/.test(readFileSync(f, "utf8")),
    );
    expect(missing).toEqual([]);
  });
});
