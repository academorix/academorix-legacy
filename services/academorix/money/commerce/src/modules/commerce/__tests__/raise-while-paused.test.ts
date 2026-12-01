import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "#lib/testing";
import { raiseRefusal, RAISE_WHILE_PAUSED_KEY } from "../functions/raise-while-paused.function";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * ACA-1100: the rule for a staff invoice while the academy is paused. Off (the default) it is
 * today's rule; on, a read-only academy may raise one; a suspended academy never may.
 */

const code = (e: Error | null) =>
  JSON.stringify((e as { details?: unknown } | null)?.details ?? null);

describe("raiseRefusal", () => {
  it("an active academy may always raise", () => {
    for (const allowedWhilePaused of [false, true])
      for (const beingErased of [false, true])
        expect(
          raiseRefusal({ suspended: false, readOnly: false, allowedWhilePaused, beingErased }),
        ).toBeNull();
  });

  it("a read-only academy is refused unless it turned the setting on", () => {
    const off = raiseRefusal({
      suspended: false,
      readOnly: true,
      allowedWhilePaused: false,
      beingErased: false,
    });
    expect(code(off)).toContain("academy_read_only");
    expect(
      raiseRefusal({
        suspended: false,
        readOnly: true,
        allowedWhilePaused: true,
        beingErased: false,
      }),
    ).toBeNull();
  });

  it("a read-only academy that is erasing or erased is refused even with the setting on", () => {
    const e = raiseRefusal({
      suspended: false,
      readOnly: true,
      allowedWhilePaused: true,
      beingErased: true,
    });
    expect(code(e)).toContain("academy_read_only");
  });

  it("a suspended academy is refused whatever the setting", () => {
    for (const allowedWhilePaused of [false, true])
      for (const readOnly of [false, true])
        for (const beingErased of [false, true])
          expect(
            code(raiseRefusal({ suspended: true, readOnly, allowedWhilePaused, beingErased })),
          ).toContain("academy_suspended");
  });
});

describe("the setting and the endpoint", () => {
  const read = (f: string) => readFileSync(join(__dirname, f), "utf8");

  it("is a tenant-scope boolean, default false, edited with settings.tenant.edit", () => {
    const src = read("../../settings/functions/settings-definitions.function.ts");
    const at = src.indexOf(`"${RAISE_WHILE_PAUSED_KEY}"`);
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(at, at + 400);
    expect(block).toContain('type: "boolean"');
    expect(block).toContain("default: false");
    expect(block).toContain("sales(");
    expect(block).toMatch(/sales\([^)]*,\s*false\)/); // academy only, never a branch override
  });

  it("the one-off invoice endpoint checks the rule right after the permission", () => {
    const src = read("../../billing/actions/api-billing.action.ts");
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

describe("how the rule reads its inputs", () => {
  const src = readFileSync(join(__dirname, "../functions/raise-while-paused.function.ts"), "utf8");

  it("reads the setting straight from the Settings Service, never the cached copy", () => {
    expect(src).toContain("settings.tenantValuesInternal(");
    expect(src).not.toContain("tenantValues(a.");
    expect(src).not.toMatch(/from "\.\/settings-read"/);
  });

  it("reads the academy's status through tenancy's summary and fails closed", () => {
    expect(src).toContain("tenancy.tenantSummaries(");
    expect(src).toContain('"erasing", "erased"');
    expect(src).toMatch(/status === undefined \|\| ERASURE_STATUSES\.includes\(status\)/);
    expect(src).toMatch(/catch \{\s*return true;/);
  });
});

describe("POST /commerce/admin/invoices while the academy is paused", () => {
  let W: World;
  const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    W = await makeWorld("raisep");
    // The endpoint finds the athlete's scope through a membership (as billing.test.ts does).
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "Monthly squad",
        active: true,
      },
      { authData: W.owner },
    );
    await commerce.startMembership(
      {
        athleteId: W.athleteId,
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        planId: plan.id,
        planName: "Monthly squad",
        priceMinor: 45_000,
        cadence: "monthly",
        startsOn: new Date().toISOString().slice(0, 10),
        sourceKey: `rwp-${randomBytes(6).toString("hex")}`,
      },
      { authData: W.owner },
    );
  });

  const put = (value: boolean) =>
    settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: RAISE_WHILE_PAUSED_KEY, value },
      { authData: W.owner },
    );

  const raise = (patch: { tenantReadOnly?: boolean; tenantStatus?: "suspended" }) =>
    commerce.issueOneOffInvoice(
      {
        idempotencyKey: idem(),
        athleteId: W.athleteId,
        description: "Private session",
        amountMinor: 10_000,
        dueOn: due,
      },
      { authData: { ...W.finance, ...patch } },
    );

  const refusedWith = async (p: Promise<unknown>) => {
    const e = (await p.then(
      () => null,
      (err: unknown) => err,
    )) as { code?: string; message?: string; details?: unknown } | null;
    expect(e?.code).toBe("failed_precondition");
    return JSON.stringify([e?.message, e?.details]);
  };

  it("an active academy raises an invoice, whatever the setting", async () => {
    await put(false);
    expect(await raise({})).toMatchObject({ status: "issued" });
  });

  it("a read-only academy is refused while the setting is off (the default)", async () => {
    await put(false);
    expect(await refusedWith(raise({ tenantReadOnly: true }))).toContain("read_only");
  });

  it("a read-only academy raises one once the setting is on, and is refused again when it is turned off", async () => {
    await put(true);
    expect(await raise({ tenantReadOnly: true })).toMatchObject({ status: "issued" });
    await put(false);
    expect(await refusedWith(raise({ tenantReadOnly: true }))).toContain("read_only");
  });

  it("a suspended academy is refused whatever the setting", async () => {
    await put(true);
    expect(await refusedWith(raise({ tenantStatus: "suspended" }))).toContain("suspended");
    expect(await refusedWith(raise({ tenantReadOnly: true, tenantStatus: "suspended" }))).toContain(
      "suspended",
    );
    await put(false);
  });
});
