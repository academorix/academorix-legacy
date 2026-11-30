import type { MemberConfig } from "@academorix/api";
import { withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { serveMember } from "../modules/config/actions/api.action";
import { getOrm } from "../database/orm";
import { effectiveFlags } from "../modules/flags/services/store.service";
import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

/*
 * Requirement 4 against the real store: layering order (Property 1), closure over the catalogue
 * (Property 2), audit / history (4.4), idempotency per operator (Property 8) and the ETag change
 * an override causes (4.7).
 */

const historyCount = async (key: string) => {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM override_history WHERE key = ?`, [
      key,
    ]),
  );
  return Number(rows[0]!.n);
};

describe("flag overrides", () => {
  let A: ConfigAcademy;
  const op = operatorAuth();
  const set = (
    layer: "global" | "tenant" | "user",
    key: string,
    value: boolean | string | number | null,
    extra: { tenantId?: string; userId?: string } = {},
    idempotencyKey = idem(),
  ) =>
    config.setFlagOverride(
      { idempotencyKey, layer, key, value, reason: "test", ...extra },
      { authData: op },
    );

  beforeAll(async () => {
    A = await configAcademy("cflg");
  });

  it("layers default → global → tenant → user (Property 1)", async () => {
    const who = { tenantID: A.tenantId, userID: A.parent.userID };
    expect((await effectiveFlags(who)).values["earlyAccess"]).toBe(false);
    await set("global", "earlyAccess", true);
    expect((await effectiveFlags(who)).values["earlyAccess"]).toBe(true);
    await set("tenant", "earlyAccess", false, { tenantId: A.tenantId });
    expect((await effectiveFlags(who)).values["earlyAccess"]).toBe(false);
    await set("user", "earlyAccess", true, { userId: A.parent.userID });
    const f = await effectiveFlags(who);
    expect(f).toMatchObject({ source: "store" });
    expect(f.values["earlyAccess"]).toBe(true);
    // Another user of the same academy keeps the tenant value.
    expect(
      (await effectiveFlags({ tenantID: A.tenantId, userID: A.owner.userID })).values[
        "earlyAccess"
      ],
    ).toBe(false);
    // Removing (null) falls back a layer; clean up the global row for other tests.
    await set("user", "earlyAccess", null, { userId: A.parent.userID });
    await set("global", "earlyAccess", null);
    expect((await effectiveFlags(who)).values["earlyAccess"]).toBe(false);
  });

  it("refuses a key outside the catalogue, naming it; no row changes (Property 2)", async () => {
    const before = await historyCount("notAFlag");
    await expect(set("global", "notAFlag", true)).rejects.toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("notAFlag"),
    });
    expect(await historyCount("notAFlag")).toBe(before);
  });

  it("refuses a layer the key does not allow with failed_precondition (4.3)", async () => {
    const before = await historyCount("studio");
    await expect(set("user", "studio", true, { userId: A.owner.userID })).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(set("global", "studio", "on")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(set("tenant", "studio", true)).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect(await historyCount("studio")).toBe(before);
  });

  it("records the change with layer, key, before and after (4.4)", async () => {
    await set("tenant", "trials", true, { tenantId: A.tenantId });
    const r = await set("tenant", "trials", false, { tenantId: A.tenantId });
    expect(r).toMatchObject({ layer: "tenant", key: "trials", before: true, after: false });
    expect(r.subject).toBe(A.tenantId);
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ layer: string; before: unknown; after: unknown; reason: string }[]>(
        `SELECT layer, before, after, reason FROM override_history WHERE key = 'trials' ORDER BY at`,
      ),
    );
    expect(rows.slice(-2)).toEqual([
      { layer: "tenant", before: null, after: true, reason: "test" },
      { layer: "tenant", before: true, after: false, reason: "test" },
    ]);
    const list = await config.listFlagOverrides(
      { layer: "tenant", tenantId: A.tenantId },
      { authData: op },
    );
    expect(list.overrides.find((o) => o.key === "trials")?.value).toBe(false);
  });

  it("a replayed Idempotency-Key writes once and answers the same (Property 8)", async () => {
    const key = idem();
    const before = await historyCount("bookings");
    const first = await set("tenant", "bookings", true, { tenantId: A.tenantId }, key);
    const again = await set("tenant", "bookings", true, { tenantId: A.tenantId }, key);
    expect(again).toEqual(first);
    expect(await historyCount("bookings")).toBe(before + 1);
  });

  it("an override changes the affected Member Config's ETag (4.7)", async () => {
    const r1 = await serveMember(A.owner, undefined);
    const etag = r1.headers["ETag"]!;
    expect((await serveMember(A.owner, etag)).status).toBe(304);
    await set("tenant", "payroll", false, { tenantId: A.tenantId }); // on by default in test (development)
    const r2 = await serveMember(A.owner, etag);
    expect(r2.status).toBe(200);
    expect(r2.headers["ETag"]).not.toBe(etag);
    expect((JSON.parse(r2.body!) as MemberConfig).modules.enabled).not.toContain("payroll");
  });
});
