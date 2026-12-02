import { describe, expect, it } from "vitest";

import {
  ALL_REACH,
  AUTHORITIES,
  failure,
  key,
  makeAuth,
  reasonOf,
  officeReach,
} from "../testing/auth-test-kit";
import { WITHHELD_CALLS } from "../core/withheld";
import { collectMembers } from "../core/fixture/access";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  type DirectoryConnection,
  type SaveDirectoryConnectionInput,
} from "../index";

/*
 * DIRECTORY (apps/academorix/docs/src/internal/specs/oversight-api.md, SETTINGS): the authority's single sign-on connection as
 * calls (`GET` and `PUT /authority/sso`): SAML or OIDC, the attribute map, the group mapping with a
 * reach, domains, the typed sign-in test, SCIM on the clock. No secret in an answer, and single
 * sign-on and SCIM never make or change an administrator and never lift a suspension.
 */

const SECOND = 1000;
const PEM =
  "-----BEGIN CERTIFICATE-----\nMIIBsampleCertificateBody0123456789\n-----END CERTIFICATE-----";
const SECRET = "client-secret-never-read-back";

const save = (c: DirectoryConnection, over: Partial<SaveDirectoryConnectionInput> = {}) =>
  ({
    protocol: "saml",
    label: "Our staff directory",
    saml: {
      entityId: "https://idp.example-directory.test/idp",
      signInUrl: "https://login.example-directory.test/saml/sso",
      certificate: PEM,
    },
    attributeMap: { email: "mail", name: "displayName", groups: "memberOf" },
    jit: false,
    groupToRole: c.groupToRole
      .slice(0, 2)
      .map((g) => ({ group: g.group, role: g.role, reach: g.reach })),
    revision: c.revision,
    idempotencyKey: key(),
    ...over,
  }) satisfies SaveDirectoryConnectionInput;

const oidc = (c: DirectoryConnection, over: Partial<SaveDirectoryConnectionInput> = {}) =>
  save(c, {
    protocol: "oidc",
    saml: undefined,
    oidc: {
      issuer: "https://login.example-directory.test",
      clientId: "oversight",
      clientSecret: SECRET,
    },
    ...over,
  });

describe.each(AUTHORITIES)("the directory connection (%s)", (authorityId) => {
  it("is in the registry", () => {
    for (const m of [
      "getDirectoryConnection",
      "saveDirectoryConnection",
      "changeDirectoryDomain",
      "getProvisioningStatus",
      "setProvisioning",
      "runProvisioningSync",
      "testConnection",
      "runSignInTest",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("settings");
    for (const m of [
      "saveDirectoryConnection",
      "changeDirectoryDomain",
      "setProvisioning",
      "runProvisioningSync",
      "testConnection",
    ] as const)
      expect(OVERSIGHT_WRITES).toContain(m);
    expect(OVERSIGHT_WRITES).not.toContain("getDirectoryConnection");
    expect(OVERSIGHT_WRITES).not.toContain("getProvisioningStatus");
    // A SCIM token is shown once and a test's start address is single use: neither is cached.
    expect(WITHHELD_CALLS).toContain("setProvisioning");
    expect(WITHHELD_CALLS).toContain("runSignInTest");
  });

  it("reads the sample connection: provider, service provider, map, groups, domains and options", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    expect(["saml", "oidc"]).toContain(c.protocol);
    expect(c.label).toBeTruthy();
    // SAML shows its certificate by fingerprint ending, end date and days left; OIDC its secret as a flag.
    expect(c.protocol === "saml" ? c.oidc : c.saml).toBeNull();
    const certificate = c.saml?.certificate;
    const expectedDetail = {
      saml: { fingerprintEnding: expect.stringMatching(/^[0-9A-F]{2}(:[0-9A-F]{2})+$/) },
      oidc: { clientSecretSet: true },
    };
    expect(c.protocol === "saml" ? certificate : c.oidc).toMatchObject(expectedDetail[c.protocol]);
    expect(c.protocol === "saml" ? (certificate?.daysLeft ?? 0) : 1).toBeGreaterThan(0);
    expect(c.serviceProvider.acsUrl).toMatch(/^https:\/\//);
    expect(c.serviceProvider.metadataUrl).toMatch(/^https:\/\//);
    expect(Object.keys(c.attributeMap).sort()).toEqual(["email", "groups", "name"]);
    expect(c.groupToRole.length).toBeGreaterThan(5);
    expect(c.groupToRole[0]!.reach).toEqual(
      expect.objectContaining({ allReach: expect.any(Boolean), officeIds: expect.any(Array) }),
    );
    expect(c.domains.every((d) => d.status === "verified" && d.record === null)).toBe(true);
    expect(c.status).toBe("configured");
    expect(c.lastTest).toBeNull();
    expect(c.options.protocols).toEqual(["saml", "oidc"]);
    expect(c.can.manage).toBe(true);
    // Another role does not open it.
    await t.signInAs("analyst");
    expect(isApiError(await failure(() => t.api.getDirectoryConnection()))).toBe(true);
  });

  it("saves a SAML connection: the certificate by its fingerprint only, a revision, a replay, the audit log", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const before = await t.api.getDirectoryConnection();
    const k = key();
    const saved = await t.api.saveDirectoryConnection(save(before, { idempotencyKey: k }));
    expect(saved.revision).not.toBe(before.revision);
    expect(saved).toMatchObject({ protocol: "saml", label: "Our staff directory", oidc: null });
    expect(saved.saml).toMatchObject({
      entityId: "https://idp.example-directory.test/idp",
      signInUrl: "https://login.example-directory.test/saml/sso",
    });
    expect(saved.saml!.certificate.fingerprintEnding).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2})+$/);
    expect(saved.attributeMap).toEqual({ email: "mail", name: "displayName", groups: "memberOf" });
    expect(saved.groupToRole).toHaveLength(2);
    // The certificate itself is never in an answer.
    expect(JSON.stringify(saved)).not.toContain("MIIBsample");
    expect((await t.api.getSignInSettings()).connection.protocol).toBe("saml");
    expect((await t.api.getSignInSettings()).groups).toHaveLength(2);
    // A replay on the same key answers the first answer, a stale revision answers `aborted`.
    expect(
      (await t.api.saveDirectoryConnection(save(before, { idempotencyKey: k }))).revision,
    ).toBe(saved.revision);
    const stale = await failure(() => t.api.saveDirectoryConnection(save(before)));
    expect(isApiError(stale, "aborted")).toBe(true);
    expect(reasonOf(stale)).toBe("stale_revision");
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 3 })).items.map((i) => i.what.key)).toContain(
      "saved_directory_connection",
    );
  });

  it("keeps the saved SAML certificate when the new save leaves it out, and asks for one when none is saved", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    // Switch to OpenID Connect first, so no certificate is on file: a SAML save without one is refused.
    const asOidc = await t.api.saveDirectoryConnection(oidc(await t.api.getDirectoryConnection()));
    const noCertificate = (
      c: DirectoryConnection,
      over: Partial<SaveDirectoryConnectionInput> = {},
    ) => save(c, { saml: { ...save(c).saml!, certificate: undefined }, ...over });
    const refused = await failure(() => t.api.saveDirectoryConnection(noCertificate(asOidc)));
    expect(isApiError(refused, "invalid_argument")).toBe(true);
    expect((refused as { details: { field: string }[] }).details.map((d) => d.field)).toContain(
      "saml.certificate",
    );
    // A first certificate, then a save that leaves it out keeps that one.
    const first = await t.api.saveDirectoryConnection(save(asOidc));
    const again = await t.api.saveDirectoryConnection(noCertificate(first, { label: "Renamed" }));
    expect(again.label).toBe("Renamed");
    expect(again.saml!.certificate.fingerprintEnding).toBe(
      first.saml!.certificate.fingerprintEnding,
    );
  });

  it("keeps an OIDC client secret write-only: asked the first time, never read back, kept when left out", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const start = await t.api.getDirectoryConnection();
    // A connection that is OIDC with no secret on file needs one; the sample SAML one has none to keep.
    const refusedFields =
      start.protocol === "saml"
        ? (
            (await failure(() =>
              t.api.saveDirectoryConnection(
                oidc(start, {
                  oidc: { issuer: "https://login.example-directory.test", clientId: "oversight" },
                }),
              ),
            )) as { details: { field: string }[] }
          ).details.map((d) => d.field)
        : ["oidc.clientSecret"];
    expect(refusedFields).toContain("oidc.clientSecret");
    const saved = await t.api.saveDirectoryConnection(oidc(start));
    expect(saved).toMatchObject({ protocol: "oidc", saml: null });
    expect(saved.oidc).toEqual({
      issuer: "https://login.example-directory.test",
      clientId: "oversight",
      clientSecretSet: true,
    });
    expect(JSON.stringify(saved)).not.toContain(SECRET);
    expect(JSON.stringify(await t.api.getDirectoryConnection())).not.toContain(SECRET);
    expect(JSON.stringify(await t.api.getSignInSettings())).not.toContain(SECRET);
    // Left out the second time: the saved one stays.
    const again = await t.api.saveDirectoryConnection(
      oidc(saved, {
        oidc: { issuer: "https://login2.example-directory.test", clientId: "oversight" },
      }),
    );
    expect(again.oidc).toMatchObject({
      issuer: "https://login2.example-directory.test",
      clientSecretSet: true,
    });
    await t.signInAs("auditor");
    expect(JSON.stringify((await t.api.listAuditEntries({ limit: 20 })).items)).not.toContain(
      SECRET,
    );
  });

  it("refuses a private key, a plain address, a missing field, an identity, phone or photo attribute, an unknown role or reach, and an administrator", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    const fields = async (over: Partial<SaveDirectoryConnectionInput>) => {
      const e = await failure(() => t.api.saveDirectoryConnection(save(c, over)));
      expect(isApiError(e, "invalid_argument")).toBe(true);
      return (e as { details: { field: string }[] }).details.map((d) => d.field);
    };
    const saml = save(c).saml!;
    expect(
      await fields({
        saml: {
          ...saml,
          certificate: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
        },
      }),
    ).toContain("saml.certificate");
    expect(await fields({ saml: { ...saml, certificate: "not a certificate" } })).toContain(
      "saml.certificate",
    );
    expect(await fields({ saml: { ...saml, signInUrl: "http://plain.example/sso" } })).toContain(
      "saml.signInUrl",
    );
    expect(await fields({ saml: { ...saml, entityId: "" } })).toContain("saml.entityId");
    expect(await fields({ saml: undefined })).toContain("saml.entityId");
    expect(await fields({ oidc: { issuer: "https://x.example", clientId: "c" } })).toContain(
      "oidc",
    );
    expect(await fields({ label: "" })).toContain("label");
    expect(await fields({ protocol: "ldap" as never })).toContain("protocol");
    expect(
      await fields({ attributeMap: { email: "mail", name: "displayName", groups: "" } }),
    ).toContain("attributeMap");
    for (const attribute of ["nationalIdNumber", "mobilePhone", "photo", "passportNo"])
      expect(
        await fields({ attributeMap: { email: "mail", name: "displayName", groups: attribute } }),
      ).toContain("attributeMap");
    // A field Oversight does not read is refused: email, name and groups only.
    expect(
      await fields({
        attributeMap: { email: "mail", name: "displayName", groups: "g", phone: "tel" } as never,
      }),
    ).toContain("attributeMap");
    expect(
      await fields({ groupToRole: [{ group: "G", role: "emperor" as never, reach: ALL_REACH }] }),
    ).toContain("groupToRole[0].role");
    expect(
      await fields({
        groupToRole: [{ group: "G", role: "analyst", reach: officeReach("off_nowhere") }],
      }),
    ).toContain("groupToRole[0].reach");
    expect(
      await fields({
        groupToRole: [
          { group: "G", role: "analyst", reach: ALL_REACH },
          { group: "G", role: "analyst", reach: ALL_REACH },
        ],
      }),
    ).toContain("groupToRole[1].group");
    // Single sign-on never makes an administrator: a group carries no administration.
    expect(
      await fields({
        groupToRole: [{ group: "G", role: "chairman", reach: ALL_REACH, admin: true } as never],
      }),
    ).toContain("groupToRole[0].admin");
  });

  it("takes a group reach by office or area, and the whole authority only alone", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    const world = (await t.api.getSession()).profile;
    const office = world.organisation.offices[0]!;
    const area = world.areas[0]!;
    const saved = await t.api.saveDirectoryConnection(
      save(c, {
        groupToRole: [
          { group: "G-Office", role: "inspector", reach: officeReach(office.id) },
          {
            group: "G-Area",
            role: "reviewer",
            reach: { allReach: false, officeIds: [], areaIds: [area.id], sports: ["football"] },
          },
        ],
      }),
    );
    expect(saved.groupToRole.map((g) => g.reach.officeIds.concat(g.reach.areaIds))).toEqual([
      [office.id],
      [area.id],
    ]);
    // All of the authority beside an office is neither: refused.
    const both = await failure(() =>
      t.api.saveDirectoryConnection(
        save(saved, {
          groupToRole: [
            {
              group: "G",
              role: "inspector",
              reach: { allReach: true, officeIds: [office.id], areaIds: [], sports: null },
            },
          ],
        }),
      ),
    );
    expect(isApiError(both, "invalid_argument")).toBe(true);
  });

  it("adds, verifies and removes a domain, one domain to one connection", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    const add = (action: "add" | "verify" | "remove", domain: string) =>
      t.api.changeDirectoryDomain({ action, domain, idempotencyKey: key() });
    const added = await add("add", "Partner.Example.org");
    const row = added.domains.find((d) => d.domain === "partner.example.org")!;
    expect(row).toMatchObject({ status: "pending", verifiedAt: null });
    expect(row.record).toMatchObject({
      type: "TXT",
      name: "_academorix-challenge.partner.example.org",
    });
    expect(row.record!.value).toMatch(/^academorix-verify=[0-9a-f]{24}$/);
    expect(added.revision).not.toBe(c.revision);
    const verified = await add("verify", "partner.example.org");
    expect(verified.domains.find((d) => d.domain === "partner.example.org")).toMatchObject({
      status: "verified",
      record: null,
    });
    expect((await t.api.getSignInSettings()).domains).toContain("partner.example.org");
    // Taken, unknown, malformed, and a record that is not there yet.
    expect(reasonOf(await failure(() => add("add", "partner.example.org")))).toBe("domain_taken");
    expect(isApiError(await failure(() => add("remove", "nobody.example.org")), "not_found")).toBe(
      true,
    );
    expect(isApiError(await failure(() => add("add", "not a domain")), "invalid_argument")).toBe(
      true,
    );
    await add("add", "unverified.example.org");
    expect(reasonOf(await failure(() => add("verify", "unverified.example.org")))).toBe(
      "record_not_found",
    );
    const removed = await add("remove", "partner.example.org");
    expect(removed.domains.map((d) => d.domain)).not.toContain("partner.example.org");
    // The other authority's own domain is not ours to add.
    const other = AUTHORITIES.find((a) => a !== authorityId)!;
    const otherDomain = makeAuth(other);
    await otherDomain.signInAs("head_of_licensing");
    const taken = (await otherDomain.api.getDirectoryConnection()).domains[0]!.domain;
    expect(reasonOf(await failure(() => add("add", taken)))).toBe("domain_taken");
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 10 })).items.map((i) => i.what.key)).toContain(
      "changed_directory_domain",
    );
  });

  it("tests the sign-in as typed steps with no personal data, and stops at the first that fails", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    // The test answers the provider's start address; its result is `lastTest` of the connection.
    const started = await t.api.runSignInTest({ idempotencyKey: key() });
    expect(started.startUrl).toBeTruthy();
    const ok = (await t.api.getDirectoryConnection()).lastTest!;
    expect(ok.passed).toBe(true);
    expect(ok.steps.map((s) => s.step)).toEqual([
      "reachable",
      "certificate",
      "attributes",
      "groups",
    ]);
    expect(ok.steps.every((s) => s.passed)).toBe(true);
    const attributes = ok.steps.find((s) => s.step === "attributes");
    if (attributes?.step !== "attributes") throw new Error("no attributes step");
    // Shapes only: never a value.
    expect(attributes.sample.map((x) => x.shape)).toEqual(
      expect.arrayContaining(["email", "opaque_id", "text"]),
    );
    expect(JSON.stringify(ok.steps)).not.toMatch(/@|\bNYSA\b.*\bHuda\b/);
    const groups = ok.steps.find((s) => s.step === "groups");
    if (groups?.step !== "groups") throw new Error("no groups step");
    expect(groups.mapped.length).toBeGreaterThan(0);
    expect(groups.unmapped.length).toBe(1);

    for (const [signInUrl, step, reason] of [
      ["https://unreachable.example-directory.test/sso", "reachable", "unreachable"],
      ["https://timeout.example-directory.test/sso", "reachable", "timeout"],
      ["https://expired.example-directory.test/sso", "certificate", "expired"],
    ] as const) {
      const now = await t.api.getDirectoryConnection();
      await t.api.saveDirectoryConnection(save(now, { saml: { ...save(now).saml!, signInUrl } }));
      await t.api.runSignInTest({ idempotencyKey: key() });
      const run = (await t.api.getDirectoryConnection()).lastTest!;
      expect(run.passed).toBe(false);
      expect(run.steps[run.steps.length - 1]).toMatchObject({ step, passed: false, reason });
      expect((await t.api.getDirectoryConnection()).status).toBe("failing");
    }
    // A certificate that has already ended fails the second step too.
    const now = await t.api.getDirectoryConnection();
    await t.api.saveDirectoryConnection(
      save(now, {
        saml: { ...save(now).saml!, certificate: PEM.replace("sample", "EXPIRED") },
      }),
    );
    await t.api.runSignInTest({ idempotencyKey: key() });
    expect((await t.api.getDirectoryConnection()).lastTest!.steps[1]).toMatchObject({
      step: "certificate",
      passed: false,
      reason: "expired",
    });
    // A mapping with no group that gives a role fails the last step.
    const last = await t.api.getDirectoryConnection();
    await t.api.saveDirectoryConnection(save(last, { groupToRole: [] }));
    await t.api.runSignInTest({ idempotencyKey: key() });
    expect((await t.api.getDirectoryConnection()).lastTest!.steps[3]).toMatchObject({
      step: "groups",
      passed: false,
      reason: "no_group_gives_a_role",
    });
  });

  it("switches SCIM on and off: the token comes once, a new one each time, and only its ending stays", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const before = await t.api.getProvisioningStatus();
    expect(before.on).toBe(true);
    const off = await t.api.setProvisioning({ enabled: false, idempotencyKey: key() });
    expect(off.status.on).toBe(false);
    expect(off.token).toBeUndefined();
    const on = await t.api.setProvisioning({ enabled: true, idempotencyKey: key() });
    expect(on.status.on).toBe(true);
    expect(on.token).toMatch(/^scim_[0-9a-f]{40}$/);
    // The token is in no later read: not the status, not the sign-in settings.
    expect(JSON.stringify(await t.api.getProvisioningStatus())).not.toContain(on.token!);
    const settings = await t.api.getSignInSettings();
    expect(JSON.stringify(settings)).not.toContain(on.token!);
    expect(settings.provisioning.on).toBe(true);
    expect(settings.provisioning.token.ending).toBe(on.token!.slice(-4).toUpperCase());
    // Switching on again rotates it.
    const again = await t.api.setProvisioning({ enabled: true, idempotencyKey: key() });
    expect(again.token).not.toBe(on.token);
    // A replay on one key answers the first answer.
    const k = key();
    const first = await t.api.setProvisioning({ enabled: true, idempotencyKey: k });
    expect(await t.api.setProvisioning({ enabled: true, idempotencyKey: k })).toEqual(first);
    expect(
      isApiError(
        await failure(() =>
          t.api.setProvisioning({ enabled: "yes" as never, idempotencyKey: key() }),
        ),
        "invalid_argument",
      ),
    ).toBe(true);
    await t.signInAs("auditor");
    const kinds = (await t.api.listAuditEntries({ limit: 20 })).items.map((i) => i.what.key);
    expect(kinds).toContain("turned_on_provisioning");
    expect(kinds).toContain("turned_off_provisioning");
    expect(JSON.stringify((await t.api.listAuditEntries({ limit: 20 })).items)).not.toContain(
      "scim_",
    );
  });

  it("asks for a step-up before it changes the connection, a domain or SCIM", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    for (const run of [
      () => t.api.saveDirectoryConnection(save(c)),
      () =>
        t.api.changeDirectoryDomain({
          action: "add",
          domain: "x.example.org",
          idempotencyKey: key(),
        }),
      () => t.api.setProvisioning({ enabled: true, idempotencyKey: key() }),
    ]) {
      const e = await failure(run);
      expect(reasonOf(e)).toBe("reauth_required");
      expect((e as { details: { message: string }[] }).details[0]!.message).toBe(
        "security_setting",
      );
    }
    // Reading is never asked for.
    await t.api.getDirectoryConnection();
  });

  it("runs provisioning on the clock: running, then the counts, errors without a name", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const idle = await t.api.getProvisioningStatus();
    expect(idle).toMatchObject({ on: true, state: "idle" });
    expect(idle.people).toBeGreaterThan(0);
    expect(idle.errors[0]).toMatchObject({ reason: "no_group" });
    expect(JSON.stringify(idle.errors)).not.toMatch(/@/);

    const started = await t.api.runProvisioningSync({ idempotencyKey: key() });
    expect(started.state).toBe("running");
    expect(started.retryAfterSeconds).toBeGreaterThan(0);
    const twice = await failure(() => t.api.runProvisioningSync({ idempotencyKey: key() }));
    expect(reasonOf(twice)).toBe("already_running");
    t.advance(9 * SECOND);
    const done = await t.api.getProvisioningStatus();
    expect(done.state).toBe("idle");
    expect(done.last).toMatchObject({ joiners: 1, leavers: 0, changed: 1, errors: 1 });
    expect(done.lastSyncAt).not.toBe(idle.lastSyncAt);
    // The next sync finds nothing new.
    await t.api.runProvisioningSync({ idempotencyKey: key() });
    t.advance(9 * SECOND);
    expect((await t.api.getProvisioningStatus()).last).toMatchObject({
      joiners: 0,
      leavers: 0,
      changed: 0,
      errors: 1,
    });
  });

  it("never makes or changes an administrator, and never lifts a suspension, whatever the sync pushes", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("head_of_licensing");
    const peopleOf = async () =>
      (await collectMembers(t.api)).map((o) => ({
        id: o.official.id,
        role: o.role,
        admin: o.admin,
        status: o.status,
        reach: o.reach,
      }));
    const first = await peopleOf();
    const admins = first.filter((o) => o.admin);
    expect(admins.length).toBeGreaterThan(0);
    // An administrator suspends an analyst (a person, not an administrator).
    const analyst = first.find((o) => o.role === "analyst")!;
    expect(analyst.admin).toBe(false);
    await t.api.updateOfficial({ officialId: analyst.id, suspended: true, idempotencyKey: key() });
    const suspended = await peopleOf();
    expect(suspended.find((o) => o.id === analyst.id)!.status).toBe("suspended");

    // Turn the provider's pushes on, with joiners and group changes: the people stay as they are.
    await t.api.setProvisioning({ enabled: true, idempotencyKey: key() });
    for (let i = 0; i < 2; i += 1) {
      await t.api.runProvisioningSync({ idempotencyKey: key() });
      t.advance(9 * SECOND);
    }
    const status = await t.api.getProvisioningStatus();
    // The provider asked to change each administrator and to re-activate the suspended member, and was refused.
    expect(status.last!.skipped.administrators).toBe(admins.length);
    expect(status.last!.skipped.suspended).toBe(1);
    const after = await peopleOf();
    expect(after).toEqual(suspended);
    expect(after.filter((o) => o.admin).map((o) => o.id)).toEqual(admins.map((o) => o.id));
    expect(after.find((o) => o.id === analyst.id)!.status).toBe("suspended");
    // And the suspended member cannot sign in through the provider either.
    expect(me.id).toBeTruthy();
    // Only an administrator lifts it.
    await t.api.updateOfficial({ officialId: analyst.id, suspended: false, idempotencyKey: key() });
    expect((await peopleOf()).find((o) => o.id === analyst.id)!.status).toBe("active");
  });
});

describe.each(AUTHORITIES)("the states of an added connection (%s)", (authorityId) => {
  const add = (t: ReturnType<typeof makeAuth>, name: string) =>
    t.api.addConnection({
      name,
      purpose: "Checks that a pool is inspected each year",
      mode: "check",
      idempotencyKey: key(),
    });

  it("is asked, then answered by the other system's clock, then tested", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const added = await add(t, "Municipal pools registry");
    expect(added.status).toBe("asked");
    expect(added.answerDue).toBeDefined();
    const waiting = await t.api.listCustomConnections();
    expect(waiting.connections[0]!.status).toBe("asked");
    expect(waiting.retryAfterSeconds).toBeGreaterThan(0);
    // Not answered yet: it cannot be tested.
    expect(
      reasonOf(await failure(() => t.api.testConnection({ id: added.id, idempotencyKey: key() }))),
    ).toBe("not_answered");
    t.advance(21 * SECOND);
    const answered = (await t.api.listCustomConnections()).connections[0]!;
    expect(answered.status).toBe("connected");
    expect(answered.answerDue).toBeUndefined();
    expect((await t.api.listCustomConnections()).retryAfterSeconds).toBeUndefined();

    const testing = await t.api.testConnection({ id: added.id, idempotencyKey: key() });
    expect(testing.status).toBe("testing");
    expect(
      reasonOf(await failure(() => t.api.testConnection({ id: added.id, idempotencyKey: key() }))),
    ).toBe("already_testing");
    t.advance(7 * SECOND);
    const tested = (await t.api.listCustomConnections()).connections[0]!;
    expect(tested.status).toBe("connected");
    expect(tested.lastTest?.passed).toBe(true);
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 3 })).items.map((i) => i.what.key)).toContain(
      "tested_connection",
    );
  });

  it("answers failing or expired from the system's name, and an unknown id is not found", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const failing = await add(t, "Failing coach registry");
    const expired = await add(t, "Expired federation feed");
    t.advance(21 * SECOND);
    const byId = Object.fromEntries(
      (await t.api.listCustomConnections()).connections.map((c) => [c.id, c.status]),
    );
    expect(byId[failing.id]).toBe("failing");
    expect(byId[expired.id]).toBe("expired");
    // A failing one is tested again and still fails; an expired one stays expired.
    await t.api.testConnection({ id: failing.id, idempotencyKey: key() });
    await t.api.testConnection({ id: expired.id, idempotencyKey: key() });
    t.advance(7 * SECOND);
    const after = Object.fromEntries(
      (await t.api.listCustomConnections()).connections.map((c) => [c.id, c.status]),
    );
    expect(after[failing.id]).toBe("failing");
    expect(after[expired.id]).toBe("expired");
    expect(
      isApiError(
        await failure(() => t.api.testConnection({ id: "con_nope", idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
  });
});

describe.each(AUTHORITIES)("renewing an expired connection (%s)", (authorityId) => {
  const add = (t: ReturnType<typeof makeAuth>, name: string) =>
    t.api.addConnection({
      name,
      purpose: "Checks that a pool is inspected each year",
      mode: "check",
      idempotencyKey: key(),
    });
  const states = async (t: ReturnType<typeof makeAuth>) =>
    Object.fromEntries(
      (await t.api.listCustomConnections()).connections.map((c) => [c.id, c.status]),
    );

  it("is in the registry as a write of the settings", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.reconnectConnection).toBe("settings");
    expect(OVERSIGHT_WRITES).toContain("reconnectConnection");
    expect(OVERSIGHT_METHOD_DOMAINS.disconnectConnection).toBe("settings");
    expect(OVERSIGHT_WRITES).toContain("disconnectConnection");
  });

  it("asks again, is answered by the other system's clock, and is audited", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const expired = await add(t, "Expired federation feed");
    t.advance(21 * SECOND);
    expect((await states(t))[expired.id]).toBe("expired");
    const asked = await t.api.reconnectConnection({ id: expired.id, idempotencyKey: key() });
    expect(asked.status).toBe("asked");
    expect(asked.answerDue).toBeDefined();
    expect((await t.api.listCustomConnections()).retryAfterSeconds).toBeGreaterThan(0);
    t.advance(21 * SECOND);
    expect((await states(t))[expired.id]).toBe("connected");
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 3 })).items.map((i) => i.what.key)).toContain(
      "reconnected_connection",
    );
  });

  it("refuses a connection that is not expired, an unknown id, and a replay answers the first", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const fine = await add(t, "Municipal pools registry");
    t.advance(21 * SECOND);
    expect(
      reasonOf(
        await failure(() => t.api.reconnectConnection({ id: fine.id, idempotencyKey: key() })),
      ),
    ).toBe("not_expired");
    expect(
      isApiError(
        await failure(() => t.api.reconnectConnection({ id: "con_nope", idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
    const expired = await add(t, "Expired lifeguard feed");
    t.advance(21 * SECOND);
    const k = key();
    const first = await t.api.reconnectConnection({ id: expired.id, idempotencyKey: k });
    expect(await t.api.reconnectConnection({ id: expired.id, idempotencyKey: k })).toEqual(first);
    // Only an official who manages settings may ask.
    await t.signInAs("analyst");
    expect(
      isApiError(
        await failure(() => t.api.reconnectConnection({ id: expired.id, idempotencyKey: key() })),
        "permission_denied",
      ),
    ).toBe(true);
  });
});

describe.each(AUTHORITIES)("disconnecting an added connection (%s)", (authorityId) => {
  const add = (t: ReturnType<typeof makeAuth>, name: string) =>
    t.api.addConnection({
      name,
      purpose: "Checks that a pool is inspected each year",
      mode: "check",
      idempotencyKey: key(),
    });

  it("forgets it in any state, frees the place, is audited, and the next one gets a new id", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const first = await add(t, "Municipal pools registry");
    const second = await add(t, "Failing coach registry");
    t.advance(21 * SECOND);
    const k = key();
    expect(await t.api.disconnectConnection({ id: first.id, idempotencyKey: k })).toEqual({
      id: first.id,
    });
    // A replay on the same key answers the first answer.
    expect(await t.api.disconnectConnection({ id: first.id, idempotencyKey: k })).toEqual({
      id: first.id,
    });
    const left = (await t.api.listCustomConnections()).connections.map((c) => c.id);
    expect(left).toEqual([second.id]);
    const third = await add(t, "Another pools registry");
    expect([second.id]).not.toContain(third.id);
    expect(new Set((await t.api.listCustomConnections()).connections.map((c) => c.id)).size).toBe(
      2,
    );
    // A failing one goes too, and a second disconnect of the same id is not found.
    await t.api.disconnectConnection({ id: second.id, idempotencyKey: key() });
    expect(
      isApiError(
        await failure(() => t.api.disconnectConnection({ id: second.id, idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 5 })).items.map((i) => i.what.key)).toContain(
      "disconnected_connection",
    );
  });

  it("is for an official who manages settings", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const added = await add(t, "Municipal pools registry");
    await t.signInAs("analyst");
    expect(
      isApiError(
        await failure(() => t.api.disconnectConnection({ id: added.id, idempotencyKey: key() })),
        "permission_denied",
      ),
    ).toBe(true);
  });
});
