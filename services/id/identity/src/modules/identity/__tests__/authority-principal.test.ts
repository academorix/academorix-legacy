import { createHash, randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../services/auth.service";
import { createAuthorityInvitation } from "../actions/authority-members.action";
import { getAuth } from "../services/better-auth.service";
import {
  authorizeRealmHost,
  exchangeRealmHostCode,
  liveRealmHostDeps,
  type RealmHostDeps,
} from "../actions/custom-host-sign-in.action";
import { db } from "../../../infra/database";

/*
 * Sign-in by realm, step c: the authority principal and its isolation, both ways.
 *
 *   - an official joins by invitation (the invited, verified address only; once);
 *   - only an official gets a code for the authority's host; the session made there is an
 *     authority principal: no tenant, no grants, X-Tenant-Hint ignored even for an academy the
 *     same person belongs to;
 *   - with that session every academy endpoint answers not_found; personal and Oversight
 *     endpoints work;
 *   - an academy member's session gets not_found on an Oversight endpoint;
 *   - a suspended official's session is dead on the next call.
 */

const password = randomBytes(18).toString("base64url");
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.gov`;
  const user = await identity.createUser({
    email,
    name: `${tag} Official`,
    password,
    givenName: tag,
    familyName: "Official",
    verified: true,
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  return {
    email,
    userId: user.userId,
    token,
    auth: await resolveAuth({ authorization: `Bearer ${token}` }),
  };
}

describe("authority principal", () => {
  let authorityId: string;
  let official: Awaited<ReturnType<typeof person>>;
  let stranger: Awaited<ReturnType<typeof person>>;
  let academyTenant: string;
  let officialAuth: AuthData;
  const host = `officials-${testSlug("h")}.example.gov`;
  let deps: RealmHostDeps;

  beforeAll(async () => {
    const op = await identity.createUser({
      email: `${testSlug("op")}@example.test`,
      name: "Operator",
      password: null,
      givenName: "Op",
      familyName: "Erator",
      verified: true,
    });
    authorityId = (
      await tenancy.createAuthority({
        operatorId: op.userId,
        slug: testSlug("nysa"),
        shortName: "NYSA",
        name: { en: "National Youth Sports Authority" },
      })
    ).id;
    official = await person("off");
    stranger = await person("str");
    // The official is also an academy's founder: two memberships, two contexts.
    const founded = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy ap",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("ap"),
      },
      { authData: official.auth },
    );
    academyTenant = founded.tenantId;
    // Founding enters the academy on the founder's session and replaces its token (ACA-2769,
    // flag identity.sessionRotation; 982f7beb05 hands the new one on): the old token is refused
    // from then on, so the official goes on with the new one, as the app does.
    if (founded.sessionToken) {
      official = {
        ...official,
        token: founded.sessionToken,
        auth: await resolveAuth({ authorization: `Bearer ${founded.sessionToken}` }),
      };
    }
    deps = {
      realmOf: async (h) =>
        h === host ? { kind: "authority", id: authorityId, tenantId: null } : null,
      belongs: liveRealmHostDeps.belongs,
      guestRoleIn: liveRealmHostDeps.guestRoleIn,
    };
  });

  it("joins by invitation: the invited address only, once", async () => {
    const inv = await createAuthorityInvitation(
      authorityId,
      {
        email: official.email.toUpperCase(),
        role: "chairman",
        admin: true,
        reach: { allReach: true, officeIds: [], areaIds: [], sports: null },
      },
      { userId: official.userId, name: "Ops" },
    );
    const open = await identity.authorityInvitation({ token: inv.token });
    expect(open).toMatchObject({ state: "open", role: "chairman", emailDomain: "example.gov" });
    expect(JSON.stringify(open)).not.toContain(official.email);
    // Another account can't use it, and doesn't burn it.
    expect(
      await code(
        identity.acceptAuthorityInvitation({ token: inv.token }, { authData: stranger.auth }),
      ),
    ).toBe("failed_precondition");
    const ok = await identity.acceptAuthorityInvitation(
      { token: inv.token },
      { authData: official.auth },
    );
    expect(ok.authority.shortName).toBe("NYSA");
    // A retry by the same person answers the same (a lost answer is safe to repeat) …
    expect(
      (await identity.acceptAuthorityInvitation({ token: inv.token }, { authData: official.auth }))
        .authority.shortName,
    ).toBe("NYSA");
    // … and anyone else still can't use it.
    expect(
      await code(
        identity.acceptAuthorityInvitation({ token: inv.token }, { authData: stranger.auth }),
      ),
    ).toBe("failed_precondition");
    expect((await identity.authorityInvitation({ token: inv.token })).state).toBe("used");
    expect((await identity.authorityInvitation({ token: "nonsense" })).state).toBe("unknown");
  });

  it("gives only an official a code for the authority's host", async () => {
    expect(
      await code(
        authorizeRealmHost(stranger.auth, { host, codeChallenge: pkce().challenge }, deps),
      ),
    ).toBe("not_found");
    // A password sign-in never opens an authority host (owner, 16 Nov): the session ends there.
    const pw = pkce();
    const { code: c0 } = await authorizeRealmHost(
      official.auth,
      { host, codeChallenge: pw.challenge },
      deps,
    );
    const viaPassword = await exchangeRealmHostCode(
      { host, code: c0, codeVerifier: pw.verifier },
      deps,
    );
    expect(await code(resolveAuth({ authorization: `Bearer ${viaPassword.token}` }))).toBe(
      "unauthenticated",
    );
    // The official signs in with a passkey (stamped as the passkey ceremony would).
    await db.exec`
      UPDATE "session" SET "signInMethod" = 'passkey', "secondFactor" = 'passkey'
      WHERE token = ${official.token}`;
    const p = pkce();
    const { code: c } = await authorizeRealmHost(
      official.auth,
      { host, codeChallenge: p.challenge },
      deps,
    );
    const out = await exchangeRealmHostCode({ host, code: c, codeVerifier: p.verifier }, deps);
    // A tenant hint for the person's own academy is ignored on an authority session.
    officialAuth = await resolveAuth({
      authorization: `Bearer ${out.token}`,
      tenantHint: academyTenant,
      scopePath: "x",
    });
    expect(officialAuth).toMatchObject({
      principal: "authority",
      tenantID: null,
      grants: [],
      permissions: [],
      activeScopePath: null,
      operator: false,
      realm: { kind: "authority", id: authorityId },
      authority: { authorityID: authorityId, role: "chairman", admin: true, allReach: true },
    });
  });

  it("keeps the authority session off every academy endpoint", async () => {
    const as = { authData: officialAuth };
    expect(await code(tenancy.tenantContext(as))).toBe("not_found");
    expect(await code(tenancy.myOrganizations(as))).toBe("not_found");
    expect(
      await code(identity.switchTenant({ idempotencyKey: idem(), tenantId: academyTenant }, as)),
    ).toBe("not_found");
    // Personal and Oversight endpoints work.
    expect((await identity.authorityMe(as)).principal.authorityID).toBe(authorityId);
    expect(await code(identity.me(as))).toBe("ok");
    expect((await identity.authorityMembers(as)).members.map((m) => m.userId)).toContain(
      official.userId,
    );
  });

  it("keeps academy members off Oversight endpoints, the same person included", async () => {
    // The same person's own (auth host) session is a member principal: not an official there.
    const member = await resolveAuth({
      authorization: `Bearer ${official.token}`,
      tenantHint: academyTenant,
    });
    expect(member.principal).toBe("member");
    expect(member.tenantID).toBe(academyTenant);
    expect(await code(identity.authorityMe({ authData: member }))).toBe("not_found");
    expect(await code(identity.authorityMembers({ authData: member }))).toBe("not_found");
    expect(await code(identity.authorityMe({ authData: stranger.auth }))).toBe("not_found");
  });

  it("keeps the last administrator and ends a suspended official's session at once", async () => {
    expect(
      await code(
        identity.removeAuthorityMember({ userId: official.userId }, { authData: officialAuth }),
      ),
    ).toBe("failed_precondition");
    const token = (await db.queryRow<{ token: string }>`
        SELECT token FROM "session" WHERE "realmKind" = 'authority' AND "realmId" = ${authorityId}
        ORDER BY "createdAt" DESC LIMIT 1`)!.token;
    await db.exec`UPDATE authority_members SET status = 'suspended' WHERE user_id = ${official.userId}`;
    expect(await code(resolveAuth({ authorization: `Bearer ${token}` }))).toBe("unauthenticated");
    await db.exec`UPDATE authority_members SET status = 'active' WHERE user_id = ${official.userId}`;
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).principal).toBe("authority");
  });
});

describe("the local end-to-end path (dev seed, no fakes in the allow-list)", () => {
  let stranger: Awaited<ReturnType<typeof person>>;
  beforeAll(async () => {
    stranger = await person("e2s");
  });

  it("signs a seeded official in on the authority host and only with a passkey", async () => {
    const seed = await identity.seedAuthority({ slug: testSlug("e2e") });
    const again = await identity.seedAuthority({ slug: seed.hosts.officials.split(".")[1] });
    expect(again.authorityId).toBe(seed.authorityId);
    const chair = seed.officials.find((o) => o.admin)!;
    const inspector = seed.officials.find((o) => !o.admin)!;
    const host = seed.hosts.officials;

    const pass = await identity.devSignIn({ email: chair.email, method: "passkey" });
    const viaAuthHost = await resolveAuth({ authorization: `Bearer ${pass.token}` });
    const p = pkce();
    const { code: c } = await identity.authorizeRealmHostCode(
      { host, codeChallenge: p.challenge },
      { authData: viaAuthHost },
    );
    const out = await identity.exchangeRealmHostCodeApi({
      host,
      code: c,
      codeVerifier: p.verifier,
    });
    const onHost = await resolveAuth({ authorization: `Bearer ${out.token}` });
    expect(onHost).toMatchObject({
      principal: "authority",
      tenantID: null,
      authority: { authorityID: seed.authorityId, role: "chairman", admin: true },
    });
    expect((await identity.authorityMe({ authData: onHost })).principal.authorityID).toBe(
      seed.authorityId,
    );
    const members = await identity.authorityMembers({ authData: onHost });
    expect(members.members.map((m) => m.userId).sort()).toEqual(
      [chair.userId, inspector.userId].sort(),
    );

    // A plain dev sign-in (no method) never opens the authority host.
    const plain = await identity.devSignIn({ email: inspector.email });
    const q = pkce();
    const { code: c2 } = await identity.authorizeRealmHostCode(
      { host, codeChallenge: q.challenge },
      { authData: await resolveAuth({ authorization: `Bearer ${plain.token}` }) },
    );
    const out2 = await identity.exchangeRealmHostCodeApi({
      host,
      code: c2,
      codeVerifier: q.verifier,
    });
    expect(await code(resolveAuth({ authorization: `Bearer ${out2.token}` }))).toBe(
      "unauthenticated",
    );
    // Someone who is no official gets not_found at authorize.
    expect(
      await code(
        identity.authorizeRealmHostCode(
          { host, codeChallenge: pkce().challenge },
          { authData: stranger.auth },
        ),
      ),
    ).toBe("not_found");
  });
});
