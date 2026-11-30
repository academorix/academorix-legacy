import { describe, expect, it } from "vitest";

import {
  controlsWithoutTestId,
  emptiesWithoutDescription,
  hasOfflineGuard,
  physicalClasses,
  rawColours,
  readSource,
  smallButtonsUnder44,
  untitledLoads,
  usesSharedLoadStates,
} from "../contract";

/**
 * Community (feed, compose, stories, live rooms, moderation), match mode and the development screens
 * (gradings, skills, tests, competition). Display states only: loading, empty, error with a title,
 * offline, 44 pt targets, Arabic RTL, light and dark, member text isolated.
 */
const COMPOSE = "src/app/community/compose.tsx";
const REPORT = "src/app/community/report.tsx";
const MODERATION = "src/app/community/moderation.tsx";
const BLOCKED = "src/app/community/blocked.tsx";
const RULES = "src/app/community/rules.tsx";
const SHARE = "src/app/community/share.tsx";
const STORY = "src/app/community/story.tsx";
const FEED = "src/app/community/index.tsx";
const LIVE_LIST = "src/app/community/live/index.tsx";
const LIVE_ROOM = "src/app/community/live/[id].tsx";
const LIVE_GO = "src/app/community/live/go.tsx";
const DRAFTS = "src/app/stories/drafts.tsx";
const MOD_ACTIONS = "src/components/community/moderation-actions.tsx";
const AUDIENCE = "src/components/community/audience-picker.tsx";
const COMMENTS = "src/components/community/comments.tsx";
const POST_MENU = "src/components/community/post-menu.tsx";
const POST_CARD = "src/components/community/post-card.tsx";
const MATCH_MODE = "src/app/match/[fixtureId]/mode.tsx";
const MATCH_LIVE = "src/app/match/[fixtureId]/live.tsx";
const SUMMARY = "src/app/match/[fixtureId]/summary.tsx";
const HIGHLIGHTS = "src/app/match/[fixtureId]/highlights.tsx";
const HIGHLIGHTS_QUEUE = "src/app/match/highlights-queue.tsx";
const DEV_ATHLETE = "src/app/development/[athleteId].tsx";
const GRADINGS = "src/app/development/gradings/index.tsx";
const GRADING = "src/app/development/gradings/[gradingId].tsx";
const SKILLS = "src/app/development/skills/index.tsx";
const TESTS_TEAM = "src/app/tests/[teamId].tsx";
const COMPETITION = "src/app/competition/index.tsx";
const FIXTURE = "src/app/competition/[fixtureId].tsx";

const FILES = [
  COMPOSE,
  REPORT,
  MODERATION,
  BLOCKED,
  RULES,
  SHARE,
  STORY,
  FEED,
  LIVE_LIST,
  LIVE_ROOM,
  LIVE_GO,
  DRAFTS,
  MOD_ACTIONS,
  AUDIENCE,
  COMMENTS,
  POST_MENU,
  MATCH_MODE,
  MATCH_LIVE,
  SUMMARY,
  HIGHLIGHTS,
  HIGHLIGHTS_QUEUE,
  DEV_ATHLETE,
  GRADINGS,
  GRADING,
  SKILLS,
  TESTS_TEAM,
  COMPETITION,
  FIXTURE,
];

// Data screens that load through QueryState / QueryPending.
const LOADS = [
  COMPOSE,
  MODERATION,
  BLOCKED,
  RULES,
  SHARE,
  FEED,
  LIVE_LIST,
  LIVE_ROOM,
  LIVE_GO,
  DRAFTS,
  COMMENTS,
  MATCH_MODE,
  MATCH_LIVE,
  SUMMARY,
  HIGHLIGHTS,
  HIGHLIGHTS_QUEUE,
  DEV_ATHLETE,
  GRADINGS,
  GRADING,
  SKILLS,
  TESTS_TEAM,
  COMPETITION,
  FIXTURE,
];

// Writes that need a connection (not queued): they say so with the shared line.
const OFFLINE_GUARDED = [
  REPORT,
  MOD_ACTIONS,
  BLOCKED,
  RULES,
  SHARE,
  LIVE_GO,
  DRAFTS,
  GRADING,
  FIXTURE,
  SUMMARY,
  HIGHLIGHTS_QUEUE,
];

// Member-written text (names, bodies, titles) goes through memberText() so it cannot flip the layout.
const MEMBER_TEXT = [MODERATION, COMMENTS, POST_CARD, DRAFTS, COMPETITION];

/**
 * Screens that are dark in both themes on purpose (a video / photo viewer), so white-on-dark
 * utilities are allowed there. Only the listed classes are allowed: anything else fails. Every entry
 * is a surface where text sits on a photo, a video frame or a black scrim. (QR white tiles are the
 * other allow-list: src/functions/__tests__/dark-mode.test.ts.)
 */
const ALWAYS_DARK: Record<string, { reason: string; allowed: RegExp }> = {
  [FEED]: {
    reason: "immersive feed mode is a black full-screen video/photo pager",
    allowed: /^(text-white|bg-black|bg-black\/70)$/,
  },
  [LIVE_ROOM]: {
    reason: "the live room is a black video stage with white controls and captions on scrims",
    allowed: /^(bg-black|bg-black\/\d+|text-white|text-white\/\d+|border-white\/\d+)$/,
  },
  [COMPOSE]: {
    reason: "the remove-media button is a dark scrim chip on top of a photo thumbnail",
    allowed: /^bg-black\/60$/,
  },
  [COMMENTS]: {
    reason: "comment pills in the immersive viewer sit on the dark stage (pill variant)",
    allowed: /^text-white\/90$/,
  },
};

type Rule = "loads" | "empty" | "offline" | "44pt" | "rtl" | "colour" | "member";
/** Does the rule hold for this source (used by the gap tests below). */
const RULES_HOLD: Record<Rule, (src: string) => boolean> = {
  loads: (s) => usesSharedLoadStates(s) && untitledLoads(s).length === 0,
  empty: (s) => emptiesWithoutDescription(s).length === 0,
  offline: (s) => hasOfflineGuard(s),
  "44pt": (s) => smallButtonsUnder44(s).length === 0,
  rtl: (s) => physicalClasses(s).length === 0,
  colour: (s) => rawColours(s).length === 0,
  member: (s) => /\bmemberText\(/.test(s),
};

/**
 * Rules that genuinely do not hold for a file today. Each entry skips that one assertion (never the
 * rule for the other files) and has its own test that FAILS once the gap is fixed, so the entry gets
 * removed. Product code is not changed by this test.
 */
const KNOWN_GAPS: { file: string; rule: Rule; reason: string }[] = [
  {
    file: REPORT,
    rule: "offline",
    reason:
      "the report sheet disables Submit offline and shows its own community.state.reportNeedsConnection line, not the shared mobile.offline.needsConnection line",
  },
];
const gap = (file: string, rule: Rule) =>
  KNOWN_GAPS.some((g) => g.file === file && g.rule === rule);

describe("community + development: loading and error", () => {
  for (const f of LOADS)
    it(`${f} loads through the shared states, each with a title`, () => {
      if (gap(f, "loads")) return;
      const src = readSource(f);
      expect(usesSharedLoadStates(src)).toBe(true);
      expect(untitledLoads(src)).toEqual([]);
    });

  for (const f of FILES)
    it(`${f} gives every QueryState and QueryPending a title`, () => {
      expect(untitledLoads(readSource(f))).toEqual([]);
    });

  it(`${COMPOSE} edit mode waits for the saved post before the form is usable`, () => {
    const src = readSource(COMPOSE);
    expect(src).toMatch(/\bhydrated\b/);
    expect(src).toMatch(/\(!editId \|\| hydrated\)/);
    expect(src).toMatch(/editId && !hydrated \?/);
  });

  it(`${MODERATION} waits for both the home and the queue reads with a title`, () => {
    const src = readSource(MODERATION);
    expect(src).toMatch(/<QueryPending\s+query=\{\[home, queue\]\}\s+title=/);
  });

  it(`${MATCH_MODE} gates the pad on the event log (logGate) with a titled pending state`, () => {
    const src = readSource(MATCH_MODE);
    expect(src).toMatch(/\blogGate\(/);
    expect(src).toMatch(/gate === "gate"/);
    expect(src).toMatch(/<QueryPending query=\{log\} title=/);
  });

  it(`${MATCH_LIVE} keeps the last score and shows the "Updated ... trying again" notice`, () => {
    const src = readSource(MATCH_LIVE);
    expect(src).toMatch(/\bisRefetchError\b/);
    expect(src).toMatch(/\bstaleSince\(/);
    expect(src).toContain('testID="match.live.stale"');
    expect(src).toMatch(/mobile\.safety\.state\.updatedRetrying/);
  });

  it(`${DEV_ATHLETE} shows an awards failure, never "No awards yet", before the awards are known`, () => {
    const src = readSource(DEV_ATHLETE);
    expect(src).toMatch(
      /awardsKnown = awards\.data !== undefined \|\| isNotAvailable\(awards\.error\)/,
    );
    expect(src).toContain('testID="development.awards"');
    expect(src).toMatch(/mobile\.development\.state\.awardsFailed/);
    // The failure branch comes before the empty copy.
    expect(src.indexOf("development.state.awardsFailed")).toBeLessThan(
      src.indexOf("development.noAwardsTitle"),
    );
    expect(src).toMatch(/\{!awardsKnown \? \(/);
  });

  it(`${STORY} has its own loading, failed and retry states`, () => {
    const src = readSource(STORY);
    expect(src).toContain('testID="community.story.loading"');
    expect(src).toMatch(/stories\.isError/);
    expect(src).toMatch(/mobile\.community\.story\.loadFailed/);
    expect(src).toContain('testID="community.story.retry"');
  });
});

describe("community + development: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      if (gap(f, "empty")) return;
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });
});

describe("community + development: offline", () => {
  for (const f of OFFLINE_GUARDED)
    it(`${f} guards its write with the shared offline line`, () => {
      if (gap(f, "offline")) return;
      expect(hasOfflineGuard(readSource(f))).toBe(true);
    });

  it(`${REPORT} still disables Submit offline and says why`, () => {
    const src = readSource(REPORT);
    expect(src).toMatch(/\buseIsOnline\b/);
    expect(src).toMatch(/isDisabled=\{[^}]*!online\}/);
    expect(src).toContain('testID="community.report.offline"');
    expect(src).toMatch(/community\.state\.reportNeedsConnection/);
  });

  it(`${MATCH_MODE} queues every event tap and never gates a tap on the connection`, () => {
    const src = readSource(MATCH_MODE);
    expect(src).toMatch(/\benqueueMatchEvent\(/);
    expect(src).toMatch(/\bvoidInMatchQueue\(/);
    const start = src.indexOf("const tap = (");
    const end = src.indexOf("\n  };", start);
    expect(start).toBeGreaterThan(0);
    const body = src.slice(start, end);
    expect(body).toMatch(/enqueueMatchEvent\(/);
    expect(body).not.toMatch(/\bonline\b|useIsOnline/);
    // The connection is read only for the full-time confirmation, which is not queued.
    const gates = [...src.matchAll(/isDisabled=\{[^}]*!online/g)];
    expect(gates).toHaveLength(1);
    expect(gates[0]![0]).toMatch(/confirm\.isPending/);
    expect(src).toContain("match.mode.confirm.offline");
  });

  it(`${TESTS_TEAM} Save stays queued (test.record) and is not gated on the connection`, () => {
    const src = readSource(TESTS_TEAM);
    expect(src).toMatch(/\buseQueue\(\)/);
    expect(src).toMatch(/enqueue\(\{\s*kind: "test\.record"/);
    expect(src).not.toMatch(/\buseIsOnline\b/);
    expect(src).not.toMatch(/!online\b/);
  });
});

describe("community + development: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      if (gap(f, "44pt")) return;
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("community + development: Arabic RTL", () => {
  for (const f of FILES)
    it(`${f} uses logical layout classes only`, () => {
      if (gap(f, "rtl")) return;
      expect(physicalClasses(readSource(f))).toEqual([]);
    });

  it(`${FIXTURE} aligns the score inputs with text-end, not text-right`, () => {
    const src = readSource(FIXTURE);
    expect(src).toMatch(/\btext-end\b/);
    expect(src).not.toMatch(/\btext-right\b/);
  });
});

describe("community + development: light and dark", () => {
  for (const f of FILES.filter((x) => !(x in ALWAYS_DARK)))
    it(`${f} uses colour tokens only`, () => {
      if (gap(f, "colour")) return;
      expect(rawColours(readSource(f))).toEqual([]);
    });

  for (const [f, dark] of Object.entries(ALWAYS_DARK))
    it(`${f} is always dark (${dark.reason}): only the allowed white/black classes`, () => {
      expect(FILES).toContain(f);
      const found = rawColours(readSource(f));
      expect(found.length).toBeGreaterThan(0); // a stale allowance is removed, not kept
      expect(found.filter((c) => !dark.allowed.test(c))).toEqual([]);
    });
});

describe("community + development: member text isolated", () => {
  for (const f of MEMBER_TEXT)
    it(`${f} wraps member-written text in memberText()`, () => {
      if (gap(f, "member")) return;
      expect(readSource(f)).toMatch(/\bmemberText\(/);
    });
});

describe("community + development: known gaps still hold", () => {
  for (const g of KNOWN_GAPS)
    it(`${g.file} [${g.rule}] is still a gap (remove the entry once this fails): ${g.reason}`, () => {
      expect(RULES_HOLD[g.rule](readSource(g.file))).toBe(false);
    });
});

describe("community + development: report", () => {
  it("lists the known gaps and the controls without a testID", () => {
    const missing = [...FILES, POST_CARD].flatMap((f) =>
      controlsWithoutTestId(readSource(f)).map((c) => `${f}:${c.line} <${c.tag}>`),
    );
    const gaps = KNOWN_GAPS.map((g) => `${g.file} [${g.rule}]: ${g.reason}`);
    console.info(`KNOWN_GAPS (${gaps.length})\n${gaps.join("\n")}`);
    console.info(`missing testIDs (file:line) (${missing.length})\n${missing.join("\n")}`);
    expect(Array.isArray(missing)).toBe(true);
  });
});
