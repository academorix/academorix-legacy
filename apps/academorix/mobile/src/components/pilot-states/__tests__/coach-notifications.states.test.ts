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

/** Coach, notifications and "me" screens: display states only (loading, error, empty, offline, 44 pt, RTL, dark). */
const NOTES_SECTION = "src/components/coach-notes/coach-notes.tsx";
const NOTES = "src/app/coach/(notes)/notes.tsx";
const ROSTER = "src/app/coach/(roster)/roster.tsx";
const TEAM_DETAIL = "src/components/coach/team-detail.tsx";
const TEAM_ROUTE = "src/app/teams/[id].tsx";
const PLANS = "src/app/coach/(plans)/plans.tsx";
const TRIALS = "src/components/coach/trial-sessions.tsx";
const ASSESS_SHEET = "src/components/coach/assess-sheet.tsx";
const ASSESS = "src/app/assess.tsx";
const AWARD = "src/app/player-card/award-special.tsx";
const SESSION_ROW = "src/components/coach/session-row.tsx";
const TODAY = "src/app/coach/(today)/index.tsx";
const PREFS = "src/app/notifications/preferences.tsx";
const INBOX = "src/app/notifications/index.tsx";
const NOTIF_ROW = "src/components/notifications/notification-row.tsx";
const CONSENT = "src/components/notifications/marketing-consent.tsx";
const PRIMER = "src/components/notifications/push-primer.tsx";
const CARE_LINKS = "src/components/care/care-links.tsx";
const ME_SCREEN = "src/components/shared/me-screen.tsx";
const ME_CLAIMS = "src/components/staff/me-claims.tsx";
const STRIPE_ROW = "src/components/ui/stripe-row.tsx";
const PHOTO_CARD = "src/components/ui/photo-card.tsx";

const FILES = [
  NOTES_SECTION,
  NOTES,
  ROSTER,
  TEAM_DETAIL,
  TEAM_ROUTE,
  PLANS,
  TRIALS,
  ASSESS_SHEET,
  ASSESS,
  AWARD,
  SESSION_ROW,
  TODAY,
  PREFS,
  INBOX,
  NOTIF_ROW,
  CONSENT,
  PRIMER,
  CARE_LINKS,
  ME_SCREEN,
  ME_CLAIMS,
];
// Data screens that load through QueryState / QueryPending.
const LOADS = [NOTES, ROSTER, TEAM_DETAIL, TEAM_ROUTE, PLANS, ASSESS, AWARD, TODAY, PREFS, INBOX];
// Own failure notice by error kind (not the shared states): the failure names why, with ERROR_COPY.
const OWN_NOTICE = [NOTES_SECTION, TRIALS, CONSENT, ME_CLAIMS, ME_SCREEN];
// A switched-off module stays quiet (no failure notice).
const QUIET_WHEN_OFF = [TRIALS, CONSENT];
// Writes that need a connection say so with the shared line.
const OFFLINE_GUARDED = [NOTES_SECTION, TRIALS, ASSESS_SHEET, AWARD, PREFS, CONSENT];
// Member-written text is isolated for bidi.
const MEMBER_TEXT = [NOTES_SECTION, PLANS, NOTIF_ROW, ME_CLAIMS];

/**
 * Rules that genuinely do not hold for a file today. Each entry skips that one assertion (never the
 * rule for the other files) and is reported, and a test fails once the gap is fixed.
 * rule: "title" | "empty" | "offline" | "44pt" | "rtl" | "colour"
 */
const KNOWN_GAPS: { file: string; rule: string; reason: string }[] = [];
const gap = (file: string, rule: string) =>
  KNOWN_GAPS.some((g) => g.file === file && g.rule === rule);

describe("coach and notifications: loading and error", () => {
  for (const f of LOADS)
    it(`${f} loads through the shared states`, () => {
      expect(usesSharedLoadStates(readSource(f))).toBe(true);
    });

  for (const f of FILES)
    it(`${f} gives every QueryState and QueryPending a title`, () => {
      if (gap(f, "title")) return;
      expect(untitledLoads(readSource(f))).toEqual([]);
    });

  for (const f of OWN_NOTICE)
    it(`${f} shows a failure notice by error kind`, () => {
      const src = readSource(f);
      expect(src).toMatch(/\bERROR_COPY\[/);
      expect(src).toMatch(/\berrorKind\(/);
    });

  for (const f of QUIET_WHEN_OFF)
    it(`${f} stays quiet for a switched-off module`, () => {
      expect(readSource(f)).toMatch(/\bisNotAvailable\(/);
    });

  it(`${NOTES_SECTION} stays quiet for a switched-off module (through queryView)`, () => {
    const src = readSource(NOTES_SECTION);
    // The literal isNotAvailable( lives in the shared queryView, which this section calls.
    expect(src).toMatch(/\bqueryView\(/);
    expect(src).toMatch(/view === "notAvailable"[^\n]*\n?[^\n]*return null/);
    expect(readSource("src/components/ui/query-view.ts")).toMatch(/\bisNotAvailable\(/);
  });

  it(`${NOTES_SECTION} says loading with a skeleton and never reads a failed load as no notes`, () => {
    const src = readSource(NOTES_SECTION);
    expect(src).toMatch(/state\.loading/);
    expect(src).toMatch(/<NotesFailed\b/);
  });
});

describe("coach and notifications: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      if (gap(f, "empty")) return;
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });
});

describe("coach and notifications: offline", () => {
  for (const f of OFFLINE_GUARDED)
    it(`${f} reads the connection and says a connection is needed`, () => {
      if (gap(f, "offline")) return;
      expect(hasOfflineGuard(readSource(f))).toBe(true);
    });

  for (const f of [NOTIF_ROW, INBOX]) {
    it(`${f} reports a failed mark or archive with a fallback`, () => {
      const src = readSource(f);
      expect(src).toMatch(/\btoastFailure\(/);
      expect(src).toMatch(/\bfallback:/);
    });

    it(`${f} does not block mark or archive when offline`, () => {
      const src = readSource(f);
      expect(src).toMatch(/\bmark\.mutate\(/);
      // The request is queued or retried by the data layer: no early return around it.
      expect(src).not.toMatch(/if\s*\(\s*!online\s*\)\s*(return|\{\s*return)/);
    });
  }
});

describe("coach and notifications: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      if (gap(f, "44pt")) return;
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("coach and notifications: Arabic RTL", () => {
  for (const f of FILES)
    it(`${f} uses logical layout classes only`, () => {
      if (gap(f, "rtl")) return;
      expect(physicalClasses(readSource(f))).toEqual([]);
    });

  it(`${ASSESS_SHEET} has no text-right`, () => {
    expect(readSource(ASSESS_SHEET)).not.toMatch(/(?<![\w-])text-right\b/);
  });

  for (const f of MEMBER_TEXT)
    it(`${f} isolates member-written text with memberText()`, () => {
      expect(readSource(f)).toMatch(/\bmemberText\(/);
    });

  for (const f of [STRIPE_ROW, PHOTO_CARD])
    it(`${f} strips direction marks from its default spoken label`, () => {
      expect(readSource(f)).toMatch(/\bstripBidiControls\(/);
    });

  it(`${SESSION_ROW} builds its spoken label with sessionRowSpoken`, () => {
    const src = readSource(SESSION_ROW);
    expect(src).toMatch(
      /import\s*\{[^}]*\bsessionRowSpoken\b[^}]*\}\s*from\s*"@\/src\/components\/coach\/session-row-model"/,
    );
    expect(src).toMatch(/accessibilityLabel=\{sessionRowSpoken\(/);
  });
});

describe("coach and notifications: light and dark", () => {
  for (const f of FILES)
    it(`${f} uses colour tokens only`, () => {
      if (gap(f, "colour")) return;
      expect(rawColours(readSource(f))).toEqual([]);
    });
});

describe("coach and notifications: known gaps", () => {
  it("lists every gap with a reason", () => {
    for (const g of KNOWN_GAPS) expect(g.reason.length).toBeGreaterThan(0);
  });

  for (const g of KNOWN_GAPS)
    it(`${g.file} [${g.rule}] still has its gap (fails once fixed: remove the entry)`, () => {
      const src = readSource(g.file);
      const checks: Record<string, () => unknown> = {
        title: () => untitledLoads(src),
        empty: () => emptiesWithoutDescription(src),
        offline: () => hasOfflineGuard(src),
        "44pt": () => smallButtonsUnder44(src),
        rtl: () => physicalClasses(src),
        colour: () => rawColours(src),
      };
      const out = checks[g.rule]!();
      const holds = Array.isArray(out) ? out.length === 0 : out === true;
      expect(holds).toBe(false);
    });
});

describe("coach and notifications: report", () => {
  it("lists known gaps and controls without a testID (informational, never fails)", () => {
    const missing = [...FILES, STRIPE_ROW, PHOTO_CARD].flatMap((f) =>
      controlsWithoutTestId(readSource(f)).map((c) => `${f}:${c.line} <${c.tag}>`),
    );
    console.info(`KNOWN_GAPS: ${JSON.stringify(KNOWN_GAPS)}`);
    console.info(`missing testIDs (file:line):\n${missing.join("\n")}`);
    expect(Array.isArray(missing)).toBe(true);
  });
});
