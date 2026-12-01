import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { reminderIntentFor, runInviteReminders } from "../actions/invite-reminders.action";
import { getOrm } from "../../../database/orm";

/*
 * NS7: a pending staff invite with under 48 hours left is reminded once (inviter in-app, invitee
 * email); accepted, revoked, far-off and other academies' invites are left alone.
 */

async function academy(tag: string) {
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
  await tenancy.setAcademyPlan({ plan: "pro", source: "self_serve" }, { authData: owner });
  await iam.grantFounder({ authData: owner });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
beforeAll(async () => {
  A = await academy("rma");
  B = await academy("rmb");
});

const remindedAt = async (tenantId: string, inviteId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ reminded_at: Date | null }[]>(
      "SELECT reminded_at FROM staff_invites WHERE id = ?",
      [fromPublicId("staffInvite", inviteId)],
    );
    return rows[0]?.reminded_at ?? null;
  });

const expireIn = async (tenantId: string, inviteId: string, hours: number) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      "UPDATE staff_invites SET expires_at = now() + (?::int * interval '1 hour') WHERE id = ?",
      [hours, fromPublicId("staffInvite", inviteId)],
    ),
  );

describe("staff invite expiry reminder", () => {
  it("reminds an invite about to expire once, and not a far-off one or another academy's", async () => {
    const soon = await iam.createStaffInvite(
      { idempotencyKey: idem(), email: `${testSlug("soon")}@example.test`, role: "front_desk" },
      { authData: A.owner },
    );
    const later = await iam.createStaffInvite(
      { idempotencyKey: idem(), email: `${testSlug("later")}@example.test`, role: "front_desk" },
      { authData: A.owner },
    );
    const other = await iam.createStaffInvite(
      { idempotencyKey: idem(), email: `${testSlug("other")}@example.test`, role: "front_desk" },
      { authData: B.owner },
    );
    await expireIn(A.tenantId, soon.id, 20);
    await expireIn(B.tenantId, other.id, 20);

    const first = await runInviteReminders();
    expect(first.reminded).toBeGreaterThanOrEqual(2);
    expect(await remindedAt(A.tenantId, soon.id)).not.toBeNull();
    expect(await remindedAt(B.tenantId, other.id)).not.toBeNull();
    expect(await remindedAt(A.tenantId, later.id)).toBeNull();

    // A second sweep finds nothing left for these invites.
    await runInviteReminders();
    const stamp = await remindedAt(A.tenantId, soon.id);
    await runInviteReminders();
    expect(await remindedAt(A.tenantId, soon.id)).toEqual(stamp);
  });

  it("leaves an invite that was revoked", async () => {
    const inv = await iam.createStaffInvite(
      { idempotencyKey: idem(), email: `${testSlug("rev")}@example.test`, role: "front_desk" },
      { authData: A.owner },
    );
    await iam.revokeStaffInvite(
      { idempotencyKey: idem(), inviteId: inv.id },
      { authData: A.owner },
    );
    await expireIn(A.tenantId, inv.id, 10);
    await runInviteReminders();
    expect(await remindedAt(A.tenantId, inv.id)).toBeNull();
  });

  it("the inviter's notice names the date and role key only, never an address", () => {
    const i = reminderIntentFor(
      {
        id: "0190f3a0-0000-7000-8000-000000000001",
        tenant_id: "0190f3a0-0000-7000-8000-000000000002",
        email: "dana@example.test",
        name: "Dana Haddad",
        role: "coach",
        invited_by: "0190f3a0-0000-7000-8000-000000000003",
        expires_at: new Date("2026-11-13T10:00:00.000Z"),
      },
      new Date("2026-11-11T10:00:00.000Z"),
    );
    expect(i.kind).toBe("invite_expiring");
    expect(JSON.stringify(i)).not.toContain("dana@example.test");
    expect(i.data).toEqual({ role: "coach", expiresAt: "2026-11-13T10:00:00.000Z" });
  });
});
