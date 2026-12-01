import { describe, expect, it } from "vitest";

import {
  batchDigests,
  defaultPreference,
  shouldDeliver,
  type NotificationIntent,
} from "../../comms/notifications";
import { matchIntents, matchReportReadyIntent, type MatchNoticeInput } from "../notices";

const AT = "2026-11-12T10:00:00.000Z";
const SCORER = "ath_01JSCORER00000000000000000";
const G_SCORER = "usr_01JGSCORER0000000000000000";
const G_OTHER = "usr_01JGOTHER00000000000000000";
const MEDIC = "usr_01JMEDIC00000000000000000";
const SELF = "usr_01JSELF000000000000000000";
const STAFF = "usr_01JSTAFF00000000000000000";

const base = (over: Partial<MatchNoticeInput> = {}): MatchNoticeInput => ({
  kind: "goal",
  eventId: "mle_1",
  fixtureId: "fxt_1",
  side: "ours",
  athleteId: SCORER,
  teamName: "U10 Lions",
  ours: 2,
  theirs: 1,
  minute: 34,
  at: AT,
  optedIn: [G_SCORER, G_OTHER],
  scorerGuardians: [G_SCORER],
  scorerSelf: [],
  scorerFirstName: "Layla",
  medicalStaff: [MEDIC],
  childGuardians: [G_SCORER],
  goalPushOn: true,
  liveOn: true,
  ...over,
});

const to = (xs: NotificationIntent[], user: string) => xs.filter((x) => x.recipientUserId === user);

describe("match notices", () => {
  it("a goal: the scorer's guardians get a named push, other families one without a child's name", () => {
    const xs = matchIntents(base());
    expect(to(xs, G_SCORER).map((x) => x.kind)).toEqual(["match_goal_own_child"]);
    expect(to(xs, G_SCORER)[0]!.title).toContain("Layla");
    const other = to(xs, G_OTHER);
    expect(other.map((x) => x.kind)).toEqual(["match_goal"]);
    expect(JSON.stringify(other)).not.toContain("Layla");
    expect(JSON.stringify(other)).not.toContain(SCORER);
    // In-app + push only.
    for (const x of xs) expect(x.channels).toEqual(["in_app", "push"]);
  });

  it("the named push goes only to the scorer's guardians, and never names the opponent", () => {
    const xs = matchIntents(base({ optedIn: [G_OTHER], scorerGuardians: [G_SCORER] }));
    expect(
      xs.filter((x) => x.kind === "match_goal_own_child").map((x) => x.recipientUserId),
    ).toEqual([G_SCORER]);
    const theirs = matchIntents(base({ side: "theirs", athleteId: null }));
    expect(theirs.every((x) => x.kind === "match_goal")).toBe(true);
    expect(theirs[0]!.body).toBe("The other team scored · 34'");
  });

  it("owner decision 28 Nov: the name reaches the scorer's guardians and the scorer only", () => {
    const xs = matchIntents(
      base({
        optedIn: [G_SCORER, SELF, G_OTHER, STAFF],
        scorerGuardians: [G_SCORER],
        scorerSelf: [SELF],
      }),
    );
    // The scorer's own guardian and the scorer themself: one alert each, the named one.
    for (const own of [G_SCORER, SELF]) {
      const mine = to(xs, own);
      expect(mine.map((x) => [x.kind, x.athleteId])).toEqual([["match_goal_own_child", SCORER]]);
      expect(mine.map((x) => x.title)).toEqual(["Goal! Layla scored"]);
    }
    // Another family's guardian and a staff member: the kind-only goal, no name, no child id.
    for (const other of [G_OTHER, STAFF]) {
      const theirs = to(xs, other);
      expect(theirs.map((x) => x.kind)).toEqual(["match_goal"]);
      expect(JSON.stringify(theirs)).not.toContain("Layla");
      expect(JSON.stringify(theirs)).not.toContain(SCORER);
    }
    expect(xs).toHaveLength(4);
  });

  it("no first name or no scorer: nobody is named, the scorer's own people included", () => {
    const cases: Partial<MatchNoticeInput>[] = [
      { scorerFirstName: null },
      { athleteId: null },
      { side: "theirs" },
    ];
    for (const over of cases) {
      const xs = matchIntents(
        base({ optedIn: [G_SCORER, SELF, STAFF], scorerSelf: [SELF], ...over }),
      );
      expect(xs.map((x) => x.kind)).toEqual(["match_goal", "match_goal", "match_goal"]);
      expect(JSON.stringify(xs)).not.toContain("Layla");
    }
  });

  it("only families who opted in get the generic goal and full-time alerts", () => {
    const xs = matchIntents(base({ optedIn: [], scorerGuardians: [] }));
    expect(xs).toEqual([]);
    const ft = matchIntents(base({ kind: "full_time", optedIn: [G_OTHER] }));
    expect(ft.map((x) => [x.kind, x.recipientUserId])).toEqual([["match_full_time", G_OTHER]]);
  });

  it("an injury flag reaches medical staff and the child's guardians only, without a name", () => {
    const xs = matchIntents(base({ kind: "injury_flag", side: null, optedIn: [G_OTHER] }));
    expect(xs.map((x) => x.recipientUserId).sort()).toEqual([G_SCORER, MEDIC].sort());
    expect(xs.every((x) => x.kind === "match_injury_flag")).toBe(true);
    expect(JSON.stringify(xs.map((x) => [x.title, x.body]))).not.toContain("Layla");
  });

  it("flags off: no goal push without match.goalPush, no injury notice without match.live", () => {
    expect(matchIntents(base({ goalPushOn: false }))).toEqual([]);
    expect(matchIntents(base({ kind: "full_time", goalPushOn: false }))).toEqual([]);
    expect(matchIntents(base({ kind: "injury_flag", liveOn: false }))).toEqual([]);
  });

  it("quiet hours defer the push and a digest bundles the goals into one message", () => {
    const [goal] = to(matchIntents(base()), G_OTHER);
    const night = new Date("2026-11-12T19:30:00.000Z"); // 23:30 in Dubai
    const plan = shouldDeliver(goal!, defaultPreference(G_OTHER), night);
    expect(plan.decisions.find((d) => d.channel === "push")?.action).toBe("defer");
    expect(plan.decisions.find((d) => d.channel === "email")?.action).toBe("skip");
    const p = defaultPreference(G_OTHER);
    p.mode.schedule = "digest";
    const second = to(matchIntents(base({ eventId: "mle_2", ours: 3, minute: 50 })), G_OTHER)[0]!;
    const entries = [goal!, second].map((intent) => {
      const d = shouldDeliver(intent, p, new Date(AT)).decisions.find((x) => x.channel === "push")!;
      expect(d.action).toBe("digest");
      return { intent, channel: "push" as const, sendAt: d.sendAt! };
    });
    const batches = batchDigests(entries);
    expect(batches).toHaveLength(1);
  });

  it("report ready names no child", () => {
    const x = matchReportReadyIntent({
      recipientUserId: G_OTHER,
      fixtureId: "fxt_1",
      reportId: "mrp_1",
      athleteId: SCORER,
      teamName: "U10 Lions",
      at: AT,
    });
    expect(`${x.title} ${x.body}`).not.toContain("Layla");
    expect(x.channels).toEqual(["in_app", "push"]);
  });
});
