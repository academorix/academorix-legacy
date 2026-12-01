import { describe, expect, it } from "vitest";

import { defaultPreference, shouldDeliver, type NotificationIntent } from "../notifications";
import { storyPostedIntents } from "#core/stories/notices";
import {
  canApproveStory,
  canAutoPublish,
  captionProblem,
  mentionsOpponent,
  storyConsentCheck,
  storyStatusAfterCheck,
} from "#core/stories/story-rules";
import { storyCard, storyTemplateFor, templateCaptions } from "#core/stories/templates";
import {
  COACH_STARTED_TRIGGERS,
  STORY_KIND,
  STORY_TRIGGERS,
  storyDedupeKey,
  storyFrame,
  triggerOfAward,
  triggerOfMatchEvent,
} from "#core/stories/triggers";

const AT = "2026-11-12T10:00:00.000Z";

describe("story triggers", () => {
  it("maps every trigger to a draft kind", () => {
    expect(Object.fromEntries(STORY_TRIGGERS.map((t) => [t, STORY_KIND[t]]))).toEqual({
      lineup_confirmed: "lineup",
      goal: "moment",
      half_time: "score_card",
      full_time: "score_card",
      player_of_match: "spotlight",
      milestone: "milestone",
      swimming_pb: "result",
      athletics_time: "result",
      belt_grading: "result",
      gymnastics_medal: "result",
      tournament_win: "score_card",
      training_highlight: "highlight",
      drill_of_week: "drill",
    });
  });

  it("maps the match log: kickoff, our goal, the first period's end, the confirmed full time", () => {
    expect(triggerOfMatchEvent({ kind: "kickoff", side: null })).toBe("lineup_confirmed");
    expect(triggerOfMatchEvent({ kind: "goal", side: "ours" })).toBe("goal");
    expect(triggerOfMatchEvent({ kind: "goal", side: "theirs" })).toBeNull();
    expect(triggerOfMatchEvent({ kind: "period_end", side: null, period: 1 })).toBe("half_time");
    expect(triggerOfMatchEvent({ kind: "period_end", side: null, period: 2 })).toBeNull();
    expect(triggerOfMatchEvent({ kind: "full_time_confirmed", side: null })).toBe("full_time");
    for (const k of ["shot", "substitution", "card", "injury_flag", "note", "voided", "full_time"])
      expect(triggerOfMatchEvent({ kind: k, side: null }), k).toBeNull();
  });

  it("only a celebrated milestone award starts a story", () => {
    expect(triggerOfAward({ kind: "issued", celebration: true })).toBe("milestone");
    expect(triggerOfAward({ kind: "issued" })).toBeNull();
    expect(triggerOfAward({ kind: "revoked", celebration: true })).toBeNull();
  });

  it("coach-started triggers are the ones no event carries", () => {
    expect(COACH_STARTED_TRIGGERS).toEqual([
      "player_of_match",
      "swimming_pb",
      "athletics_time",
      "belt_grading",
      "gymnastics_medal",
      "tournament_win",
      "training_highlight",
      "drill_of_week",
    ]);
  });

  it("one draft per moment: the dedupe key", () => {
    expect(storyDedupeKey("full_time", { fixtureId: "fxt_1" })).toBe("full_time:fxt_1");
    expect(storyDedupeKey("goal", { fixtureId: "fxt_1", eventId: "mle_9" })).toBe("goal:mle_9");
    expect(storyDedupeKey("milestone", { awardId: "awd_1" })).toBe("milestone:awd_1");
    expect(storyDedupeKey("training_highlight", {})).toBeNull();
  });

  it("the Victory frame only on a win at full time", () => {
    expect(storyFrame("full_time", { ours: 3, theirs: 1 })).toBe("victory");
    expect(storyFrame("full_time", { ours: 1, theirs: 1 })).toBe("match");
    expect(storyFrame("full_time", { ours: 0, theirs: 2 })).toBe("match");
    expect(storyFrame("half_time", { ours: 3, theirs: 0 })).toBe("half_time");
    expect(storyFrame("goal", { ours: 3, theirs: 0 })).toBe("match");
  });
});

describe("story templates", () => {
  it("a branded score card in the academy's colours inside the Academorix frame", () => {
    const c = storyCard(
      "full_time",
      { teamName: "U10 Boys", score: { ours: 2, theirs: 0 } },
      { primary: "#123456" },
    );
    expect(c).toMatchObject({
      template: "score_card",
      kind: "score_card",
      frame: "victory",
      frameBrand: "academorix",
      illustration: "pitch_lines",
      colors: { background: "#123456", ink: "#FFFFFF" },
      score: { ours: 2, theirs: 0 },
      names: [],
    });
    // A bad colour falls back; a light academy colour gets dark ink.
    expect(storyCard("half_time", { teamName: "X" }, { primary: "red" }).colors.background).toBe(
      "#111111",
    );
    expect(storyCard("half_time", { teamName: "X" }, { primary: "#F5F5F5" }).colors.ink).toBe(
      "#080906",
    );
  });

  it("every trigger has a template with a set illustration", () => {
    for (const t of STORY_TRIGGERS) expect(storyTemplateFor(t).illustration, t).toBeTruthy();
  });

  it("template captions in every language; names only when passed; no opponent", () => {
    const named = templateCaptions("goal", {
      teamName: "U10 Boys",
      score: { ours: 1, theirs: 0 },
      names: ["Sami"],
    });
    expect(named.en).toContain("Sami");
    expect(named.ar).toContain("Sami");
    expect(named.ru).toContain("Sami");
    const anon = templateCaptions("goal", { teamName: "U10 Boys", score: { ours: 1, theirs: 0 } });
    expect(anon.en).toBe("Goal for U10 Boys! 1–0");
    for (const t of STORY_TRIGGERS) {
      const c = templateCaptions(t, {
        teamName: "U10 Boys",
        score: { ours: 1, theirs: 0 },
        label: "First goal",
        result: "1:02.45",
      });
      for (const l of ["en", "ar", "ru"] as const)
        expect(c[l].length, `${t} ${l}`).toBeGreaterThan(3);
    }
  });
});

describe("story rules", () => {
  const consent = new Set(["ath_ok"]);

  it("a child without photo consent is left out, and media showing them is dropped", () => {
    const c = storyConsentCheck({
      tagged: ["ath_ok", "ath_no"],
      media: [
        { fileId: "fil_1", athleteIds: ["ath_ok"] },
        { fileId: "fil_2", athleteIds: ["ath_ok", "ath_no"] },
      ],
      photoConsented: consent,
      at: AT,
    });
    expect(c.tagged).toEqual(["ath_ok"]);
    expect(c.leftOut).toEqual(["ath_no"]);
    expect(c.media.map((m) => m.fileId)).toEqual(["fil_1"]);
    expect(c.droppedMedia).toBe(1);
  });

  it("a child only in the media is checked too", () => {
    const c = storyConsentCheck({
      tagged: [],
      media: [{ fileId: "fil_1", athleteIds: ["ath_no"] }],
      photoConsented: consent,
      at: AT,
    });
    expect(c).toMatchObject({ tagged: [], leftOut: ["ath_no"], media: [], droppedMedia: 1 });
  });

  it("names the opponent: refused (whole name or a distinctive word, any case)", () => {
    const opp = ["Al Wasl Juniors"];
    expect(mentionsOpponent("We beat Al Wasl Juniors 3-1!", opp)).toBe(true);
    expect(mentionsOpponent("Great win over wasl today", opp)).toBe(true);
    expect(mentionsOpponent("Juniors played well", opp)).toBe(false);
    expect(mentionsOpponent("Full time: U10 Boys 3–1", opp)).toBe(false);
    expect(captionProblem("Win vs Al Wasl", { opponents: opp, leftOutNames: [] })).toBe(
      "opponent_named",
    );
    expect(captionProblem("Well done Lina!", { opponents: opp, leftOutNames: ["Lina"] })).toBe(
      "child_without_consent_named",
    );
    expect(
      captionProblem("Well done team!", { opponents: opp, leftOutNames: ["Lina"] }),
    ).toBeNull();
  });

  it("auto-publish only a child-free score card, and only when the academy allows it", () => {
    const base = { tagged: [], media: [], namesChild: false, academyAllows: true };
    expect(canAutoPublish({ ...base, trigger: "full_time" })).toBe(true);
    expect(canAutoPublish({ ...base, trigger: "half_time" })).toBe(true);
    expect(canAutoPublish({ ...base, trigger: "full_time", academyAllows: false })).toBe(false);
    expect(canAutoPublish({ ...base, trigger: "full_time", tagged: ["ath_ok"] })).toBe(false);
    expect(canAutoPublish({ ...base, trigger: "full_time", namesChild: true })).toBe(false);
    expect(
      canAutoPublish({
        ...base,
        trigger: "full_time",
        media: [{ fileId: "fil_1", athleteIds: [] }],
      }),
    ).toBe(false);
    for (const t of ["goal", "milestone", "drill_of_week", "lineup_confirmed"] as const)
      expect(canAutoPublish({ ...base, trigger: t }), t).toBe(false);
    expect(storyStatusAfterCheck(true)).toBe("auto_posted");
    expect(storyStatusAfterCheck(false)).toBe("needs_approval");
  });

  it("approval: the team's coach or a media admin", () => {
    expect(canApproveStory({ coachOfTeam: true, mediaAdmin: false })).toBe(true);
    expect(canApproveStory({ coachOfTeam: false, mediaAdmin: true })).toBe(true);
    expect(canApproveStory({ coachOfTeam: false, mediaAdmin: false })).toBe(false);
  });
});

describe("story notices", () => {
  const G_CHILD = "usr_01JGCHILD000000000000000000";
  const G_OTHER = "usr_01JGOTHER00000000000000000";
  const base = {
    draftId: "sdr_1",
    fixtureId: "fxt_1",
    teamName: "U10 Boys",
    at: AT,
    child: { athleteId: "ath_1", firstName: "Sami", recipientUserIds: [G_CHILD] },
    teamFamilies: [G_CHILD, G_OTHER],
  };

  it("only full time and milestones notify", () => {
    for (const t of ["goal", "half_time", "lineup_confirmed", "drill_of_week"] as const)
      expect(storyPostedIntents({ ...base, trigger: t }), t).toEqual([]);
  });

  it("a milestone reaches the child's own guardians only, named only when the story names them", () => {
    const m = storyPostedIntents({ ...base, trigger: "milestone" });
    expect(m.map((x) => x.recipientUserId)).toEqual([G_CHILD]);
    expect(m[0]!.title).toContain("Sami");
    const anon = storyPostedIntents({
      ...base,
      trigger: "milestone",
      child: { ...base.child, firstName: null },
    });
    expect(anon[0]!.title).not.toContain("Sami");
  });

  it("full time reaches the team's families with no child's name; one per person per match", () => {
    const ft = storyPostedIntents({ ...base, trigger: "full_time" });
    expect(ft.map((x) => x.recipientUserId)).toEqual([G_CHILD, G_OTHER]);
    for (const x of ft) {
      expect(`${x.title} ${x.body}`).not.toContain("Sami");
      expect(x.athleteId ?? null).toBeNull();
    }
    expect(new Set(ft.map((x) => x.dedupeKey)).size).toBe(2);
    expect(ft[0]!.dedupeKey).toBe(`story:fixture:fxt_1:${G_CHILD}`);
  });

  it("is never urgent: quiet hours defer it, and the digest bundles it", () => {
    const [x] = storyPostedIntents({ ...base, trigger: "full_time" }) as NotificationIntent[];
    // 23:30 in Dubai (the default quiet hours are 22:00–07:00).
    const night = new Date("2026-11-12T19:30:00.000Z");
    const plan = shouldDeliver(x!, defaultPreference(G_CHILD), night);
    expect(plan.decisions.find((d) => d.channel === "push")?.action).toBe("defer");
    const p = defaultPreference(G_CHILD);
    p.mode.progress = "digest";
    const d = shouldDeliver(x!, p, new Date(AT)).decisions.find((c) => c.channel === "push");
    expect(d?.action).toBe("digest");
  });
});
