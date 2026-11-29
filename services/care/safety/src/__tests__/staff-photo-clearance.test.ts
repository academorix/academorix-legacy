import { photoBlockedMessage } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, iam, identity, safety, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";
import { clearStaff } from "./testing";

/*
 * The vetting gate with staff official photos (2026-11-14): `staffClearance` asks tenancy's
 * `staffPhotoClearance`. In `warn` (the default) a photo never blocks; in `block` a staff member
 * without an approved photo is not cleared, and that reason is joined to any credential reason.
 */

const as = (a: AuthData) => ({ authData: a });

let owner: AuthData;
let tenantId: string;
let rootPath: string;
let rootScopeId: string;
let cleared: { staffId: string; userId: string };
let lapsed: { staffId: string; userId: string };

async function staff(name: string) {
  const userId = authAs({ tenantID: tenantId }).userID;
  const { staffId } = await tenancy.saveStaff(
    { userId, name, title: "Coach", email: null },
    as(owner),
  );
  return { staffId, userId };
}

const clearance = async () =>
  new Map(
    (
      await safety.staffClearance({ staffIds: [cleared.staffId, lapsed.staffId] }, as(owner))
    ).staff.map((s) => [s.staffId, s]),
  );

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "spc group",
    slug: testSlug("spc"),
    name: "spc academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  tenantId = t.tenantId;
  rootPath = t.rootPath;
  rootScopeId = t.rootScopeId;
  owner = authAs({ tenantID: tenantId, grants: [grant("owner", rootPath)], name: "Olivia" });
  cleared = await staff("Cleo Cleared");
  lapsed = await staff("Lars Lapsed");
  await clearStaff([cleared.staffId], as(owner));
  await safety.syncStaff(
    { staffId: lapsed.staffId, name: "Lars Lapsed", title: "Coach" },
    as(owner),
  );
});

describe("staffClearance and official photos", () => {
  it("warn (default): only credentials decide", async () => {
    const c = await clearance();
    expect(c.get(cleared.staffId)).toMatchObject({ ok: true, blockedReason: null });
    expect(c.get(lapsed.staffId)?.ok).toBe(false);
    expect(c.get(lapsed.staffId)?.blockedReason).not.toContain("official photo");
  });

  it("block: no approved photo is not cleared; reasons are joined", async () => {
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "staff.officialPhoto.missing",
        value: "block",
      },
      as(owner),
    );
    const c = await clearance();
    expect(c.get(cleared.staffId)).toMatchObject({
      ok: false,
      blockedReason: photoBlockedMessage("Test Coach"),
    });
    const both = c.get(lapsed.staffId)!.blockedReason!.split("; ");
    expect(both).toHaveLength(2);
    expect(both[0]).toMatch(/^Lars Lapsed can't be assigned: /);
    expect(both[1]).toBe(photoBlockedMessage("Lars Lapsed"));
  });

  it("block: an approved photo clears the photo part", async () => {
    const coach = authAs({
      tenantID: tenantId,
      userID: cleared.userId,
      grants: [grant("coach", rootPath)],
    });
    // A real coach grant: tenancy asks iam who holds a staff role.
    await identity.addMembership({
      userId: cleared.userId,
      tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: cleared.userId,
        role: "coach",
        scopeId: rootScopeId,
      },
      as(owner),
    );
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "staff_official_photo",
        name: "me.png",
        mime: "image/png",
        sizeBytes: 4,
      },
      as(coach),
    );
    await withTenant(await filesOrm(), coach, async (em) => {
      const row = await em.findOneOrFail(FileRow, { id: up.file.id as never });
      row.status = "clean";
      row.variants = ["256", "1024"];
    });
    await tenancy.submitMyStaffPhoto({ idempotencyKey: idem(), fileId: up.file.id }, as(coach));
    await tenancy.reviewStaffPhoto(
      {
        idempotencyKey: idem(),
        staffId: cleared.staffId,
        pendingFileId: up.file.id,
        decision: "approve",
      },
      as(owner),
    );
    const c = await clearance();
    expect(c.get(cleared.staffId)).toMatchObject({ ok: true, blockedReason: null });
    expect(c.get(lapsed.staffId)?.blockedReason).toContain("official photo");
  });
});
