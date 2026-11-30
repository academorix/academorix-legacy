/**
 * @file realm-entry.test.ts
 * @description An academy's sign-in policy holds on every host (ACA-2778). Red first: a password
 * session made on the platform host must not switch into, or be hinted into, an academy that
 * signs in through single sign-on only.
 */
import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { identity, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { forgetSignInPolicies } from "./sign-in-policy";

const password = randomBytes(18).toString("base64url");

/** A new academy and an owner's AuthData for its settings. */
async function provision(label: string) {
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
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

/** The academy opts in to its own sign-in policy, allowing only these ways in. */
async function requireMethods(
  academy: Awaited<ReturnType<typeof provision>>,
  methods: readonly string[],
) {
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "security.signIn.methods", value: methods },
    { authData: academy.owner },
  );
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "security.signIn.realmPolicy", value: true },
    { authData: academy.owner },
  );
  forgetSignInPolicies(academy.tenantId);
}

/** A member of `tenantIds` signed in with a password on the platform host (no realm). */
async function passwordMember(tag: string, tenantIds: readonly string[]) {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: `${tag} Haddad`,
    password,
    givenName: tag,
    familyName: "Haddad",
  });
  for (const tenantId of tenantIds)
    await identity.addMembership({ userId: user.userId, tenantId, personas: [] });
  const { token } = await getAuth().api.signInEmail({ body: { email, password } });
  return { userId: user.userId, token };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("an academy's single sign-on holds on every host (ACA-2778)", () => {
  let strict: Awaited<ReturnType<typeof provision>>;
  let open: Awaited<ReturnType<typeof provision>>;

  beforeAll(async () => {
    strict = await provision("sso");
    open = await provision("opn");
    await requireMethods(strict, ["sso"]);
  });

  it("refuses a password session's switch into an academy that signs in through single sign-on only", async () => {
    const m = await passwordMember("rq", [strict.tenantId, open.tenantId]);
    const signedIn = await resolveAuth({ authorization: `Bearer ${m.token}` });
    expect(
      await code(
        identity.switchTenant(
          { idempotencyKey: idem(), tenantId: strict.tenantId },
          { authData: signedIn },
        ),
      ),
    ).toBe("failed_precondition");
    // The session did not move: it still has no academy.
    expect((await resolveAuth({ authorization: `Bearer ${m.token}` })).tenantID).toBeNull();
  });

  it("gives a password session no access to that academy through a tab's academy hint", async () => {
    const m = await passwordMember("rh", [strict.tenantId, open.tenantId]);
    const hinted = await resolveAuth({
      authorization: `Bearer ${m.token}`,
      tenantHint: strict.tenantId,
    });
    expect(hinted.tenantID).toBeNull();
    expect(hinted.grants).toEqual([]);
  });
});
