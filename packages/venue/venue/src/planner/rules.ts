import type { RuleSet } from "./types";

/*
 * Planner row P2: rule sets named with their source and the date they were read ("Sizes come from a named rule set", brief
 * rule 4). Only the figures of the brief are held here. They are SAMPLE values for the drawings: the build loads each set from
 * its published source through `ruleSetFrom`, which refuses anything malformed. A kind with no figure returns null and a caller
 * shows SET_IN_YOUR_RULE_SET with no number.
 */

/** The exact words for a field with no figure in any rule set. Never shown with a number beside it. */
export const SET_IN_YOUR_RULE_SET = "Set in your rule set";

/** The date the sample figures were read from the brief. */
export const SAMPLE_READ_ON = "2026-11-16";

/**
 * Sizes are in metres, the playing area plus the clear zone the rule asks for, with the long side first. `d: 0` means the rule
 * gives no width (the short course pool is 25 m long; a competition lane is 2.5 m wide), so a caller compares the length only.
 * Football has no entry on purpose: a children's pitch size is set by the national federation's youth format, so it is
 * "Set in your rule set". The sample academy's own pitches (60 x 40 m, 40 x 20 m) are not a rule.
 */
export const RULE_SETS: RuleSet[] = [
  {
    source: "International Padel Federation",
    readOn: SAMPLE_READ_ON,
    sizes: { padel: { w: 20, d: 10, note: "court 20 x 10 m inside the walls" } },
  },
  {
    source: "FIBA",
    readOn: SAMPLE_READ_ON,
    sizes: {
      basketball: { w: 32, d: 19, note: "court 28 x 15 m with 2 m clear all round" },
    },
  },
  {
    source: "ITF",
    readOn: SAMPLE_READ_ON,
    sizes: {
      tennis: {
        w: 34.75,
        d: 17.07,
        note: "court 23.77 x 10.97 m; club play at least 5.48 m behind each baseline and 3.05 m at each side",
      },
    },
  },
  {
    source: "FIFA futsal laws",
    readOn: SAMPLE_READ_ON,
    sizes: {
      futsal: {
        w: 25,
        d: 16,
        note: "futsal pitch 25 to 42 m by 16 to 25 m (the lower end is the least a pitch may be); 40 x 20 m is the usual size",
      },
    },
  },
  {
    source: "World Aquatics",
    readOn: SAMPLE_READ_ON,
    sizes: {
      "pool-hall": {
        w: 25,
        d: 0,
        note: "short course pool 25 m long; a competition lane is 2.5 m wide",
      },
    },
  },
];

export interface RuleFigure {
  w: number;
  d: number;
  source: string;
  readOn: string;
  note: string;
}

/** The size rule for a kind, from the first set that holds it; null when no set has a figure ("Set in your rule set"). */
export function ruleFor(kindKey: string, sets: RuleSet[] = RULE_SETS): RuleFigure | null {
  for (const set of sets) {
    const size = Object.hasOwn(set.sizes, kindKey) ? set.sizes[kindKey] : undefined;
    if (size)
      return { w: size.w, d: size.d, source: set.source, readOn: set.readOn, note: size.note };
  }
  return null;
}

/** A clear zone all round a space (metres) that the space's rule asks for. */
export interface RunOffFigure {
  m: number;
  source: string;
  readOn: string;
  note: string;
}

/**
 * The sample run-off for football kinds: 3 m all round. It is a sample rule value of the brief; the national federation's youth
 * format sets the real pitch and clear zone. Courts whose figure already includes the clear zone (basketball, tennis) have none
 * here, so it is never counted twice.
 */
export const RUN_OFFS: Record<string, RunOffFigure> = {
  football: {
    m: 3,
    source: "Sample rule value (the national federation's youth format sets the size)",
    readOn: SAMPLE_READ_ON,
    note: "3 m run-off all round",
  },
  futsal: {
    m: 3,
    source: "Sample rule value (the national federation's youth format sets the size)",
    readOn: SAMPLE_READ_ON,
    note: "3 m run-off all round",
  },
};

export function runOffFor(
  kindKey: string,
  runOffs: Record<string, RunOffFigure> = RUN_OFFS,
): RunOffFigure | null {
  return Object.hasOwn(runOffs, kindKey) ? (runOffs[kindKey] ?? null) : null;
}

/** Guidance, not a rule: said without a source. */
export const SUN_GUIDANCE =
  "Guidance, not a rule: a pitch's long side usually runs close to north to south, so a low sun is not in the players' eyes.";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isRealDate = (s: unknown): s is string => {
  if (typeof s !== "string") return false;
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isMetres = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * The loader seam: validates a set read from its published source (or from storage) and returns a clean copy, or null on
 * anything malformed: not an object, no source, a date that is not a real ISO date, no sizes, a size with a missing, negative or
 * non-finite figure, a length of zero, a missing note, or a key that could poison an object.
 */
export function ruleSetFrom(raw: unknown): RuleSet | null {
  if (!isRecord(raw)) return null;
  const { source, readOn, sizes } = raw;
  if (typeof source !== "string" || source.trim() === "") return null;
  if (!isRealDate(readOn)) return null;
  if (!isRecord(sizes)) return null;
  const keys = Object.keys(sizes);
  if (keys.length === 0) return null;
  const out: RuleSet["sizes"] = {};
  for (const key of keys) {
    if (key === "" || key === "__proto__" || key === "constructor" || key === "prototype")
      return null;
    const size = sizes[key];
    if (!isRecord(size)) return null;
    const { w, d, note } = size;
    if (!isMetres(w) || w === 0 || !isMetres(d)) return null;
    if (typeof note !== "string") return null;
    out[key] = { w, d, note };
  }
  return { source: source.trim(), readOn, sizes: out };
}
