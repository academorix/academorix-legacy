import { describe, expect, it } from "vitest";

import { AUTHORITIES, failure, key, makeAuth, reasonOf } from "./auth-test-kit";
import { SCAN_MS } from "./fixture/files";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  sha256Hex,
  uploadBytes,
  type DirectoryConnection,
  type SaveDirectoryConnectionInput,
} from "./index";

/*
 * DIRECTORY (docs/specs/oversight-api.md, SETTINGS): the authority's identity connection as calls,
 * the typed sign-in test, provisioning on the clock, and the states of an added connection.
 */

const SECOND = 1000;

async function uploaded(t: ReturnType<typeof makeAuth>, name: string, text: string) {
  const bytes = new TextEncoder().encode(text);
  const ticket = await t.api.createUpload({
    purpose: "directory_metadata",
    fileName: name,
    contentType: "application/xml",
    size: bytes.length,
    sha256: sha256Hex(bytes),
    idempotencyKey: key(),
  });
  await uploadBytes(ticket, new Blob([bytes as BlobPart]));
  const file = await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
  t.advance(SCAN_MS + 1);
  return t.api.getFile({ fileId: file.fileId });
}

const save = (c: DirectoryConnection, over: Partial<SaveDirectoryConnectionInput> = {}) =>
  ({
    protocol: c.protocol,
    metadataUrl: "https://login.example-directory.test/metadata",
    attributeMapping: c.attributeMapping.map((a) => ({ field: a.field, attribute: a.attribute })),
    groupToRole: c.groupToRole
      .slice(0, 2)
      .map((g) => ({ group: g.group, role: g.role, reach: g.reach })),
    revision: c.revision,
    idempotencyKey: key(),
    ...over,
  }) satisfies SaveDirectoryConnectionInput;

describe.each(AUTHORITIES)("the directory connection (%s)", (authorityId) => {
  it("is in the registry", () => {
    for (const m of [
      "getDirectoryConnection",
      "saveDirectoryConnection",
      "getProvisioningStatus",
      "runProvisioningSync",
      "testConnection",
      "runSignInTest",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("settings");
    for (const m of ["saveDirectoryConnection", "runProvisioningSync", "testConnection"] as const)
      expect(OVERSIGHT_WRITES).toContain(m);
    expect(OVERSIGHT_WRITES).not.toContain("getDirectoryConnection");
    expect(OVERSIGHT_WRITES).not.toContain("getProvisioningStatus");
  });

  it("reads the sample connection: protocol, mapping, groups and options", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    expect(["saml", "oidc"]).toContain(c.protocol);
    expect(c.attributeMapping.map((a) => a.field)).toEqual([
      "unique_id",
      "email",
      "name",
      "department",
      "groups",
    ]);
    expect(c.groupToRole.length).toBeGreaterThan(5);
    expect(c.status).toBe("configured");
    expect(c.lastTest).toBeNull();
    expect(c.options.protocols).toEqual(["saml", "oidc"]);
    expect(c.can.manage).toBe(true);
    // Another role does not open it.
    await t.signInAs("analyst");
    expect(isApiError(await failure(() => t.api.getDirectoryConnection()))).toBe(true);
  });

  it("saves a connection, keeps its revision and shows it on the sign-in settings and the audit log", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const before = await t.api.getDirectoryConnection();
    const k = key();
    const saved = await t.api.saveDirectoryConnection(
      save(before, {
        protocol: before.protocol === "saml" ? "oidc" : "saml",
        idempotencyKey: k,
      }),
    );
    expect(saved.revision).not.toBe(before.revision);
    expect(saved.metadata.url).toBe("https://login.example-directory.test/metadata");
    expect(saved.groupToRole).toHaveLength(2);
    expect((await t.api.getSignInSettings()).connection.protocol).toBe(saved.protocol);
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

  it("refuses exactly-one metadata, a bad address, a missing field, a national id or phone attribute, an unknown role or reach", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    const fields = async (over: Partial<SaveDirectoryConnectionInput>) => {
      const e = await failure(() => t.api.saveDirectoryConnection(save(c, over)));
      expect(isApiError(e, "invalid_argument")).toBe(true);
      return (e as { details: { field: string }[] }).details.map((d) => d.field);
    };
    expect(await fields({ metadataUrl: undefined })).toContain("metadataFileId");
    expect(await fields({ metadataFileId: "fil_1" })).toContain("metadataUrl");
    expect(await fields({ metadataUrl: "http://plain.example/metadata" })).toContain("metadataUrl");
    const without = c.attributeMapping.filter((a) => a.field !== "email");
    expect(
      await fields({
        attributeMapping: without.map((a) => ({ field: a.field, attribute: a.attribute })),
      }),
    ).toContain("attributeMapping");
    for (const attribute of ["nationalIdNumber", "mobilePhone", "photo", "passportNo"])
      expect(
        await fields({
          attributeMapping: [
            ...c.attributeMapping.map((a) => ({ field: a.field, attribute: a.attribute })),
            { field: "department", attribute },
          ],
        }),
      ).toContain("attributeMapping");
    expect(
      await fields({
        groupToRole: [{ group: "G", role: "emperor" as never, reach: { kind: "all" } }],
      }),
    ).toContain("groupToRole[0].role");
    expect(
      await fields({
        groupToRole: [
          { group: "G", role: "analyst", reach: { kind: "office", officeId: "off_nowhere" } },
        ],
      }),
    ).toContain("groupToRole[0].reach");
    expect(
      await fields({
        groupToRole: [
          { group: "G", role: "analyst", reach: { kind: "all" } },
          { group: "G", role: "analyst", reach: { kind: "all" } },
        ],
      }),
    ).toContain("groupToRole[1].group");
  });

  it("takes the metadata as an uploaded file, reads it, and refuses a file that is not metadata", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const c = await t.api.getDirectoryConnection();
    const good = await uploaded(
      t,
      "idp-metadata.xml",
      `<EntityDescriptor entityID="https://idp.test"/>`,
    );
    const saved = await t.api.saveDirectoryConnection(
      save(c, { protocol: "saml", metadataUrl: undefined, metadataFileId: good.fileId }),
    );
    expect(saved.metadata.file).toEqual({ fileId: good.fileId, name: "idp-metadata.xml" });
    expect(saved.metadata.url).toBeNull();
    // The file is in use: it cannot be deleted while the connection holds it.
    expect(
      reasonOf(
        await failure(() => t.api.deleteFile({ fileId: good.fileId, idempotencyKey: key() })),
      ),
    ).toBe("file_in_use");
    const bad = await uploaded(t, "other.xml", "<html>not metadata</html>");
    const refused = await failure(() =>
      t.api.saveDirectoryConnection(
        save(saved, { protocol: "saml", metadataUrl: undefined, metadataFileId: bad.fileId }),
      ),
    );
    expect(isApiError(refused, "invalid_argument")).toBe(true);
    expect(
      isApiError(
        await failure(() =>
          t.api.saveDirectoryConnection(
            save(saved, { metadataUrl: undefined, metadataFileId: "fil_unknown" }),
          ),
        ),
        "not_found",
      ),
    ).toBe(true);
  });

  it("tests the sign-in as typed steps with no personal data, and stops at the first that fails", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const ok = await t.api.runSignInTest({ idempotencyKey: key() });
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
    expect((await t.api.getDirectoryConnection()).lastTest?.passed).toBe(true);

    const c = await t.api.getDirectoryConnection();
    for (const [url, step, reason] of [
      ["https://unreachable.example-directory.test/m", "reachable", "unreachable"],
      ["https://timeout.example-directory.test/m", "reachable", "timeout"],
      ["https://expired.example-directory.test/m", "certificate", "expired"],
    ] as const) {
      const now = await t.api.getDirectoryConnection();
      await t.api.saveDirectoryConnection(save(now, { metadataUrl: url }));
      const run = await t.api.runSignInTest({ idempotencyKey: key() });
      expect(run.passed).toBe(false);
      const failed = run.steps[run.steps.length - 1]!;
      expect(failed).toMatchObject({ step, passed: false, reason });
      expect(run.checks.some((x) => !x.passed)).toBe(true);
      expect((await t.api.getDirectoryConnection()).status).toBe("failing");
    }
    void c;
    // A mapping with no group that gives a role fails the last step.
    const now = await t.api.getDirectoryConnection();
    await t.api.saveDirectoryConnection(save(now, { groupToRole: [] }));
    const none = await t.api.runSignInTest({ idempotencyKey: key() });
    expect(none.steps[3]).toMatchObject({
      step: "groups",
      passed: false,
      reason: "no_group_gives_a_role",
    });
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
    expect(done.last).toEqual({ joiners: 1, leavers: 0, changed: 1, errors: 1 });
    expect(done.lastSyncAt).not.toBe(idle.lastSyncAt);
    // The next sync finds nothing new.
    await t.api.runProvisioningSync({ idempotencyKey: key() });
    t.advance(9 * SECOND);
    expect((await t.api.getProvisioningStatus()).last).toEqual({
      joiners: 0,
      leavers: 0,
      changed: 0,
      errors: 1,
    });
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
