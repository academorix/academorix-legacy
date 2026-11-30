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

/** Family home, household, athlete profile, development card, athlete home and goals: display states only. */
const FAMILY_HOME = "src/app/family/(home)/index.tsx";
const HOUSEHOLD = "src/components/family/household.tsx";
const MEMBERSHIP = "src/components/family/membership-actions.tsx";
const ANNOUNCEMENT = "src/components/family/announcement-preview.tsx";
const PLAYER = "src/app/players/[id].tsx";
const CAREER = "src/components/athlete-profile/career-timeline.tsx";
const CONSENTS = "src/components/athlete-profile/consents-section.tsx";
const DOCUMENTS = "src/components/athlete-profile/documents-section.tsx";
const GUARDIANS = "src/components/athlete-profile/guardians-section.tsx";
const PROFILE_HEADER = "src/components/athlete-profile/profile-header.tsx";
const DEVELOPMENT = "src/components/development/development-card.tsx";
const ATHLETE_HOME = "src/app/athlete/(home)/index.tsx";
const GOALS_SCREEN = "src/app/athlete/(goals)/goals.tsx";
const GOAL_SCREEN = "src/app/athlete/(goals)/goal/[id].tsx";
const GOALS_LIST = "src/components/goals/goals-list.tsx";
const GOAL_DETAIL = "src/components/goals/goal-detail.tsx";
const GOAL_ROW = "src/components/goals/goal-row.tsx";
const GOAL_SHEETS = "src/components/goals/goal-sheets.tsx";

const FILES = [
  FAMILY_HOME,
  HOUSEHOLD,
  MEMBERSHIP,
  ANNOUNCEMENT,
  PLAYER,
  CAREER,
  CONSENTS,
  DOCUMENTS,
  GUARDIANS,
  PROFILE_HEADER,
  DEVELOPMENT,
  ATHLETE_HOME,
  GOALS_SCREEN,
  GOAL_SCREEN,
  GOALS_LIST,
  GOAL_DETAIL,
  GOAL_ROW,
  GOAL_SHEETS,
];

/**
 * Files where a rule does not hold today: file -> rule -> one-line reason. The assertion for that
 * rule is skipped for that file, the gap is reported, and a test fails once the gap is fixed (so the
 * entry is removed). Empty means every rule holds. rule: "loads" | "empty" | "offline" | "44pt" |
 * "rtl" | "colour" | "memberText".
 */
const KNOWN_GAPS: Record<string, Record<string, string>> = {};
const gap = (file: string, rule: string) => KNOWN_GAPS[file]?.[rule] !== undefined;

// Data screens and sections that load through QueryState / QueryPending.
const LOADS = [FAMILY_HOME, HOUSEHOLD, PLAYER, ATHLETE_HOME, GOALS_SCREEN, GOAL_SCREEN];
// Writes that never queue: the shared "needs a connection" line and a disabled control.
const OFFLINE_GUARDED = [CONSENTS, MEMBERSHIP, DOCUMENTS, GOAL_DETAIL, GOAL_SHEETS];
// Files that show member-written text (names, notes, titles, messages): isolated for bidi.
const MEMBER_TEXT = [ANNOUNCEMENT, DOCUMENTS, GUARDIANS, GOAL_DETAIL, GOAL_ROW];

/** Index of the first match of `re` in `src`, or -1. */
const at = (src: string, re: RegExp) => src.search(re);

describe("family and athlete: loading and error", () => {
  for (const f of LOADS)
    it(`${f} loads through the shared states`, () => {
      if (gap(f, "loads")) return;
      expect(usesSharedLoadStates(readSource(f))).toBe(true);
    });

  for (const f of FILES)
    it(`${f} gives every QueryState and QueryPending a title`, () => {
      if (gap(f, "loads")) return;
      expect(untitledLoads(readSource(f))).toEqual([]);
    });

  it(`${CAREER} says the career failed (error kind, retry) before it ever says "no history"`, () => {
    const src = readSource(CAREER);
    expect(src).toContain('testID="player.career.error"');
    expect(src).toContain('actionTestID: "player.career.retry"');
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
    expect(src).toMatch(/q\.isError/);
    expect(at(src, /player\.career\.error/)).toBeLessThan(at(src, /career\.empty/));
    expect(src).not.toMatch(/return null/);
  });

  it(`${DEVELOPMENT} returns the failure card before any "return null"`, () => {
    const src = readSource(DEVELOPMENT);
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
    expect(src).toMatch(/progress\.development\.\$\{athleteId\}\.error/);
    expect(src).toContain('testID="progress.fixtures.error"');
    expect(src).toMatch(/perf\.isError/);
    expect(at(src, /progress\.development\.\$\{athleteId\}\.error/)).toBeLessThan(
      at(src, /if \(!perf\.data\) return null/),
    );
    expect(at(src, /progress\.fixtures\.error/)).toBeLessThan(
      at(src, /if \(!next && !last\) return null/),
    );
  });

  it(`${ATHLETE_HOME} shows a failed next-up notice (error kind, retry), not an empty week`, () => {
    const src = readSource(ATHLETE_HOME);
    expect(src).toContain('testID="athlete.home.nextUp.failed"');
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
    expect(src).toMatch(/testID=\{`\$\{testID\}\.retry`\}/);
    expect(at(src, /nextUp\.failed/)).toBeLessThan(at(src, /athlete\.home\.empty/));
    expect(src).not.toMatch(/return null/);
  });

  it(`${GOALS_LIST} shows a goals failure notice (error kind, retry) instead of vanishing`, () => {
    const src = readSource(GOALS_LIST);
    expect(src).toContain('testID="goals.failed"');
    expect(src).toContain('testID="goals.retry"');
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
    expect(src).toMatch(/view === "error"/);
    // Offline is part of the section's view decision (goals-section-model.ts, F41).
    expect(src).toMatch(/goalsSectionView\(/);
  });

  it(`${FAMILY_HOME} names a failed news read by error kind`, () => {
    const src = readSource(FAMILY_HOME);
    expect(src).toMatch(/news\.isError/);
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
  });

  for (const f of [PROFILE_HEADER, GUARDIANS, MEMBERSHIP, PLAYER])
    it(`${f} only returns null for a genuinely absent section, never on isError`, () => {
      const src = readSource(f);
      // A bare `return null` must not be reached through an error branch.
      expect(src).not.toMatch(/isError[^\n]*return null/);
      expect(src).not.toMatch(/isError\)\s*return null/);
    });
});

describe("family and athlete: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      if (gap(f, "empty")) return;
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });
});

describe("family and athlete: offline guards", () => {
  for (const f of OFFLINE_GUARDED)
    it(`${f} guards its server write with the shared offline line`, () => {
      if (gap(f, "offline")) return;
      const src = readSource(f);
      expect(hasOfflineGuard(src)).toBe(true);
      expect(src).toMatch(/!online\b|online \? null/);
    });
});

describe("family and athlete: consent safety", () => {
  it(`${CONSENTS} still writes through useSetConsents with the same payload`, () => {
    const src = readSource(CONSENTS);
    expect(src).toMatch(/\buseSetConsents\b/);
    expect(src).toMatch(/set\.mutate\(\s*\{ athleteId, consents: \{ \[kind\]: next \} \}/);
  });

  it(`${CONSENTS} still asks for confirmation before it allows or withdraws`, () => {
    const src = readSource(CONSENTS);
    expect(src).toMatch(/Alert\.alert\(/);
    expect(src).toMatch(/onPress: \(\) => \{\s*set\.mutate\(/);
    expect(src).toContain("mobile.athleteProfile.consents.allowTitle");
    expect(src).toContain("mobile.athleteProfile.consents.withdrawTitle");
  });

  it(`${CONSENTS} only adds !online to the existing pending guard and a shown note`, () => {
    const src = readSource(CONSENTS);
    expect(src).toMatch(/disabled=\{set\.isPending \|\| !online\}/);
    expect(src).toMatch(/blockRow=\{set\.isPending \|\| !online\}/);
    expect(src).toMatch(/onRowPress=\{editable \? \(\) => change\(/);
    expect(src).toMatch(/\{editable && !online \? \(/);
    expect(src).toContain('testID="player.consents.offline"');
    expect(src).toContain("mobile.offline.needsConnection");
  });
});

describe("family and athlete: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      if (gap(f, "44pt")) return;
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("family and athlete: Arabic RTL", () => {
  for (const f of FILES)
    it(`${f} uses logical layout classes only`, () => {
      if (gap(f, "rtl")) return;
      expect(physicalClasses(readSource(f))).toEqual([]);
    });
});

describe("family and athlete: light and dark", () => {
  for (const f of FILES)
    it(`${f} uses colour tokens only`, () => {
      if (gap(f, "colour")) return;
      expect(rawColours(readSource(f))).toEqual([]);
    });
});

describe("family and athlete: member text isolated", () => {
  for (const f of MEMBER_TEXT)
    it(`${f} wraps member-written text in memberText(`, () => {
      if (gap(f, "memberText")) return;
      expect(readSource(f)).toMatch(/\bmemberText\(/);
    });
});

describe("family and athlete: known gaps stay honest", () => {
  it("every gap entry has a one-line reason and its rule still fails today", () => {
    const rules: Record<string, (src: string) => boolean> = {
      loads: (s) => untitledLoads(s).length === 0,
      empty: (s) => emptiesWithoutDescription(s).length === 0,
      offline: (s) => hasOfflineGuard(s),
      "44pt": (s) => smallButtonsUnder44(s).length === 0,
      rtl: (s) => physicalClasses(s).length === 0,
      colour: (s) => rawColours(s).length === 0,
      memberText: (s) => /\bmemberText\(/.test(s),
    };
    for (const [file, byRule] of Object.entries(KNOWN_GAPS))
      for (const [rule, why] of Object.entries(byRule)) {
        expect(why.length).toBeGreaterThan(0);
        expect(why).not.toContain("\n");
        // Fails once the gap is fixed: remove the entry then.
        expect(rules[rule]?.(readSource(file)), `${file} [${rule}] now holds: remove the gap`).toBe(
          false,
        );
      }
  });
});

describe("family and athlete: report", () => {
  it("lists the known gaps and the controls without a testID (informational)", () => {
    const missing = FILES.flatMap((f) =>
      controlsWithoutTestId(readSource(f)).map((c) => `${f}:${c.line} <${c.tag}>`),
    );
    const gaps = Object.entries(KNOWN_GAPS).flatMap(([f, rules]) =>
      Object.entries(rules).map(([r, why]) => `${f} [${r}]: ${why}`),
    );
    console.info(`KNOWN_GAPS (${gaps.length})\n${gaps.join("\n")}`);
    console.info(`missing testIDs (file:line) (${missing.length})\n${missing.join("\n")}`);
    expect(Array.isArray(missing)).toBe(true);
  });
});
