import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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
} from "../contract";

/**
 * Studio (lineup, board, event map, plan), booking and enrollment extras, avatar and official photo,
 * help and the AI screens: display states only, never money or AI logic.
 */
const LINEUP = "src/app/studio/lineup/[id].tsx";
const BOARD = "src/app/studio/board/[id].tsx";
const EVENT_MAP = "src/app/studio/event-map/[eventId].tsx";
const PLAN = "src/app/studio/plan/[id].tsx";
const PLAN_DETAIL = "src/components/studio/plan-detail.tsx";
const AI_DRAFTS = "src/components/studio/studio-ai-drafts.tsx";
const READ_STATE = "src/components/studio/read-state.tsx";
const FACILITIES = "src/app/facilities/index.tsx";
const CALENDAR = "src/app/calendar-subscribe.tsx";
const OFFER = "src/app/enrollment/offer/[id].tsx";
const REGISTER = "src/app/enrollment/register.tsx";
const EXTRAS = "src/app/extras/[id].tsx";
const PACKS = "src/app/packs.tsx";
const AVATAR = "src/app/avatar.tsx";
const OFFICIAL_PHOTO = "src/app/official-photo.tsx";
const ENROLLMENT_ENTRY = "src/components/enrollment/enrollment-entry.tsx";
const ENROLLMENT_CARD = "src/components/player-card/enrollment-card.tsx";
const FOOTBAR = "src/components/wearables/footbar-card.tsx";
const HELP_INDEX = "src/app/help/index.tsx";
const HELP_ACCESS = "src/app/help/access.tsx";
const HELP_CHAT = "src/app/help/chat.tsx";
const HELP_CONTACT = "src/app/help/contact.tsx";
const HELP_GRANT = "src/app/help/grant.tsx";
const AI_USAGE = "src/app/ai/usage.tsx";
const AI_SETTINGS = "src/app/ai/settings.tsx";
const AI_CONNECTED = "src/app/ai/connected-apps.tsx";
const AI_CONNECT = "src/app/ai/connect.tsx";
const READ_FAILED = "src/components/ai/read-failed.tsx";
const ASSISTANT_SHEET = "src/components/ai/assistant-sheet.tsx";
const THREAD_LIST = "src/components/ai/chat/thread-list.tsx";

const AI_FILES = [
  AI_USAGE,
  AI_SETTINGS,
  AI_CONNECTED,
  AI_CONNECT,
  READ_FAILED,
  ASSISTANT_SHEET,
  THREAD_LIST,
];

const FILES = [
  LINEUP,
  BOARD,
  EVENT_MAP,
  PLAN,
  PLAN_DETAIL,
  AI_DRAFTS,
  READ_STATE,
  FACILITIES,
  CALENDAR,
  OFFER,
  REGISTER,
  EXTRAS,
  PACKS,
  AVATAR,
  OFFICIAL_PHOTO,
  ENROLLMENT_ENTRY,
  ENROLLMENT_CARD,
  FOOTBAR,
  HELP_INDEX,
  HELP_ACCESS,
  HELP_CHAT,
  HELP_CONTACT,
  HELP_GRANT,
  ...AI_FILES,
];

// Screens and panels that load through QueryState / QueryPending (each must carry a title).
const SHARED_LOADS = [
  LINEUP,
  BOARD,
  EVENT_MAP,
  PLAN,
  PLAN_DETAIL,
  FACILITIES,
  CALENDAR,
  OFFER,
  REGISTER,
  EXTRAS,
  PACKS,
  AVATAR,
  OFFICIAL_PHOTO,
  HELP_ACCESS,
  AI_USAGE,
  AI_SETTINGS,
  AI_CONNECTED,
  AI_CONNECT,
];
// Sections that read through the shared in-place ReadState (studio) or ReadFailed (AI, help).
const IN_PLACE_READS = [LINEUP, FACILITIES, HELP_INDEX, AI_USAGE, AI_SETTINGS, THREAD_LIST];
// Writes or controls that are switched off with the shared "needs a connection" line.
const OFFLINE_GUARDED = [
  FACILITIES,
  CALENDAR,
  REGISTER,
  OFFER,
  AVATAR,
  HELP_ACCESS,
  HELP_GRANT,
  HELP_CONTACT,
  AI_SETTINGS,
  AI_CONNECTED,
  AI_CONNECT,
  THREAD_LIST,
  ASSISTANT_SHEET,
  BOARD,
  EVENT_MAP,
  AI_DRAFTS,
];
// Files that show a member's own words (names, notes): isolated for bidi with memberText().
const MEMBER_TEXT = [PLAN_DETAIL, LINEUP, HELP_ACCESS, THREAD_LIST];

/**
 * Files where a rule does not hold today: file -> rule -> one-line reason. The assertion for that
 * rule is skipped for that file, the gap is reported, and a test fails once the gap is fixed (so the
 * entry is removed). Empty means every rule holds.
 * rule: "loads" | "empty" | "offline" | "targets" | "rtl" | "colours" | "memberText"
 */
const KNOWN_GAPS: Record<string, Record<string, string>> = {};
const gap = (file: string, rule: string) => KNOWN_GAPS[file]?.[rule] !== undefined;

/** The shared "needs a connection" line is either used inline or through the NeedsConnection component. */
const offlineGuarded = (src: string): boolean =>
  hasOfflineGuard(src) ||
  (/\buseIsOnline\b/.test(src) &&
    /<NeedsConnection\b/.test(src) &&
    /import\s*\{[^}]*\bNeedsConnection\b[^}]*\}\s*from\s*"(?:@\/src\/components\/ai|\.\.?)\/read-failed"/.test(
      src,
    ));

/** Source of every .ts/.tsx file under a directory of the app (comments removed). */
const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..");
const sourcesUnder = (dir: string): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) return sourcesUnder(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });

describe("studio and help: loading and error", () => {
  for (const f of SHARED_LOADS)
    it(`${f} loads through QueryState or QueryPending, each with a title`, () => {
      if (gap(f, "loads")) return;
      const src = readSource(f);
      expect(src).toMatch(/\b(QueryState|QueryPending)\b/);
      expect(untitledLoads(src)).toEqual([]);
    });

  for (const f of IN_PLACE_READS)
    it(`${f} reads in place through ReadState or ReadFailed`, () => {
      if (gap(f, "loads")) return;
      const src = readSource(f);
      expect(src).toMatch(/\b(ReadState|ReadFailed)\b/);
    });

  it(`${READ_STATE} says what failed by error kind and never offers Try again when it cannot help`, () => {
    const src = readSource(READ_STATE);
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
    expect(src).toMatch(/copy\.action === "retry"/);
    expect(src).toMatch(/title=\{title\}/);
  });

  it(`${READ_FAILED} says what failed by error kind and keeps the 44 pt retry`, () => {
    const src = readSource(READ_FAILED);
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
    expect(src).toMatch(/title=\{title\}/);
    expect(src).toMatch(/min-h-11/);
  });

  it(`${LINEUP} shows ReadState before the Empty slots`, () => {
    const src = readSource(LINEUP);
    expect(src).toMatch(/<ReadState\b/);
    expect(src).toMatch(/squadReady = squadQ\.data !== undefined/);
    expect(src.search(/<ReadState\b/)).toBeLessThan(src.indexOf("mobile.studio.lineup.starting"));
    expect(src).toMatch(/\{squadReady \? \(\s*<Rise/);
  });

  it(`${OFFER} goes to QueryPending before the "no longer available" Empty`, () => {
    const src = readSource(OFFER);
    expect(src).toMatch(/q\.data === undefined\)?\s*return\s*<QueryPending\b/);
    expect(src.search(/<QueryPending\b/)).toBeLessThan(
      src.indexOf("mobile.enrollment.offer.unavailable"),
    );
  });

  it(`${FACILITIES} reads the slots through ReadState (failure) before "nothing free"`, () => {
    const src = readSource(FACILITIES);
    expect(src).toMatch(/slots\.data === undefined \? \(\s*<ReadState\b/);
    expect(src.search(/<ReadState\b[^]*?query=\{slots\}/)).toBeLessThan(
      src.indexOf("mobile.facilities.nothingFree"),
    );
    // the failure and the empty state are different things
    expect(src).toContain("mobile.facilities.nothingFree");
  });

  for (const f of [AI_USAGE, AI_SETTINGS]) {
    it(`${f} uses QueryPending and ReadFailed, never a bare "Loading"`, () => {
      const src = readSource(f);
      expect(src).toMatch(/\bQueryPending\b/);
      expect(src).toMatch(/\bReadFailed\b/);
      expect(src).toMatch(/\bisError\b/);
      expect(src).not.toMatch(/>\s*Loading\b|["'`]Loading[.…]*["'`]/);
    });
  }

  it(`${HELP_CHAT} names a failed page load by error kind (onError and onHttpError)`, () => {
    const src = readSource(HELP_CHAT);
    expect(src).toMatch(/\bonError=\{/);
    expect(src).toMatch(/\bonHttpError=\{/);
    expect(src).toMatch(/\bERROR_COPY\b/);
  });

  it(`${AI_CONNECT} names a failed read by error kind`, () => {
    expect(readSource(AI_CONNECT)).toMatch(/\bERROR_COPY\b/);
  });

  it(`${HELP_INDEX} shows ReadFailed for a failed or offline read, a skeleton otherwise`, () => {
    const src = readSource(HELP_INDEX);
    expect(src).toMatch(/help\.isError \|\| !online \?/);
    expect(src).toMatch(/<ReadFailed\b/);
    expect(src).toMatch(/<Skeleton\b/);
  });

  it(`${THREAD_LIST} says failed or offline before the empty conversations state`, () => {
    const src = readSource(THREAD_LIST);
    expect(src.search(/threads\.isError \|\| !online/)).toBeLessThan(
      src.indexOf("mobile.ai.state.conversationsEmptyBody"),
    );
  });

  it(`${ENROLLMENT_CARD} has a failure branch and a skeleton`, () => {
    const src = readSource(ENROLLMENT_CARD);
    expect(src).toMatch(/extras\.isError/);
    expect(src).toMatch(/<Skeleton\b/);
    expect(src).toMatch(/mobile\.playerCard\.enrollment\.loading/);
  });

  it(`${FOOTBAR} shows a skeleton while pending`, () => {
    expect(readSource(FOOTBAR)).toMatch(/q\.isPending\)? return[^;]*<Skeleton\b/);
  });
});

describe("studio and help: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      if (gap(f, "empty")) return;
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });
});

describe("studio and help: offline", () => {
  for (const f of OFFLINE_GUARDED)
    it(`${f} guards its writes with the shared needs-connection line`, () => {
      if (gap(f, "offline")) return;
      expect(offlineGuarded(readSource(f))).toBe(true);
    });

  it(`${READ_FAILED} NeedsConnection uses the shared offline line`, () => {
    const src = readSource(READ_FAILED);
    expect(src).toMatch(/export function NeedsConnection\b/);
    expect(src).toMatch(/mobile\.offline\.needsConnection/);
  });

  it(`${OFFICIAL_PHOTO} uses the needs-connection line and not the offline banner`, () => {
    const src = readSource(OFFICIAL_PHOTO);
    expect(src).not.toMatch(/OfflineBanner/);
    expect(src).toMatch(/mobile\.offline\.needsConnection/);
    expect(src).toMatch(/\buseIsOnline\b/);
  });

  for (const f of [EXTRAS, PACKS])
    it(`${f} uses the payments line and stays disabled offline`, () => {
      const src = readSource(f);
      expect(src).toMatch(/mobile\.offline\.payNeedsConnection/);
      expect(src).toMatch(/\buseIsOnline\b/);
      expect(src).toMatch(/!online\b/);
    });
});

describe("studio and help: purchase calls stay untouched, no hand-rolled money", () => {
  it(`${PACKS} still buys through useBuyPack and buy.mutate`, () => {
    const src = readSource(PACKS);
    expect(src).toMatch(/\buseBuyPack\b/);
    expect(src).toMatch(/\bbuy\.mutate\(/);
  });

  it(`${EXTRAS} still gives the authorization through useGiveExtraAuthorization and give.mutate`, () => {
    const src = readSource(EXTRAS);
    expect(src).toMatch(/\buseGiveExtraAuthorization\b/);
    expect(src).toMatch(/\bgive\.mutate\(/);
  });

  for (const f of [EXTRAS, PACKS])
    it(`${f} never parses or rounds an amount by hand`, () => {
      const src = readSource(f);
      expect(src).not.toMatch(/\bparseFloat\(/);
      expect(src).not.toMatch(/\.toFixed\(/);
    });
});

describe("studio and help: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      if (gap(f, "targets")) return;
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("studio and help: Arabic RTL", () => {
  for (const f of FILES)
    it(`${f} uses logical layout classes only`, () => {
      if (gap(f, "rtl")) return;
      expect(physicalClasses(readSource(f))).toEqual([]);
    });

  for (const f of MEMBER_TEXT)
    it(`${f} isolates member text with memberText()`, () => {
      if (gap(f, "memberText")) return;
      expect(readSource(f)).toMatch(/\bmemberText\(/);
    });
});

describe("studio and help: light and dark", () => {
  for (const f of FILES)
    it(`${f} uses colour tokens only`, () => {
      if (gap(f, "colours")) return;
      expect(rawColours(readSource(f))).toEqual([]);
    });
});

describe("studio and help: AI follows the brand (no purple, no sparkle)", () => {
  for (const dir of ["src/app/ai", "src/components/ai"])
    it(`${dir} imports no Sparkles icon`, () => {
      const offenders = sourcesUnder(dir).filter((f) => /\bSparkles?\b/.test(readSource(f)));
      expect(offenders).toEqual([]);
    });

  for (const f of AI_FILES)
    it(`${f} uses no purple, violet or indigo colour`, () => {
      expect(readSource(f)).not.toMatch(
        /(?<![\w-])(?:bg|text|border|ring|from|to|via)-(?:purple|violet|indigo|fuchsia)/,
      );
    });
});

describe("studio and help: known gaps and the controls without a testID", () => {
  it("every known gap still fails its rule (remove the entry once fixed)", () => {
    const rules: Record<string, (src: string, f: string) => boolean> = {
      loads: (src) =>
        untitledLoads(src).length === 0 &&
        /\b(QueryState|QueryPending|ReadState|ReadFailed)\b/.test(src),
      empty: (src) => emptiesWithoutDescription(src).length === 0,
      offline: (src) => offlineGuarded(src),
      targets: (src) => smallButtonsUnder44(src).length === 0,
      rtl: (src) => physicalClasses(src).length === 0,
      colours: (src) => rawColours(src).length === 0,
      memberText: (src) => /\bmemberText\(/.test(src),
    };
    const fixed = Object.entries(KNOWN_GAPS).flatMap(([f, byRule]) =>
      Object.keys(byRule)
        .filter((r) => rules[r]?.(readSource(f), f) === true)
        .map((r) => `${f} [${r}]`),
    );
    expect(fixed).toEqual([]);
  });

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
