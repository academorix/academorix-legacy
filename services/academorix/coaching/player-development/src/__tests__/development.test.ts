import { fromPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development, people, tenancy } from "~encore/clients";

import { idem } from "#lib/testing";
import { buildTestWorld, draft } from "../../../../academy/people/src/__tests__/testing";
import { code, daysAgo, devWorld, type DevWorld, seedEnrollment } from "./test-world";

/*
 * Ported from the retired fixture adapter's development tests (+ the player-card / suggestion
 * cases of athletes.test.ts and wearables.test.ts): the same rules, now against the real
 * handlers, RLS and iam grants.
 */

let w: DevWorld;
beforeAll(async () => {
  w = await devWorld("devt");
});

const record = (
  who: DevWorld["owner"],
  teamId: string,
  testedOn: string,
  results: { athleteId: string; testKey: string; value: number }[],
) =>
  development.recordTestResults(
    { idempotencyKey: idem(), teamId, testedOn, results },
    { authData: who },
  );

describe("performance tests", () => {
  it("battery follows the sport and age group", async () => {
    const b = await development.testBattery({ teamId: w.u10.id }, { authData: w.coach });
    expect(b.tests.map((t) => t.key)).toEqual(["sprint_20m", "agility_505", "vertical_jump"]);
    expect(b.age).toBe(10);
    expect(
      await code(development.testBattery({ teamId: w.u10.id }, { authData: w.guardian })),
    ).toBe("not_found");
    expect(
      await code(development.testBattery({ teamId: w.u10.id }, { authData: w.otherCoach })),
    ).toBe("not_found");
  });

  it("bulk entry is atomic: one bad cell leaves nothing behind", async () => {
    const before = await development.testSessions({ teamId: w.u10.id }, { authData: w.owner });
    const r = await code(
      record(w.coach, w.u10.id, daysAgo(20), [
        { athleteId: w.u10.athletes[0]!, testKey: "sprint_20m", value: 3.9 },
        { athleteId: w.u10.athletes[1]!, testKey: "sprint_20m", value: 99 },
      ]),
    );
    expect(r).toBe("invalid_argument");
    expect(
      await code(
        record(w.coach, w.u10.id, daysAgo(20), [
          { athleteId: w.u12.athletes[0]!, testKey: "sprint_20m", value: 3.9 },
        ]),
      ),
    ).toBe("invalid_argument");
    const after = await development.testSessions({ teamId: w.u10.id }, { authData: w.owner });
    expect(after.sessions.length).toBe(before.sessions.length);
  });

  it("refuses a future date and a coach of another team", async () => {
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(
      await code(
        record(w.coach, w.u10.id, tomorrow, [
          { athleteId: w.u10.athletes[0]!, testKey: "sprint_20m", value: 3.9 },
        ]),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        record(w.otherCoach, w.u10.id, daysAgo(1), [
          { athleteId: w.u10.athletes[0]!, testKey: "sprint_20m", value: 3.9 },
        ]),
      ),
    ).toBe("not_found");
    // staff without the record permission (finance) can't record either
    expect(
      await code(
        record(w.finance, w.u10.id, daysAgo(1), [
          { athleteId: w.u10.athletes[0]!, testKey: "sprint_20m", value: 3.9 },
        ]),
      ),
    ).toMatch(/^(permission_denied|not_found)$/);
  });

  it("first result is a baseline; a better one is a PB that queues a card suggestion", async () => {
    const a0 = w.u10.athletes[0]!;
    const first = await record(w.coach, w.u10.id, daysAgo(30), [
      { athleteId: a0, testKey: "sprint_20m", value: 4.2 },
      { athleteId: w.u10.athletes[1]!, testKey: "vertical_jump", value: 25 },
    ]);
    expect(first.personalBests).toEqual([]);
    expect(first.session.results.find((r) => r.athleteId === a0)?.baseline).toBe(true);
    const second = await record(w.coach, w.u10.id, daysAgo(10), [
      { athleteId: a0, testKey: "sprint_20m", value: 3.7 },
    ]);
    expect(second.personalBests).toHaveLength(1);
    expect(second.personalBests[0]).toMatchObject({ previous: 4.2, improvement: 0.5 });
    expect(second.suggestions).toBe(1);
    // a tie isn't a PB
    const tie = await record(w.coach, w.u10.id, daysAgo(9), [
      { athleteId: a0, testKey: "sprint_20m", value: 3.7 },
    ]);
    expect(tie.personalBests).toEqual([]);
  });

  it("board and athlete performance", async () => {
    const board = await development.teamTestBoard({ teamId: w.u10.id }, { authData: w.coach });
    const row = board.rows.find((r) => r.athleteId === w.u10.athletes[0])!;
    expect(row.cells.sprint_20m!.latest).toBe(3.7);
    expect(row.cells.sprint_20m!.percentile).not.toBeNull();
    const perf = await development.athletePerformance(
      { athleteId: w.u10.athletes[0]! },
      { authData: w.guardian },
    );
    expect(perf.personalBests.length).toBeGreaterThan(0);
    expect(perf.tests.find((t) => t.test.key === "sprint_20m")!.best).toBe(3.7);
    expect(
      await code(
        development.athletePerformance(
          { athleteId: w.u10.athletes[0]! },
          { authData: w.otherGuardian },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.athletePerformance(
          { athleteId: w.u12.athletes[1]! },
          { authData: w.athleteSelf },
        ),
      ),
    ).toBe("ok");
    const norms = await development.normTable({ testKey: "sprint_20m" }, { authData: w.guardian });
    expect(norms.rows.length).toBe(24);
  });
});

describe("suggestions queue → assessment", () => {
  it("families never see drafts; coaches of other teams don't either", async () => {
    expect((await development.pbSuggestions({}, { authData: w.guardian })).suggestions).toEqual([]);
    expect((await development.pbSuggestions({}, { authData: w.otherCoach })).suggestions).toEqual(
      [],
    );
    const mine = await development.pbSuggestions({ status: "pending" }, { authData: w.coach });
    expect(mine.suggestions).toHaveLength(1);
    expect(mine.suggestions[0]).toMatchObject({
      attribute: "pac",
      source: "test",
      canDecide: true,
    });
  });

  it("reject needs a note; approval pre-fills and the save applies it", async () => {
    const [s] = (await development.pbSuggestions({ status: "pending" }, { authData: w.coach }))
      .suggestions;
    expect(
      await code(
        development.decidePbSuggestion(
          { idempotencyKey: idem(), suggestionId: s!.id, decision: "reject" },
          { authData: w.coach },
        ),
      ),
    ).toBe("invalid_argument");
    const approved = await development.decidePbSuggestion(
      { idempotencyKey: idem(), suggestionId: s!.id, decision: "approve" },
      { authData: w.coach },
    );
    expect(approved.status).toBe("approved");
    expect(
      await code(
        development.decidePbSuggestion(
          { idempotencyKey: idem(), suggestionId: s!.id, decision: "approve" },
          { authData: w.coach },
        ),
      ),
    ).toBe("failed_precondition");
    // Approval never writes the card: it pre-fills the assessment.
    const card = await development.playerCard(
      { enrollmentId: w.u10.enrollments[0]! },
      { authData: w.coach },
    );
    expect(card.values.pac).toBeUndefined();
    expect(card.suggested.pac).toBe(s!.to);
    const saved = await development.saveAssessment(
      {
        idempotencyKey: idem(),
        enrollmentId: w.u10.enrollments[0]!,
        values: { pac: s!.to, sho: 60, pas: 62, dri: 64, def: 50, phy: 58 },
        note: "Quick off the mark",
      },
      { authData: w.coach },
    );
    expect(saved.appliedSuggestions).toBe(1);
    expect(saved.card.values.pac).toBe(s!.to);
    expect(saved.card.suggested).toEqual({});
    expect(saved.card.overall).not.toBeNull();
  });

  it("a card that moved since the suggestion aborts the approval", async () => {
    const a1 = w.u10.athletes[1]!;
    await record(w.coach, w.u10.id, daysAgo(40), [
      { athleteId: a1, testKey: "sprint_20m", value: 4.4 },
    ]);
    await record(w.coach, w.u10.id, daysAgo(5), [
      { athleteId: a1, testKey: "sprint_20m", value: 3.8 },
    ]);
    const s = (
      await development.pbSuggestions({ status: "pending", athleteId: a1 }, { authData: w.coach })
    ).suggestions[0]!;
    await development.saveAssessment(
      { idempotencyKey: idem(), enrollmentId: w.u10.enrollments[1]!, values: { pac: 70 } },
      { authData: w.headCoach },
    );
    expect(
      await code(
        development.decidePbSuggestion(
          { idempotencyKey: idem(), suggestionId: s.id, decision: "approve" },
          { authData: w.coach },
        ),
      ),
    ).toBe("aborted");
  });

  it("assessment rules: coach / owner / admin only, typed values, optimistic lock", async () => {
    const e = w.u10.enrollments[2]!;
    const v = (
      values: Record<string, number | string | boolean>,
      who = w.coach,
      version?: number,
    ) =>
      code(
        development.saveAssessment(
          { idempotencyKey: idem(), enrollmentId: e, values, version },
          { authData: who },
        ),
      );
    expect(await v({ pac: 70 }, w.otherCoach)).toBe("not_found");
    expect(await v({ pac: 70 }, w.guardian)).toBe("not_found");
    expect(await v({ nope: 1 })).toBe("invalid_argument");
    expect(await v({ pac: 500 })).toBe("invalid_argument");
    expect(await v({ pac: 70 }, w.owner)).toBe("ok");
    expect(await v({ pac: 71 }, w.coach, 0)).toBe("aborted");
    expect(await v({ pac: 71 }, w.coach, 1)).toBe("ok");
  });

  it("card history: one card per season, notes for staff only", async () => {
    const h = await development.cardHistoryOf(
      { athleteId: w.u10.athletes[0]! },
      { authData: w.guardian },
    );
    expect(h.sportKey).toBe("football");
    expect(h.history).toHaveLength(1);
    expect(h.history[0]!.seasonName).toBe("2026/27");
    const fam = await development.athleteAssessments(
      { athleteId: w.u10.athletes[0]! },
      { authData: w.guardian },
    );
    expect(fam.assessments[0]!.note).toBeNull();
    const staff = await development.athleteAssessments(
      { athleteId: w.u10.athletes[0]! },
      { authData: w.coach },
    );
    expect(staff.assessments[0]!.note).toBe("Quick off the mark");
  });

  it("overview: skills by category for staff, refused to families", async () => {
    const o = await development.developmentOverview({ authData: w.owner });
    expect(o.athletes).toBeGreaterThan(0);
    expect(o.assessedRecently).toBeGreaterThan(0);
    expect(o.categories.map((c) => c.category)).toEqual([
      "technical",
      "tactical",
      "physical",
      "mental",
    ]);
    expect(o.recent[0]).toMatchObject({ athleteName: expect.any(String) });
    expect(o.recent[0]).not.toHaveProperty("note");
    expect(await code(development.developmentOverview({ authData: w.guardian }))).toBe(
      "permission_denied",
    );
  });

  it("wearable proposals join the same queue", async () => {
    const r = await development.proposeCardSuggestion(
      {
        athleteId: w.u10.athletes[3]!,
        enrollmentId: w.u10.enrollments[3]!,
        source: "wearable",
        attribute: "pac",
        to: 72,
        basis: "Best sprint 8.4 m/s",
      },
      { authData: w.owner },
    );
    const q = await development.pbSuggestions(
      { athleteId: w.u10.athletes[3]! },
      { authData: w.coach },
    );
    expect(q.suggestions.map((s) => s.id)).toContain(r.suggestionId);
    expect(q.suggestions[0]!.source).toBe("wearable");
  });
});

describe("wearable-session-imported → suggestions", () => {
  const payload = (tenantId: string, athleteId: string) => ({
    version: 1 as const,
    dedupeKey: `wrs-${athleteId}`,
    tenantId,
    athleteId,
    wearableSessionId: "wrs_x",
    provider: "footbar" as const,
    sportKey: "football",
    activity: "match",
    matchedEventId: null,
    matchedTeamId: null,
    recent: [1, 2, 3, 4].map((i) => ({
      startsAt: new Date(Date.now() - i * 86_400_000).toISOString(),
      durationS: 3600,
      playingTimeS: 3000,
      maxSprintSpeedMps: 8.6,
      accelerationS: 2.6,
      shotCount: 6,
      maxShotSpeedMps: 24,
    })),
    occurredAt: new Date().toISOString(),
  });

  it("queues coach-approved PAC / SHO proposals from the current card (pre-fill only)", async () => {
    await development.saveAssessment(
      { idempotencyKey: idem(), enrollmentId: w.u12.enrollments[0]!, values: { pac: 50, sho: 45 } },
      { authData: w.owner },
    );
    const r = await development.ingestWearableSession(payload(w.tenantId, w.u12.athletes[0]!));
    expect(r.queued).toBeGreaterThan(0);
    // redelivery is harmless
    expect(
      (await development.ingestWearableSession(payload(w.tenantId, w.u12.athletes[0]!))).queued,
    ).toBe(0);
    const q = await development.pbSuggestions(
      { athleteId: w.u12.athletes[0]!, status: "pending" },
      { authData: w.otherCoach },
    );
    expect(q.suggestions.every((x) => x.source === "wearable" && x.canDecide)).toBe(true);
    expect(q.suggestions.map((x) => x.attribute)).toContain("pac");
    const card = await development.playerCard(
      { enrollmentId: w.u12.enrollments[0]! },
      { authData: w.otherCoach },
    );
    expect(card.values.pac).toBe(50);
  });

  it("the wearable view carries provider, evidence and the decision (attributeSuggestions)", async () => {
    const athleteId = w.u12.athletes[0]!;
    const list = await development.wearableSuggestions(
      { athleteId, status: "pending" },
      { authData: w.otherCoach },
    );
    const pac = list.suggestions.find((x) => x.attribute === "pac")!;
    expect(pac).toMatchObject({
      provider: "footbar",
      from: 50,
      status: "pending",
      canDecide: true,
    });
    expect(pac.evidence[0]).toMatchObject({ metric: "max_sprint_speed" });
    expect(pac.evidence[0]!.sessions).toBeGreaterThan(0);
    await development.decidePbSuggestion(
      { idempotencyKey: idem(), suggestionId: pac.id, decision: "reject", note: "Small sample" },
      { authData: w.otherCoach },
    );
    const [after] = (
      await development.wearableSuggestions({ suggestionId: pac.id }, { authData: w.otherCoach })
    ).suggestions;
    expect(after).toMatchObject({ status: "rejected", note: "Small sample", canDecide: false });
    expect(after!.decidedBy).toBe(w.otherCoach.userID);
    // families never see drafts
    const fam = await development.wearableSuggestions({}, { authData: w.guardian });
    expect(fam.suggestions).toEqual([]);
  });
});

describe("gala times", () => {
  it("feed the swimmer's history: baseline, then a PB with a lane-card suggestion", async () => {
    const sw = w.swim.athletes[0]!;
    const first = await development.recordGalaTimes(
      {
        teamId: w.swim.id,
        title: "Gala 1",
        date: new Date(Date.now() - 20 * 86_400_000).toISOString(),
        rows: [{ athleteId: sw, testKey: "swim_50_free", value: 40.5 }],
      },
      { authData: w.owner },
    );
    expect(first.personalBests).toEqual([]);
    const second = await development.recordGalaTimes(
      {
        teamId: w.swim.id,
        title: "Gala 2",
        date: new Date().toISOString(),
        rows: [{ athleteId: sw, testKey: "swim_50_free", value: 38.9 }],
      },
      { authData: w.owner },
    );
    expect(second.personalBests[0]).toMatchObject({ previous: 40.5, value: 38.9 });
    const q = await development.pbSuggestions({ athleteId: sw }, { authData: w.owner });
    expect(q.suggestions[0]).toMatchObject({ source: "gala", attribute: "free50", to: 38.9 });
  });
});

describe("scouting (restricted)", () => {
  it("guardians, athletes and finance can't open it", async () => {
    for (const who of [w.guardian, w.athleteSelf, w.finance])
      expect(await code(development.scoutingOverview({ authData: who }))).toBe("permission_denied");
  });

  it("note visibility: private, coaches, panel", async () => {
    const subject = { kind: "athlete", athleteId: w.u10.athletes[0]! };
    const add = (who: DevWorld["coach"], visibility: string) =>
      development.addScoutingNote(
        {
          idempotencyKey: idem(),
          subject,
          visibility,
          rating: 4,
          tags: ["pace"],
          body: `Note ${visibility}`,
        },
        { authData: who },
      );
    await add(w.coach, "coaches");
    await add(w.headCoach, "private");
    await add(w.headCoach, "panel");
    expect(await code(add(w.coach, "panel"))).toBe("invalid_argument");
    const q = { kind: "athlete", id: w.u10.athletes[0]! };
    const byCoach = (await development.scoutingNotes(q, { authData: w.coach })).notes.map(
      (n) => n.body,
    );
    expect(byCoach).toEqual(["Note coaches"]);
    const byHead = (await development.scoutingNotes(q, { authData: w.headCoach })).notes
      .map((n) => n.body)
      .sort();
    expect(byHead).toEqual(["Note coaches", "Note panel", "Note private"]);
  });

  it("prospects, watch lists and trial invites", async () => {
    const p = await development.saveProspect(
      {
        idempotencyKey: idem(),
        firstName: "Karim",
        lastName: "Saleh",
        birthYear: new Date().getUTCFullYear() - 10,
        sportKey: "football",
        currentClub: "Al Wasl Juniors",
        position: "Winger",
        contactName: null,
        contactEmail: null,
      },
      { authData: w.coach },
    );
    expect(p.age).toBe(10);
    const list = await development.saveWatchList(
      { idempotencyKey: idem(), name: "U10 wingers", sportKey: "football", visibility: "private" },
      { authData: w.coach },
    );
    const on = await development.setWatchListEntry(
      {
        idempotencyKey: idem(),
        watchListId: list.id,
        subject: { kind: "prospect", prospectId: p.id },
        on: true,
      },
      { authData: w.coach },
    );
    expect(on.entries).toHaveLength(1);
    // a private list is invisible to another coach
    const other = await development.scoutingOverview({ authData: w.headCoach });
    expect(other.watchLists.map((x) => x.id)).not.toContain(list.id);
    // no contact email → can't invite
    expect(
      await code(
        development.inviteProspectToTrial(
          { idempotencyKey: idem(), prospectId: p.id, trialOn: null },
          { authData: w.coach },
        ),
      ),
    ).toBe("failed_precondition");
    // with a contact: the invite is recorded and, where the CRM is on, a lead is opened
    const withContact = await development.saveProspect(
      {
        idempotencyKey: idem(),
        firstName: "Leo",
        lastName: "Haddad",
        birthYear: new Date().getUTCFullYear() - 10,
        sportKey: "football",
        currentClub: null,
        position: null,
        contactName: "Rana Haddad",
        contactEmail: `rana.${idem().slice(0, 8)}@example.com`,
      },
      { authData: w.coach },
    );
    const trialOn = daysAgo(-10);
    const invited = await development.inviteProspectToTrial(
      { idempotencyKey: idem(), prospectId: withContact.id, trialOn },
      { authData: w.owner },
    );
    expect(invited.invite?.trialOn).toBe(trialOn);
    const { crm } = await development.scoutingOverview({ authData: w.owner });
    const leadHrefs = crm ? [invited.invite?.leadHref] : [];
    for (const leadHref of leadHrefs) expect(leadHref).toMatch(/^\/enrollment\/leads\//);
  });
});

describe("awards & certificates", () => {
  let templateId: string;
  it("templates: managers only, validated", async () => {
    const awardDraft = {
      kind: "player_of_month",
      name: "Player of the month",
      description: "Monthly award",
      sportKey: null,
      levels: [],
      oncePerPeriod: true,
      certificate: {
        title: "Player of the month",
        body: "{name} — {award} ({period}), {academy}",
        accent: "gold",
      },
    };
    expect(
      await code(
        development.saveAwardTemplate(
          { idempotencyKey: idem(), ...awardDraft },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        development.saveAwardTemplate(
          {
            idempotencyKey: idem(),
            ...awardDraft,
            certificate: { ...awardDraft.certificate, body: "{nope}" },
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    templateId = (
      await development.saveAwardTemplate(
        { idempotencyKey: idem(), ...awardDraft },
        { authData: w.owner },
      )
    ).id;
  });

  it("issue: the athlete's coach; once per period", async () => {
    const issue = (who: DevWorld["coach"], athleteId: string) =>
      development.issueAward(
        { idempotencyKey: idem(), templateId, athleteId, period: "September 2026" },
        { authData: who },
      );
    expect(await code(issue(w.otherCoach, w.u10.athletes[0]!))).toBe("not_found");
    const a = await issue(w.coach, w.u10.athletes[0]!);
    expect(a.certificate.body).toContain("devt academy");
    expect(await code(issue(w.coach, w.u10.athletes[0]!))).toBe("failed_precondition");
    await issue(w.coach, w.u10.athletes[1]!);
  });

  it("sharing follows the minors consent rule (first name only)", async () => {
    const mine = await development.awards(
      { athleteId: w.u10.athletes[0]! },
      { authData: w.guardian },
    );
    expect(mine.awards[0]!.share).toMatchObject({ allowed: false, minor: true });
    expect(
      await code(development.shareAward({ awardId: mine.awards[0]!.id }, { authData: w.guardian })),
    ).toBe("failed_precondition");
    const other = await development.awards(
      { athleteId: w.u10.athletes[1]! },
      { authData: w.otherGuardian },
    );
    const share = await development.shareAward(
      { awardId: other.awards[0]!.id },
      { authData: w.otherGuardian },
    );
    expect(share.certificate.recipientName).toBe("Kid1");
    expect(share.text).not.toContain("Family1");
    expect(
      await code(development.awards({ athleteId: w.u10.athletes[1]! }, { authData: w.guardian })),
    ).toBe("not_found");
  });

  it("revoke: managers only, with a reason; families stop seeing it", async () => {
    const [a] = (await development.awards({ athleteId: w.u10.athletes[1]! }, { authData: w.owner }))
      .awards;
    expect(
      await code(
        development.revokeAward(
          { idempotencyKey: idem(), awardId: a!.id, reason: "x" },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
    await development.revokeAward(
      { idempotencyKey: idem(), awardId: a!.id, reason: "Issued by mistake" },
      { authData: w.owner },
    );
    expect(
      (await development.awards({ athleteId: w.u10.athletes[1]! }, { authData: w.otherGuardian }))
        .awards,
    ).toEqual([]);
  });
});

describe("pathways", () => {
  let pathwayId: string;
  it("managers save a pathway; teams must play the sport", async () => {
    const stages = [
      {
        key: "dev",
        label: "Development",
        teamIds: [w.u10.id],
        criteria: { minAge: 8, coachRecommendation: true },
      },
      { key: "elite", label: "Elite", teamIds: [w.u12.id], criteria: {} },
    ];
    expect(
      await code(
        development.savePathway(
          { idempotencyKey: idem(), name: "Football", sportKey: "football", stages },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        development.savePathway(
          {
            idempotencyKey: idem(),
            name: "Bad",
            sportKey: "football",
            stages: [...stages, { key: "sw", label: "Swim", teamIds: [w.swim.id], criteria: {} }],
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    pathwayId = (
      await development.savePathway(
        { idempotencyKey: idem(), name: "Football", sportKey: "football", stages },
        { authData: w.owner },
      )
    ).id;
  });

  it("board evaluates candidates; unmet criteria need an override to promote", async () => {
    const board = await development.pathwayBoard({ id: pathwayId }, { authData: w.owner });
    expect(board.candidates).toHaveLength(4);
    const c = board.candidates.find((x) => x.athleteId === w.u10.athletes[0])!;
    expect(c.evaluation.eligible).toBe(false);
    expect(
      await code(
        development.promoteAthlete(
          {
            idempotencyKey: idem(),
            pathwayId,
            athleteId: c.athleteId,
            toTeamId: w.u12.id,
            effectiveOn: daysAgo(-7),
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const after = await development.recommendForPromotion(
      { idempotencyKey: idem(), pathwayId, athleteId: c.athleteId, recommended: true },
      { authData: w.coach },
    );
    expect(after.candidates.find((x) => x.athleteId === c.athleteId)!.evaluation.eligible).toBe(
      true,
    );
    expect(
      await code(
        development.promoteAthlete(
          {
            idempotencyKey: idem(),
            pathwayId,
            athleteId: c.athleteId,
            toTeamId: w.swim.id,
            effectiveOn: daysAgo(-7),
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(await code(development.pathways({ authData: w.guardian }))).toBe("permission_denied");
  });
});

/*
 * From the retired fixture adapter's development tests: promoting with an override reason opens a
 * pending transfer in people. The athlete and both teams are real people records (team ids are
 * their scope node's), mirrored into development as people's events would.
 */
describe("pathways → people transfer", () => {
  it("promotes with an override reason into a pending transfer", async () => {
    const P = await buildTestWorld("devpromo");
    const as = { authData: P.owner };
    const team = async (name: string) => {
      const node = await tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "team", parentId: P.branch.id, name },
        as,
      );
      const id = toPublicId("team", fromPublicId("scope", node.id));
      await people.syncTeam({
        tenantId: P.tenantId,
        team: {
          id,
          scopeId: node.id,
          scopePath: node.path,
          branchScopeId: P.branch.id,
          branchPath: P.branch.path,
          branchName: "Downtown",
          seasonId: P.seasonId,
          seasonName: "2026/27",
          seasonStatus: "active",
          name,
          sportKey: "football",
          ageGroup: "U10",
          level: "development",
          capacity: 20,
          status: "active",
          ageRule: null,
          coachUserIds: [],
          plan: null,
          registrationWindow: null,
        },
      });
      await development.syncTeam({
        tenantId: P.tenantId,
        team: {
          id,
          scopePath: node.path,
          name,
          sportKey: "football",
          ageGroup: "U10",
          level: "development",
          seasonId: P.seasonId,
          seasonName: "2026/27",
          seasonStartsOn: "2026-09-01",
          status: "active",
        },
      });
      return id;
    };
    const dev = await team("Pathway Dev");
    const elite = await team("Pathway Elite");
    const r = await people.createAthlete(draft(dev), { authData: P.frontDesk });
    await development.syncAthlete({
      tenantId: P.tenantId,
      athlete: {
        id: r.athlete.id,
        firstName: r.athlete.firstName,
        lastName: r.athlete.lastName,
        dateOfBirth: r.athlete.dateOfBirth,
      },
    });
    await seedEnrollment({
      tenantId: P.tenantId,
      enrollment: {
        id: r.enrollment!.id,
        athleteId: r.athlete.id,
        teamId: dev,
        sportKey: "football",
        seasonId: P.seasonId,
        startedOn: r.enrollment!.startedOn,
        endedOn: null,
      },
    });
    const pathwayId = (
      await development.savePathway(
        {
          idempotencyKey: idem(),
          name: "Football promo",
          sportKey: "football",
          stages: [
            {
              key: "dev",
              label: "Development",
              teamIds: [dev],
              criteria: { coachRecommendation: true },
            },
            { key: "elite", label: "Elite", teamIds: [elite], criteria: {} },
          ],
        },
        as,
      )
    ).id;
    const promote = (overrideReason?: string) =>
      development.promoteAthlete(
        {
          idempotencyKey: idem(),
          pathwayId,
          athleteId: r.athlete.id,
          toTeamId: elite,
          effectiveOn: daysAgo(-7),
          overrideReason,
        },
        as,
      );
    expect(await code(promote())).toBe("failed_precondition");
    const after = await promote("Selected by the panel");
    expect(after.candidates.find((x) => x.athleteId === r.athlete.id)?.pendingTransfer).toBe(true);
    const t = (await people.listTransfers({ athleteId: r.athlete.id }, as)).transfers[0]!;
    expect(t).toMatchObject({ status: "requested", toTeam: { id: elite } });
    expect(t.reason).toMatch(/override: Selected by the panel/);
    expect(await code(promote("Again"))).toBe("failed_precondition");
  });
});
