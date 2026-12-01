import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  DirectoryConnection,
  DirectoryDomain,
  ProvisioningStatus,
  SignInTestRun,
} from "@academorix/oversight-api";

import {
  asksForPersonalAttribute,
  certificateFileFits,
  certificateFromText,
  domainActions,
  draftOf,
  emptyGroup,
  inputOf,
  isChanged,
  isDomain,
  isHttps,
  isRunning,
  normaliseDomain,
  problemOf,
  problemsFromServer,
  skippedTotal,
  ssoReady,
  testReport,
  testVerdict,
  validateDraft,
} from "../directory-form.function.ts";

const PEM =
  "-----BEGIN CERTIFICATE-----\nMIIBsampleCertificateBody0123456789\n-----END CERTIFICATE-----";
const roles = ["inspector", "chairman"] as never;

const connection = (over: Partial<DirectoryConnection> = {}): DirectoryConnection =>
  ({
    revision: "r1",
    status: "configured",
    protocol: "saml",
    label: "Staff directory",
    saml: {
      entityId: "https://idp.example.test/idp",
      signInUrl: "https://idp.example.test/sso",
      certificate: {
        subject: "CN=idp",
        fingerprintEnding: "9C:41:7E",
        validTo: "2027-01-01",
        daysLeft: 200,
      },
    },
    oidc: null,
    serviceProvider: { entityId: "e", acsUrl: "a", metadataUrl: "m" },
    attributeMap: { email: "mail", name: "displayName", groups: "groups" },
    jit: false,
    groupToRole: [
      {
        group: "G-Chair",
        role: "chairman",
        reach: { allReach: true, officeIds: [], areaIds: [], sports: null },
        people: 1,
        twoAdministrators: false,
      },
      {
        group: "G-North",
        role: "inspector",
        reach: { allReach: false, officeIds: ["off_n"], areaIds: [], sports: null },
        people: 2,
        twoAdministrators: false,
      },
      {
        group: "G-Area",
        role: "inspector",
        reach: { allReach: false, officeIds: [], areaIds: ["area_1"], sports: null },
        people: 0,
        twoAdministrators: false,
      },
    ],
    domains: [],
    lastTest: null,
    options: { protocols: ["saml", "oidc"], fields: [], roles: [], maxGroups: 40 },
    can: { manage: true },
    ...over,
  }) as unknown as DirectoryConnection;

const options = { hasCertificate: true, hasSecret: true, maxGroups: 40, roles };

test("the draft keeps what is saved and holds no secret and no certificate", () => {
  const d = draftOf(connection());
  assert.equal(d.saml.certificate, "");
  assert.equal(d.oidc.clientSecret, "");
  assert.deepEqual(
    d.groups.map((g) => g.reach),
    [
      { allReach: true, officeIds: [], areaIds: [], sports: null },
      { allReach: false, officeIds: ["off_n"], areaIds: [], sports: null },
      { allReach: false, officeIds: [], areaIds: ["area_1"], sports: null },
    ],
  );
  assert.equal(isChanged(connection(), d), false);
});

test("a typed secret or a chosen certificate is a change, and is sent only when given", () => {
  const base = connection();
  const kept = inputOf(draftOf(base));
  assert.equal(kept.saml && "certificate" in kept.saml, false);
  assert.equal(kept.oidc, undefined);
  const d = draftOf(base);
  d.saml.certificate = PEM;
  assert.equal(isChanged(base, d), true);
  assert.equal(inputOf(d).saml?.certificate, PEM);
  const o = draftOf(
    connection({
      protocol: "oidc",
      saml: null,
      oidc: { issuer: "https://login.example.test", clientId: "x", clientSecretSet: true },
    }),
  );
  assert.equal(inputOf(o).oidc && "clientSecret" in inputOf(o).oidc!, false);
  o.oidc.clientSecret = " s3cret ";
  assert.equal(inputOf(o).oidc?.clientSecret, "s3cret");
  assert.equal(inputOf(o).saml, undefined);
});

test("an area reach is sent back exactly as it was", () => {
  const sent = inputOf(draftOf(connection()));
  assert.deepEqual(sent.groupToRole[2]!.reach, {
    allReach: false,
    officeIds: [],
    areaIds: ["area_1"],
    sports: null,
  });
  assert.deepEqual(sent.groupToRole[1]!.reach, {
    allReach: false,
    officeIds: ["off_n"],
    areaIds: [],
    sports: null,
  });
});

test("a group has no way to ask for administration", () => {
  const sent = inputOf(draftOf(connection()));
  for (const g of sent.groupToRole)
    assert.deepEqual(Object.keys(g).sort(), ["group", "reach", "role"]);
});

test("what is wrong is told before the server: https, certificate, secret, attributes, groups", () => {
  const d = draftOf(connection());
  assert.deepEqual(validateDraft(d, options), []);
  d.saml.signInUrl = "http://plain.example/sso";
  d.saml.entityId = "";
  d.label = " ";
  d.attributeMap.groups = "photoUrl";
  d.attributeMap.email = "";
  d.groups.push(emptyGroup("g9"));
  d.groups.push({
    key: "g10",
    group: "G-Chair",
    role: "inspector",
    reach: { allReach: true, officeIds: [], areaIds: [], sports: null },
  });
  const fields = validateDraft(d, options);
  const by = (f: string) => problemOf(fields, f)?.reason;
  assert.equal(by("saml.signInUrl"), "https");
  assert.equal(by("saml.entityId"), "required");
  assert.equal(by("label"), "required");
  assert.equal(by("attributeMap.groups"), "personal");
  assert.equal(by("attributeMap.email"), "required");
  assert.equal(by("groupToRole[3].group"), "required");
  assert.equal(by("groupToRole[3].role"), "role");
  assert.equal(by("groupToRole[3].reach"), "reach");
  assert.equal(by("groupToRole[4].group"), "duplicate");
  assert.equal(problemOf(fields, "groupToRole[3]")?.field.startsWith("groupToRole[3]"), true);
});

test("the first certificate and the first client secret are required, later ones may be left out", () => {
  const d = draftOf(connection());
  assert.equal(
    problemOf(validateDraft(d, { ...options, hasCertificate: false }), "saml.certificate")?.reason,
    "required",
  );
  d.saml.certificate = "just words";
  assert.equal(problemOf(validateDraft(d, options), "saml.certificate")?.reason, "pem");
  d.saml.certificate = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";
  assert.equal(problemOf(validateDraft(d, options), "saml.certificate")?.reason, "private_key");
  const o = draftOf(
    connection({
      protocol: "oidc",
      saml: null,
      oidc: { issuer: "https://login.example.test", clientId: "x", clientSecretSet: false },
    }),
  );
  assert.equal(
    problemOf(validateDraft(o, { ...options, hasSecret: false }), "oidc.clientSecret")?.reason,
    "required",
  );
  assert.deepEqual(validateDraft(o, options), []);
});

test("too many groups are refused", () => {
  const d = draftOf(connection());
  assert.equal(
    problemOf(validateDraft(d, { ...options, maxGroups: 2 }), "groupToRole")?.reason,
    "too_many",
  );
});

test("the server's field names are read into the form's, with the reason the field's own rule gives", () => {
  assert.deepEqual(
    problemsFromServer(["attributeMap"]).map((p) => [p.field, p.reason]),
    [
      ["attributeMap.email", "attribute"],
      ["attributeMap.name", "attribute"],
      ["attributeMap.groups", "attribute"],
    ],
  );
  assert.equal(problemsFromServer(["groupToRole"])[0]!.reason, "too_many");
  assert.deepEqual(problemsFromServer(["saml.certificate"]), [
    { field: "saml.certificate", reason: "pem" },
  ]);
  assert.deepEqual(
    problemsFromServer([
      "saml.signInUrl",
      "oidc.issuer",
      "groupToRole[2].role",
      "groupToRole[2].reach",
      "groupToRole[0].group",
      "label",
    ]).map((p) => p.reason),
    ["https", "https", "role", "reach", "group_name", "required"],
  );
});

test("addresses and attributes", () => {
  assert.equal(isHttps("https://login.example.org/sso"), true);
  assert.equal(isHttps("http://login.example.org"), false);
  assert.equal(isHttps("https://localhost"), false);
  for (const a of ["nationalId", "mobilePhone", "photo", "passportNo", "Avatar"])
    assert.equal(asksForPersonalAttribute(a), true, a);
  for (const a of ["mail", "displayName", "groups", "memberOf"])
    assert.equal(asksForPersonalAttribute(a), false, a);
});

test("a certificate is read from text: a private key anywhere refuses the whole text, a bundle gives its first", () => {
  assert.deepEqual(certificateFromText(PEM), { ok: true, pem: PEM });
  const bundle = `${PEM}\n${PEM.replace("sample", "second")}`;
  assert.deepEqual(certificateFromText(bundle), { ok: true, pem: PEM });
  assert.deepEqual(
    certificateFromText(`${PEM}\n-----BEGIN PRIVATE KEY-----\nxx\n-----END PRIVATE KEY-----`),
    { ok: false, reason: "private_key" },
  );
  assert.deepEqual(certificateFromText("hello"), { ok: false, reason: "not_pem" });
  assert.deepEqual(
    certificateFromText("-----BEGIN CERTIFICATE-----\nnot base64 !!\n-----END CERTIFICATE-----"),
    { ok: false, reason: "not_pem" },
  );
  assert.deepEqual(certificateFromText("x".repeat(20_001)), { ok: false, reason: "too_large" });
  assert.equal(certificateFileFits(1500), true);
  assert.equal(certificateFileFits(0), false);
  assert.equal(certificateFileFits(5_000_000), false);
});

const run = (steps: SignInTestRun["steps"], passed = false): SignInTestRun =>
  ({ passed, at: "2026-11-16T10:00:00Z", by: {} as never, steps }) as SignInTestRun;

test("the test is four lines in order, and what did not run says so", () => {
  const lines = testReport(run([{ step: "reachable", passed: false, reason: "timeout" }]));
  assert.deepEqual(
    lines.map((l) => [l.step, l.passed, l.notRun, l.code]),
    [
      ["reachable", false, false, "timeout"],
      ["certificate", false, true, "not_run"],
      ["attributes", false, true, "not_run"],
      ["groups", false, true, "not_run"],
    ],
  );
  const ok = testReport(
    run([
      { step: "reachable", passed: true, ms: 180 },
      { step: "certificate", passed: true, daysLeft: 200 },
      { step: "attributes", passed: false, sample: [], missing: ["email"] },
    ]),
  );
  assert.equal(ok[0]!.ms, 180);
  assert.equal(ok[1]!.daysLeft, 200);
  assert.deepEqual(ok[2], {
    step: "attributes",
    passed: false,
    notRun: false,
    code: "missing",
    missing: ["email"],
  });
});

test("the verdict is passed only when all four steps passed", () => {
  const all = [
    { step: "reachable", passed: true },
    { step: "certificate", passed: true },
    { step: "attributes", passed: true, sample: [], missing: [] },
    { step: "groups", passed: true, mapped: [{ group: "g", role: "chairman" }], unmapped: [] },
  ] as SignInTestRun["steps"];
  assert.equal(testVerdict(null), "none");
  assert.equal(testVerdict(run(all, true)), "passed");
  assert.equal(testVerdict(run(all.slice(0, 3), true)), "failed");
  assert.equal(testVerdict(run(all, false)), "failed");
  assert.deepEqual(
    testReport(run(all, true)).map((l) => l.code),
    ["ok", "ok", "ok", "ok"],
  );
});

test("a domain is what the person means, and a row offers what its state allows", () => {
  assert.equal(normaliseDomain(" HTTPS://Staff.Example.org/path?x=1 "), "staff.example.org");
  assert.equal(normaliseDomain("official@nysa.example.org"), "nysa.example.org");
  assert.equal(normaliseDomain("nysa.example.org."), "nysa.example.org");
  assert.equal(isDomain("nysa.example.org"), true);
  assert.equal(isDomain("nysa"), false);
  assert.equal(isDomain("-bad.example.org"), false);
  const pending = {
    domain: "a.example.org",
    status: "pending",
    record: null,
    verifiedAt: null,
  } as DirectoryDomain;
  assert.deepEqual(domainActions(pending), ["verify", "remove"]);
  assert.deepEqual(domainActions({ ...pending, status: "verified" }), ["remove"]);
});

test("single sign-on is ready with a passing connection and a verified domain", () => {
  const verified = {
    domain: "a.example.org",
    status: "verified",
    record: null,
    verifiedAt: "x",
  } as DirectoryDomain;
  assert.equal(ssoReady(connection({ domains: [verified] })), true);
  assert.equal(ssoReady(connection({ domains: [{ ...verified, status: "pending" }] })), false);
  assert.equal(ssoReady(connection({ domains: [verified], status: "failing" })), false);
  assert.equal(ssoReady(connection()), false);
});

test("provisioning: running is polled, what a sync refused is counted", () => {
  const status = (over: Partial<ProvisioningStatus>): ProvisioningStatus =>
    ({
      on: true,
      state: "idle",
      lastSyncAt: null,
      everyMinutes: 40,
      people: 3,
      last: null,
      errors: [],
      ...over,
    }) as ProvisioningStatus;
  assert.equal(isRunning(status({ state: "running" })), true);
  assert.equal(isRunning(status({})), false);
  assert.equal(isRunning(undefined), false);
  assert.equal(skippedTotal(status({})), 0);
  assert.equal(
    skippedTotal(
      status({
        last: {
          joiners: 0,
          leavers: 0,
          changed: 0,
          errors: 0,
          skipped: { administrators: 2, suspended: 1 },
        },
      }),
    ),
    3,
  );
});
