import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { AUDIT_ACTIONS } from "@academorix/audit";
import { describe, expect, it } from "vitest";

/*
 * Every `action: "<x>.<y>"` a service writes must be in the typed catalogue: the audit-append
 * subscriber rejects unknown actions ("unknown audit action"), and the message then retries
 * forever while the event is lost. This scans the services tree, so a new writer fails here
 * instead of in production.
 */
const SERVICES = join(__dirname, "../../../..");
// Also catches a ternary (`action: cond ? "a.b" : "a.c"`), which hid four uncatalogued actions;
// `tx.audit({ action })` (commerce) hid four more, incl. invoice.late_fee_charged.
const ACTION =
  /action:\s*(?:[\w.!]+\s*\?\s*)?"([a-z_]+\.[a-z_.]+)"(?:\s*:\s*"([a-z_]+\.[a-z_.]+)")?/g;

const UNION = /action:\s*"[a-z_]+\.[a-z_.]+"(?:\s*\|\s*"[a-z_]+\.[a-z_.]+")+/g;

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

describe("audit catalogue coverage", () => {
  it("knows every action a service records", () => {
    const known = new Set(Object.keys(AUDIT_ACTIONS));
    const missing = new Set<string>();
    for (const file of sources(SERVICES)) {
      const src = readFileSync(file, "utf8");
      if (!/recordAudit|recordSystemAudit|auditRecorded|systemAuditMessage|\.audit\(/.test(src))
        continue;
      for (const m of src.matchAll(ACTION)) {
        // An identity security event (`recordSecurityEvent({ action })` or its
        // `recordSecurityEventOrThrow` form, typed by SECURITY_ACTIONS, its own table) is not an
        // audit line, even in a file that also records audit.
        if (
          /recordSecurityEvent(?:OrThrow)?\(\{\s*$/.test(
            src.slice(Math.max(0, m.index - 40), m.index),
          )
        )
          continue;
        for (const action of [m[1], m[2]]) if (action && !known.has(action)) missing.add(action);
      }
      // A helper that takes the action as a typed parameter (`action: "a.b" | "c.d",`).
      for (const m of src.matchAll(UNION))
        for (const action of m[0].match(/"[a-z_]+\.[a-z_.]+"/g) ?? [])
          if (!known.has(action.slice(1, -1))) missing.add(action.slice(1, -1));
    }
    expect([...missing].sort()).toEqual([]);
  });
});
