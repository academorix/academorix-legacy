import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";

/*
 * ACA-2645: a coded settings page (`GET|PATCH /settings/:key`, key `<scopeId|tenant>:<page>`) at a
 * node names that node in its key, so the server re-checks it (AGENTS.md rule 10). An admin granted
 * on the North branch:
 *   - reads North's page and the academy's as before;
 *   - reading South's page (a sibling branch) answers not_found, so neither its values nor its
 *     existence reach them;
 *   - saving South's page is refused (the Setting Value's node permission on South's path).
 */

/** The error's code (`permission_denied`, `not_found` …), read without a type assertion. */
function codeOf(e: unknown): string {
  if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string")
    return e.code;
  return String(e);
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return codeOf(e);
  }
};

let owner: ReturnType<typeof authAs>;
let northAdmin: ReturnType<typeof authAs>;
let northId: string;
let southId: string;

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "ssg group",
    slug: testSlug("ssg"),
    name: "ssg academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = (name: string) =>
    tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name },
      { authData: owner },
    );
  const north = await branch("North");
  const south = await branch("South");
  northId = north.id;
  southId = south.id;
  northAdmin = authAs({ tenantID: t.tenantId, grants: [grant("admin", north.path)] });
  // South keeps a contact email of its own.
  await tenancy.saveScopeSettings(
    { idempotencyKey: idem(), key: `${southId}:general`, values: { email: "south@example.com" } },
    { authData: owner },
  );
});

describe("coded settings pages at a node (ACA-2645)", () => {
  it("reads the caller's own branch and the academy as before", async () => {
    expect(
      await code(tenancy.scopeSettings({ key: `${northId}:general` }, { authData: northAdmin })),
    ).toBe("ok");
    expect(
      await code(tenancy.scopeSettings({ key: "tenant:general" }, { authData: northAdmin })),
    ).toBe("ok");
  });

  it("answers not_found for a sibling branch's page", async () => {
    expect(
      await code(tenancy.scopeSettings({ key: `${southId}:general` }, { authData: northAdmin })),
    ).toBe("not_found");
    // The owner, granted on the whole academy, still reads it.
    const south = await tenancy.scopeSettings({ key: `${southId}:general` }, { authData: owner });
    expect(south.values).toMatchObject({ email: "south@example.com" });
  });

  it("refuses a save of a sibling branch's page and leaves it as it was", async () => {
    expect(
      await code(
        tenancy.saveScopeSettings(
          { idempotencyKey: idem(), key: `${southId}:general`, values: { email: "x@example.com" } },
          { authData: northAdmin },
        ),
      ),
    ).toBe("permission_denied");
    const south = await tenancy.scopeSettings({ key: `${southId}:general` }, { authData: owner });
    expect(south.values).toMatchObject({ email: "south@example.com" });
  });
});
