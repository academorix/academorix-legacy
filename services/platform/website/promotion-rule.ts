// Academorix file contract:
// Purpose: Promotions, the pure part (no Encore, no database).
// Boundary: what promotion-rule declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

/*
 * Promotions, the pure part (no Encore, no database): the state machine, target matching, the
 * one-live-bar rule, placeholders and validation. Unit-tested directly.
 *
 * Stored state: draft -> submitted -> approved (-> paused <-> approved) -> ended, plus rejected.
 * Shown state (derived from time): approved before its start is `scheduled`, inside its window `live`,
 * past its end (or superseded by a newer revision) `ended`.
 */

import { LOCALE_PREFIX } from "./src/modules/site_control/functions/locales.function";

/**
 * The languages an editor writes WORDS in (promotion copy, status notes, provider wording): English,
 * Arabic and Russian. The site has fifteen languages (`locales.ts`); each of the other twelve reads the
 * English words, so `asLocale` answers `en` for them (and for anything unknown) and never throws.
 */
export type Locale = "en" | "ar" | "ru";
export const LOCALES: readonly Locale[] = ["en", "ar", "ru"];
export const asLocale = (v: unknown): Locale => (v === "ar" || v === "ru" ? v : "en");

export type PromotionKind = "announcement_bar" | "pricing_callout" | "page_banner";
export const PROMOTION_KINDS: readonly PromotionKind[] = [
  "announcement_bar",
  "pricing_callout",
  "page_banner",
];
export type LiveSource = "none" | "founding_places_left";
export const LIVE_SOURCES: readonly LiveSource[] = ["none", "founding_places_left"];
export type StoredState = "draft" | "submitted" | "approved" | "rejected" | "paused" | "ended";
export const STORED_STATES: readonly StoredState[] = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "paused",
  "ended",
];
export type ShownState = StoredState | "scheduled" | "live";

/** The placeholders a promotion's text may use. */
export type Placeholder = "price" | "list" | "months" | "plan" | "places" | "placesLeft";
export const PLACEHOLDERS: readonly Placeholder[] = [
  "price",
  "list",
  "months",
  "plan",
  "places",
  "placesLeft",
];

export const COPY_LIMITS = {
  tag: 24,
  text: 280,
  linkLabel: 60,
  dismissLabel: 80,
  ariaLabel: 80,
} as const;
export const MAX_TARGETS = 50;

export interface CopyLocale {
  tag?: string;
  text?: string;
  linkLabel?: string;
  dismissLabel?: string;
  ariaLabel?: string;
}
export type Copy = Partial<Record<Locale, CopyLocale>>;
export interface Targets {
  mode: "all" | "groups" | "paths";
  groups: string[];
  paths: string[];
  excludePaths: string[];
}

/** Transitions an operator may ask for, by action name. */
export const TRANSITIONS: Readonly<
  Record<string, { from: readonly StoredState[]; to: StoredState }>
> = {
  submit: { from: ["draft"], to: "submitted" },
  approve: { from: ["submitted"], to: "approved" },
  reject: { from: ["submitted"], to: "rejected" },
  pause: { from: ["approved"], to: "paused" },
  resume: { from: ["paused"], to: "approved" },
  end: { from: ["approved", "paused"], to: "ended" },
};

// --- paths ---------------------------------------------------------------------------------------

/** The page path a promotion is matched on: no query / hash / locale prefix / trailing slash. Null = invalid. */
export function normalizePath(raw: string): string | null {
  let s = (raw ?? "").trim();
  if (!s.startsWith("/") || s.length > 200) return null;
  s = s.split(/[?#]/)[0]!.toLowerCase();
  if (!/^[a-z0-9/_\-.~%]*$/.test(s)) return null;
  s = s.replace(/\/{2,}/g, "/");
  s = s.replace(LOCALE_PREFIX, "") || "/";
  if (s.length > 1) s = s.replace(/\/$/, "");
  return s;
}

/**
 * A site link that points at `path` (language prefix, query, hash and a trailing slash ignored):
 * an announcement bar never shows on the page its own link leads to (owner, 2026-11-16: the founding
 * bar is hidden on /founding). External addresses never match.
 */
export function linksToPath(href: string, path: string): boolean {
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  return normalizePath(href) === path;
}

const underGroup = (path: string, group: string) => path === group || path.startsWith(`${group}/`);

export function targetMatches(t: Targets, path: string): boolean {
  if (t.excludePaths.some((x) => x === path)) return false;
  if (t.mode === "all") return true;
  if (t.mode === "groups") return t.groups.some((g) => underGroup(path, g));
  return t.paths.includes(path);
}

/** Whether two target sets can match one page. Probes the explicit paths and every group root. */
export function targetsOverlap(a: Targets, b: Targets): boolean {
  const probes = new Set<string>(["/"]);
  for (const t of [a, b]) {
    t.paths.forEach((x) => probes.add(x));
    t.groups.forEach((g) => {
      probes.add(g);
      probes.add(`${g}/x`);
    });
  }
  for (const probe of probes) if (targetMatches(a, probe) && targetMatches(b, probe)) return true;
  return false;
}

// --- time and state ------------------------------------------------------------------------------

export interface TimedPromotion {
  state: string;
  startsAt: Date | null;
  endsAt: Date | null;
  supersededAt: Date | null;
}

/** The end of the window: the earlier of its own end and the moment a newer revision took over. */
export function effectiveEnd(p: Pick<TimedPromotion, "endsAt" | "supersededAt">): Date | null {
  if (p.endsAt && p.supersededAt) return p.endsAt < p.supersededAt ? p.endsAt : p.supersededAt;
  return p.endsAt ?? p.supersededAt;
}

export function shownState(p: TimedPromotion, now: Date): ShownState {
  if (p.state !== "approved") return p.state as StoredState;
  if (!p.startsAt || now < p.startsAt) return "scheduled";
  const end = effectiveEnd(p);
  if (end && now >= end) return "ended";
  return "live";
}

export const isLive = (p: TimedPromotion, now: Date) => shownState(p, now) === "live";

// --- the one-live-bar rule -----------------------------------------------------------------------

export interface RankedPromotion extends TimedPromotion {
  id: string;
  key: string;
  kind: string;
  priority: number;
  targets: Targets;
}

/** Higher priority first, then the later start, then the key (deterministic). */
export function rank(a: RankedPromotion, b: RankedPromotion): number {
  return (
    b.priority - a.priority ||
    (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0) ||
    a.key.localeCompare(b.key)
  );
}

/** What a visitor on `path` sees: every matching live promotion, but only the best announcement bar. */
export function pickForPath<T extends RankedPromotion>(
  rows: readonly T[],
  path: string,
  now: Date,
): T[] {
  const live = rows.filter((r) => isLive(r, now) && targetMatches(r.targets, path)).sort(rank);
  const bar = live.find((r) => r.kind === "announcement_bar");
  return live.filter((r) => r.kind !== "announcement_bar" || r === bar);
}

export interface Clash {
  /** The promotion that wins where they overlap. */
  winnerId: string;
  /** The ones that lose to it. */
  loserIds: string[];
}

const windowsOverlap = (a: TimedPromotion, b: TimedPromotion): boolean => {
  const aEnd = effectiveEnd(a)?.getTime() ?? Infinity;
  const bEnd = effectiveEnd(b)?.getTime() ?? Infinity;
  return (a.startsAt?.getTime() ?? 0) < bEnd && (b.startsAt?.getTime() ?? 0) < aEnd;
};

/**
 * Announcement bars that can show on one page at one time: approved (not paused / ended) with
 * overlapping windows and overlapping targets. Each pair is reported once, winner first.
 */
export function findClashes(rows: readonly RankedPromotion[], now: Date): Clash[] {
  const bars = rows
    .filter((r) => r.kind === "announcement_bar" && r.state === "approved" && r.startsAt)
    .filter((r) => {
      const end = effectiveEnd(r);
      return !end || end > now;
    })
    .sort(rank);
  const out = new Map<string, Set<string>>();
  for (let i = 0; i < bars.length; i++)
    for (let j = i + 1; j < bars.length; j++) {
      const a = bars[i]!;
      const b = bars[j]!;
      if (windowsOverlap(a, b) && targetsOverlap(a.targets, b.targets)) {
        if (!out.has(a.id)) out.set(a.id, new Set());
        out.get(a.id)!.add(b.id);
      }
    }
  return [...out].map(([winnerId, losers]) => ({ winnerId, loserIds: [...losers] }));
}

// --- placeholders --------------------------------------------------------------------------------

export type PlaceholderValues = Partial<Record<Placeholder, string>>;

const TOKEN = /\{(\w+)\}/g;

export const placeholdersIn = (text: string): string[] =>
  [...text.matchAll(TOKEN)].map((m) => m[1]!);

/**
 * Fill `{token}`s. A sentence holding a token with no value (places left with no number) is
 * dropped whole, so the line reads cleanly. Null when nothing is left to show.
 */
export function resolveText(text: string, values: PlaceholderValues): string | null {
  const sentences = text.split(/(?<=[.!?؟۔])\s+/).filter(Boolean);
  const kept: string[] = [];
  for (const s of sentences) {
    const missing = placeholdersIn(s).some((t) => values[t as Placeholder] === undefined);
    if (missing) continue;
    kept.push(s.replace(TOKEN, (_, t: string) => values[t as Placeholder] ?? ""));
  }
  const out = kept.join(" ").trim();
  return out || null;
}

// --- validation ----------------------------------------------------------------------------------

/** Problems with a copy block (empty = fine). `required` locales must be complete. */
export function copyProblems(
  copy: Copy,
  liveSource: LiveSource,
  required: readonly Locale[],
  strict = true,
): string[] {
  const out: string[] = [];
  for (const l of LOCALES) {
    const c = copy[l];
    if (!c) {
      if (strict && required.includes(l)) out.push(`${l}: words are required`);
      continue;
    }
    for (const field of ["tag", "text", "linkLabel", "dismissLabel", "ariaLabel"] as const) {
      const v = c[field];
      if (v === undefined || v === "") {
        if (strict && (required.includes(l) || Object.values(c).some(Boolean)))
          out.push(`${l}.${field} is required`);
        continue;
      }
      if (typeof v !== "string" || [...v].length > COPY_LIMITS[field])
        out.push(`${l}.${field} must be at most ${COPY_LIMITS[field]} characters`);
    }
    for (const t of placeholdersIn(c.text ?? "")) {
      if (!(PLACEHOLDERS as readonly string[]).includes(t))
        out.push(
          `${l}.text: {${t}} is not a placeholder (use ${PLACEHOLDERS.map((x) => `{${x}}`).join(", ")})`,
        );
      else if (t === "placesLeft" && liveSource === "none")
        out.push(`${l}.text: {placesLeft} needs the live number source "founding_places_left"`);
    }
  }
  return out;
}

export function hrefProblem(href: string): string | null {
  if (typeof href !== "string" || !href.trim()) return "the link address is required";
  if (href.length > 300) return "the link address is too long";
  if (href.startsWith("/") && !href.startsWith("//")) return null;
  if (/^https:\/\/[^\s]+$/.test(href)) return null;
  return "the link must be a path on the site (/founding) or an https address";
}

/** Normalises and checks targets; returns the clean value or the problems. */
export function cleanTargets(raw: unknown): { targets: Targets } | { problems: string[] } {
  const t = (raw ?? {}) as Partial<Targets>;
  const problems: string[] = [];
  const mode = t.mode;
  if (mode !== "all" && mode !== "groups" && mode !== "paths")
    problems.push("targets.mode must be all, groups or paths");
  const clean = (list: unknown, what: string): string[] => {
    const arr = Array.isArray(list) ? list : [];
    if (arr.length > MAX_TARGETS) problems.push(`${what}: at most ${MAX_TARGETS}`);
    const out: string[] = [];
    for (const x of arr) {
      const n = typeof x === "string" ? normalizePath(x) : null;
      if (!n) problems.push(`${what}: "${String(x).slice(0, 40)}" is not a page path`);
      else out.push(n);
    }
    return [...new Set(out)];
  };
  const groups = clean(t.groups, "groups");
  const paths = clean(t.paths, "paths");
  const excludePaths = clean(t.excludePaths, "excludePaths");
  if (groups.includes("/")) problems.push('groups: use mode "all" instead of the group "/"');
  if (mode === "groups" && groups.length === 0) problems.push("pick at least one path group");
  if (mode === "paths" && paths.length === 0) problems.push("pick at least one page");
  if (problems.length) return { problems };
  return { targets: { mode: mode as Targets["mode"], groups, paths, excludePaths } };
}

/** Everything a draft needs before it can be submitted (empty = ready). */
export function submitProblems(p: {
  copy: Copy;
  liveSource: LiveSource;
  linkHref: string;
  startsAt: Date | null;
  endsAt: Date | null;
}): string[] {
  const out = copyProblems(p.copy, p.liveSource, ["en"]);
  const h = hrefProblem(p.linkHref);
  if (h) out.push(h);
  if (!p.startsAt) out.push("a start date is required");
  if (p.startsAt && p.endsAt && p.endsAt <= p.startsAt) out.push("the end must be after the start");
  return out;
}

/** Locales with no words (the editor warns; English is the fallback). */
export const missingLocales = (copy: Copy): Locale[] =>
  LOCALES.filter((l) => !copy[l] || !copy[l]!.text);
