import { fromPublicId, withGlobal } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { support, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { idem, outcomeOf } from "../../../../lib/testing";
import { auditRecorded } from "../../../audit/src/infra/topics";
import { getOrm } from "../database/orm";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * "Modules added to this type" from Ops (ACA-2583, CTO ruling 2, 28 Nov 2026): only an operator
 * on the roster with `platform_config` and a fresh second factor may add a module to an academy's
 * business type, with a reason; the change lands in the academy's audit log and the operator trail
 * with the module keys before and after (ids and keys only), and the academy page shows it.
 */

let W: SupportWorld;
let supportOnly: AuthData;
let staleFactor: AuthData;

beforeAll(async () => {
  [W, supportOnly, staleFactor] = await Promise.all([
    supportWorld("suptm"),
    operatorWithCapabilities(["support"], { name: "Sami Support" }),
    operatorWithCapabilities(["platform_config"], { name: "Stan Stale", fresh: false }),
  ]);
});
afterEach(() => vi.restoreAllMocks());

const reason = "Owner asked on the call of 28 Nov: the academy runs a reception desk";

const write = (a: AuthData, modules: string[]) =>
  support.setTenantTypeModules(
    { id: W.tenantId, idempotencyKey: idem(), reason, modules },
    { authData: a },
  );

const added = async () => (await tenancy.typeModules({ tenantId: W.tenantId })).academy?.added;

/** The operator-trail rows of the academy for `action`, oldest first. */
const trailOf = async (action: string) =>
  withGlobal(await getOrm(), (em) =>
    em.execute<{ body: string }[]>(
      `SELECT body FROM operator_tenant_log WHERE tenant_id = ?::uuid AND action = ? ORDER BY created_at`,
      [fromPublicId("tenant", W.tenantId), action],
    ),
  );

describe("modules added to this type, from Ops", () => {
  it("is refused to members, to an operator without platform_config, and without a fresh factor", async () => {
    for (const a of [W.owner, W.admin, W.coach])
      expect(await outcomeOf(write(a, ["frontDesk"]))).toBe("support_not_found");
    expect(await outcomeOf(write(supportOnly, ["frontDesk"]))).toBe("support_not_found");
    expect(await outcomeOf(write(staleFactor, ["frontDesk"]))).toBe("operator_step_up_required");
    expect(await added()).toEqual([]);
    expect(await trailOf("academy.type_modules_changed")).toEqual([]);
  });

  it("adds a module the type leaves out, audited with the keys before and after and the reason", async () => {
    const publish = vi.spyOn(auditRecorded, "publish");
    const r = await write(W.operator, ["frontDesk"]);
    expect(r).toEqual({
      businessType: "academy",
      businessTypeLabel: "Sports academy",
      modules: [{ key: "frontDesk", label: "Front desk", added: true }],
    });
    expect(await added()).toEqual(["frontDesk"]);
    const audit = publish.mock.calls
      .map(([m]) => m)
      .find((m) => m.tenantId === W.tenantId && m.action === "academy.type_modules_changed");
    expect(audit).toMatchObject({
      reason,
      target: { type: "settings", id: `${W.tenantId}:type_modules_added` },
      changes: [{ field: "type_modules_added", before: [], after: ["frontDesk"], class: "public" }],
    });
    expect((await trailOf("academy.type_modules_changed"))[0]?.body).toContain(reason);
    // the academy page shows it
    const page = await support.operatorTenant({ id: W.tenantId }, { authData: W.operator });
    expect(page.typeModules).toEqual(r);
  });

  it("refuses a module the type already has (or never leaves out), and writes nothing", async () => {
    const publish = vi.spyOn(auditRecorded, "publish");
    for (const key of ["medical", "safeguarding", "raiseConcern"])
      expect({ key, c: await outcomeOf(write(W.operator, ["frontDesk", key])) }).toEqual({
        key,
        c: "tenancy_module_not_left_out_by_type",
      });
    expect(await added()).toEqual(["frontDesk"]);
    expect(publish.mock.calls.some(([m]) => m.action === "academy.type_modules_changed")).toBe(
      false,
    );
  });

  it("removes it again, audited", async () => {
    const r = await write(W.operator, []);
    expect(r.modules).toEqual([{ key: "frontDesk", label: "Front desk", added: false }]);
    expect(await added()).toEqual([]);
    expect(await trailOf("academy.type_modules_changed")).toHaveLength(2);
  });
});
