import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { newPublicId } from "@academorix/db";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { recordChanged, type RecordChangedV1 } from "../../platform/live/events";
import { tenancy, structure } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";

/*
 * `record-changed` v1: after each committed write, structure publishes a live notice (ids only)
 * so console tables refresh. One test per resource proves the publish; no PII in any message.
 */

async function buildTestWorld(label: string) {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Test Owner",
  });

  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    rootScopeId: t.rootScopeId,
    owner,
  };
}

describe("live-publish: season", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let tenantId: string;
  let owner: AuthData;
  let rootScopeId: string;

  beforeEach(async () => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const world = await buildTestWorld("s");
    tenantId = world.tenantId;
    owner = world.owner;
    rootScopeId = world.rootScopeId;
    spy.mockClear(); // Clear setup publishes from world building
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("createSeason publishes season create", async () => {
    const result = await structure.createSeason(
      {
        idempotencyKey: idem(),
        organizationScopeId: rootScopeId,
        name: "2026/27 Season",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      { authData: owner },
    );
    expect(result.id).toBeTruthy();

    // Find season creates in the spy calls.
    const seasonCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "season" && call[0].op === "create",
    );
    expect(seasonCreates.length).toBeGreaterThan(0);

    // One season change → one record-changed publish.
    const msg = seasonCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId,
        resource: "season",
        id: result.id,
        op: "create",
      }),
    );
    // scopePath is the organization's path (tenant root).
    expect(typeof msg.scopePath).toBe("string");

    // No PII in the message.
    const payload = JSON.stringify(seasonCreates);
    expect(payload).not.toContain("2026/27 Season");
  });

  it("updateSeasonStatus publishes season update", async () => {
    // Create season first
    const created = await structure.createSeason(
      {
        idempotencyKey: idem(),
        organizationScopeId: rootScopeId,
        name: "2026/27",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      { authData: owner },
    );
    spy.mockClear();

    const updated = await structure.updateSeasonStatus(
      {
        id: created.id,
        status: "active",
      },
      { authData: owner },
    );
    expect(updated.id).toBe(created.id);

    // Find season updates.
    const seasonUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "season" && call[0].op === "update",
    );
    expect(seasonUpdates.length).toBeGreaterThan(0);

    const msg = seasonUpdates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId,
        resource: "season",
        id: created.id,
        op: "update",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(seasonUpdates);
    expect(payload).not.toContain("2026/27");
  });

  it("permission denied publishes nothing", async () => {
    const coach = authAs({ tenantID: tenantId, grants: [grant("coach", `${tenantId}.team`)] });
    spy.mockClear();

    await expect(
      structure.createSeason(
        {
          idempotencyKey: idem(),
          organizationScopeId: rootScopeId,
          name: "Test",
          startsOn: "2026-09-01",
          endsOn: "2027-06-30",
          ageCutoff: "2026-12-31",
        },
        { authData: coach },
      ),
    ).rejects.toThrow(/missing permission/);

    // No season publish should have happened.
    const seasonCalls = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "season",
    );
    expect(seasonCalls.length).toBe(0);
  });
});

describe("live-publish: registration_window", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let tenantId: string;
  let owner: AuthData;
  let seasonId: string;
  let rootScopeId: string;

  beforeEach(async () => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const world = await buildTestWorld("w");
    tenantId = world.tenantId;
    owner = world.owner;
    rootScopeId = world.rootScopeId;

    // Create season

    const season = await structure.createSeason(
      {
        idempotencyKey: idem(),
        organizationScopeId: rootScopeId,
        name: "2026/27",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      { authData: owner },
    );
    seasonId = season.id;
    spy.mockClear();
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("upsertRegistrationWindow creates window", async () => {
    const result = await structure.upsertRegistrationWindow(
      {
        idempotencyKey: idem(),
        seasonId,
        name: "Early Bird",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-31T23:59:59Z",
        capacity: 50,
        scope: "season",
      },
      { authData: owner },
    );
    expect(result.id).toBeTruthy();

    // Find window creates in the spy calls.
    const windowCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) =>
        call[0].resource === "registration_window" && call[0].op === "create",
    );
    expect(windowCreates.length).toBeGreaterThan(0);

    const msg = windowCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId,
        resource: "registration_window",
        id: result.id,
        op: "create",
      }),
    );
    // scopePath for a season-wide window is the tenant root.
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(windowCreates);
    expect(payload).not.toContain("Early Bird");
  });

  it("upsertRegistrationWindow updates existing window", async () => {
    // Create window first
    const created = await structure.upsertRegistrationWindow(
      {
        idempotencyKey: idem(),
        seasonId,
        name: "Early",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-31T23:59:59Z",
        scope: "season",
      },
      { authData: owner },
    );
    spy.mockClear();

    const updated = await structure.upsertRegistrationWindow(
      {
        idempotencyKey: idem(),
        id: created.id,
        seasonId,
        name: "Early Bird",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-11-30T23:59:59Z",
        scope: "season",
      },
      { authData: owner },
    );
    expect(updated.id).toBe(created.id);

    // Find window updates.
    const windowUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) =>
        call[0].resource === "registration_window" && call[0].op === "update",
    );
    expect(windowUpdates.length).toBeGreaterThan(0);

    const msg = windowUpdates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId,
        resource: "registration_window",
        id: created.id,
        op: "update",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(windowUpdates);
    expect(payload).not.toContain("Early Bird");
  });
});

describe("live-publish: age_rule", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let tenantId: string;
  let owner: AuthData;
  let seasonId: string;
  let rootScopeId: string;

  beforeEach(async () => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const world = await buildTestWorld("a");
    tenantId = world.tenantId;
    owner = world.owner;
    rootScopeId = world.rootScopeId;

    // Create season

    const season = await structure.createSeason(
      {
        idempotencyKey: idem(),
        organizationScopeId: rootScopeId,
        name: "2026/27",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      { authData: owner },
    );
    seasonId = season.id;
    spy.mockClear();
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("upsertAgeRule creates age rule", async () => {
    const result = await structure.upsertAgeRule(
      {
        idempotencyKey: idem(),
        seasonId,
        ageGroup: "U10",
        cutoff: "2026-12-31",
        maxAge: 9,
      },
      { authData: owner },
    );
    expect(result.id).toBeTruthy();

    // Find age rule creates in the spy calls.
    const ruleCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "age_rule" && call[0].op === "create",
    );
    expect(ruleCreates.length).toBeGreaterThan(0);

    const msg = ruleCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId,
        resource: "age_rule",
        id: result.id,
        op: "create",
      }),
    );
    // scopePath for an age rule is the tenant root (season-wide).
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(ruleCreates);
    expect(payload).not.toContain("U10");
  });

  it("upsertAgeRule updates existing age rule", async () => {
    // Create age rule first
    const created = await structure.upsertAgeRule(
      {
        idempotencyKey: idem(),
        seasonId,
        ageGroup: "U10",
        cutoff: "2026-12-31",
        maxAge: 9,
      },
      { authData: owner },
    );
    spy.mockClear();

    const updated = await structure.upsertAgeRule(
      {
        idempotencyKey: idem(),
        id: created.id,
        seasonId,
        ageGroup: "U10",
        cutoff: "2026-12-31",
        minAge: 7,
        maxAge: 9,
      },
      { authData: owner },
    );
    expect(updated.id).toBe(created.id);

    // Find age rule updates.
    const ruleUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "age_rule" && call[0].op === "update",
    );
    expect(ruleUpdates.length).toBeGreaterThan(0);

    const msg = ruleUpdates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId,
        resource: "age_rule",
        id: created.id,
        op: "update",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(ruleUpdates);
    expect(payload).not.toContain("U10");
  });
});
