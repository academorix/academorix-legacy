import type { SiteResultsSection } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { competitions as competition } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  draftFor,
  world,
  type World,
} from "../../../../../../coaching/competitions/src/__tests__/test-world";
import { latestResultsLive, resultsLive, resultsRefsOf } from "../functions/site-results.function";
import { publicKey, wallTime } from "../actions/site-v2.action";

/*
 * Fixtures and results in `/sites/data` (decision 06-E): the academy's labels, public keys
 * instead of ids, the score only while it shows, nothing about a person.
 */

let w: World;
const SALT = "test-salt-results";

beforeAll(async () => {
  w = await world("mres");
  const d = await competition.createCompetition(draftFor(w, { name: "Winter league" }), {
    authData: w.owner,
  });
  const f = (
    await competition.fixtures(
      { competitionId: d.competition.id, oursOnly: true },
      { authData: w.owner },
    )
  ).fixtures[0]!;
  const home = f.ourSide === "home";
  await competition.enterFixtureResult(
    {
      idempotencyKey: idem(),
      fixtureId: f.id,
      version: f.version,
      result: { kind: "score", home: home ? 2 : 0, away: home ? 0 : 2, decider: null },
    },
    { authData: w.owner },
  );
});

const section = (refs: string[]): SiteResultsSection => ({
  id: "results",
  kind: "results",
  items: refs.map((ref) => ({ ref, label: { en: "Boys football, U10" } })),
});

const run = (s: SiteResultsSection) =>
  resultsLive(
    w.tenantId,
    [s],
    (ref) => publicKey(SALT, ref),
    (iso) => wallTime(iso, "Asia/Dubai"),
  );

describe("results in the live data", () => {
  it("labels, keys and the score from our side; no id and no name leaves", async () => {
    const [r] = await run(section([w.u10.id, "tea_notarealteam00"]));
    expect(r!.sectionId).toBe("results");
    expect(r!.teams).toHaveLength(1);
    const team = r!.teams[0]!;
    expect(team).toMatchObject({
      key: publicKey(SALT, w.u10.id),
      label: { en: "Boys football, U10" },
      sport: "football",
      scoresHidden: false,
      underNine: false,
      competition: "Winter league",
    });
    expect(team.record).toMatchObject({ played: 1, won: 1, drew: 0, lost: 0 });
    const played = r!.matches.find((m) => m.state === "played")!;
    expect(played).toMatchObject({ score: { us: 2, them: 0 }, outcome: "won", team: team.key });
    expect(played.startsAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    const json = JSON.stringify(r);
    expect(json).not.toContain(w.u10.id);
    expect(json).not.toMatch(/fxt_|ath_|P0/);
  });

  it("a team the Teams page switched off the site is not in a Results section (SI22)", async () => {
    const [on] = await resultsLive(
      w.tenantId,
      [section([w.u10.id])],
      (ref) => publicKey(SALT, ref),
      (iso) => wallTime(iso, "Asia/Dubai"),
      () => true,
    );
    expect(on!.teams).toHaveLength(1);
    const [off] = await resultsLive(
      w.tenantId,
      [section([w.u10.id])],
      (ref) => publicKey(SALT, ref),
      (iso) => wallTime(iso, "Asia/Dubai"),
      (ref) => ref !== w.u10.id,
    );
    expect(off).toMatchObject({ sectionId: "results", teams: [], matches: [] });
  });

  it("a hidden team's score and outcome never leave", async () => {
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u10.id, showResults: true, hideScores: true },
      { authData: w.owner },
    );
    const [r] = await run(section([w.u10.id]));
    expect(r!.teams[0]).toMatchObject({
      scoresHidden: true,
      record: { played: 1, won: null, drew: null, lost: null },
    });
    expect(r!.matches.every((m) => m.score === null && m.outcome === null)).toBe(true);
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u10.id, showResults: true, hideScores: false },
      { authData: w.owner },
    );
  });

  it("a programme card's latest result: the outcome, the score from our side and the day", async () => {
    const wall = (iso: string) => wallTime(iso, "Asia/Dubai");
    const latest = await latestResultsLive(w.tenantId, [w.u10.id, w.u10.id, w.u12.id], wall);
    const l = latest.get(w.u10.id)!;
    expect(l).toMatchObject({ outcome: "won", us: 2, them: 0 });
    expect(l.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Only a team that has played, and nothing about a person or an id.
    expect(latest.has(w.u12.id)).toBe(false);
    expect(JSON.stringify([...latest.values()])).not.toMatch(/fxt_|ath_|tea_|P0/);
    expect((await latestResultsLive(w.tenantId, [], wall)).size).toBe(0);
  });

  it("a team that hides its scores, or whose Results switch is off, has no latest line", async () => {
    const wall = (iso: string) => wallTime(iso, "Asia/Dubai");
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u10.id, showResults: true, hideScores: true },
      { authData: w.owner },
    );
    expect((await latestResultsLive(w.tenantId, [w.u10.id], wall)).size).toBe(0);
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u10.id, showResults: false, hideScores: false },
      { authData: w.owner },
    );
    expect((await latestResultsLive(w.tenantId, [w.u10.id], wall)).size).toBe(0);
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u10.id, showResults: true, hideScores: false },
      { authData: w.owner },
    );
    expect((await latestResultsLive(w.tenantId, [w.u10.id], wall)).size).toBe(1);
  });

  it("refs of every results section, hidden ones included", () => {
    const doc = {
      pages: [
        { sections: [section([w.u10.id]), { ...section([w.u12.id]), hidden: true }] },
        { hidden: true, sections: [section([w.u10.id])] },
      ],
    };
    expect(resultsRefsOf(doc as never).sort()).toEqual([w.u10.id, w.u12.id].sort());
  });
});
