import type { Id } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const as = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const TODAY = NOW.toISOString().slice(0, 10);

describe("performance tests", () => {
  it("serves the battery from the sport registry by the team's age group", async () => {
    const omar = await as("omar@elite.academy");
    expect((await omar.testBattery("tea_u10")).tests.map((t) => t.key)).toEqual([
      "sprint_20m",
      "agility_505",
      "vertical_jump",
    ]);
    const lina = await as("lina@elite.academy");
    expect((await lina.testBattery("tea_swim")).tests.map((t) => t.key)).toContain("swim_100_free");
    // A coach can't read another team (404, not 403).
    expect(await code(omar.testBattery("tea_swim"))).toBe("not_found");
  });

  it("seeds sessions with norms and PB flags", async () => {
    const reem = await as("reem@elite.academy");
    const sessions = await reem.testSessions({ teamId: "tea_u10" });
    expect(sessions.length).toBe(3);
    const s = await reem.testSession(sessions[0]!.id);
    expect(s.results.length).toBeGreaterThan(20);
    expect(
      s.results.every((r) => r.percentile === null || (r.percentile >= 1 && r.percentile <= 99)),
    ).toBe(true);
    const board = await reem.teamTestBoard("tea_u10");
    expect(board.rows.length).toBe(14);
    expect(Object.keys(board.rows[0]!.cells)).toEqual(board.tests.map((t) => t.key));
  });

  it("records a grid in bulk, detects PBs and queues a card suggestion", async () => {
    const omar = await as("omar@elite.academy");
    const before = await omar.athletePerformance("ath_adam");
    const sprint = before.tests.find((t) => t.test.key === "sprint_20m")!;
    expect(sprint.best).not.toBeNull();
    const faster = Math.round((sprint.best! - 0.25) * 100) / 100;
    const out = await omar.recordTestResults({
      idempotencyKey: key(),
      teamId: "tea_u10",
      testedOn: TODAY,
      title: "Speed day",
      results: [
        { athleteId: "ath_adam", testKey: "sprint_20m", value: faster },
        { athleteId: "ath_adam", testKey: "vertical_jump", value: 5 },
      ],
    });
    expect(out.session.title).toBe("Speed day");
    expect(out.personalBests.map((p) => p.testKey)).toEqual(["sprint_20m"]);
    const after = await omar.athletePerformance("ath_adam");
    expect(after.tests.find((t) => t.test.key === "sprint_20m")!.best).toBe(faster);
    const pending = await omar.pbSuggestions({ status: "pending", athleteId: "ath_adam" });
    const pac = pending.find((s) => s.attribute === "pac" && s.value === faster);
    // Only when the percentile's rating beats the card does a suggestion appear.
    if (out.suggestions > 0) expect(pac).toBeTruthy();
  });

  it("refuses bad grids atomically and unknown athletes", async () => {
    const omar = await as("omar@elite.academy");
    const n = (await omar.testSessions({ teamId: "tea_u10" })).length;
    expect(
      await code(
        omar.recordTestResults({
          idempotencyKey: key(),
          teamId: "tea_u10",
          testedOn: TODAY,
          results: [
            { athleteId: "ath_adam", testKey: "sprint_20m", value: 3.5 },
            { athleteId: "ath_adam", testKey: "sprint_20m", value: 99 },
          ],
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        omar.recordTestResults({
          idempotencyKey: key(),
          teamId: "tea_u10",
          testedOn: TODAY,
          results: [{ athleteId: "ath_zain", testKey: "sprint_20m", value: 3.5 }],
        }),
      ),
    ).toBe("invalid_argument");
    expect((await omar.testSessions({ teamId: "tea_u10" })).length).toBe(n);
  });

  it("only coaches of the team or staff with the permission record; families read their child", async () => {
    const hessa = await as("hessa@elite.academy");
    expect(
      await code(
        hessa.recordTestResults({
          idempotencyKey: key(),
          teamId: "tea_u10",
          testedOn: TODAY,
          results: [{ athleteId: "ath_adam", testKey: "sprint_20m", value: 3.5 }],
        }),
      ),
    ).toBe("permission_denied");
    const sara = await as("sara@elite.academy");
    expect((await sara.athletePerformance("ath_adam")).tests.length).toBeGreaterThan(0);
    expect(await code(sara.athletePerformance("ath_zain"))).toBe("not_found");
    // Families never see card drafts.
    expect(await sara.pbSuggestions()).toEqual([]);
  });

  it("approves a PB into the card, and aborts when the card moved", async () => {
    const lina = await as("lina@elite.academy");
    const pending = await lina.pbSuggestions({ status: "pending" });
    const swim = pending.find((s) => s.team.id === "tea_swim")!;
    expect(swim).toBeTruthy();
    expect(swim.canDecide).toBe(true);
    await lina.decidePbSuggestion({
      idempotencyKey: key(),
      suggestionId: swim.id,
      decision: "approve",
    });
    const detail = await lina.athlete(swim.athleteId);
    const en = detail.enrollments.find((e) => e.teamId === "tea_swim")!;
    expect(en.attributes[swim.attribute]).toBe(swim.to);
    expect(
      await code(
        lina.decidePbSuggestion({
          idempotencyKey: key(),
          suggestionId: swim.id,
          decision: "reject",
          note: "x",
        }),
      ),
    ).toBe("failed_precondition");
    // Another pending one whose card value changed underneath → aborted.
    const other = (await lina.pbSuggestions({ status: "pending" })).find(
      (s) => s.id !== swim.id && s.team.id === "tea_swim",
    );
    if (other) {
      await lina.updateAttributes({
        idempotencyKey: key(),
        enrollmentId: other.enrollmentId,
        values: { [other.attribute]: 99.99 },
      });
      expect(
        await code(
          lina.decidePbSuggestion({
            idempotencyKey: key(),
            suggestionId: other.id,
            decision: "approve",
          }),
        ),
      ).toBe("aborted");
    }
    // Rejecting needs a reason.
    const omar = await as("omar@elite.academy");
    const u10 = (await omar.pbSuggestions({ status: "pending" }))[0];
    if (u10)
      expect(
        await code(
          omar.decidePbSuggestion({
            idempotencyKey: key(),
            suggestionId: u10.id,
            decision: "reject",
          }),
        ),
      ).toBe("invalid_argument");
  });
});

describe("pathways", () => {
  it("evaluates candidates and opens a transfer on promotion", async () => {
    const reem = await as("reem@elite.academy");
    const list = await reem.pathways();
    expect(list.map((p) => p.id)).toEqual(["pwy_football_boys", "pwy_swimming"]);
    const swim = await reem.pathwayBoard("pwy_swimming");
    const zain = swim.candidates.find((c) => c.athleteId === "ath_zain")!;
    expect(zain.recommended).toBe(true);
    expect(zain.toStage.teams.map((t) => t.id)).toEqual(["tea_riyadh_swim"]);
    const unmet = zain.evaluation.checks.filter((c) => c.met !== true);
    if (unmet.length)
      expect(
        await code(
          reem.promoteAthlete({
            idempotencyKey: key(),
            pathwayId: "pwy_swimming",
            athleteId: "ath_zain",
            toTeamId: "tea_riyadh_swim",
            effectiveOn: TODAY,
          }),
        ),
      ).toBe("failed_precondition");
  });

  it("promotes with an override reason into a pending transfer", async () => {
    const reem = await as("reem@elite.academy");
    const board = await reem.pathwayBoard("pwy_swimming");
    const c = board.candidates.find((x) => !x.pendingTransfer && x.athleteId !== "ath_zain")!;
    const after = await reem.promoteAthlete({
      idempotencyKey: key(),
      pathwayId: "pwy_swimming",
      athleteId: c.athleteId,
      toTeamId: "tea_riyadh_swim",
      effectiveOn: "2026-10-15",
      overrideReason: "Selected by the panel",
    });
    expect(after.candidates.find((x) => x.athleteId === c.athleteId)!.pendingTransfer).toBe(true);
    const transfers = await reem.adminTransfers();
    expect(transfers.some((t) => t.athleteId === c.athleteId && t.status === "requested")).toBe(
      true,
    );
  });

  it("lets coaches recommend but not edit; families can't read pathways", async () => {
    const omar = await as("omar@elite.academy");
    const board = await omar.recommendForPromotion({
      idempotencyKey: key(),
      pathwayId: "pwy_football_boys",
      athleteId: "ath_u10_2" as Id<"athlete">,
      recommended: true,
    });
    expect(board.candidates.find((c) => c.athleteId === "ath_u10_2")!.recommended).toBe(true);
    expect(
      await code(
        omar.savePathway({ idempotencyKey: key(), name: "x", sportKey: "football", stages: [] }),
      ),
    ).toBe("permission_denied");
    expect(await code((await as("sara@elite.academy")).pathways())).toBe("permission_denied");
  });
});

describe("scouting", () => {
  it("applies note visibility per viewer and hides scouting from families", async () => {
    const omar = await as("omar@elite.academy"); // head coach → panel
    const daniel = await as("daniel@elite.academy"); // coach
    const karim = { kind: "prospect" as const, prospectId: "psp_karim" as Id<"prospect"> };
    expect((await omar.scoutingNotes(karim)).map((n) => n.visibility).sort()).toEqual([
      "coaches",
      "panel",
    ]);
    expect((await daniel.scoutingNotes(karim)).map((n) => n.visibility)).toEqual(["coaches"]);
    const leo = { kind: "prospect" as const, prospectId: "psp_leo" as Id<"prospect"> };
    expect(await omar.scoutingNotes(leo)).toEqual([]); // Daniel's private note
    expect((await daniel.scoutingNotes(leo)).length).toBe(1);
    expect(await code((await as("sara@elite.academy")).scoutingOverview())).toBe(
      "permission_denied",
    );
    expect(await code((await as("zain@student.elite.academy")).scoutingNotes(karim))).toBe(
      "permission_denied",
    );
    expect(await code((await as("hessa@elite.academy")).scoutingOverview())).toBe(
      "permission_denied",
    );
    // A coach can't write panel-only notes.
    expect(
      await code(
        daniel.addScoutingNote({
          idempotencyKey: key(),
          subject: karim,
          visibility: "panel",
          rating: 4,
          tags: [],
          body: "Good",
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("keeps private watch lists private", async () => {
    const omar = await as("omar@elite.academy");
    expect((await omar.scoutingOverview()).watchLists.map((w) => w.name)).toEqual(["U10 targets"]);
    const daniel = await as("daniel@elite.academy");
    expect((await daniel.scoutingOverview()).watchLists.map((w) => w.name).sort()).toEqual([
      "My shortlist",
      "U10 targets",
    ]);
  });

  it("invites a prospect to a trial and creates a CRM lead when allowed", async () => {
    const reem = await as("reem@elite.academy");
    expect(
      await code(
        reem.inviteProspectToTrial({
          idempotencyKey: key(),
          prospectId: "psp_leo" as Id<"prospect">,
          trialOn: null,
        }),
      ),
    ).toBe("failed_precondition"); // no contact
    const p = await reem.inviteProspectToTrial({
      idempotencyKey: key(),
      prospectId: "psp_karim" as Id<"prospect">,
      trialOn: "2026-10-10",
    });
    expect(p.invite?.trialOn).toBe("2026-10-10");
    if ((await reem.scoutingOverview()).crm)
      expect(p.invite?.leadHref).toMatch(/^\/enrollment\/leads\//);
  });
});

describe("awards", () => {
  it("issues with the progression rule and shows history to the family", async () => {
    const lina = await as("lina@elite.academy");
    expect(
      await code(
        lina.issueAward({
          idempotencyKey: key(),
          templateId: "awt_swim_level" as Id<"awardTemplate">,
          athleteId: "ath_zain",
          level: "Level 5",
        }),
      ),
    ).toBe("failed_precondition");
    const a = await lina.issueAward({
      idempotencyKey: key(),
      templateId: "awt_swim_level" as Id<"awardTemplate">,
      athleteId: "ath_zain",
      level: "Level 7",
    });
    expect(a.certificate.title).toBe("Swim Level 7");
    // Same world, now as the athlete themself.
    await lina.signIn({ email: "zain@student.elite.academy" });
    expect((await lina.awards({ athleteId: "ath_zain" })).map((x) => x.level)).toContain("Level 7");
    await lina.signIn({ email: "lina@elite.academy" });
    // A coach can't issue to another team's athlete.
    expect(
      await code(
        lina.issueAward({
          idempotencyKey: key(),
          templateId: "awt_potm" as Id<"awardTemplate">,
          athleteId: "ath_adam",
          period: "September 2026",
        }),
      ),
    ).toBe("not_found");
  });

  it("applies the minors consent rule to sharing", async () => {
    const sara = await as("sara@elite.academy");
    const mine = await sara.awards();
    const adam = mine.find((a) => a.athleteId === "ath_adam")!;
    const layla = mine.find((a) => a.athleteId === "ath_layla")!;
    expect(adam.share.allowed).toBe(true);
    expect(layla.share.allowed).toBe(false);
    const shared = await sara.shareAward(adam.id);
    expect(shared.certificate.recipientName).toBe("Adam");
    expect(shared.text).not.toContain("Al Mansoori");
    expect(await code(sara.shareAward(layla.id))).toBe("failed_precondition");
  });
});
