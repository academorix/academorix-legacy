import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "#lib/testing";
import { getOrm } from "../database/orm";
import { provisionAcademy } from "./test-fixtures";

/*
 * G-1 (store listing 13+): `minor.ownLogin.minAge` can no longer be set below 13, and a value an
 * academy stored while the floor was 8 reads as 13 (the resolver's range step), so no consuming
 * service ever sees it. The people side (the link and `self` access refused under 13 whatever the
 * value) is services/academorix/academy/people/own-login-age.test.ts.
 */

const KEY = "minor.ownLogin.minAge";

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let A: Awaited<ReturnType<typeof provisionAcademy>>;
beforeAll(async () => {
  A = await provisionAcademy("ownlogin");
});

const put = (value: unknown) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: KEY, value },
    { authData: A.owner },
  );

const effective = async () =>
  (await settings.effectiveInternal({ scope: "tenant" }, { authData: A.owner })).entries.find(
    (e) => e.key === KEY,
  );

/** A value stored the way the write path stores it, but without its range check (an old row). */
async function storeRaw(value: number) {
  const tenantUuid = fromPublicId("tenant", A.tenantId);
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `INSERT INTO scope_values (tenant_id, scope_kind, scope_ref, key, value, cleared, enforced,
         version, seq, updated_by, updated_at)
       VALUES (?::uuid, 'tenant', '', ?, ?::jsonb, false, false, 1, nextval('settings_seq'), 'test', now())
       ON CONFLICT (tenant_id, scope_kind, scope_ref, key) DO UPDATE SET value = EXCLUDED.value,
         cleared = false, version = scope_values.version + 1, seq = EXCLUDED.seq`,
      [tenantUuid, KEY, JSON.stringify(value)],
    ),
  );
}

describe("own login age floor (G-1)", () => {
  it("refuses a value below 13 and accepts 13 to 18", async () => {
    for (const v of [8, 10, 12]) expect(await code(put(v)), String(v)).toBe("invalid_argument");
    expect(await code(put(19))).toBe("invalid_argument");
    expect(await code(put(13))).toBe("ok");
    expect((await effective())?.value).toBe(13);
    expect(await code(put(16))).toBe("ok");
    expect((await effective())?.value).toBe(16);
  });

  it("a value stored below 13 before the floor moved reads as 13", async () => {
    await storeRaw(8);
    const e = await effective();
    expect(e?.value).toBe(13);
    expect(e?.source).toBe("tenant");
    await storeRaw(12);
    expect((await effective())?.value).toBe(13);
    // A stored value inside the range is untouched.
    await storeRaw(15);
    expect((await effective())?.value).toBe(15);
  });
});
