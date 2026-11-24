import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { raiseRefusal, RAISE_WHILE_PAUSED_KEY } from "./raise-while-paused";

/*
 * ACA-1100: the rule for a staff invoice while the academy is paused. Off (the default) it is
 * today's rule; on, a read-only academy may raise one; a suspended academy never may.
 */

const code = (e: Error | null) =>
  JSON.stringify((e as { details?: unknown } | null)?.details ?? null);

describe("raiseRefusal", () => {
  it("an active academy may always raise", () => {
    for (const allowedWhilePaused of [false, true])
      expect(raiseRefusal({ suspended: false, readOnly: false, allowedWhilePaused })).toBeNull();
  });

  it("a read-only academy is refused unless it turned the setting on", () => {
    const off = raiseRefusal({ suspended: false, readOnly: true, allowedWhilePaused: false });
    expect(code(off)).toContain("academy_read_only");
    expect(raiseRefusal({ suspended: false, readOnly: true, allowedWhilePaused: true })).toBeNull();
  });

  it("a suspended academy is refused whatever the setting", () => {
    for (const allowedWhilePaused of [false, true])
      for (const readOnly of [false, true])
        expect(code(raiseRefusal({ suspended: true, readOnly, allowedWhilePaused }))).toContain(
          "academy_suspended",
        );
  });
});

describe("the setting and the endpoint", () => {
  const read = (f: string) => readFileSync(join(__dirname, f), "utf8");

  it("is a tenant-scope boolean, default false, edited with settings.tenant.edit", () => {
    const src = read("settings-definitions.ts");
    const at = src.indexOf(`"${RAISE_WHILE_PAUSED_KEY}"`);
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(at, at + 400);
    expect(block).toContain('type: "boolean"');
    expect(block).toContain("default: false");
    expect(block).toContain("sales(");
    expect(block).toMatch(/sales\([^)]*,\s*false\)/); // academy only, never a branch override
  });

  it("the one-off invoice endpoint checks the rule right after the permission", () => {
    const src = read("api-billing.ts");
    // The GET list endpoint shares the path, so start at the one-off endpoint's own declaration.
    const at = src.indexOf("export const issueOneOffInvoice = api(");
    expect(at).toBeGreaterThan(-1);
    expect(src.slice(at, at + 400)).toContain('"read-only-exempt"');
    const body = src.slice(at, at + 1500);
    expect(body.indexOf('staff(a, "finance.manage")')).toBeGreaterThan(-1);
    expect(body.indexOf("assertMayRaiseInvoice(a)")).toBeGreaterThan(
      body.indexOf('staff(a, "finance.manage")'),
    );
  });
});
