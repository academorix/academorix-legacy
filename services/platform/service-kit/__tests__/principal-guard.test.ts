import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { LOCK_OPEN_TAG, refusedForPrincipal, refusedForSessionLock } from "../principal-guard";

/*
 * Sign-in by realm, step c: an authority principal reaches only endpoints tagged `authority` or
 * `personal`, and every service mounts the guard (a new service without it would be a way in).
 */

const ROOT = join(__dirname, "../../..");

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

/** Every exposed endpoint tagged `lock-open`, as "METHOD path", read from the service sources. */
function lockOpenEndpoints(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
        const src = readFileSync(p, "utf8");
        for (const m of src.matchAll(/api\(\s*\{([^}]*)\}/g)) {
          const head = m[1] ?? "";
          if (!head.includes(`"${LOCK_OPEN_TAG}"`)) continue;
          const method = /method:\s*"([A-Z*]+)"/.exec(head)?.[1];
          const path = /path:\s*"([^"]+)"/.exec(head)?.[1];
          out.push(`${method} ${path}`);
        }
      }
    }
  };
  walk(ROOT);
  return out.sort();
}

describe("session lock (CTO 27 Nov 2026)", () => {
  it("refuses a locked session everything but lock-open endpoints", () => {
    expect(refusedForSessionLock({ locked: true, tags: [] })).toBe(true);
    expect(refusedForSessionLock({ locked: true, tags: ["personal"] })).toBe(true);
    expect(refusedForSessionLock({ locked: true, tags: ["safety-always"] })).toBe(true);
    expect(refusedForSessionLock({ locked: true, tags: ["lock-open"] })).toBe(false);
    expect(refusedForSessionLock({ locked: false, tags: [] })).toBe(false);
    expect(refusedForSessionLock({ locked: undefined, tags: [] })).toBe(false);
  });

  it("opens only reading the session, unlocking and locking (a new one needs a reason here)", () => {
    expect(lockOpenEndpoints()).toEqual([
      "GET /identity/me",
      "GET /identity/me/security",
      "GET /identity/me/session-lock",
      "GET /support/session",
      "POST /identity/me/operator-session/lock",
      "POST /identity/me/session-lock",
      // ACA-2769: a session a role change marked swaps its token; it is the only endpoint such
      // a session may call, so a locked one must reach it too.
      "POST /identity/me/session/rotate",
      "POST /identity/me/step-up",
      "POST /identity/me/step-up/code",
      "POST /identity/me/step-up/passkey/options",
      "POST /identity/me/step-up/passkey/verify",
      // Sign-in by realm: a single sign-on member unlocks by confirming at their provider.
      "POST /identity/me/step-up/sso",
      // ACA-2707 / ACA-2765: the page reports a passkey ceremony that failed while unlocking (it
      // moved from /me/step-up/passkey/failed to this path); it changes nothing for the session
      // and only writes the sign-in trail.
      "POST /identity/passkey/client-failed",
    ]);
  });
});
