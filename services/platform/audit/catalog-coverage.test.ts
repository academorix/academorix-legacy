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
const SERVICES = join(__dirname, "../..");
// Also catches a ternary (`action: cond ? "a.b" : "a.c"`), which hid four uncatalogued actions;
// `tx.audit({ action })` (commerce) hid four more, incl. invoice.late_fee_charged.
const ACTION =
  /action:\s*(?:[\w.!]+\s*\?\s*)?"([a-z_]+\.[a-z_.]+)"(?:\s*:\s*"([a-z_]+\.[a-z_.]+)")?/g;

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
      for (const m of src.matchAll(ACTION))
        for (const action of [m[1], m[2]]) if (action && !known.has(action)) missing.add(action);
    }
    expect([...missing].sort()).toEqual([]);
  });

  // Template-built actions (`action: \`x.${y}\``) can't be read off the source; each writer's
  // expansions are listed here, and a new template writer fails until it is listed.
  const TEMPLATED: Record<string, string[]> = {
    "academy/attendance/credentials.ts": ["activated", "reported_lost", "revoked", "replaced"].map(
      (s) => `access_credential.${s}`,
    ),
    "platform/tenancy/staff-assignments.ts": ["approved", "rejected", "cancelled", "completed"].map(
      (s) => `staff_transfer.${s}`,
    ),
    "platform/verification/review.ts": [
      "approve",
      "reject",
      "request_resubmission",
      "escalate",
      "provider_issue",
    ].map((s) => `verification_case.review_${s}`),
    "platform/support/operator.ts": ["clear", "requote", "set_country"].map(
      (s) => `billing.country_review.${s}`,
    ),
    "academy/front-desk/till.ts": ["cash_in", "cash_out"].map((s) => `till.${s}`),
    "coaching/studio/sessions.ts": ["studio_board", "drill", "session_plan", "lineup"].map(
      (s) => `${s}.archived`,
    ),
  };

  it("knows every template-built action", () => {
    const known = new Set(Object.keys(AUDIT_ACTIONS));
    const unlisted: string[] = [];
    for (const file of sources(SERVICES)) {
      const src = readFileSync(file, "utf8");
      if (!/recordAudit|recordSystemAudit|auditRecorded|systemAuditMessage/.test(src)) continue;
      const rel = file.slice(SERVICES.length + 1);
      if (/action:\s*`/.test(src) && !TEMPLATED[rel]) unlisted.push(rel);
    }
    expect(unlisted).toEqual([]);
    const missing = Object.values(TEMPLATED)
      .flat()
      .filter((x) => !known.has(x));
    expect(missing).toEqual([]);
  });
});
