/**
 * @file realm-entry.test.ts
 * @description An academy's sign-in policy holds on every host (ACA-2778). Red first: a password
 * session made on the platform host must not switch into, or be hinted into, an academy that signs
 * in through single sign-on only. Then: a single sign-on session can; an owner's break-glass passkey
 * can and is recorded; the strict academy never reaches the person's other academies; an
 * organization's "single sign-on only" (r5) holds per request; an academy's own older lifetime
 * holds on its own host before it opts in; a console hand-off keeps the session's age; an
 * authority's host stays the only way to be an official.
 */
import { randomBytes } from "node:crypto";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { redeemHandoff } from "../../console/services/console-handoff-redeem.service";
import { db } from "../../../database/database";
import { liveRealmEntryDeps, sessionTag, setRealmEntryDepsForTests } from "../actions/realm-entry";
import { forgetSignInPolicies } from "../../sign_in/services/sign-in-policy.service";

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

/** The session behind a bearer token, made another way (the dev sign-in does the same). */
async function madeWith(token: string, method: string, extra: { factor?: string } = {}) {
  await db.exec`
    UPDATE "session" SET "signInMethod" = ${method}, "providerMfa" = ${method === "sso"},
      "secondFactor" = ${extra.factor ?? null},
      "secondFactorAt" = ${extra.factor ? new Date() : null}
    WHERE token = ${token}`;
}

const sessionIdOf = async (token: string): Promise<string> => {
  const row = await db.queryRow<{ id: string }>`SELECT id FROM "session" WHERE token = ${token}`;
  if (!row) throw new Error("no session for the token");
  return row.id;
};

/** The refusal's code (`failed_precondition` …), read without trusting the error's shape. */
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const c: unknown =
      typeof e === "object" && e !== null
        ? Object.getOwnPropertyDescriptor(e, "code")?.value
        : null;
    return typeof c === "string" ? c : String(e);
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

  afterEach(() => setRealmEntryDepsForTests(null));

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
    // Not refused silently: the session is sent to that academy's sign-in, and says so.
    expect(hinted.realmSignInRequired).toEqual({ kind: "academy", id: strict.tenantId });
    const me = await identity.me({ authData: hinted });
    expect(me.realmSignIn).toMatchObject({ kind: "academy", id: strict.tenantId });
    expect(me.realmSignIn?.slug).toBeTruthy();
    const noted = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM security_events
      WHERE action = 'session.realm_sign_in_required' AND realm_kind = 'academy'
        AND realm_id = ${strict.tenantId} AND subject_id = ${m.userId}`;
    expect(noted?.n).toBeGreaterThan(0);
  });

  it("refuses the session in that academy when it was already the session's academy", async () => {
    const m = await passwordMember("ra", [strict.tenantId]);
    await db.exec`UPDATE "session" SET "activeTenantId" = ${strict.tenantId} WHERE token = ${m.token}`;
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    expect(a.tenantID).toBeNull();
    expect(a.realmSignInRequired).toEqual({ kind: "academy", id: strict.tenantId });
    // The session itself stands: the person keeps their account and their other academies.
    expect(await sessionIdOf(m.token)).toBeTruthy();
  });

  it("lets a single sign-on session switch in", async () => {
    const m = await passwordMember("rs", [strict.tenantId]);
    await madeWith(m.token, "sso");
    const signedIn = await resolveAuth({ authorization: `Bearer ${m.token}` });
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: strict.tenantId },
      { authData: signedIn },
    );
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    expect(a.tenantID).toBe(strict.tenantId);
    expect(a.realmSignInRequired).toBeUndefined();
  });

  it("keeps the strict academy's rule out of the person's other academies", async () => {
    const m = await passwordMember("rn", [strict.tenantId, open.tenantId]);
    const signedIn = await resolveAuth({ authorization: `Bearer ${m.token}` });
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: open.tenantId },
      { authData: signedIn },
    );
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    expect(a.tenantID).toBe(open.tenantId);
    expect(a.realmSignInRequired).toBeUndefined();
  });

  it("lets an owner's break-glass passkey in, recorded once for the session", async () => {
    const m = await passwordMember("rg", [strict.tenantId]);
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: m.userId,
        role: "owner",
        scopeId: strict.rootScopeId,
      },
      { authData: strict.owner },
    );
    await madeWith(m.token, "passkey", { factor: "passkey" });
    const signedIn = await resolveAuth({ authorization: `Bearer ${m.token}` });
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: strict.tenantId },
      { authData: signedIn },
    );
    expect((await resolveAuth({ authorization: `Bearer ${m.token}` })).tenantID).toBe(
      strict.tenantId,
    );
    const tag = sessionTag(await sessionIdOf(m.token));
    const rows = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM security_events
      WHERE action = 'sign_in.break_glass' AND realm_kind = 'academy'
        AND realm_id = ${strict.tenantId} AND actor_id = ${m.userId}
        AND details->>'session' = ${tag}`;
    expect(rows?.n).toBe(1);
  });

  it("gives an admin's passkey no break-glass", async () => {
    const m = await passwordMember("rd", [strict.tenantId]);
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: m.userId,
        role: "admin",
        scopeId: strict.rootScopeId,
      },
      { authData: strict.owner },
    );
    await madeWith(m.token, "passkey", { factor: "passkey" });
    const a = await resolveAuth({
      authorization: `Bearer ${m.token}`,
      tenantHint: strict.tenantId,
    });
    expect(a.tenantID).toBeNull();
    expect(a.realmSignInRequired).toEqual({ kind: "academy", id: strict.tenantId });
  });

  it("holds an organization's single sign-on rule per request, in its academies only", async () => {
    const m = await passwordMember("ro", [open.tenantId, strict.tenantId]);
    const accountId = "acc_0000000000000000000000";
    setRealmEntryDepsForTests({
      ...liveRealmEntryDeps,
      orgRoles: async () => ({
        memberships: [{ accountId, name: "Strict group", role: "viewer", ssoRequired: true }],
        academyRoles: [],
      }),
      academyOrganization: async (tenantId) => (tenantId === open.tenantId ? accountId : null),
    });
    const inOrg = await resolveAuth({
      authorization: `Bearer ${m.token}`,
      tenantHint: open.tenantId,
    });
    expect(inOrg.tenantID).toBeNull();
    expect(inOrg.realmSignInRequired).toEqual({ kind: "organization", id: accountId });
    expect(inOrg.orgSignInRequired).toEqual([accountId]);
    expect(
      await code(
        identity.switchTenant(
          { idempotencyKey: idem(), tenantId: open.tenantId },
          { authData: inOrg },
        ),
      ),
    ).toBe("failed_precondition");
    // A single sign-on session is the organization's way in.
    await madeWith(m.token, "sso");
    setRealmEntryDepsForTests({
      ...liveRealmEntryDeps,
      orgRoles: async () => ({
        memberships: [{ accountId, name: "Strict group", role: "viewer", ssoRequired: true }],
        academyRoles: [],
      }),
      academyOrganization: async (tenantId) => (tenantId === open.tenantId ? accountId : null),
    });
    const sso = await resolveAuth({
      authorization: `Bearer ${m.token}`,
      tenantHint: open.tenantId,
    });
    expect(sso.tenantID).toBe(open.tenantId);
    expect(sso.orgSignInRequired).toBeUndefined();
  });

  it("refuses every request while the organization rule can't be read (never open)", async () => {
    const m = await passwordMember("ru", [open.tenantId]);
    setRealmEntryDepsForTests({
      ...liveRealmEntryDeps,
      orgRoles: async () => {
        throw new Error("tenancy down");
      },
    });
    await expect(
      resolveAuth({ authorization: `Bearer ${m.token}`, tenantHint: open.tenantId }),
    ).rejects.toBeTruthy();
  });

  it("holds an academy's own older lifetime on its own host before it opts in to its policy", async () => {
    // Not opted in (realmVerdictOf judges nothing on its host), with a 12-hour lifetime of its own.
    const x = await provision("rl");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.session.maxAgeHours", value: 12 },
      { authData: x.owner },
    );
    const m = await passwordMember("rl", [x.tenantId]);
    // A session bound to the academy's own custom host (custom-host-sign-in.ts), signed in now.
    const signedIn = new Date();
    await db.exec`
      UPDATE "session" SET "realmKind" = 'academy', "realmId" = ${x.tenantId},
        "activeTenantId" = ${x.tenantId}, "createdAt" = ${signedIn}
      WHERE token = ${m.token}`;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(signedIn.getTime() + 12 * 3_600_000 - 60_000);
      const inTime = await resolveAuth({ authorization: `Bearer ${m.token}` });
      vi.setSystemTime(signedIn.getTime() + 12 * 3_600_000 + 60_000);
      const lapsed = await resolveAuth({ authorization: `Bearer ${m.token}` });
      // Fresh: admitted on its host. Past the academy's lifetime: no academy access, sent to its
      // sign-in (the platform's longer lifetime alone would have let it in).
      expect(inTime.tenantID).toBe(x.tenantId);
      expect(lapsed.tenantID).toBeNull();
      expect(lapsed.grants).toEqual([]);
      expect(lapsed.realmSignInRequired).toEqual({ kind: "academy", id: x.tenantId });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a console hand-off session's age, so another academy's lifetime still refuses it", async () => {
    // Academy B keeps sessions 12 hours (its own lifetime, not opted in); `open` keeps the
    // platform's. A phone session B refuses, handed off from `open`, must not restart its age.
    const b = await provision("rk");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.session.maxAgeHours", value: 12 },
      { authData: b.owner },
    );
    const handOff = async (tag: string, ageHours: number) => {
      const m = await passwordMember(tag, [open.tenantId, b.tenantId]);
      await identity.switchTenant(
        { idempotencyKey: idem(), tenantId: open.tenantId },
        { authData: await resolveAuth({ authorization: `Bearer ${m.token}` }) },
      );
      const signedIn = new Date(Date.now() - ageHours * 3_600_000);
      await db.exec`UPDATE "session" SET "createdAt" = ${signedIn} WHERE token = ${m.token}`;
      const phone = await resolveAuth({ authorization: `Bearer ${m.token}` });
      expect(phone.tenantID).toBe(open.tenantId);
      const h = await identity.createConsoleHandoff({ authData: phone });
      const out = await redeemHandoff(h.token);
      if (!out) throw new Error("the hand-off was not redeemed");
      return { parent: m.token, console: out.sessionToken };
    };

    // 13 hours old: admitted in `open`, past B's lifetime.
    const old = await handOff("rk1", 13);
    const ages = await db.queryRow<{ same: boolean }>`
      SELECT c."createdAt" = p."createdAt" AS same
      FROM "session" c JOIN "session" p ON p.id = c."parentSessionId"
      WHERE c.token = ${old.console} AND p.token = ${old.parent}`;
    expect(ages?.same).toBe(true);
    const inConsole = await resolveAuth({ authorization: `Bearer ${old.console}` });
    expect(inConsole.tenantID).toBe(open.tenantId);
    expect(
      await code(
        identity.switchTenant(
          { idempotencyKey: idem(), tenantId: b.tenantId },
          { authData: inConsole },
        ),
      ),
    ).toBe("failed_precondition");
    expect((await resolveAuth({ authorization: `Bearer ${old.console}` })).tenantID).toBe(
      open.tenantId,
    );
    const hinted = await resolveAuth({
      authorization: `Bearer ${old.console}`,
      tenantHint: b.tenantId,
    });
    expect(hinted.tenantID).toBeNull();
    expect(hinted.realmSignInRequired).toEqual({ kind: "academy", id: b.tenantId });

    // A fresh phone session hands off and the console session switches into B.
    const fresh = await handOff("rk2", 0);
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: b.tenantId },
      { authData: await resolveAuth({ authorization: `Bearer ${fresh.console}` }) },
    );
    const moved = await resolveAuth({ authorization: `Bearer ${fresh.console}` });
    expect(moved.tenantID).toBe(b.tenantId);
    expect(moved.realmSignInRequired).toBeUndefined();
  });

  it("never lets a platform session act as an official; an authority's host judges its own", async () => {
    const m = await passwordMember("rx", [open.tenantId]);
    expect((await resolveAuth({ authorization: `Bearer ${m.token}` })).principal).toBe("member");
    // Bound to an authority's host, a password session is refused by the authority's policy (its
    // officials never sign in with a password) and ended.
    await db.exec`
      UPDATE "session" SET "realmKind" = 'authority', "realmId" = 'aut_0000000000000000000000'
      WHERE token = ${m.token}`;
    expect(await code(resolveAuth({ authorization: `Bearer ${m.token}` }))).toBe("unauthenticated");
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE token = ${m.token}`;
    expect(left?.n).toBe(0);
  });
});
