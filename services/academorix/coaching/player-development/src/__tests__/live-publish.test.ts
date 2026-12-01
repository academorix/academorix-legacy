import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { idem } from "#lib/testing";
import { recordChanged, type RecordChangedV1 } from "../../../../../platform/live/src/infra/topics";
import { player_development as development } from "~encore/clients";

import { devWorld, type DevWorld } from "./test-world";

/*
 * `record-changed` v1: after each committed write, development publishes a live notice (ids only)
 * so console tables refresh. One test per resource proves the publish; no PII in any message.
 */

describe("live-publish: goal", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let w: DevWorld;

  beforeEach(async () => {
    w = await devWorld("lg");
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("createGoal publishes goal create", async () => {
    spy.mockClear(); // Clear setup publishes from test world

    const athleteId = w.u10.athletes[0]!;
    const result = await development.createGoal(
      {
        idempotencyKey: idem(),
        athleteId,
        teamId: w.u10.id,
        type: "skill",
        title: "Sharper passing",
        target: {
          attribute: "pas",
          metricKey: null,
          unit: null,
          direction: "higher",
          commitment: null,
          baseline: null,
          target: 65,
        },
        dueDate: "2026-12-31",
      },
      { authData: w.coach },
    );

    expect(result.id).toBeTruthy();

    // Find goal creates.
    const goalCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "goal" && call[0].op === "create",
    );
    expect(goalCreates.length).toBeGreaterThan(0);

    const msg = goalCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "goal",
        id: result.id,
        op: "create",
      }),
    );
    expect(msg.scopePath).toBe(w.u10.path);

    // No PII in the message.
    const payload = JSON.stringify(goalCreates);
    expect(payload).not.toContain("Layla");
    expect(payload).not.toContain("Lina");
  });

  it("decideGoal publishes goal update", async () => {
    // Create a proposed goal first (guardian proposes for their own child).
    const athleteId = w.u10.athletes[0]!;
    const proposed = await development.createGoal(
      {
        idempotencyKey: idem(),
        athleteId,
        teamId: w.u10.id,
        type: "milestone",
        title: "Play a full match",
        target: {
          attribute: null,
          metricKey: null,
          unit: null,
          direction: "higher",
          commitment: null,
          baseline: null,
          target: null,
        },
        source: "guardian",
      },
      { authData: w.guardian },
    );
    expect(proposed.status).toBe("proposed");
    spy.mockClear();

    const result = await development.decideGoal(
      {
        idempotencyKey: idem(),
        goalId: proposed.id,
        decision: "approve",
      },
      { authData: w.coach },
    );

    expect(result.status).toBe("active");

    const goalUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "goal" && call[0].op === "update",
    );
    expect(goalUpdates.length).toBeGreaterThan(0);

    const msg = goalUpdates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "goal",
        id: proposed.id,
        op: "update",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(goalUpdates);
    expect(payload).not.toContain("Layla");
  });

  it("permission denied publishes no goal", async () => {
    spy.mockClear();

    const athleteId = w.u10.athletes[1]!; // otherGuardian's child, not guardian's
    await expect(
      development.createGoal(
        {
          idempotencyKey: idem(),
          athleteId,
          teamId: w.u10.id,
          type: "skill",
          title: "Test goal",
          target: {
            attribute: "pas",
            metricKey: null,
            unit: null,
            direction: "higher",
            commitment: null,
            baseline: null,
            target: 65,
          },
        },
        { authData: w.guardian },
      ),
    ).rejects.toThrow(/not found/);

    const goalCalls = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "goal",
    );
    expect(goalCalls.length).toBe(0);
  });
});

describe("live-publish: award", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let w: DevWorld;

  beforeEach(async () => {
    w = await devWorld("la");
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("issueAward publishes award create", async () => {
    spy.mockClear();

    // Create a template first.
    const template = await development.saveAwardTemplate(
      {
        idempotencyKey: idem(),
        kind: "player_of_month",
        name: "Player of the Month",
        description: "Outstanding performance",
        sportKey: null,
        levels: ["Gold", "Silver"],
        oncePerPeriod: false,
        certificate: {
          accent: "gold",
          title: "Player of the Month",
          body: "Awarded for outstanding performance",
        },
        active: true,
      },
      { authData: w.owner },
    );
    spy.mockClear();

    const athleteId = w.u10.athletes[0]!;
    const result = await development.issueAward(
      {
        idempotencyKey: idem(),
        templateId: template.id,
        athleteId,
        teamId: w.u10.id,
        level: "Gold",
      },
      { authData: w.owner },
    );

    expect(result.id).toBeTruthy();

    const awardCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "award" && call[0].op === "create",
    );
    expect(awardCreates.length).toBeGreaterThan(0);

    const msg = awardCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "award",
        id: result.id,
        op: "create",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(awardCreates);
    expect(payload).not.toContain("Layla");
  });

  it("revokeAward publishes award archive", async () => {
    // Create and issue an award.
    const template = await development.saveAwardTemplate(
      {
        idempotencyKey: idem(),
        kind: "player_of_month",
        name: "Test Award",
        description: "Test",
        sportKey: null,
        levels: [],
        oncePerPeriod: false,
        certificate: {
          accent: "gold",
          title: "Test",
          body: "Test",
        },
      },
      { authData: w.owner },
    );
    const athleteId = w.u10.athletes[0]!;
    const award = await development.issueAward(
      {
        idempotencyKey: idem(),
        templateId: template.id,
        athleteId,
      },
      { authData: w.owner },
    );
    spy.mockClear();

    const result = await development.revokeAward(
      {
        idempotencyKey: idem(),
        awardId: award.id,
        reason: "Mistaken issue",
      },
      { authData: w.owner },
    );

    expect(result.revokedAt).not.toBeNull();

    const awardArchives = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "award" && call[0].op === "archive",
    );
    expect(awardArchives.length).toBeGreaterThan(0);

    const msg = awardArchives[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "award",
        id: award.id,
        op: "archive",
      }),
    );
  });
});

describe("live-publish: pathway", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let w: DevWorld;

  beforeEach(async () => {
    w = await devWorld("lp");
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("savePathway publishes pathway create", async () => {
    spy.mockClear();

    const result = await development.savePathway(
      {
        idempotencyKey: idem(),
        name: "Development Path",
        sportKey: "football",
        stages: [
          {
            key: "foundation",
            label: "Foundation",
            teamIds: [w.u10.id],
            criteria: {},
          },
          {
            key: "advanced",
            label: "Advanced",
            teamIds: [w.u12.id],
            criteria: {},
          },
        ],
      },
      { authData: w.owner },
    );

    expect(result.id).toBeTruthy();

    const pathwayCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "pathway" && call[0].op === "create",
    );
    expect(pathwayCreates.length).toBeGreaterThan(0);

    const msg = pathwayCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "pathway",
        id: result.id,
        op: "create",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");
  });

  it("update pathway publishes pathway update", async () => {
    const created = await development.savePathway(
      {
        idempotencyKey: idem(),
        name: "Test Path",
        sportKey: "football",
        stages: [
          { key: "s1", label: "Stage 1", teamIds: [w.u10.id], criteria: {} },
          { key: "s2", label: "Stage 2", teamIds: [w.u12.id], criteria: {} },
        ],
      },
      { authData: w.owner },
    );
    spy.mockClear();

    const result = await development.savePathway(
      {
        idempotencyKey: idem(),
        id: created.id,
        name: "Updated Path",
        sportKey: "football",
        stages: [
          { key: "s1", label: "Stage 1 - Updated", teamIds: [w.u10.id], criteria: {} },
          { key: "s2", label: "Stage 2", teamIds: [w.u12.id], criteria: {} },
        ],
      },
      { authData: w.owner },
    );

    expect(result.name).toBe("Updated Path");

    const pathwayUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "pathway" && call[0].op === "update",
    );
    expect(pathwayUpdates.length).toBeGreaterThan(0);

    const msg = pathwayUpdates[0][0];
    expect(msg.id).toBe(created.id);
    expect(msg.op).toBe("update");
  });
});

describe("live-publish: scouting_note", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let w: DevWorld;

  beforeEach(async () => {
    w = await devWorld("ls");
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("addScoutingNote publishes scouting_note create (no PII)", async () => {
    spy.mockClear();

    const athleteId = w.u10.athletes[0]!;
    const result = await development.addScoutingNote(
      {
        idempotencyKey: idem(),
        subject: { kind: "athlete", athleteId },
        visibility: "coaches",
        rating: 4,
        tags: ["fast", "technical"],
        body: "Strong performance in today's match. Showed excellent ball control.",
      },
      { authData: w.headCoach },
    );

    expect(result.id).toBeTruthy();

    const noteCreates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "scouting_note" && call[0].op === "create",
    );
    expect(noteCreates.length).toBeGreaterThan(0);

    const msg = noteCreates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "scouting_note",
        id: result.id,
        op: "create",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");

    // No PII: the serialized message must not contain the note text or athlete name.
    const payload = JSON.stringify(noteCreates);
    expect(payload).not.toContain("Strong performance");
    expect(payload).not.toContain("Layla");
    expect(payload).not.toContain("fast");
  });

  it("permission denied publishes no scouting_note", async () => {
    spy.mockClear();

    const athleteId = w.u10.athletes[0]!;
    await expect(
      development.addScoutingNote(
        {
          idempotencyKey: idem(),
          subject: { kind: "athlete", athleteId },
          visibility: "shared",
          rating: 7,
          tags: [],
          body: "Test",
        },
        { authData: w.guardian },
      ),
    ).rejects.toThrow(/Scouting is restricted/);

    const noteCalls = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "scouting_note",
    );
    expect(noteCalls.length).toBe(0);
  });
});

describe("live-publish: development_card", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let w: DevWorld;

  beforeEach(async () => {
    w = await devWorld("lc");
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("saveAssessment publishes development_card update", async () => {
    spy.mockClear();

    const enrollmentId = w.u10.enrollments[0]!;
    const result = await development.saveAssessment(
      {
        idempotencyKey: idem(),
        enrollmentId,
        values: { pas: 68, sho: 72, dri: 70 },
      },
      { authData: w.coach },
    );

    expect(result.card).toBeTruthy();

    const cardUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) =>
        call[0].resource === "development_card" && call[0].op === "update",
    );
    expect(cardUpdates.length).toBeGreaterThan(0);

    const msg = cardUpdates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "development_card",
        id: enrollmentId,
        op: "update",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");

    const payload = JSON.stringify(cardUpdates);
    expect(payload).not.toContain("Layla");
  });

  it("permission denied publishes no development_card", async () => {
    spy.mockClear();

    const enrollmentId = w.u10.enrollments[0]!;
    await expect(
      development.saveAssessment(
        {
          idempotencyKey: idem(),
          enrollmentId,
          values: { pas: 70 },
        },
        { authData: w.guardian },
      ),
    ).rejects.toThrow(/not found/);

    const cardCalls = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "development_card",
    );
    expect(cardCalls.length).toBe(0);
  });
});

describe("live-publish: player_card", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  let w: DevWorld;

  beforeEach(async () => {
    w = await devWorld("lpc");
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("awardSpecialCard publishes player_card update", async () => {
    spy.mockClear();

    const athleteId = w.u10.athletes[1]!; // Has photo consent
    const result = await development.awardSpecialCard(
      {
        idempotencyKey: idem(),
        athleteId,
        sportKey: "football",
        kind: "player_of_match",
        title: "vs Al Riffa",
      },
      { authData: w.owner },
    );

    expect(result.id).toBeTruthy();

    const cardUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "player_card" && call[0].op === "update",
    );
    expect(cardUpdates.length).toBeGreaterThan(0);

    const msg = cardUpdates[0][0];
    expect(msg).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "player_card",
        id: athleteId,
        op: "update",
      }),
    );
    expect(typeof msg.scopePath).toBe("string");
  });

  it("setCardPhoto publishes player_card update", async () => {
    spy.mockClear();

    const athleteId = w.u10.athletes[1]!; // Has photo consent (i !== 0)
    const result = await development.setCardPhoto(
      {
        idempotencyKey: idem(),
        athleteId,
        photoUri: "file://test-photo.jpg",
        cutoutUri: "file://test-cutout.png",
      },
      { authData: w.coach },
    );

    expect(result.athleteId).toBe(athleteId);

    const cardUpdates = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "player_card" && call[0].op === "update",
    );
    expect(cardUpdates.length).toBeGreaterThan(0);

    const msg = cardUpdates[0][0];
    expect(msg.id).toBe(athleteId);
    expect(msg.op).toBe("update");
  });

  it("permission denied publishes no player_card", async () => {
    spy.mockClear();

    // Use finance who can't issue awards
    const athleteId = w.u10.athletes[1]!;
    await expect(
      development.awardSpecialCard(
        {
          idempotencyKey: idem(),
          athleteId,
          sportKey: "football",
          kind: "player_of_match",
          title: "vs Test FC",
        },
        { authData: w.finance },
      ),
    ).rejects.toThrow(/not found|permission/);

    const cardCalls = spy.mock.calls.filter(
      (call: [RecordChangedV1]) => call[0].resource === "player_card",
    );
    expect(cardCalls.length).toBe(0);
  });
});
