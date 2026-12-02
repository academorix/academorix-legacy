import type { Terminology } from "../sports/sports";

/*
 * Naming rules for teams, chat groups and channels (L5, ACA-1841). The academy keeps a short list
 * of prefixes per kind ("U12-", "GK-", "Parents-"), so new teams, chat groups and channels get
 * names that read the same and sort together. A prefix is a suggestion, never a rule: the create
 * form shows it as a hint, staff edit or drop it, and a name sent without a prefix is kept exactly
 * as typed.
 *
 *   team      a team (`POST /tenancy/teams`, create only)
 *   group     a chat group of chosen people (`POST /messages/groups` with `userIds`)
 *   channel   a team conversation or a team announcement (`POST /messages/groups` with `teamId`,
 *             `POST /messages/broadcasts`)
 *
 * A team prefix may hold `{ageGroup}` once: it reads as the team's own age group ("{ageGroup}-" is
 * "U12-" for a U12 team), so one rule serves every team. Nothing here names a sport: the academy
 * writes its own prefixes, and `namingExamples` builds the hint's examples from the sport's
 * terminology. No prefix is set by default.
 *
 * Stored as three Settings keys owned by tenancy (`NAMING_RULE_KEYS`), written only by
 * `PUT /tenancy/naming-rules`, behind the `tenancy.namingRules` flag (off). Pure: no I/O.
 */

export const NAMING_KINDS = ["team", "group", "channel"] as const;
export type NamingKind = (typeof NAMING_KINDS)[number];

/** The Settings key that holds each kind's prefixes (tenancy's Definitions File). */
export const NAMING_RULE_KEYS = {
  team: "tenancy.naming.teamPrefixes",
  group: "tenancy.naming.groupPrefixes",
  channel: "tenancy.naming.channelPrefixes",
} as const;

/** How many prefixes one kind may hold. */
export const MAX_NAME_PREFIXES = 10;
/** The longest prefix, in characters, `{ageGroup}` not counted. */
export const MAX_NAME_PREFIX_LENGTH = 16;
/** The placeholder a team prefix may hold once: the team's own age group. */
export const AGE_GROUP_TOKEN = "{ageGroup}";
/** The longest age group a prefix takes in; a longer one leaves that prefix out. */
export const MAX_AGE_GROUP_IN_PREFIX = 12;

/** Each kind's prefixes, in the order the hint offers them (the first is the suggestion). */
export interface NamingRules {
  team: readonly string[];
  group: readonly string[];
  channel: readonly string[];
}

export const NO_NAMING_RULES: NamingRules = { team: [], group: [], channel: [] };

/** What a prefix is applied to: a team's age group fills `{ageGroup}`. */
export interface NamingContext {
  ageGroup?: string | null;
}

export const isNamingKind = (v: unknown): v is NamingKind => NAMING_KINDS.some((k) => k === v);

/** Letters, marks and numbers of any script, a single space and a few separators. */
const PREFIX_CHARS = /^[\p{L}\p{M}\p{N} _.:/|·#+&-]+$/u;
const HAS_WORD = /[\p{L}\p{N}]/u;

const chars = (s: string): number => [...s].length;
const tokenCount = (s: string): number => s.split(AGE_GROUP_TOKEN).length - 1;
const folded = (s: string): string => s.toLowerCase();

/**
 * A request's prefixes made tidy before the check: every run of white space becomes one space and
 * leading space goes (a trailing space stays: "U12 " is a prefix). Anything that isn't a list of
 * text is passed on unchanged, for `namePrefixesError` to refuse.
 */
export function normaliseNamePrefixes(v: unknown): unknown {
  if (!Array.isArray(v)) return v;
  return v.map((x) => (typeof x === "string" ? x.replace(/\s+/gu, " ").trimStart() : x));
}

/** Why one prefix of `kind` can't be stored, or null. */
function namePrefixError(kind: NamingKind, prefix: string): string | null {
  if (prefix.trim() === "") return "A prefix can't be empty";
  if (prefix !== prefix.trimStart() || prefix.includes("  "))
    return "A prefix can't start with a space or hold two spaces in a row";
  const tokens = tokenCount(prefix);
  if (tokens > 0 && kind !== "team") return `${AGE_GROUP_TOKEN} works in team prefixes only`;
  if (tokens > 1) return `Use ${AGE_GROUP_TOKEN} once in a prefix`;
  const literal = prefix.replace(AGE_GROUP_TOKEN, "");
  if (literal !== "" && !PREFIX_CHARS.test(literal))
    return "A prefix uses letters, numbers, spaces and - _ . : / | · # + &";
  if (tokens === 0 && !HAS_WORD.test(literal)) return "A prefix needs a letter or a number";
  if (chars(literal) > MAX_NAME_PREFIX_LENGTH)
    return `Keep a prefix to ${MAX_NAME_PREFIX_LENGTH} characters`;
  return null;
}

/** Why `v` can't be `kind`'s prefixes (the Settings key's own validation), or null. */
export function namePrefixesError(kind: NamingKind, v: unknown): string | null {
  if (!Array.isArray(v)) return "Prefixes are a list of text";
  if (v.length > MAX_NAME_PREFIXES) return `Up to ${MAX_NAME_PREFIXES} prefixes`;
  const seen = new Set<string>();
  for (const x of v) {
    if (typeof x !== "string") return "Prefixes are a list of text";
    const why = namePrefixError(kind, x);
    if (why) return why;
    const key = folded(x);
    if (seen.has(key)) return "Each prefix once";
    seen.add(key);
  }
  return null;
}

/** The stored prefixes of `kind`, or none when the stored value isn't valid (pure). */
export function storedNamePrefixes(kind: NamingKind, stored: unknown): string[] {
  if (namePrefixesError(kind, stored) !== null || !Array.isArray(stored)) return [];
  return stored.filter((x): x is string => typeof x === "string");
}

/** The academy's rules from its three stored values (an invalid one reads as no prefixes). */
export function namingRulesOf(stored: Partial<Record<NamingKind, unknown>>): NamingRules {
  return {
    team: storedNamePrefixes("team", stored.team),
    group: storedNamePrefixes("group", stored.group),
    channel: storedNamePrefixes("channel", stored.channel),
  };
}

/**
 * A prefix as it reads for one team: `{ageGroup}` filled with the age group (spaces tidied), or
 * null when the prefix needs an age group and there is none (or it's too long to be a prefix).
 */
export function expandNamePrefix(prefix: string, ctx: NamingContext = {}): string | null {
  if (!prefix.includes(AGE_GROUP_TOKEN)) return prefix;
  const age = (ctx.ageGroup ?? "").replace(/\s+/gu, " ").trim();
  if (age === "" || chars(age) > MAX_AGE_GROUP_IN_PREFIX || !PREFIX_CHARS.test(age)) return null;
  return prefix.replace(AGE_GROUP_TOKEN, age);
}

/** The prefixes the create form offers for `kind`, filled in, each once, in the academy's order. */
export function namePrefixOptions(
  kind: NamingKind,
  rules: NamingRules,
  ctx: NamingContext = {},
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of rules[kind]) {
    const x = expandNamePrefix(p, ctx);
    if (x === null || seen.has(folded(x))) continue;
    seen.add(folded(x));
    out.push(x);
  }
  return out;
}

/** Whether `name` already starts with `prefix` (letter case aside). */
export const startsWithPrefix = (name: string, prefix: string): boolean =>
  folded(name.trim()).startsWith(folded(prefix));

/**
 * `name` with `prefix` in front, never twice: a name that already starts with it is kept as typed
 * (trimmed). An empty name stays empty, so the create endpoint still asks for a name.
 */
export function applyNamePrefix(prefix: string, name: string): string {
  const n = name.trim();
  if (n === "" || startsWithPrefix(n, prefix)) return n;
  return `${prefix}${n}`;
}

/**
 * The name the create form suggests: the first offered prefix in front of what staff typed, or
 * the name as typed when the academy has no prefix for `kind` or the name already carries one of
 * them. Staff may change it before saving; the server keeps whatever is sent.
 */
export function suggestedName(
  kind: NamingKind,
  rules: NamingRules,
  name: string,
  ctx: NamingContext = {},
): string {
  const options = namePrefixOptions(kind, rules, ctx);
  const first = options[0];
  if (first === undefined || options.some((p) => startsWithPrefix(name, p))) return name.trim();
  return applyNamePrefix(first, name);
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether the academy has no prefix at all (the default). */
export const noNamingRules = (r: NamingRules): boolean =>
  r.team.length === 0 && r.group.length === 0 && r.channel.length === 0;

/** One audit change: a kind's prefixes before and after. */
export interface NamingRulesChange {
  field: "teamPrefixes" | "groupPrefixes" | "channelPrefixes";
  before: string[];
  after: string[];
  class: "public";
}

const CHANGE_FIELD = {
  team: "teamPrefixes",
  group: "groupPrefixes",
  channel: "channelPrefixes",
} as const;

/** The audit's changes: one entry per kind whose prefixes changed (prefixes name nobody). */
export function namingRulesChanges(before: NamingRules, after: NamingRules): NamingRulesChange[] {
  return NAMING_KINDS.filter((k) => !sameList(before[k], after[k])).map((k): NamingRulesChange => ({
    field: CHANGE_FIELD[k],
    before: [...before[k]],
    after: [...after[k]],
    class: "public",
  }));
}

/** What `GET|PUT /tenancy/naming-rules` answer. */
export interface NamingRulesView {
  rules: { team: string[]; group: string[]; channel: string[] };
  maxPrefixes: number;
  maxLength: number;
  /** The placeholder a team prefix may hold (`{ageGroup}`). */
  ageGroupToken: string;
  /** No prefix is set for any kind (the default). */
  isDefault: boolean;
  /** The caller may change the rules (`settings.tenant.edit` at the academy; the server's answer). */
  canManage: boolean;
}

export function namingRulesView(rules: NamingRules, canManage: boolean): NamingRulesView {
  return {
    rules: { team: [...rules.team], group: [...rules.group], channel: [...rules.channel] },
    maxPrefixes: MAX_NAME_PREFIXES,
    maxLength: MAX_NAME_PREFIX_LENGTH,
    ageGroupToken: AGE_GROUP_TOKEN,
    isDefault: noNamingRules(rules),
    canManage,
  };
}

/**
 * Example prefixes for the settings hint, from the sport's own words (`terminology(sportKey)`), so
 * no sport is named in code: a team rule from the age group, a chat group from the squad word, a
 * channel from the events word. Only examples that would pass the check are offered, each once
 * (a sport may use one word for two things).
 */
export function namingExamples(t: Terminology): NamingRules {
  const keep = (kind: NamingKind, xs: string[]): string[] =>
    xs.filter(
      (x, i) =>
        namePrefixError(kind, x) === null && xs.findIndex((y) => folded(y) === folded(x)) === i,
    );
  return {
    team: keep("team", [`${AGE_GROUP_TOKEN}-`, `${t.squad} `]),
    group: keep("group", [`${t.squad}-`, `${t.training}-`]),
    channel: keep("channel", [`${t.events}-`]),
  };
}
