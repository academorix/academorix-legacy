import { effectivePasswordPolicy, effectiveSessionMaxAgeHours } from "@academorix/identity";
import { beforeAll, describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import { academySecurityValues } from "./security-settings";

/*
 * S.63 (spec 044 Req 5.8 / 7.5, spec 049): an academy's stricter password minimum and shorter
 * session lifetime reach identity through the settings batch read; the Platform Minimum stays
 * the floor.
 */

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const put = (key: string, value: unknown) =>
    settings.putValue({ idempotencyKey: idem(), scope: "tenant", key, value }, { authData: owner });
  return { tenantId: t.tenantId, put };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let strict: Awaited<ReturnType<typeof academy>>;
let plain: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  strict = await academy("secs");
  plain = await academy("secp");
  await strict.put("security.password.minLength", 14);
  await strict.put("security.session.maxAgeHours", 12);
});

describe("academy security values (S.63)", () => {
  it("applies the strictest academy minimum and shortest session across memberships", async () => {
    const values = await academySecurityValues([strict.tenantId, plain.tenantId]);
    expect(values.get(strict.tenantId)).toMatchObject({ minLength: 14, sessionMaxAgeHours: 12 });
    const all = [...values.values()];
    expect(effectivePasswordPolicy(all).minLength).toBe(14);
    expect(effectiveSessionMaxAgeHours(all)).toBe(12);
  });

  it("keeps the Platform Minimum as the floor", async () => {
    const values = await academySecurityValues([plain.tenantId]);
    expect(values.get(plain.tenantId)?.minLength).toBe(8);
    expect(effectivePasswordPolicy([...values.values()]).minLength).toBe(8);
    // An academy can't store a weaker rule, and a weaker value never lowers the floor.
    expect(await code(plain.put("security.password.minLength", 6))).toBe("failed_precondition");
    expect(effectivePasswordPolicy([{ minLength: 6 }]).minLength).toBe(8);
    expect(await academySecurityValues([])).toEqual(new Map());
  });

  it("the batch read refuses keys that are not public academy keys", async () => {
    expect(
      await code(
        settings.tenantValuesInternal({ tenantIds: [plain.tenantId], keys: ["appearance.locale"] }),
      ),
    ).toBe("invalid_argument");
  });
});
