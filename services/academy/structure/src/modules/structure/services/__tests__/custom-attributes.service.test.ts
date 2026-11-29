import { beforeAll, describe, expect, it } from "vitest";
import { structure, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../../lib/testing";

/*
 * Custom attributes (row 2.52b): validation, the fixed key, version bumps on a breaking change,
 * archive instead of delete, and who may write.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const kitSize = {
  key: "kit_size",
  entityType: "enrollment",
  sportKey: null,
  type: "select",
  label: { en: "Kit size", ar: "مقاس الطقم", ru: "Размер формы" },
  validation: { options: ["S", "M", "L"] },
};

describe("custom attributes", () => {
  let owner: AuthData;
  let coach: AuthData;

  beforeAll(async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "caf group",
      slug: testSlug("caf"),
      name: "caf academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "owner" });
    coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)], name: "coach" });
  });

  it("creates a select field, refuses a duplicate key and a coded sport key", async () => {
    const f = await structure.createCustomAttribute(
      { idempotencyKey: idem(), ...kitSize },
      { authData: owner },
    );
    expect(f).toMatchObject({ key: "kit_size", version: 1, archived: false });
    expect(f.id).toMatch(/^caf_/);
    expect(
      await code(
        structure.createCustomAttribute(
          { idempotencyKey: idem(), ...kitSize },
          { authData: owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        structure.createCustomAttribute(
          { idempotencyKey: idem(), ...kitSize, key: "pac", sportKey: "football" },
          { authData: owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("a coach can read the fields but not write them", async () => {
    const list = await structure.listCustomAttributes({}, { authData: coach });
    expect(list.canManage).toBe(false);
    expect(list.items.map((i) => i.key)).toContain("kit_size");
    expect(
      await code(
        structure.createCustomAttribute(
          { idempotencyKey: idem(), ...kitSize, key: "school" },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("adding an option keeps the version; removing one bumps it", async () => {
    const [f] = (await structure.listCustomAttributes({}, { authData: owner })).items;
    const wider = await structure.updateCustomAttribute(
      { idempotencyKey: idem(), id: f!.id, validation: { options: ["S", "M", "L", "XL"] } },
      { authData: owner },
    );
    expect(wider.version).toBe(1);
    const narrower = await structure.updateCustomAttribute(
      { idempotencyKey: idem(), id: f!.id, validation: { options: ["M", "L", "XL"] } },
      { authData: owner },
    );
    expect(narrower.version).toBe(2);
    expect(narrower.key).toBe("kit_size");
  });

  it("archive hides the field from forms, keeps its key, and is idempotent", async () => {
    const [f] = (await structure.listCustomAttributes({}, { authData: owner })).items;
    const once = await structure.archiveCustomAttribute(
      { idempotencyKey: idem(), id: f!.id },
      { authData: owner },
    );
    const twice = await structure.archiveCustomAttribute(
      { idempotencyKey: idem(), id: f!.id },
      { authData: owner },
    );
    expect(once.archived && twice.archived).toBe(true);
    expect((await structure.listCustomAttributes({}, { authData: owner })).items).toEqual([]);
    const all = await structure.listCustomAttributes(
      { includeArchived: true },
      { authData: owner },
    );
    expect(all.items.map((i) => i.key)).toEqual(["kit_size"]);
    // The key stays taken: stored values may exist under it.
    expect(
      await code(
        structure.createCustomAttribute(
          { idempotencyKey: idem(), ...kitSize },
          { authData: owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("an id of another kind is refused before any lookup", async () => {
    expect(
      await code(
        structure.archiveCustomAttribute(
          { idempotencyKey: idem(), id: "reg_0000" },
          { authData: owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});
