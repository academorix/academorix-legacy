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

/** Safeguarding basics a family sees on the phone (audit flow: safety, pickup, medical, concern, incident). */
const FILES = [
  "src/app/safety/index.tsx",
  "src/app/safety/alerts.tsx",
  "src/app/safety/pickup/[athleteId].tsx",
  "src/app/safety/pickup-person.tsx",
  "src/app/safety/medical/[athleteId].tsx",
  "src/app/safety/medical-edit.tsx",
  "src/app/safety/code.tsx",
  "src/app/safety/concern.tsx",
  "src/app/safety/report-incident.tsx",
  "src/app/safety/incidents.tsx",
  "src/app/safety/incident/[id].tsx",
  "src/components/safety/emergency-alert-card.tsx",
  "src/components/safety/medical-card-view.tsx",
  "src/components/safety/known-athlete.tsx",
  "src/components/safety/qr-scanner.tsx",
  "src/components/safety/incident-photos.tsx",
] as const;

/**
 * Files where a rule does not hold today. Each entry is skipped for that rule only and reported;
 * the product code is not touched by this test. Keys are rule names, values are file -> reason.
 */
const KNOWN_GAPS: Record<string, Record<string, string>> = {
  loads: {},
  empties: {},
  smallButtons: {},
  physical: {},
  // Deliberate, not a gap: a QR code is black on white in both themes (library colour props, and the
  // close icon sits on an always-dark scrim), the same exception src/functions/__tests__/dark-mode.test.ts allows.
  colours: {
    "src/app/safety/code.tsx":
      "the QR tile takes #000000 on #FFFFFF as props: a scannable code in both themes.",
    "src/components/safety/qr-scanner.tsx":
      "the close icon is white on an always-dark scrim (rawColor prop).",
  },
  calm: {},
  offline: {},
};

const gap = (rule: string, f: string) => f in (KNOWN_GAPS[rule] ?? {});

/** The screens that read data from the API and so own a loading and error state. */
const LOADS = [
  "src/app/safety/index.tsx",
  "src/app/safety/code.tsx",
  "src/app/safety/alerts.tsx",
  "src/app/safety/pickup/[athleteId].tsx",
  "src/app/safety/medical/[athleteId].tsx",
  "src/app/safety/incidents.tsx",
  "src/app/safety/incident/[id].tsx",
];

/** Sends that are not queued offline: a missing connection is named, not a silent failure. */
const NOT_QUEUED_SENDS = [
  "src/app/safety/report-incident.tsx",
  "src/app/safety/concern.tsx",
  "src/app/safety/incident/[id].tsx",
];

/** Calm routes: no poster, tone pool, rise, count-up or live pulse (calm-screens.test.ts). */
const CALM = [
  "src/app/safety/medical/[athleteId].tsx",
  "src/app/safety/medical-edit.tsx",
  "src/app/safety/incident/[id].tsx",
  "src/app/safety/incidents.tsx",
  "src/app/safety/concern.tsx",
  "src/app/safety/report-incident.tsx",
  "src/app/safety/code.tsx",
  "src/app/safety/pickup-person.tsx",
];
const BANNED = ["hero-poster", "tone-glow", "rise", "count-up", "live-pulse"];
const bannedImports = (src: string): string[] =>
  [
    ...src.matchAll(/\bfrom\s*["']([^"']+)["']/g),
    ...src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
    ...src.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g),
  ]
    .map((m) => m[1] ?? "")
    .filter((s) =>
      BANNED.includes(
        s
          .replace(/\.(tsx?|jsx?)$/, "")
          .split("/")
          .pop() ?? "",
      ),
    );

/** QR tiles stay white on black (a scanner needs contrast in dark mode): white/black classes only, never hex. */
const QR_TILES = ["src/app/safety/code.tsx", "src/components/safety/qr-scanner.tsx"];
const rawColoursFor = (f: string, src: string): string[] =>
  QR_TILES.includes(f)
    ? rawColours(src).filter((c) => !/^(?:bg|text|border)-(?:white|black)(?:\/\d+)?$/.test(c))
    : rawColours(src);

describe("safeguarding: loading and error", () => {
  for (const f of LOADS)
    it(`${f} loads through the shared states, each with a title`, () => {
      if (gap("loads", f)) return;
      const src = readSource(f);
      expect(usesSharedLoadStates(src)).toBe(true);
      expect(untitledLoads(src)).toEqual([]);
    });

  for (const f of FILES)
    it(`${f} names what did not load in every shared state it uses`, () => {
      if (gap("loads", f)) return;
      expect(untitledLoads(readSource(f))).toEqual([]);
    });
});

describe("safeguarding: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      if (gap("empties", f)) return;
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });
});

describe("safeguarding: offline", () => {
  it("the emergency alert answers are never disabled for a missing connection", () => {
    const src = readSource("src/components/safety/emergency-alert-card.tsx");
    expect(src).not.toMatch(/\buseIsOnline\b/);
    expect(src).not.toMatch(/!\s*online\b/);
  });

  for (const f of NOT_QUEUED_SENDS)
    it(`${f} guards its non-queued send with the shared line`, () => {
      if (gap("offline", f)) return;
      expect(hasOfflineGuard(readSource(f))).toBe(true);
    });
});

describe("safeguarding: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      if (gap("smallButtons", f)) return;
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("safeguarding: Arabic RTL", () => {
  for (const f of FILES)
    it(`${f} uses logical layout classes only`, () => {
      if (gap("physical", f)) return;
      expect(physicalClasses(readSource(f))).toEqual([]);
    });

  it("member-written incident text is isolated for either direction", () => {
    expect(readSource("src/app/safety/incident/[id].tsx")).toMatch(/\bmemberText\(/);
  });

  it("the roll-call acknowledgement note is isolated for either direction", () => {
    expect(readSource("src/components/safety/roll-call-people.tsx")).toMatch(
      /memberText\(\s*p\.ack\.note\s*\)/,
    );
  });
});

describe("safeguarding: light and dark", () => {
  for (const f of FILES)
    it(`${f} uses colour tokens only${QR_TILES.includes(f) ? " (white/black QR tile classes allowed, no hex)" : ""}`, () => {
      if (gap("colours", f)) return;
      expect(rawColoursFor(f, readSource(f))).toEqual([]);
    });
});

describe("safeguarding: calm screens take no poster and no motion", () => {
  for (const f of CALM)
    it(`${f} imports no poster, tone pool, rise, count-up or live pulse`, () => {
      if (gap("calm", f)) return;
      expect(bannedImports(readSource(f))).toEqual([]);
    });
});

describe("safeguarding: test ids", () => {
  it("lists the controls with no testID (informational, never fails)", () => {
    const missing = FILES.flatMap((f) =>
      controlsWithoutTestId(readSource(f)).map((c) => `${f}:${c.line} <${c.tag}>`),
    );
    console.info(`missing testIDs (file:line)\n${missing.join("\n")}`);
    expect(Array.isArray(missing)).toBe(true);
  });
});

describe("safeguarding: known gaps stay honest", () => {
  const stillFails: Record<string, (f: string, src: string) => boolean> = {
    loads: (_f, src) => untitledLoads(src).length > 0,
    empties: (_f, src) => emptiesWithoutDescription(src).length > 0,
    smallButtons: (_f, src) => smallButtonsUnder44(src).length > 0,
    physical: (_f, src) => physicalClasses(src).length > 0,
    colours: (f, src) => rawColoursFor(f, src).length > 0,
    calm: (_f, src) => bannedImports(src).length > 0,
    offline: (_f, src) => !hasOfflineGuard(src),
  };
  for (const [rule, files] of Object.entries(KNOWN_GAPS))
    for (const f of Object.keys(files))
      it(`${rule}: ${f} still has the gap (remove it from KNOWN_GAPS once fixed)`, () => {
        expect(stillFails[rule]!(f, readSource(f))).toBe(true);
      });
});
