import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * Staff CSV import (row 12.28): the dry run reports and invites nobody; the commit invites the
 * valid rows through the single-invite path; a retry is a no-op; the plan's staff-login room is
 * a file error; another academy's open invites never collide.
 */

async function academy(tag: string, plan: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const ownerUser = await identity.createUser({
    email: `${testSlug(`${tag}o`)}@example.test`,
    name: "Olivia Owner",
    password: null,
    givenName: "Olivia",
    familyName: "Owner",
  });
  const owner = authAs({
    tenantID: t.tenantId,
    userID: ownerUser.userId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  await tenancy.setAcademyPlan({ plan, source: "self_serve" }, { authData: owner });
  await iam.grantFounder({ authData: owner });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
beforeAll(async () => {
  A = await academy("simp", "pro");
});

const csv = (...emails: string[]) =>
  ["email,name,role", ...emails.map((e) => `${e},Sam Person,coach`)].join("\n");

describe("staff import", () => {
  it("dry run reports without inviting; the commit invites; a retry is a no-op", async () => {
    const e1 = `${testSlug("si1")}@example.test`;
    const e2 = `${testSlug("si2")}@example.test`;
    const file = `${csv(e1, e2)}\nnot-an-email,X Y,coach`;
    const dry = await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: file, dryRun: true },
      { authData: A.owner },
    );
    expect(dry).toMatchObject({ dryRun: true, total: 3, valid: 2, invalid: 1, created: [] });
    const before = (await iam.staffInvites({ authData: A.owner })).invites.length;

    const key = idem();
    const done = await iam.importStaffInvites(
      { idempotencyKey: key, csv: file, dryRun: false },
      { authData: A.owner },
    );
    expect(done.created).toHaveLength(2);
    const again = await iam.importStaffInvites(
      { idempotencyKey: key, csv: file, dryRun: false },
      { authData: A.owner },
    );
    expect(again.created).toEqual(done.created);
    expect((await iam.staffInvites({ authData: A.owner })).invites.length).toBe(before + 2);

    // A new import of the same file now reads both addresses as open invites.
    const redo = await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: file, dryRun: true },
      { authData: A.owner },
    );
    expect(redo.valid).toBe(0);
  });

  it("reports the plan's staff-login room as a file error", async () => {
    const S = await academy("simps", "starter");
    const many = Array.from({ length: 12 }, (_, i) => `${testSlug(`sp${i}`)}@example.test`);
    const r = await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: csv(...many), dryRun: true },
      { authData: S.owner },
    );
    expect(r.fileErrors.length).toBeGreaterThan(0);
  });

  it("another academy's open invites do not collide (RLS)", async () => {
    const B = await academy("simpb", "pro");
    const shared = `${testSlug("sishared")}@example.test`;
    await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: csv(shared), dryRun: false },
      { authData: A.owner },
    );
    const r = await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: csv(shared), dryRun: true },
      { authData: B.owner },
    );
    expect(r.valid).toBe(1);
  });
});
