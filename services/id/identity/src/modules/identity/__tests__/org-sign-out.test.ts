import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";

/*
 * "Sign everyone out now" (tenancy org-sign-out.ts, identity realm-support.ts): an organization's
 * owner or admin ends every session of its members at once, on every device, keeping the session
 * they pressed it from unless they choose otherwise; a viewer can't; a person outside the
 * organization is untouched; the security event carries the organization id and counts only.
 * Only sessions of THIS organization's realms end (CTO ruling b): a member's authority session
 * and their sessions on another organization's or academy's host survive.
 */

const password = randomBytes(18).toString("base64url");

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const { userId } = await identity.createUser({
    email,
    name: `${tag} Haddad`,
    password,
    givenName: tag,
    familyName: "Haddad",
  });
  const signIn = async () => {
    const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
    return { token, auth: await resolveAuth({ authorization: `Bearer ${token}` }) };
  };
  return { email, userId, signIn };
}

const live = async (token: string) =>
  !!(await db.queryRow<{ id: string }>`
    SELECT id FROM "session" WHERE token = ${token} AND "expiresAt" > now()`);

describe("sign everyone out now", () => {
  let owner: Awaited<ReturnType<typeof person>>;
  let admin: Awaited<ReturnType<typeof person>>;
  let viewer: Awaited<ReturnType<typeof person>>;
  let outsider: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  let academyId: string;

  beforeAll(async () => {
    owner = await person("soown");
    admin = await person("soadm");
    viewer = await person("soview");
    outsider = await person("soout");
    const first = await owner.signIn();
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy so",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("soacad"),
      },
      { authData: first.auth },
    );
    const [org] = (await tenancy.myOrganizations({ authData: first.auth })).organizations;
    if (!org) throw new Error("the academy made no organization");
    orgId = org.id;
    academyId = created.tenantId;
    const adds: [typeof admin, "admin" | "viewer"][] = [
      [admin, "admin"],
      [viewer, "viewer"],
    ];
    for (const [who, role] of adds)
      await tenancy.addOrganizationMember(
        {
          idempotencyKey: idem(),
          id: orgId,
          email: who.email,
          name: `${role} Haddad`,
          role,
          academyIds: null,
        },
        { authData: first.auth },
      );
  });

  it("a viewer can't sign everyone out", async () => {
    const v = await viewer.signIn();
    await expect(
      tenancy.endOrganizationSessions(
        { idempotencyKey: idem(), id: orgId, includeMine: false },
        { authData: v.auth },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect(await live(v.token)).toBe(true);
  });

  it("ends every member's sessions but the caller's own, and leaves outsiders alone", async () => {
    const mine = await owner.signIn();
    const myOther = await owner.signIn();
    const a1 = await admin.signIn();
    const a2 = await admin.signIn();
    const v1 = await viewer.signIn();
    const o1 = await outsider.signIn();
    const r = await tenancy.endOrganizationSessions(
      { idempotencyKey: idem(), id: orgId, includeMine: false },
      { authData: mine.auth },
    );
    expect(r).toMatchObject({ people: 3, keptMine: true });
    expect(r.ended).toBeGreaterThanOrEqual(4);
    expect(await live(mine.token)).toBe(true);
    for (const t of [myOther, a1, a2, v1]) expect(await live(t.token)).toBe(false);
    expect(await live(o1.token)).toBe(true);
    const events = await db.queryAll<{ realm_id: string; details: Record<string, unknown> }>`
      SELECT realm_id, details FROM security_events
      WHERE actor_id = ${owner.userId} AND action = 'organization.sessions_ended' ORDER BY at`;
    expect(events.at(-1)).toMatchObject({
      realm_id: orgId,
      details: { people: 3, keptOwn: true },
    });
    expect(JSON.stringify(events.at(-1))).not.toMatch(/@|Haddad/);
  });

  it("ends this organization's realms' sessions only: other realms' sessions survive", async () => {
    const mine = await owner.signIn();
    const onOrgHost = await admin.signIn();
    const onAcademyHost = await admin.signIn();
    const onAuthority = await admin.signIn();
    const onOtherOrg = await viewer.signIn();
    const onOtherAcademy = await viewer.signIn();
    const realm = async (token: string, kind: string, id: string) => {
      await db.exec`UPDATE "session" SET "realmKind" = ${kind}, "realmId" = ${id}
                    WHERE token = ${token}`;
    };
    await realm(onOrgHost.token, "organization", orgId);
    await realm(onAcademyHost.token, "academy", academyId);
    await realm(onAuthority.token, "authority", "aut_0000000000000000000000");
    await realm(onOtherOrg.token, "organization", "acc_0000000000000000000000");
    await realm(onOtherAcademy.token, "academy", "ten_0000000000000000000000");
    await tenancy.endOrganizationSessions(
      { idempotencyKey: idem(), id: orgId, includeMine: false },
      { authData: mine.auth },
    );
    expect(await live(onOrgHost.token)).toBe(false);
    expect(await live(onAcademyHost.token)).toBe(false);
    // Another realm's sessions are not this organization's to end.
    expect(await live(onAuthority.token)).toBe(true);
    expect(await live(onOtherOrg.token)).toBe(true);
    expect(await live(onOtherAcademy.token)).toBe(true);
    await db.exec`DELETE FROM "session" WHERE token = ANY(${[
      onAuthority.token,
      onOtherOrg.token,
      onOtherAcademy.token,
    ]}::text[])`;
  });

  it("an admin may choose to end their own session too", async () => {
    const mine = await admin.signIn();
    const r = await tenancy.endOrganizationSessions(
      { idempotencyKey: idem(), id: orgId, includeMine: true },
      { authData: mine.auth },
    );
    expect(r.keptMine).toBe(false);
    expect(await live(mine.token)).toBe(false);
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${fromPublicId("user", admin.userId)}`;
    expect(left?.n).toBe(0);
  });
});
