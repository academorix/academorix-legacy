import { createHash, randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import {
  authorizeRealmHost,
  exchangeRealmHostCode,
  liveRealmHostDeps,
  onRealmHostRemoved,
  type HostRealm,
  type RealmHostDeps,
} from "../actions/custom-host-sign-in.action";
import { db } from "../../../infra/database";

/*
 * Sign-in by realm, step b: the custom-domain redirect allow-list generalised from "an academy's
 * verified custom domain" to "a registered host of a realm the caller belongs to".
 *
 *   - an organization member gets a code for the organization's host; anyone else `not_found`,
 *     the same answer as an unknown host;
 *   - an authority host is refused until authority membership exists (step c);
 *   - the exchange makes a child session naming the realm, with no active academy for an
 *     organization; the code works once, only with the PKCE verifier, only while the host is still
 *     that realm's and the person still belongs to it;
 *   - removing the host ends its sessions;
 *   - a guest holding a forbidden role of a strict organization gets no child session (r3);
 *   - the live allow-list never takes a platform, Ops or `<slug>.` host (they share the cookie).
 */

const password = randomBytes(18).toString("base64url");
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: `${tag} Haddad`,
    password,
    givenName: tag,
    familyName: "Haddad",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const auth = await resolveAuth({ authorization: `Bearer ${token}` });
  return { userId: user.userId, token, auth };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("realm-host sign-in", () => {
  let owner: Awaited<ReturnType<typeof person>>;
  let stranger: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  const host = `signin-${testSlug("h")}.example.org`;
  let realm: HostRealm;
  /** Real membership checks; the host → realm read is pinned (tenancy's DNS check is its own test). */
  let deps: RealmHostDeps;

  beforeAll(async () => {
    owner = await person("rho");
    stranger = await person("rhs");
    await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy rh",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("rh"),
      },
      { authData: owner.auth },
    );
    orgId = (await tenancy.myOrganizations({ authData: owner.auth })).organizations[0]!.id;
    realm = { kind: "organization", id: orgId, tenantId: null };
    deps = {
      realmOf: async (h) => (h === host ? realm : null),
      belongs: liveRealmHostDeps.belongs,
      guestRoleIn: liveRealmHostDeps.guestRoleIn,
    };
  });

  it("gives an organization member a code for its host, and nobody else", async () => {
    const p = pkce();
    const r = await authorizeRealmHost(owner.auth, { host, codeChallenge: p.challenge }, deps);
    expect(r.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(
      await code(authorizeRealmHost(stranger.auth, { host, codeChallenge: p.challenge }, deps)),
    ).toBe("not_found");
    expect(
      await code(
        authorizeRealmHost(
          owner.auth,
          { host: "other.example.org", codeChallenge: p.challenge },
          deps,
        ),
      ),
    ).toBe("not_found");
    expect(await code(authorizeRealmHost(owner.auth, { host, codeChallenge: "short" }, deps))).toBe(
      "invalid_argument",
    );
  });

  it("refuses an authority host until authority membership exists", async () => {
    const authority: RealmHostDeps = {
      realmOf: async () => ({ kind: "authority", id: "aut_x", tenantId: null }),
      belongs: liveRealmHostDeps.belongs,
      guestRoleIn: liveRealmHostDeps.guestRoleIn,
    };
    expect(
      await code(
        authorizeRealmHost(owner.auth, { host, codeChallenge: pkce().challenge }, authority),
      ),
    ).toBe("not_found");
  });

  it("exchanges the code once for a session naming the realm, with no academy", async () => {
    const p = pkce();
    const { code: c } = await authorizeRealmHost(
      owner.auth,
      { host, codeChallenge: p.challenge },
      deps,
    );
    // Wrong verifier burns the code.
    expect(
      await code(exchangeRealmHostCode({ host, code: c, codeVerifier: pkce().verifier }, deps)),
    ).toBe("permission_denied");
    expect(
      await code(exchangeRealmHostCode({ host, code: c, codeVerifier: p.verifier }, deps)),
    ).toBe("permission_denied");

    const q = pkce();
    const { code: c2 } = await authorizeRealmHost(
      owner.auth,
      { host, codeChallenge: q.challenge },
      deps,
    );
    const out = await exchangeRealmHostCode({ host, code: c2, codeVerifier: q.verifier }, deps);
    const row = await db.queryRow<{
      realmKind: string;
      realmId: string;
      activeTenantId: string | null;
      customHost: string;
    }>`SELECT "realmKind", "realmId", "activeTenantId", "customHost" FROM "session" WHERE token = ${out.token}`;
    expect(row).toEqual({
      realmKind: "organization",
      realmId: orgId,
      activeTenantId: null,
      customHost: host,
    });
    const a = await resolveAuth({ authorization: `Bearer ${out.token}` });
    expect(a.userID).toBe(owner.userId);
    expect(a.tenantID).toBeNull();
    // Single use.
    expect(
      await code(exchangeRealmHostCode({ host, code: c2, codeVerifier: q.verifier }, deps)),
    ).toBe("permission_denied");

    // Removing the host ends the session.
    await onRealmHostRemoved({ realmKind: "organization", realmId: orgId, host });
    const gone = await db.queryRow`SELECT 1 AS x FROM "session" WHERE token = ${out.token}`;
    expect(gone).toBeNull();
  });

  it("refuses the exchange once the host belongs to another realm", async () => {
    const p = pkce();
    const { code: c } = await authorizeRealmHost(
      owner.auth,
      { host, codeChallenge: p.challenge },
      deps,
    );
    const moved: RealmHostDeps = {
      realmOf: async () => ({ kind: "organization", id: "acc_someoneelse", tenantId: null }),
      belongs: async () => true,
      guestRoleIn: async () => null,
    };
    expect(
      await code(exchangeRealmHostCode({ host, code: c, codeVerifier: p.verifier }, moved)),
    ).toBe("permission_denied");
  });

  it("refuses a child session to a guest holding a forbidden role, leaving none behind (r3)", async () => {
    const p = pkce();
    const { code: c } = await authorizeRealmHost(
      owner.auth,
      { host, codeChallenge: p.challenge },
      deps,
    );
    const asked: string[] = [];
    const guestRole: RealmHostDeps = {
      ...deps,
      guestRoleIn: async (userUuid) => {
        asked.push(userUuid);
        return "Elite Sports Group";
      },
    };
    let message = "";
    try {
      await exchangeRealmHostCode({ host, code: c, codeVerifier: p.verifier }, guestRole);
    } catch (e) {
      message = e instanceof Error ? e.message : "";
    }
    expect(message).toContain("Elite Sports Group doesn't let a guest hold an owner or admin role");
    expect(asked).toHaveLength(1);
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session"
      WHERE "customHost" = ${host} AND "userId" = ${asked[0] ?? ""}`;
    expect(left?.n).toBe(0);
    // A rule that can't be read refuses too, and leaves no session.
    const q = pkce();
    const { code: c2 } = await authorizeRealmHost(
      owner.auth,
      { host, codeChallenge: q.challenge },
      deps,
    );
    const down: RealmHostDeps = {
      ...deps,
      guestRoleIn: async () => {
        throw new Error("tenancy down");
      },
    };
    expect(
      await code(exchangeRealmHostCode({ host, code: c2, codeVerifier: q.verifier }, down)),
    ).not.toBe("ok");
    const after = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session"
      WHERE "customHost" = ${host} AND "userId" = ${asked[0] ?? ""}`;
    expect(after?.n).toBe(0);
  });

  it("never takes a platform, Ops or unknown host on the live allow-list", async () => {
    for (const h of ["localhost", `nobody-${testSlug("n")}.example.org`])
      expect(await liveRealmHostDeps.realmOf(h)).toBeNull();
    expect(
      await code(
        identity.authorizeRealmHostCode(
          { host: `nobody-${testSlug("n")}.example.org`, codeChallenge: pkce().challenge },
          { authData: owner.auth },
        ),
      ),
    ).toBe("not_found");
  });
});
