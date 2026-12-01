import { defaultSignInPolicy, type HostMap } from "@academorix/domain";
import { fromPublicId, newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "#lib/testing";
import type { AuthData } from "../../../../../service-kit/auth-data";
import { DnsLookupUnknown, type Resolver } from "../actions/domains.action";
import { getOrm } from "../../../database/orm";
import {
  resolveRealm,
  signInContextFor,
  toWire,
  verifyRealmHost,
  SWEEP_FAILURES,
  type HostCheckDeps,
} from "../actions/realms.action";
import { slugAvailability } from "../actions/signup.action";

/*
 * Sign-in by realm, step a: the realm registry and the public sign-in context.
 *
 *   - every kind of host resolves to its realm; anything else is `unknown_host`, one answer for
 *     every reason (not a hostname, no such host, pending, two labels deep, suspended authority);
 *   - the public context carries no id of any kind;
 *   - academies and organizations share one slug namespace;
 *   - organization address / profile / hosts: owners and admins only, another organization's
 *     member gets not_found; a host verified by one realm stays pending (`taken`) for another;
 *   - authorities: Ops-created, verified hosts only, suspended = unknown.
 * Isolation: the new tables are global by design (no tenant); every read and write here is
 * filtered on a realm the caller administers, which these cases prove both ways.
 */

const MAP: HostMap = {
  apex: "realm.test",
  platformHosts: ["app.realm.test", "auth.realm.test"],
  opsHost: "ops.realm.test",
};

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function person(label: string) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: `${label} Haddad`,
    password: null,
    givenName: label,
    familyName: "Haddad",
    verified: true,
  });
  return { userId: u.userId, auth: authAs({ tenantID: null, userID: u.userId, name: label }) };
}

async function organization(label: string) {
  const owner = await person(`${label}o`);
  const slug = testSlug(label);
  const academy = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${label}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug,
    },
    { authData: owner.auth },
  );
  const orgs = await tenancy.myOrganizations({ authData: owner.auth });
  return { owner, academySlug: slug, tenantId: academy.tenantId, id: orgs.organizations[0]!.id };
}

/** DNS answers for `host`: the TXT token and a CNAME to the target. */
const dnsFor = (host: string, token: string, target: string): Resolver => ({
  txt: async (n) => (n === `_academorix.${host}` ? [`academorix-verify=${token}`] : []),
  cname: async (n) => (n === host ? [`${target}.`] : []),
  addresses: async () => [],
});
const TARGET = "tenants.realm.test";
const deps = (r: Resolver): HostCheckDeps => ({ resolver: r, cloudflare: null, target: TARGET });
const tokenOf = (txtValue: string) => txtValue.replace("academorix-verify=", "");

const NO_IDS = /(ten|acc|aut|usr|scp)_[A-Za-z0-9]|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/;

describe("sign-in context by host", () => {
  let A: Awaited<ReturnType<typeof organization>>;
  let B: Awaited<ReturnType<typeof organization>>;
  const orgSlug = testSlug("grp");

  beforeAll(async () => {
    A = await organization("ra");
    B = await organization("rb");
    await tenancy.setOrganizationAddress(
      { idempotencyKey: idem(), id: A.id, slug: orgSlug },
      { authData: A.owner.auth },
    );
  });

  it("names platform and ops hosts", async () => {
    expect((await resolveRealm("auth.realm.test", MAP))?.kind).toBe("platform");
    expect((await resolveRealm("ops.realm.test", MAP))?.kind).toBe("ops");
    const ctx = await signInContextFor("ops.realm.test", { map: MAP });
    expect(ctx.outcome === "found" && ctx.methods.allowed).toEqual(
      defaultSignInPolicy("ops").methods.allowed,
    );
  });

  it("resolves an academy slug and an organization slug in one namespace", async () => {
    const academy = await resolveRealm(`${A.academySlug}.realm.test`, MAP);
    expect(academy).toMatchObject({ kind: "academy", tenantId: A.tenantId });
    const org = await resolveRealm(`${orgSlug}.realm.test`, MAP);
    expect(org).toMatchObject({ kind: "organization", id: A.id, tenantId: null });
    const ctx = await signInContextFor(`${orgSlug}.realm.test`, { map: MAP });
    expect(ctx).toMatchObject({ outcome: "found", realm: { kind: "organization" } });
    expect(JSON.stringify(ctx)).not.toMatch(NO_IDS);
    const acad = await signInContextFor(`${A.academySlug}.realm.test`, { map: MAP });
    expect(acad).toMatchObject({
      outcome: "found",
      realm: { kind: "academy", name: "Academy ra" },
    });
    expect(JSON.stringify(acad)).not.toMatch(NO_IDS);
  });

  it("answers unknown_host the same way for every reason", async () => {
    const answers = await Promise.all(
      [
        "",
        "not a host",
        `nobody-${testSlug("x")}.realm.test`,
        `a.${orgSlug}.realm.test`,
        "realm.test",
        `pending-${testSlug("p")}.example.org`,
      ].map(async (h) => toWire(await signInContextFor(h, { map: MAP }))),
    );
    for (const w of answers) expect(w).toEqual(answers[0]);
    expect(answers[0]!.outcome).toBe("unknown_host");
    // The public endpoint answers the same shape.
    expect(await tenancy.signInContext({ host: "nobody.example.org" })).toEqual(answers[0]);
  });

  it("shares one slug namespace between academies and organizations", async () => {
    // An organization can't take an academy's slug, nor another organization's.
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { idempotencyKey: idem(), id: B.id, slug: A.academySlug },
          { authData: B.owner.auth },
        ),
      ),
    ).toBe("already_exists");
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { idempotencyKey: idem(), id: B.id, slug: orgSlug },
          { authData: B.owner.auth },
        ),
      ),
    ).toBe("already_exists");
    // Sign-up treats an organization's address as taken.
    expect(await slugAvailability(orgSlug)).toMatchObject({ available: false, reason: "taken" });
    // Reserved words stay reserved.
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { idempotencyKey: idem(), id: B.id, slug: "auth" },
          { authData: B.owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("lets only the organization's owners and admins manage its sign-in", async () => {
    // B's owner is not a member of A: not_found, never permission_denied (no existence leak).
    expect(
      await code(tenancy.getOrganizationSignIn({ id: A.id }, { authData: B.owner.auth })),
    ).toBe("not_found");
    expect(
      await code(
        tenancy.addOrganizationHost(
          { id: A.id, host: "x.example.org" },
          { authData: B.owner.auth },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(tenancy.getOrganizationSignIn({ id: "acc_nonsense" }, { authData: A.owner.auth })),
    ).toBe("not_found");
    const view = await tenancy.getOrganizationSignIn({ id: A.id }, { authData: A.owner.auth });
    expect(view.address).toMatchObject({ slug: orgSlug });
    expect(view.revision).toBe(0);
  });

  it("refuses a session the organization's single sign-on rule refuses on its sign-in, hosts and address", async () => {
    // ACA-2778: an owner whose session predates "single sign-on only" (the authHandler lists the
    // organization in orgSignInRequired) must not loosen the rule, nor add or drop its hosts.
    const C = await organization("rg");
    const refused = { ...C.owner.auth, orgSignInRequired: [C.id] };
    const host = `sso-${testSlug("g")}.example.org`;
    const view = await tenancy.getOrganizationSignIn({ id: C.id }, { authData: C.owner.auth });
    expect(await code(tenancy.getOrganizationSignIn({ id: C.id }, { authData: refused }))).toBe(
      "failed_precondition",
    );
    expect(
      await code(
        tenancy.saveOrganizationSignIn(
          {
            idempotencyKey: idem(),
            id: C.id,
            revision: view.revision,
            // Single sign-on no longer required.
            policy: { ...view.policy, methods: { allowed: ["password", "sso"], required: [] } },
            branding: view.branding,
          },
          { authData: refused },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await code(tenancy.addOrganizationHost({ id: C.id, host }, { authData: refused }))).toBe(
      "failed_precondition",
    );
    expect(
      await code(tenancy.verifyOrganizationHost({ id: C.id, host }, { authData: refused })),
    ).toBe("failed_precondition");
    expect(
      await code(tenancy.removeOrganizationHost({ id: C.id, host }, { authData: refused })),
    ).toBe("failed_precondition");
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { idempotencyKey: idem(), id: C.id, slug: testSlug("rgx") },
          { authData: refused },
        ),
      ),
    ).toBe("failed_precondition");
    // Nothing changed: the profile kept its revision and no host was added.
    const after = await tenancy.getOrganizationSignIn({ id: C.id }, { authData: C.owner.auth });
    expect(after.revision).toBe(view.revision);
    expect(after.hosts.map((h) => h.host)).not.toContain(host);
    // A stranger still gets not_found (no existence leak), and another organization's rule
    // doesn't reach this one.
    expect(
      await code(
        tenancy.getOrganizationSignIn(
          { id: C.id },
          { authData: { ...B.owner.auth, orgSignInRequired: [C.id] } },
        ),
      ),
    ).toBe("not_found");
    const elsewhere = { ...C.owner.auth, orgSignInRequired: [A.id] };
    expect(
      (await tenancy.addOrganizationHost({ id: C.id, host }, { authData: elsewhere })).host,
    ).toBe(host);
  });

  it("refuses that session under every spelling of the organization's id", async () => {
    // ACA-2778: the database reads acc_ with its body in upper case as the same organization, so
    // the rule must too; the raw uuid isn't an organization id here (not_found, as for a stranger).
    const D = await organization("rv");
    const refused = { authData: { ...D.owner.auth, orgSignInRequired: [D.id] } };
    const host = `sso-${testSlug("v")}.example.org`;
    const view = await tenancy.getOrganizationSignIn({ id: D.id }, { authData: D.owner.auth });
    const save = (id: string) =>
      tenancy.saveOrganizationSignIn(
        {
          idempotencyKey: idem(),
          id,
          revision: view.revision,
          // Single sign-on no longer required.
          policy: { ...view.policy, methods: { allowed: ["password", "sso"], required: [] } },
          branding: view.branding,
        },
        refused,
      );
    const upper = `acc_${D.id.slice("acc_".length).toUpperCase()}`;
    expect(upper).not.toBe(D.id);
    expect(await code(tenancy.getOrganizationSignIn({ id: upper }, refused))).toBe(
      "failed_precondition",
    );
    expect(await code(save(upper))).toBe("failed_precondition");
    expect(await code(tenancy.addOrganizationHost({ id: upper, host }, refused))).toBe(
      "failed_precondition",
    );
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { idempotencyKey: idem(), id: upper, slug: testSlug("rvx") },
          refused,
        ),
      ),
    ).toBe("failed_precondition");
    const uuid = fromPublicId("account", D.id);
    for (const id of [uuid, uuid.toUpperCase()]) {
      expect(await code(tenancy.getOrganizationSignIn({ id }, refused))).toBe("not_found");
      expect(await code(save(id))).toBe("not_found");
    }
    // Nothing changed.
    const after = await tenancy.getOrganizationSignIn({ id: D.id }, { authData: D.owner.auth });
    expect(after.revision).toBe(view.revision);
    expect(after.policy.methods).toEqual(view.policy.methods);
    expect(after.hosts.map((h) => h.host)).not.toContain(host);
  });

  it("refuses an academy API key on the organization's sign-in, hosts and address", async () => {
    // ACA-2778 D5: an amx_ key acts as its creator (here the organization's owner) but is the
    // academy's credential, never judged by the organization's single sign-on rule; the guard
    // refuses it outright, as identity's organization endpoints do (humanOnly).
    const E = await organization("rk");
    const key: AuthData = {
      ...E.owner.auth,
      method: "api_key",
      tenantID: E.tenantId,
      apiKeyId: newPublicId("apiKey"),
      apiKeyAccess: "write",
    };
    const denied = { code: "permission_denied", message: expect.stringMatching(/API keys/) };
    const host = `sso-${testSlug("k")}.example.org`;
    const view = await tenancy.getOrganizationSignIn({ id: E.id }, { authData: E.owner.auth });
    await expect(
      tenancy.getOrganizationSignIn({ id: E.id }, { authData: key }),
    ).rejects.toMatchObject(denied);
    await expect(
      tenancy.saveOrganizationSignIn(
        {
          idempotencyKey: idem(),
          id: E.id,
          revision: view.revision,
          // Single sign-on no longer required.
          policy: { ...view.policy, methods: { allowed: ["password", "sso"], required: [] } },
          branding: view.branding,
        },
        { authData: key },
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      tenancy.addOrganizationHost({ id: E.id, host }, { authData: key }),
    ).rejects.toMatchObject(denied);
    await expect(
      tenancy.verifyOrganizationHost({ id: E.id, host }, { authData: key }),
    ).rejects.toMatchObject(denied);
    await expect(
      tenancy.removeOrganizationHost({ id: E.id, host }, { authData: key }),
    ).rejects.toMatchObject(denied);
    await expect(
      tenancy.setOrganizationAddress(
        { idempotencyKey: idem(), id: E.id, slug: testSlug("rkx") },
        { authData: key },
      ),
    ).rejects.toMatchObject(denied);
    // A read-only key, and another organization's id: the same answer, nothing to learn.
    await expect(
      tenancy.getOrganizationSignIn({ id: B.id }, { authData: { ...key, apiKeyAccess: "read" } }),
    ).rejects.toMatchObject(denied);
    // Nothing changed: same revision and ways in, no host added.
    const after = await tenancy.getOrganizationSignIn({ id: E.id }, { authData: E.owner.auth });
    expect(after.revision).toBe(view.revision);
    expect(after.policy.methods).toEqual(view.policy.methods);
    expect(after.hosts.map((h) => h.host)).not.toContain(host);
    // The owner's own session still manages the organization.
    expect(
      (await tenancy.addOrganizationHost({ id: E.id, host }, { authData: E.owner.auth })).host,
    ).toBe(host);
  });

  it("saves the profile under its revision and the context follows it", async () => {
    const policy = { ...defaultSignInPolicy("organization") };
    policy.session = { idleMinutes: 60, absoluteHours: 24 };
    const saved = await tenancy.saveOrganizationSignIn(
      {
        idempotencyKey: idem(),
        id: A.id,
        revision: 0,
        policy,
        branding: {
          heading: "Elite Sports Group",
          welcome: null,
          privacyUrl: null,
          termsUrl: null,
          languages: ["en", "ar"],
        },
      },
      { authData: A.owner.auth },
    );
    expect(saved.revision).toBe(1);
    // A stale revision is refused.
    expect(
      await code(
        tenancy.saveOrganizationSignIn(
          { idempotencyKey: idem(), id: A.id, revision: 0, policy, branding: saved.branding },
          { authData: A.owner.auth },
        ),
      ),
    ).toBe("aborted");
    // A policy that breaks a rule is refused with its field.
    expect(
      await code(
        tenancy.saveOrganizationSignIn(
          {
            idempotencyKey: idem(),
            id: A.id,
            revision: 1,
            policy: { ...policy, methods: { allowed: ["password"], required: ["sso"] } },
            branding: saved.branding,
          },
          { authData: A.owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
    const ctx = await signInContextFor(`${orgSlug}.realm.test`, { map: MAP });
    expect(ctx).toMatchObject({
      copy: { heading: "Elite Sports Group" },
      languages: ["en", "ar"],
      discovery: false,
    });
    // No connection yet: single sign-on is not offered even though the policy allows it.
    expect(ctx.outcome === "found" && ctx.methods.allowed).not.toContain("sso");
  });

  it("verifies a host for one realm only; the other stays pending as taken", async () => {
    const host = `signin-${testSlug("h")}.example.org`;
    const a = await tenancy.addOrganizationHost({ id: A.id, host }, { authData: A.owner.auth });
    const b = await tenancy.addOrganizationHost({ id: B.id, host }, { authData: B.owner.auth });
    expect(a.status).toBe("pending");
    // Pending: not a realm yet.
    expect((await signInContextFor(host, { map: MAP })).outcome).toBe("unknown_host");
    const aUuid = fromPublicId("account", A.id);
    const bUuid = fromPublicId("account", B.id);
    const okA = await verifyRealmHost(
      "organization",
      aUuid,
      host,
      deps(dnsFor(host, tokenOf(a.txtValue), TARGET)),
    );
    expect(okA.status).toBe("verified");
    // B proves its own token too, but A holds the host.
    const okB = await verifyRealmHost(
      "organization",
      bUuid,
      host,
      deps(dnsFor(host, tokenOf(b.txtValue), TARGET)),
    );
    expect(okB).toMatchObject({ status: "pending", lastProblem: "taken" });
    expect(await resolveRealm(host, MAP)).toMatchObject({ kind: "organization", id: A.id });
    // B can't remove A's host: its own (pending) row goes, A's stays.
    await tenancy.removeOrganizationHost({ id: B.id, host }, { authData: B.owner.auth });
    expect(await resolveRealm(host, MAP)).toMatchObject({ kind: "organization", id: A.id });
    await tenancy.removeOrganizationHost({ id: A.id, host }, { authData: A.owner.auth });
    expect(await resolveRealm(host, MAP)).toBeNull();
  });

  it("holds a left organization address for 90 days", async () => {
    const C = await organization("rc");
    const first = testSlug("left");
    await tenancy.setOrganizationAddress(
      { idempotencyKey: idem(), id: C.id, slug: first },
      { authData: C.owner.auth },
    );
    await tenancy.setOrganizationAddress(
      { idempotencyKey: idem(), id: C.id, slug: testSlug("next") },
      { authData: C.owner.auth },
    );
    // Nobody else can take it, sign-up included, and it still leads to C's sign-in.
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { idempotencyKey: idem(), id: B.id, slug: first },
          { authData: B.owner.auth },
        ),
      ),
    ).toBe("already_exists");
    expect(await slugAvailability(first)).toMatchObject({ available: false, reason: "taken" });
    expect(await resolveRealm(`${first}.realm.test`, MAP)).toMatchObject({
      kind: "organization",
      id: C.id,
    });
  });

  it("refuses to require single sign-on before a tested connection, and hidden characters", async () => {
    const view = await tenancy.getOrganizationSignIn({ id: A.id }, { authData: A.owner.auth });
    const policy = { ...view.policy, sso: { required: true, jit: true } };
    expect(
      await code(
        tenancy.saveOrganizationSignIn(
          {
            idempotencyKey: idem(),
            id: A.id,
            revision: view.revision,
            policy,
            branding: view.branding,
          },
          { authData: A.owner.auth },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        tenancy.saveOrganizationSignIn(
          {
            idempotencyKey: idem(),
            id: A.id,
            revision: view.revision,
            policy: view.policy,
            branding: { ...view.branding, heading: "Elite\u061cGroup" },
          },
          { authData: A.owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.saveOrganizationSignIn(
          {
            idempotencyKey: idem(),
            id: A.id,
            revision: 1.5,
            policy: view.policy,
            branding: view.branding,
          },
          { authData: A.owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("keeps a verified host through DNS blips in the daily sweep, then lets it go", async () => {
    const host = `blip-${testSlug("b")}.example.org`;
    const a = await tenancy.addOrganizationHost({ id: A.id, host }, { authData: A.owner.auth });
    const aUuid = fromPublicId("account", A.id);
    await verifyRealmHost(
      "organization",
      aUuid,
      host,
      deps(dnsFor(host, tokenOf(a.txtValue), TARGET)),
    );
    const silent: Resolver = {
      txt: async () => [],
      cname: async () => [],
      addresses: async () => [],
    };
    for (let i = 1; i < SWEEP_FAILURES; i++) {
      const r = await verifyRealmHost("organization", aUuid, host, deps(silent), { sweep: true });
      expect(r.status).toBe("verified");
    }
    const last = await verifyRealmHost("organization", aUuid, host, deps(silent), { sweep: true });
    expect(last).toMatchObject({ status: "pending", lastProblem: "txt_missing" });
    expect(await resolveRealm(host, MAP)).toBeNull();
  });

  it("counts unanswered sweeps and demotes a verified host after SWEEP_FAILURES in a row", async () => {
    const host = `unknown-${testSlug("u")}.example.org`;
    const a = await tenancy.addOrganizationHost({ id: A.id, host }, { authData: A.owner.auth });
    const aUuid = fromPublicId("account", A.id);
    const good = deps(dnsFor(host, tokenOf(a.txtValue), TARGET));
    await verifyRealmHost("organization", aUuid, host, good);
    const state = async () =>
      (
        await withGlobal(await getOrm(), (em) =>
          em.execute<{ status: string; failed_checks: number; last_checked_at: Date | null }[]>(
            `SELECT status, failed_checks, last_checked_at FROM realm_hosts
              WHERE host = ? AND realm_kind = 'organization' AND realm_id = ?`,
            [host, aUuid],
          ),
        )
      )[0]!;
    // A SERVFAIL / timeout says nothing about the record: one is never a miss on its own, but a host
    // that stays unanswered SWEEP_FAILURES sweeps in a row is demoted like a lapsed one.
    const unknown: Resolver = {
      txt: async () => {
        throw new DnsLookupUnknown("ESERVFAIL");
      },
      cname: async () => {
        throw new DnsLookupUnknown("ESERVFAIL");
      },
      addresses: async () => [],
    };
    const stamped = (await state()).last_checked_at;
    for (let i = 1; i < SWEEP_FAILURES; i++) {
      const r = await verifyRealmHost("organization", aUuid, host, deps(unknown), { sweep: true });
      expect(r).toMatchObject({ status: "verified", lastProblem: null });
      const s = await state();
      expect(s.status).toBe("verified");
      expect(s.failed_checks).toBe(i);
      // only the counter is written, not the check time
      expect(s.last_checked_at).toEqual(stamped);
      expect(await resolveRealm(host, MAP)).not.toBeNull();
    }
    const last = await verifyRealmHost("organization", aUuid, host, deps(unknown), { sweep: true });
    expect(last).toMatchObject({ status: "pending", lastProblem: "not_routed" });
    expect(await state()).toMatchObject({ status: "pending", failed_checks: 0 });
    expect(await resolveRealm(host, MAP)).toBeNull();
  });

  it("a good lookup between two unanswered sweeps resets the count", async () => {
    const host = `unknown-r-${testSlug("u")}.example.org`;
    const a = await tenancy.addOrganizationHost({ id: A.id, host }, { authData: A.owner.auth });
    const aUuid = fromPublicId("account", A.id);
    const good = deps(dnsFor(host, tokenOf(a.txtValue), TARGET));
    await verifyRealmHost("organization", aUuid, host, good);
    const unknown: Resolver = {
      txt: async () => {
        throw new DnsLookupUnknown("ESERVFAIL");
      },
      cname: async () => {
        throw new DnsLookupUnknown("ESERVFAIL");
      },
      addresses: async () => [],
    };
    const failed = async () =>
      (
        await withGlobal(await getOrm(), (em) =>
          em.execute<{ failed_checks: number }[]>(
            `SELECT failed_checks FROM realm_hosts
              WHERE host = ? AND realm_kind = 'organization' AND realm_id = ?`,
            [host, aUuid],
          ),
        )
      )[0]!.failed_checks;
    for (let i = 1; i < SWEEP_FAILURES; i++)
      await verifyRealmHost("organization", aUuid, host, deps(unknown), { sweep: true });
    expect(await failed()).toBe(SWEEP_FAILURES - 1);
    await verifyRealmHost("organization", aUuid, host, good, { sweep: true });
    expect(await failed()).toBe(0);
    // SWEEP_FAILURES - 1 more unanswered sweeps still leave it verified: the run was broken.
    for (let i = 1; i < SWEEP_FAILURES; i++)
      expect(
        (await verifyRealmHost("organization", aUuid, host, deps(unknown), { sweep: true })).status,
      ).toBe("verified");
    expect(await resolveRealm(host, MAP)).not.toBeNull();
  });

  it("the manual verify of a verified host also changes nothing when DNS cannot answer", async () => {
    const host = `unknown-m-${testSlug("u")}.example.org`;
    const a = await tenancy.addOrganizationHost({ id: A.id, host }, { authData: A.owner.auth });
    const aUuid = fromPublicId("account", A.id);
    await verifyRealmHost(
      "organization",
      aUuid,
      host,
      deps(dnsFor(host, tokenOf(a.txtValue), TARGET)),
    );
    const unknown: Resolver = {
      txt: async () => {
        throw new DnsLookupUnknown("ETIMEOUT");
      },
      cname: async () => {
        throw new DnsLookupUnknown("ETIMEOUT");
      },
      addresses: async () => [],
    };
    // Not a sweep (the owner's "Check"): the row is answered as it stands, with no problem word,
    // and nothing is written or ended however often it is pressed.
    for (let i = 0; i <= SWEEP_FAILURES; i++) {
      const r = await verifyRealmHost("organization", aUuid, host, deps(unknown));
      expect(r).toMatchObject({ status: "verified", lastProblem: null });
    }
    const [row] = await withGlobal(await getOrm(), (em) =>
      em.execute<{ status: string; failed_checks: number }[]>(
        `SELECT status, failed_checks FROM realm_hosts
          WHERE host = ? AND realm_kind = 'organization' AND realm_id = ?`,
        [host, aUuid],
      ),
    );
    expect(row).toMatchObject({ status: "verified", failed_checks: 0 });
    expect(await resolveRealm(host, MAP)).not.toBeNull();
  });

  it("refuses an apex host and a malformed one", async () => {
    expect(
      await code(
        tenancy.addOrganizationHost({ id: A.id, host: "example.org" }, { authData: A.owner.auth }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.addOrganizationHost(
          { id: A.id, host: "x.academorix.com" },
          { authData: A.owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("authorities", () => {
  let id: string;
  const host = `officials-${testSlug("a")}.example.gov`;

  beforeAll(async () => {
    const op = await identity.createUser({
      email: `${testSlug("op")}@example.test`,
      name: "Operator",
      password: null,
      givenName: "Op",
      familyName: "Erator",
      verified: true,
    });
    const a = await tenancy.createAuthority({
      operatorId: op.userId,
      slug: testSlug("nysa"),
      shortName: "NYSA",
      name: { en: "National Youth Sports Authority", ar: "الهيئة الوطنية لرياضة الناشئين" },
      environment: "beta",
      brand: { accent: "#1f6feb", logoUrl: null, logoDarkUrl: null },
      languages: ["en", "ar"],
    });
    id = a.id;
    const added = await tenancy.authorityHost({
      operatorId: op.userId,
      id,
      action: "add",
      host,
      surface: "officials",
    });
    await verifyRealmHost(
      "authority",
      fromPublicId("authority", id),
      host,
      deps(dnsFor(host, tokenOf(added.host!.txtValue), TARGET)),
    );
  });

  it("needs an operator and a well-formed authority", async () => {
    expect(
      await code(
        tenancy.createAuthority({
          operatorId: "",
          slug: testSlug("x"),
          shortName: "X",
          name: { en: "X" },
        }),
      ),
    ).toBe("invalid_argument");
    expect(await code(tenancy.getAuthority({ id: "aut_nonsense" }))).toBe("not_found");
    expect(id).toMatch(/^aut_/);
  });

  it("draws the authority's sign-in from its verified host; officials never get a password", async () => {
    const ctx = await signInContextFor(host, { map: MAP });
    expect(ctx).toMatchObject({
      outcome: "found",
      realm: {
        kind: "authority",
        shortName: "NYSA",
        surface: "officials",
        name: "National Youth Sports Authority",
      },
      brand: { accent: "#1f6feb" },
      languages: ["en", "ar"],
      environment: "beta",
    });
    expect(ctx.outcome === "found" && ctx.methods.allowed).toEqual(["passkey"]);
    expect(JSON.stringify(ctx)).not.toMatch(NO_IDS);
  });

  it("stops answering while the authority is suspended", async () => {
    const op = (await tenancy.getAuthority({ id })).hosts[0]!;
    expect(op.status).toBe("verified");
    const by = (
      await withGlobal(await getOrm(), (em) =>
        em.execute<{ created_by: string }[]>(`SELECT created_by FROM authorities WHERE id = ?`, [
          fromPublicId("authority", id),
        ]),
      )
    )[0]!.created_by;
    await tenancy.updateAuthority({ operatorId: by, id, status: "suspended" });
    expect((await signInContextFor(host, { map: MAP })).outcome).toBe("unknown_host");
    await tenancy.updateAuthority({ operatorId: by, id, status: "active" });
    expect((await signInContextFor(host, { map: MAP })).outcome).toBe("found");
  });
});
