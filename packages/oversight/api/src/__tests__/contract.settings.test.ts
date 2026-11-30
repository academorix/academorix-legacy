import { describe, expect, it } from "vitest";

import { policyWith } from "../testing/auth-test-kit";
import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
} from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `settings-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

/** No answer of these domains may hold a figure about children or a child's reference. */
const CHILD = /"kind":"(value|suppressed)"|ATH-/;

/*
 * SETTINGS domain (design canvas, boards CcSsoSetup, CcBrandSetup, CcConnections, CcGisImport),
 * in the style of contract.test.ts: written against `OversightApi`, run for both sample
 * authorities.
 */

const listed = OVERSIGHT_TEXT_KEYS.settingsText as readonly string[];

const CALLS = [
  "getSignInSettings",
  "saveSignInPolicy",
  "runSignInTest",
  "getBrandSettings",
  "saveBrandDraft",
  "publishBrand",
  "discardBrandDraft",
  "checkBrandAddress",
  "getConnections",
  "getConnection",
  "retryConnection",
  "askToConnect",
  "getBoundaries",
  "inspectBoundaryFile",
  "importBoundaries",
  "removeBoundaries",
  "getPlanningZones",
] as const;

describe.each(AUTHORITIES)("settings (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    for (const call of CALLS) expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("settings");
    const reads = ["getSignInSettings", "getBrandSettings", "getConnections", "getConnection"];
    for (const call of CALLS.filter((c) => !c.startsWith("get")))
      expect(OVERSIGHT_WRITES).toContain(call);
    for (const call of CALLS.filter((c) => c.startsWith("get")))
      expect(reads.concat("getBoundaries", "getPlanningZones")).toContain(call);
  });

  it("is the head of licensing's alone", async () => {
    const { api, signInAs } = make(authorityId);
    for (const role of ["chairman", "auditor", "inspector", "analyst", "call_centre"]) {
      await signInAs(role);
      for (const run of [
        () => api.getSignInSettings(),
        () => api.getBrandSettings(),
        () => api.getConnections(),
        () => api.getBoundaries(),
        () => api.publishBrand({ idempotencyKey: key() }),
      ])
        expect(isApiError(await failure(run), "permission_denied")).toBe(true);
    }
  });

  it("shows sign-in without a secret, and saves the policy", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const s = await api.getSignInSettings();
    expect(s.steps.map((x) => x.step)).toEqual([
      "connection",
      "service",
      "attributes",
      "test",
      "policy",
    ]);
    expect(s.steps.at(-1)!.state).toBe("to_finish");
    expect(s.groups).toHaveLength(12);
    expect(s.groups.filter((g) => g.twoAdministrators).map((g) => g.role)).toEqual([
      "approver",
      "safeguarding_lead",
      "auditor",
    ]);
    expect(s.certificate.daysLeft).toBe(29);
    expect(s.provisioning.token.ending).toHaveLength(4);
    expect(s.breakGlass).toHaveLength(2);
    // The unique id of the directory is masked; nothing asks for an identity number or a phone.
    expect(s.attributes.map((a) => a.field)).toEqual([
      "unique_id",
      "email",
      "name",
      "department",
      "groups",
    ]);
    expect(s.attributes[0]!.lastTest).toMatch(/^••••/);
    for (const e of s.provisioning.events) expect(listed).toContain(e.detail.key);
    for (const c of s.changes) expect(listed).toContain(c.what.key);
    expect(JSON.stringify(s)).not.toMatch(CHILD);

    const bad = await failure(() =>
      api.saveSignInPolicy({ ...policyWith({ absoluteHours: 13 }), idempotencyKey: key() }),
    );
    expect(isApiError(bad, "invalid_argument")).toBe(true);
    const saved = await api.saveSignInPolicy({
      ...policyWith({ absoluteHours: 8 }),
      idempotencyKey: key(),
    });
    expect(saved.policy.session.absoluteHours).toBe(8);
    expect(saved.steps.at(-1)!.state).toBe("done");
    expect(saved.changes[0]!.what.key).toBe("saved_sign_in_policy");

    // The test answers the provider's start address; its result is in the settings and `lastTest`.
    const started = await api.runSignInTest({ idempotencyKey: key() });
    expect(started.startUrl).toBeTruthy();
    const test = (await api.getSignInSettings()).test!;
    expect(test.passed).toBe(true);
    expect(test.checks).toHaveLength(4);
    expect(test.gets.roles).toEqual(["head_of_licensing", "approver"]);
  });

  it("keeps a brand draft apart until it is published, and then the session carries it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getBrandSettings();
    expect(before.changes).toBe(0);
    expect(before.published).toEqual(before.draft);
    expect(before.versions).toHaveLength(1);
    const nothing = await failure(() => api.publishBrand({ idempotencyKey: key() }));
    expect(reasonOf(nothing)).toBe("nothing_to_publish");

    const wrong = await failure(() =>
      api.saveBrandDraft({
        ...before.draft,
        colour: "blue",
        markInitials: "",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(wrong, "invalid_argument")).toBe(true);
    expect((wrong as { details: { field: string }[] }).details.map((d) => d.field)).toEqual([
      "colour",
      "markInitials",
    ]);

    const draft = await api.saveBrandDraft({
      ...before.draft,
      colour: "#266a8c",
      headingFont: "academorix-display",
      idempotencyKey: key(),
    });
    expect(draft.changes).toBe(2);
    expect(draft.draft.colour).toBe("#266A8C");
    // Nothing changes for anyone until it is published.
    expect((await api.getSession())!.authority.brand.colour).toBe(before.published!.colour);

    const discarded = await api.discardBrandDraft({ idempotencyKey: key() });
    expect(discarded.changes).toBe(0);

    await api.saveBrandDraft({
      ...before.draft,
      colour: "#266A8C",
      headingFont: "academorix-display",
      idempotencyKey: key(),
    });
    const published = await api.publishBrand({ idempotencyKey: key() });
    expect(published.changes).toBe(0);
    expect(published.versions[0]).toMatchObject({ version: 2, colour: "#266A8C" });
    const brand = (await api.getSession())!.authority.brand;
    expect(brand).toMatchObject({
      colour: "#266A8C",
      headingFont: "academorix-display",
      published: true,
    });

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    expect((await api.getSession())!.authority.brand.colour).toBe(before.published!.colour);
  });

  it("publishing ends 'no brand published yet'", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    await api.demo!.setDemoShow({ show: "brandNotPublished", on: true, idempotencyKey: key() });
    const view = await api.getBrandSettings();
    expect(view.published).toBeNull();
    expect(view.versions).toHaveLength(0);
    expect(view.changes).toBe(7);
    await api.publishBrand({ idempotencyKey: key() });
    expect((await api.getSession())!.authority.brand.published).toBe(true);
    expect((await api.demo!.getDemoShows()).brandNotPublished).toBe(false);
  });

  it("lists the board's eight connections, retries the failed one and asks for the missing one", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.getConnections();
    expect(view.connections).toHaveLength(8);
    expect(view.connections.map((c) => c.status).filter((s) => s === "connected")).toHaveLength(6);
    const failed = view.connections.find((c) => c.status === "failed")!;
    expect(failed.kind).toBe("coach_register");
    expect(failed.figuresFrom).toBe("2026-11-13");
    const missing = view.connections.find((c) => c.status === "not_connected")!;

    const detail = await api.getConnection({ id: view.connections[1]!.id });
    expect(detail.checks).toHaveLength(4);
    expect(detail.checks[0]).toMatchObject({ checked: 214, status: "done" });
    expect(detail.agreement).not.toBeNull();
    for (const l of detail.needsLook) expect(listed).toContain(l.note.key);

    expect((await api.retryConnection({ id: failed.id, idempotencyKey: key() })).status).toBe(
      "connected",
    );
    expect(
      reasonOf(await failure(() => api.retryConnection({ id: missing.id, idempotencyKey: key() }))),
    ).toBe("not_connected");
    expect((await api.askToConnect({ id: missing.id, idempotencyKey: key() })).askedOn).toBe(
      "2026-11-14",
    );
    expect(
      reasonOf(await failure(() => api.askToConnect({ id: failed.id, idempotencyKey: key() }))),
    ).toBe("already_connected");
    const unknown = await failure(() => api.getConnection({ id: "con_nothing" }));
    expect(isApiError(unknown, "not_found")).toBe(true);
    expect(JSON.stringify(view)).not.toMatch(CHILD);
  });

  it("reads a boundary file in words, imports it, and the map gets the zones inside reach", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.getBoundaries();
    expect(view.own).toHaveLength(0);
    expect(view.limits).toEqual({ megabytes: 50, shapes: 5000 });
    expect((await api.getPlanningZones()).zones).toHaveLength(0);

    const kml = await api.inspectBoundaryFile({
      fileName: "zones.kml",
      sizeBytes: 1000,
      idempotencyKey: key(),
    });
    expect(kml).toMatchObject({ status: "rejected", rejected: "unsupported_format" });
    const big = await api.inspectBoundaryFile({
      fileName: "big.geojson",
      sizeBytes: 60 * 1024 * 1024,
      idempotencyKey: key(),
    });
    expect(big).toMatchObject({ status: "rejected", rejected: "too_large" });

    const file = { fileName: view.sampleFile, sizeBytes: 4_300_000 };
    const check = await api.inspectBoundaryFile({ ...file, idempotencyKey: key() });
    expect(check).toMatchObject({ status: "needs_you", shapes: 48, importable: 45 });
    expect(check.problems.map((p) => p.kind)).toEqual([
      "projection_missing",
      "outside",
      "self_crossing",
    ]);

    const noProjection = await failure(() =>
      api.importBoundaries({
        ...file,
        nameColumn: check.nameColumns[0]!,
        repair: true,
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(noProjection)).toBe("projection_needed");
    const rejected = await failure(() =>
      api.importBoundaries({
        fileName: "zones.kml",
        sizeBytes: 1000,
        nameColumn: "NAME",
        repair: true,
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(rejected)).toBe("file_rejected");

    const set = await api.importBoundaries({
      ...file,
      projection: check.usualProjection,
      nameColumn: check.nameColumns[0]!,
      repair: true,
      idempotencyKey: key(),
    });
    expect(set.shapes).toBe(45);
    expect((await api.getBoundaries()).own).toHaveLength(1);
    const all = (await api.getPlanningZones()).zones;
    expect(all).toHaveLength(45);
    for (const z of all) {
      expect(z.polygon).toHaveLength(7);
      expect(z.polygon[0]).toEqual(z.polygon[6]);
    }

    // An inspector sees only the outlines inside their own office; a role without the map none.
    await signInAs("inspector", 0);
    const first = (await api.getPlanningZones()).zones.length;
    await signInAs("inspector", 1);
    const second = (await api.getPlanningZones()).zones.length;
    expect(first + second).toBeLessThanOrEqual(45);
    expect(first).toBeLessThan(45);
    await signInAs("call_centre");
    expect(isApiError(await failure(() => api.getPlanningZones()), "permission_denied")).toBe(true);

    await signInAs("head_of_licensing");
    expect((await api.removeBoundaries({ id: set.id, idempotencyKey: key() })).own).toHaveLength(0);
    expect((await api.getPlanningZones()).zones).toHaveLength(0);
    const gone = await failure(() => api.removeBoundaries({ id: set.id, idempotencyKey: key() }));
    expect(isApiError(gone, "not_found")).toBe(true);
  });
});
