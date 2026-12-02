import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";

/*
 * "My realms" isolation (AuthRealmStates E; tenancy my-realms.ts, identity realm-support.ts):
 *
 *   - the caller sees ONLY their own places: their academies, their organizations, their
 *     authorities; never another person's;
 *   - an authority place is listed from a platform session (no authority session), with the
 *     authority's public facts and the person's role word only: never its reach, offices, areas,
 *     admin flag or any record;
 *   - a suspended official's place, or a suspended authority, is not listed.
 */

const password = randomBytes(18).toString("base64url");

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const { userId } = await identity.createUser({
    email,
    name: `${tag} Mansoori`,
    password,
    givenName: tag,
    familyName: "Mansoori",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  return { userId, auth: await resolveAuth({ authorization: `Bearer ${token}` }) };
}

const academy = (slug: string) => ({
  idempotencyKey: idem(),
  name: `Academy ${slug}`,
  sports: ["football"],
  country: "AE",
  language: "en",
  slug,
});

describe("my realms", () => {
  let khalid: Awaited<ReturnType<typeof person>>;
  let mariam: Awaited<ReturnType<typeof person>>;
  let khalidAcademy: string;
  let mariamAcademy: string;
  let authorityId: string;

  beforeAll(async () => {
    khalid = await person("mrk");
    mariam = await person("mrm");
    khalidAcademy = (
      await tenancy.createAcademy(academy(testSlug("mrka")), { authData: khalid.auth })
    ).tenantId;
    mariamAcademy = (
      await tenancy.createAcademy(academy(testSlug("mrma")), { authData: mariam.auth })
    ).tenantId;
    const op = await identity.createUser({
      email: `${testSlug("mrop")}@example.test`,
      name: "Operator",
      password: null,
      givenName: "Op",
      familyName: "Erator",
      verified: true,
    });
    authorityId = (
      await tenancy.createAuthority({
        operatorId: op.userId,
        slug: testSlug("mrnysa"),
        shortName: "NYSA",
        name: { en: "NYSA Oversight", ar: "رقابة الهيئة" },
      })
    ).id;
    // Khalid is one of the authority's officials, with a reach of his own.
    await db.exec`
      INSERT INTO authority_members (authority_id, user_id, role, is_admin, all_reach, office_ids)
      VALUES (${fromPublicId("authority", authorityId)}, ${khalid.userId}, 'auditor', true, false,
        ARRAY['off_dubai']::text[])`;
  });

  it("lists the caller's academy, organization and authority place, and nothing of anyone else's", async () => {
    const { realms } = await tenancy.myRealms({ authData: khalid.auth });
    expect(realms.map((r) => r.kind)).toEqual(["academy", "organization", "authority"]);
    expect(realms[0]).toMatchObject({ kind: "academy", id: khalidAcademy });
    expect(realms.map((r) => r.id)).not.toContain(mariamAcademy);
    const [org] = (await tenancy.myOrganizations({ authData: khalid.auth })).organizations;
    expect(realms[1]).toMatchObject({ kind: "organization", id: org?.id, role: "owner" });
  });

  it("lists the authority place from a platform session, with public facts and the role only", async () => {
    // A member principal on the platform host: no authority session was made.
    expect(khalid.auth.principal).not.toBe("authority");
    const { realms } = await tenancy.myRealms({ authData: khalid.auth });
    const place = realms.find((r) => r.kind === "authority");
    expect(place).toEqual({
      kind: "authority",
      id: authorityId,
      name: "NYSA Oversight",
      names: { en: "NYSA Oversight", ar: "رقابة الهيئة" },
      role: "auditor",
      host: null,
      logoUrl: null,
    });
    // Nothing of the authority's beyond that: no reach, office, admin flag.
    expect(JSON.stringify(realms)).not.toMatch(/off_dubai|allReach|officeIds|areaIds|isAdmin/);
  });

  it("another person sees only their own places", async () => {
    const { realms } = await tenancy.myRealms({ authData: mariam.auth });
    expect(realms.map((r) => r.kind)).toEqual(["academy", "organization"]);
    expect(realms[0]).toMatchObject({ id: mariamAcademy });
    expect(realms.map((r) => r.id)).not.toContain(khalidAcademy);
    expect(realms.map((r) => r.id)).not.toContain(authorityId);
  });

  it("drops a suspended official's place", async () => {
    await db.exec`
      UPDATE authority_members SET status = 'suspended'
      WHERE authority_id = ${fromPublicId("authority", authorityId)} AND user_id = ${khalid.userId}`;
    const { realms } = await tenancy.myRealms({ authData: khalid.auth });
    expect(realms.map((r) => r.kind)).not.toContain("authority");
  });
});
