import type {
  PromotionCopyLocale,
  PromotionKind,
  PromotionLiveSource,
  PromotionShownState,
  PromotionTargets,
  WebsiteLocale,
  WebsitePromotion,
  WebsitePromotionInput,
} from "@academorix/api";

import { dubaiDate, dubaiDay, fromDubaiInput, toDubaiInput, WEBSITE_LOCALES } from "./values.ts";

/*
 * Ops > Website > Promotions, the pure part (no React, no icons, so a test can load it): the
 * 8-week timeline layout, how a clash is shown, the placeholder fill preview, the editor's draft
 * (form state <-> the wire input) and its validation, with the missing-language rule.
 *
 * The server is the authority (`services/platform/website/promotion-rule.ts`): everything here
 * only shows an operator what the server will say before they ask, and the server checks again.
 * Limits, placeholders and the "higher priority number shows first" rule mirror the contract
 * (`packages/academorix/api/src/website.ts`); nothing here decides who may do what (that is the
 * server's `canEdit` and `canApprove`).
 */

/* ------------------------------------------------------------------------------------------ */
/* Contract constants                                                                         */
/* ------------------------------------------------------------------------------------------ */

/** The copy limits the server enforces, in characters. */
export const COPY_LIMITS = {
  tag: 24,
  text: 280,
  linkLabel: 60,
  dismissLabel: 80,
  ariaLabel: 80,
} as const;

export type CopyField = keyof typeof COPY_LIMITS;
export const COPY_FIELDS: readonly CopyField[] = [
  "tag",
  "text",
  "linkLabel",
  "dismissLabel",
  "ariaLabel",
];

export const NAME_MAX = 120;
export const PRIORITY_MIN = 0;
export const PRIORITY_MAX = 1000;
export const MAX_TARGETS = 50;
export const LINK_MAX = 300;

/** The placeholder names (without braces) the sentence may hold. */
export const PLACEHOLDER_NAMES = [
  "price",
  "list",
  "months",
  "plan",
  "places",
  "placesLeft",
] as const;
export type PlaceholderName = (typeof PLACEHOLDER_NAMES)[number];

/** Priority presets: a higher number shows first (the server's rule), so "first" is the biggest. */
export const PRIORITY_PRESETS = [
  { id: "first", value: 300 },
  { id: "normal", value: 100 },
  { id: "last", value: 10 },
] as const;
export type PriorityPreset = (typeof PRIORITY_PRESETS)[number]["id"] | "custom";

export function priorityPreset(value: number): PriorityPreset {
  return PRIORITY_PRESETS.find((p) => p.value === value)?.id ?? "custom";
}

/** The editor's address for a promotion. */
export const promotionHref = (id: string): string =>
  `/website/promotions/${encodeURIComponent(id)}`;

export const DEFAULT_PRIORITY = 100;
export const DEFAULT_OFFER_KEY = "founding_2026";

/** `charCount`: characters as a person counts them (an emoji or an accented letter is one). */
export const charCount = (s: string): number => [...s].length;

/* ------------------------------------------------------------------------------------------ */
/* Time: the 8-week window, in Dubai days                                                     */
/* ------------------------------------------------------------------------------------------ */

const HOUR = 3_600_000;
export const DAY_MS = 24 * HOUR;
const DUBAI_OFFSET_MS = 4 * HOUR;

/** Midnight in Dubai (UTC+4, no daylight saving) at the start of the day `ms` falls in. */
export const dubaiDayStart = (ms: number): number =>
  Math.floor((ms + DUBAI_OFFSET_MS) / DAY_MS) * DAY_MS - DUBAI_OFFSET_MS;

export const TIMELINE_WEEKS = 8;

export interface TimelineWindow {
  startMs: number;
  endMs: number;
  weeks: number;
}

/** From today's midnight (Dubai) for `weeks` weeks. */
export function timelineWindow(now: Date | number, weeks = TIMELINE_WEEKS): TimelineWindow {
  const startMs = dubaiDayStart(typeof now === "number" ? now : now.getTime());
  return { startMs, endMs: startMs + weeks * 7 * DAY_MS, weeks };
}

/** One tick a week: where it sits (0 to 100) and the instant it stands for. */
export function timelineTicks(w: TimelineWindow): { ms: number; leftPct: number }[] {
  return Array.from({ length: w.weeks }, (_, i) => {
    const ms = w.startMs + i * 7 * DAY_MS;
    return { ms, leftPct: ((ms - w.startMs) / (w.endMs - w.startMs)) * 100 };
  });
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const n = new Date(iso).getTime();
  return Number.isNaN(n) ? null : n;
};

export interface BarLayout {
  /** Where the bar starts and how wide it is, in percent of the window. */
  leftPct: number;
  widthPct: number;
  /** It began before the window (the bar is cut at the left edge). */
  clippedStart: boolean;
  /** It runs past the window, or has no end (cut at the right edge). */
  clippedEnd: boolean;
  openEnded: boolean;
}

/** The narrowest a bar is drawn, in percent, so a one-day promotion is still there. */
const MIN_BAR_PCT = 1.5;

/** A start and end placed in the window; null when it falls wholly outside or has no start. */
export function barLayout(
  startMs: number | null,
  endMs: number | null,
  w: TimelineWindow,
): BarLayout | null {
  if (startMs === null) return null;
  const end = endMs ?? Number.POSITIVE_INFINITY;
  if (end <= w.startMs || startMs >= w.endMs) return null;
  const span = w.endMs - w.startMs;
  const from = clamp(startMs, w.startMs, w.endMs);
  const to = clamp(end, w.startMs, w.endMs);
  const leftPct = ((from - w.startMs) / span) * 100;
  const widthPct = Math.max(MIN_BAR_PCT, ((to - from) / span) * 100);
  return {
    leftPct: Math.min(leftPct, 100 - MIN_BAR_PCT),
    widthPct,
    clippedStart: startMs < w.startMs,
    clippedEnd: end > w.endMs,
    openEnded: endMs === null,
  };
}

/**
 * When a promotion stops showing: its own end, the moment a newer revision took over, or the
 * moment an operator ended it, whichever is first. Null = no end.
 */
export function effectiveEndMs(p: WebsitePromotion): number | null {
  const candidates = [ms(p.endsAt), ms(p.supersededAt), p.state === "ended" ? ms(p.endedAt) : null];
  const real = candidates.filter((n): n is number => n !== null);
  return real.length ? Math.min(...real) : null;
}

/* ------------------------------------------------------------------------------------------ */
/* Targets and clashes                                                                        */
/* ------------------------------------------------------------------------------------------ */

/** A page path as the server matches it: lower case, no query, hash, language prefix or end slash. */
export function normalizePath(raw: string): string | null {
  let s = (raw ?? "").trim();
  if (!s.startsWith("/") || s.length > 200) return null;
  s = s.split(/[?#]/)[0]!.toLowerCase();
  if (!/^[a-z0-9/_\-.~%]*$/.test(s)) return null;
  s = s.replace(/\/{2,}/g, "/");
  s = s.replace(/^\/(en|ar|ru)(?=\/|$)/, "") || "/";
  if (s.length > 1) s = s.replace(/\/$/, "");
  return s;
}

const underGroup = (path: string, group: string): boolean =>
  path === group || path.startsWith(`${group}/`);

export function targetMatches(t: PromotionTargets, path: string): boolean {
  if (t.excludePaths.includes(path)) return false;
  if (t.mode === "all") return true;
  if (t.mode === "groups") return t.groups.some((g) => underGroup(path, g));
  return t.paths.includes(path);
}

/** Whether two target sets can match one page (probes the explicit paths and every group root). */
export function targetsOverlap(a: PromotionTargets, b: PromotionTargets): boolean {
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

/** The pages a promotion names (paths, or group roots); empty = every page. */
export function targetPages(t: PromotionTargets): string[] {
  if (t.mode === "all") return [];
  return t.mode === "groups" ? t.groups : t.paths;
}

/** The pages two targets share, by name; empty when they share every page (both are "all"). */
export function sharedPages(a: PromotionTargets, b: PromotionTargets): string[] {
  const candidates = [...a.paths, ...b.paths, ...a.groups, ...b.groups];
  const both = candidates.filter((c) => targetMatches(a, c) && targetMatches(b, c));
  return [...new Set(both)].sort();
}

/** "/pricing, /demo" for a list, "/product/*" for a group; null when it names every page. */
export function targetsText(t: PromotionTargets): string | null {
  if (t.mode === "all") return null;
  return t.mode === "groups" ? t.groups.map((g) => `${g}/*`).join(", ") : t.paths.join(", ");
}

/** Whether a promotion shows on `page` (a path; "" = any). */
export const showsOnPage = (p: WebsitePromotion, page: string): boolean =>
  !page || targetMatches(p.targets, page);

export interface ClashDisplay {
  /** `winnerId|loserId`: stable, for keys. */
  id: string;
  winner: WebsitePromotion;
  loser: WebsitePromotion;
  /** The overlap, in ms; to = null: it has no end. */
  fromMs: number;
  toMs: number | null;
  /** The pages they share; empty = every page. */
  pages: string[];
}

/** The server's order for two bars: negative when `a` shows first (higher priority, then the later start, then the key). */
const rank = (a: WebsitePromotion, b: WebsitePromotion): number =>
  b.priority - a.priority ||
  (ms(b.startsAt) ?? 0) - (ms(a.startsAt) ?? 0) ||
  a.key.localeCompare(b.key);

/** Which of two announcement bars shows where they meet. */
export const wins = (a: WebsitePromotion, b: WebsitePromotion): boolean => rank(a, b) < 0;

/**
 * A bar that could show on a page: not ended, not rejected, not paused, with a start. A DRAFT or a
 * submitted one counts (the board warns before approval), so a clash is seen while it can still
 * be fixed.
 */
const canMeet = (p: WebsitePromotion): boolean =>
  p.kind === "announcement_bar" &&
  ms(p.startsAt) !== null &&
  p.supersededAt === null &&
  p.shownState !== "ended" &&
  (p.state === "draft" || p.state === "submitted" || p.state === "approved");

function pairDisplay(a: WebsitePromotion, b: WebsitePromotion): ClashDisplay | null {
  const aStart = ms(a.startsAt);
  const bStart = ms(b.startsAt);
  if (aStart === null || bStart === null) return null;
  const aEnd = effectiveEndMs(a);
  const bEnd = effectiveEndMs(b);
  const fromMs = Math.max(aStart, bStart);
  const toMs = aEnd === null ? bEnd : bEnd === null ? aEnd : Math.min(aEnd, bEnd);
  if (toMs !== null && toMs <= fromMs) return null;
  if (!targetsOverlap(a.targets, b.targets)) return null;
  const [winner, loser] = wins(a, b) ? [a, b] : [b, a];
  return {
    id: `${winner.id}|${loser.id}`,
    winner,
    loser,
    fromMs,
    toMs,
    pages: sharedPages(a.targets, b.targets),
  };
}

/**
 * Every pair of announcement bars that would meet on one page at one time, winner first. The
 * server's own answer (`clashes`, approved bars) is merged in so a pair it names is never lost;
 * drafts and waiting bars are added from the same rule.
 */
export function clashDisplays(
  promotions: readonly WebsitePromotion[],
  serverClashes: readonly { winnerId: string; loserIds: string[] }[] = [],
): ClashDisplay[] {
  const byId = new Map(promotions.map((p) => [p.id, p]));
  const out = new Map<string, ClashDisplay>();
  const bars = promotions.filter(canMeet);
  for (let i = 0; i < bars.length; i++)
    for (let j = i + 1; j < bars.length; j++) {
      // A revision and the one it replaces never meet: the newer takes over.
      if (bars[i]!.key === bars[j]!.key) continue;
      const d = pairDisplay(bars[i]!, bars[j]!);
      if (d) out.set(d.id, d);
    }
  for (const c of serverClashes) {
    const w = byId.get(c.winnerId);
    if (!w) continue;
    for (const lid of c.loserIds) {
      const l = byId.get(lid);
      if (!l || out.has(`${w.id}|${l.id}`) || out.has(`${l.id}|${w.id}`)) continue;
      const d = pairDisplay(w, l);
      if (d) out.set(d.id, d);
    }
  }
  return [...out.values()].sort((a, b) => a.fromMs - b.fromMs);
}

/** The clashes a promotion is in (as winner or loser). */
export const clashesOf = (clashes: readonly ClashDisplay[], id: string): ClashDisplay[] =>
  clashes.filter((c) => c.winner.id === id || c.loser.id === id);

/* ------------------------------------------------------------------------------------------ */
/* The list: states, filters                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** The state filters in board order; the ones with no row are left out, except the board's six. */
export const LIST_STATE_ORDER: readonly PromotionShownState[] = [
  "draft",
  "submitted",
  "rejected",
  "scheduled",
  "approved",
  "live",
  "paused",
  "ended",
];

/** The six states the board always shows a filter for. */
export const ALWAYS_SHOWN_STATES: readonly PromotionShownState[] = [
  "draft",
  "submitted",
  "scheduled",
  "live",
  "paused",
  "ended",
];

export function stateCounts(
  promotions: readonly WebsitePromotion[],
): Record<PromotionShownState, number> {
  const out = Object.fromEntries(LIST_STATE_ORDER.map((s) => [s, 0])) as Record<
    PromotionShownState,
    number
  >;
  for (const p of promotions) out[p.shownState] += 1;
  return out;
}

/** The filter chips to draw: the board's six, plus any other state that has a row. */
export function visibleStates(counts: Record<PromotionShownState, number>): PromotionShownState[] {
  return LIST_STATE_ORDER.filter((s) => ALWAYS_SHOWN_STATES.includes(s) || counts[s] > 0);
}

export interface ListFilter {
  state: PromotionShownState | "all";
  kind: PromotionKind | "all";
  /** A path, or "all" (any page). */
  page: string;
  q: string;
}

export const NO_FILTER: ListFilter = { state: "all", kind: "all", page: "all", q: "" };

export function filterPromotions(
  promotions: readonly WebsitePromotion[],
  f: ListFilter,
): WebsitePromotion[] {
  const q = f.q.trim().toLocaleLowerCase();
  return promotions.filter(
    (p) =>
      (f.state === "all" || p.shownState === f.state) &&
      (f.kind === "all" || p.kind === f.kind) &&
      (f.page === "all" || showsOnPage(p, f.page)) &&
      (!q ||
        p.name.toLocaleLowerCase().includes(q) ||
        p.key.toLocaleLowerCase().includes(q) ||
        (targetsText(p.targets) ?? "").toLocaleLowerCase().includes(q)),
  );
}

/** Pages to offer in the page filter: every path or group root any promotion names. */
export function pageOptions(promotions: readonly WebsitePromotion[]): string[] {
  const set = new Set<string>();
  for (const p of promotions) targetPages(p.targets).forEach((x) => set.add(x));
  return [...set].sort();
}

/** The order the list shows: live first, then what is next, then the past (newest first). */
const LIST_RANK: Record<PromotionShownState, number> = {
  live: 0,
  scheduled: 1,
  approved: 1,
  submitted: 2,
  draft: 3,
  rejected: 4,
  paused: 5,
  ended: 6,
};

export function sortForList(promotions: readonly WebsitePromotion[]): WebsitePromotion[] {
  return [...promotions].sort(
    (a, b) =>
      LIST_RANK[a.shownState] - LIST_RANK[b.shownState] ||
      (ms(a.startsAt) ?? Number.MAX_SAFE_INTEGER) - (ms(b.startsAt) ?? Number.MAX_SAFE_INTEGER) ||
      a.name.localeCompare(b.name),
  );
}

/** What an operator may do to a promotion from the list (the server still decides). */
export interface RowActions {
  edit: boolean;
  pause: boolean;
  resume: boolean;
  end: boolean;
}

export function rowActions(p: WebsitePromotion, canEdit: boolean): RowActions {
  const stored = p.state;
  return {
    edit: canEdit && stored !== "submitted",
    pause: canEdit && stored === "approved" && p.shownState !== "ended",
    resume: canEdit && stored === "paused",
    end: canEdit && (stored === "approved" || stored === "paused") && p.shownState !== "ended",
  };
}

/* ------------------------------------------------------------------------------------------ */
/* The timeline                                                                               */
/* ------------------------------------------------------------------------------------------ */

export interface TimelineRow {
  promotion: WebsitePromotion;
  layout: BarLayout;
  /** In a clash with something else (as the loser, or as a winner meeting a loser). */
  clash: boolean;
  /** Where this bar overlaps a bar it beats: drawn hatched on the winner's row. */
  overlaps: BarLayout[];
}

/** The rows of the next-8-weeks chart: what falls in the window, by start; paused and waiting ones too. */
export function timelineRows(
  promotions: readonly WebsitePromotion[],
  clashes: readonly ClashDisplay[],
  w: TimelineWindow,
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const p of promotions) {
    if (p.state === "rejected") continue;
    const layout = barLayout(ms(p.startsAt), effectiveEndMs(p), w);
    if (!layout) continue;
    const mine = clashesOf(clashes, p.id);
    const overlaps = mine
      .filter((c) => c.winner.id === p.id)
      .map((c) => barLayout(c.fromMs, c.toMs, w))
      .filter((l): l is BarLayout => l !== null);
    rows.push({
      promotion: p,
      layout,
      // Draw the loser as a clash; a winner shows the hatch, not a warning of its own.
      clash: mine.some((c) => c.loser.id === p.id),
      overlaps,
    });
  }
  return rows.sort(
    (a, b) =>
      (ms(a.promotion.startsAt) ?? 0) - (ms(b.promotion.startsAt) ?? 0) ||
      a.promotion.name.localeCompare(b.promotion.name),
  );
}

/** "10 Nov – 31 Dec" (with the year when it is not this year or the range crosses one). */
export function rangeLabel(
  startsAt: string | null,
  endsAt: string | null,
  locale: string,
  now: Date,
  open: string,
): string {
  if (!startsAt && !endsAt) return "—";
  const year = (iso: string) =>
    new Intl.DateTimeFormat("en", { timeZone: "Asia/Dubai", year: "numeric" }).format(
      new Date(iso),
    );
  const thisYear = year(now.toISOString());
  const withYear =
    (startsAt ? year(startsAt) : thisYear) !== thisYear ||
    (endsAt ? year(endsAt) : thisYear) !== thisYear;
  const fmt = withYear ? dubaiDate : dubaiDay;
  const from = startsAt ? fmt(startsAt, locale) : "—";
  const to = endsAt ? fmt(endsAt, locale) : open;
  return `${from} – ${to}`;
}

/* ------------------------------------------------------------------------------------------ */
/* Placeholders                                                                               */
/* ------------------------------------------------------------------------------------------ */

const TOKEN = /\{(\w+)\}/g;

/** The names used in a sentence, in order (without braces). */
export const placeholdersIn = (text: string): string[] =>
  [...text.matchAll(TOKEN)].map((m) => m[1]!);

/**
 * What the sentence reads as with the real values: every `{token}` filled; a sentence holding a
 * token with no value is left out whole (the same rule the server uses on the page), so nothing
 * is invented. Null when nothing is left.
 */
export function fillPreview(text: string, values: Readonly<Record<string, string>>): string | null {
  const sentences = text.split(/(?<=[.!?؟۔])\s+/).filter(Boolean);
  const kept: string[] = [];
  for (const s of sentences) {
    if (placeholdersIn(s).some((t) => values[t] === undefined)) continue;
    kept.push(s.replace(TOKEN, (_, t: string) => values[t] ?? ""));
  }
  const out = kept.join(" ").trim();
  return out || null;
}

/** Placeholders in the text that have no value now (the sentences holding them are left out). */
export const unfilled = (text: string, values: Readonly<Record<string, string>>): string[] => [
  ...new Set(placeholdersIn(text).filter((t) => values[t] === undefined)),
];

/** Insert a token at the caret (or over the selection); returns the new text and where the caret goes. */
export function insertToken(
  text: string,
  start: number,
  end: number,
  token: string,
): { text: string; caret: number } {
  const a = clamp(Math.min(start, end), 0, text.length);
  const b = clamp(Math.max(start, end), 0, text.length);
  const before = text.slice(0, a);
  const after = text.slice(b);
  // A space before and after a token that would otherwise stick to a word.
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after && !/^[\s.,;:!?]/.test(after) ? " " : "";
  const next = `${before}${lead}${token}${trail}${after}`;
  return { text: next, caret: (before + lead + token).length };
}

/* ------------------------------------------------------------------------------------------ */
/* The draft: form state <-> wire input                                                       */
/* ------------------------------------------------------------------------------------------ */

/** Words of one language as the form holds them (every field a string, "" = empty). */
export type CopyForm = Record<CopyField, string>;

export const emptyCopyForm = (): CopyForm => ({
  tag: "",
  text: "",
  linkLabel: "",
  dismissLabel: "",
  ariaLabel: "",
});

export interface PromotionDraft {
  name: string;
  kind: PromotionKind;
  copy: Record<WebsiteLocale, CopyForm>;
  linkHref: string;
  targets: PromotionTargets;
  /** `datetime-local` values, read as Dubai time ("" = none). */
  startsAt: string;
  endsAt: string;
  priority: number;
  liveSource: PromotionLiveSource;
  /** Kept as loaded; a new draft leaves it to the server's default. */
  offerKey: string | null;
}

export const emptyTargets = (): PromotionTargets => ({
  mode: "all",
  groups: [],
  paths: [],
  excludePaths: [],
});

export function emptyDraft(kind: PromotionKind = "announcement_bar"): PromotionDraft {
  return {
    name: "",
    kind,
    copy: { en: emptyCopyForm(), ar: emptyCopyForm(), ru: emptyCopyForm() },
    linkHref: "",
    targets: emptyTargets(),
    startsAt: "",
    endsAt: "",
    priority: DEFAULT_PRIORITY,
    liveSource: "none",
    offerKey: null,
  };
}

const copyForm = (c: PromotionCopyLocale | undefined): CopyForm => ({
  tag: c?.tag ?? "",
  text: c?.text ?? "",
  linkLabel: c?.linkLabel ?? "",
  dismissLabel: c?.dismissLabel ?? "",
  ariaLabel: c?.ariaLabel ?? "",
});

/** A record's words and settings as form values. A placeholder link of "/" (the server's default) shows empty. */
export function draftFromPromotion(p: WebsitePromotion): PromotionDraft {
  return {
    name: p.name,
    kind: p.kind,
    copy: { en: copyForm(p.copy.en), ar: copyForm(p.copy.ar), ru: copyForm(p.copy.ru) },
    linkHref: p.linkHref,
    targets: {
      mode: p.targets.mode,
      groups: [...p.targets.groups],
      paths: [...p.targets.paths],
      excludePaths: [...p.targets.excludePaths],
    },
    startsAt: toDubaiInput(p.startsAt),
    endsAt: toDubaiInput(p.endsAt),
    priority: p.priority,
    liveSource: p.liveSource,
    offerKey: p.offerKey,
  };
}

const hasWords = (c: CopyForm): boolean => COPY_FIELDS.some((f) => c[f].trim() !== "");

/** How complete one language is: nothing, some of it, or all five fields. */
export type LocaleCompleteness = "empty" | "partial" | "complete";
export function localeCompleteness(c: CopyForm): LocaleCompleteness {
  const filled = COPY_FIELDS.filter((f) => c[f].trim() !== "").length;
  return filled === 0 ? "empty" : filled === COPY_FIELDS.length ? "complete" : "partial";
}

/** The wire input for a save: only languages that have words, trimmed; an empty link is left out (the server keeps its own). */
export function draftToInput(d: PromotionDraft): WebsitePromotionInput {
  const copy: NonNullable<WebsitePromotionInput["copy"]> = {};
  for (const l of WEBSITE_LOCALES) {
    const c = d.copy[l];
    if (!hasWords(c)) continue;
    copy[l] = Object.fromEntries(
      COPY_FIELDS.filter((f) => c[f].trim() !== "").map((f) => [f, c[f].trim()]),
    ) as PromotionCopyLocale;
  }
  const input: WebsitePromotionInput = {
    name: d.name.trim(),
    kind: d.kind,
    copy,
    targets: cleanTargets(d.targets),
    startsAt: fromDubaiInput(d.startsAt),
    endsAt: fromDubaiInput(d.endsAt),
    priority: d.priority,
    liveSource: d.liveSource,
  };
  if (d.linkHref.trim()) input.linkHref = d.linkHref.trim();
  if (d.offerKey) input.offerKey = d.offerKey;
  return input;
}

/** The targets as the server will store them: normalised paths, no duplicates. */
export function cleanTargets(t: PromotionTargets): PromotionTargets {
  const clean = (list: readonly string[]): string[] => [
    ...new Set(list.map((x) => normalizePath(x)).filter((x): x is string => x !== null)),
  ];
  return {
    mode: t.mode,
    groups: clean(t.groups),
    paths: clean(t.paths),
    excludePaths: clean(t.excludePaths),
  };
}

/** True when nothing differs from what is saved (the Save button stays off). */
export const draftsEqual = (a: PromotionDraft, b: PromotionDraft): boolean =>
  JSON.stringify(draftToInput(a)) === JSON.stringify(draftToInput(b)) &&
  a.name.trim() === b.name.trim();

/**
 * A key for a new promotion from its name: lower-case Latin letters and digits joined by
 * underscores, starting with a letter, 3 to 60 characters (the server's rule). A name with none
 * (Arabic only) gets `promotion_` and a short time stamp. `taken` keys are skipped with a number.
 */
export function promotionKeyFromName(
  name: string,
  taken: readonly string[] = [],
  now: Date = new Date(),
): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[0-9_]+/, "")
    .slice(0, 52)
    .replace(/_+$/, "");
  const root = base.length >= 3 ? base : `promotion_${now.getTime().toString(36).slice(-5)}`;
  if (!taken.includes(root)) return root;
  for (let n = 2; n < 1000; n++) {
    const next = `${root}_${n}`;
    if (!taken.includes(next)) return next;
  }
  return `${root}_${now.getTime().toString(36).slice(-4)}`;
}

/* ------------------------------------------------------------------------------------------ */
/* Validation                                                                                 */
/* ------------------------------------------------------------------------------------------ */

export type IssueField =
  | CopyField
  | "name"
  | "linkHref"
  | "startsAt"
  | "endsAt"
  | "targets"
  | "priority"
  | "liveSource";

export type IssueCode =
  | "nameRequired"
  | "nameTooLong"
  | "required"
  | "tooLong"
  | "unknownPlaceholder"
  | "placesLeftNeedsSource"
  | "hrefRequired"
  | "hrefInvalid"
  | "hrefTooLong"
  | "startRequired"
  | "startInvalid"
  | "endInvalid"
  | "endBeforeStart"
  | "pickGroup"
  | "pickPage"
  | "badPath"
  | "tooManyPaths"
  | "priorityRange";

export interface Issue {
  field: IssueField;
  code: IssueCode;
  /** The language the words are in (copy fields). */
  locale?: WebsiteLocale;
  /** The character limit a `tooLong` issue is about. */
  limit?: number;
  /** The characters used so far (`tooLong`). */
  used?: number;
  /** The token or the path an issue names. */
  token?: string;
}

/** The server's link rule: a path on this site, or an https address. */
export function hrefProblem(href: string): IssueCode | null {
  const h = href.trim();
  if (!h) return "hrefRequired";
  if (h.length > LINK_MAX) return "hrefTooLong";
  if (h.startsWith("/") && !h.startsWith("//")) return null;
  if (/^https:\/\/[^\s]+$/.test(h)) return null;
  return "hrefInvalid";
}

/**
 * What the server would refuse even for saving a draft: limits, an unknown placeholder, a bad
 * link or path, an end before the start, a priority out of range. Empty = the draft can be saved.
 */
export function saveIssues(d: PromotionDraft): Issue[] {
  const out: Issue[] = [];
  const name = d.name.trim();
  if (!name) out.push({ field: "name", code: "nameRequired" });
  else if (charCount(name) > NAME_MAX)
    out.push({ field: "name", code: "nameTooLong", limit: NAME_MAX, used: charCount(name) });

  for (const l of WEBSITE_LOCALES) {
    const c = d.copy[l];
    for (const f of COPY_FIELDS) {
      const used = charCount(c[f].trim());
      if (used > COPY_LIMITS[f])
        out.push({ field: f, code: "tooLong", locale: l, limit: COPY_LIMITS[f], used });
    }
    for (const t of new Set(placeholdersIn(c.text))) {
      if (!(PLACEHOLDER_NAMES as readonly string[]).includes(t))
        out.push({ field: "text", code: "unknownPlaceholder", locale: l, token: t });
      else if (t === "placesLeft" && d.liveSource === "none")
        out.push({ field: "text", code: "placesLeftNeedsSource", locale: l, token: t });
    }
  }

  if (d.linkHref.trim()) {
    const h = hrefProblem(d.linkHref);
    if (h) out.push({ field: "linkHref", code: h });
  }

  const start = d.startsAt ? fromDubaiInput(d.startsAt) : null;
  const end = d.endsAt ? fromDubaiInput(d.endsAt) : null;
  if (d.startsAt && !start) out.push({ field: "startsAt", code: "startInvalid" });
  if (d.endsAt && !end) out.push({ field: "endsAt", code: "endInvalid" });
  if (start && end && end <= start) out.push({ field: "endsAt", code: "endBeforeStart" });

  const t = d.targets;
  for (const list of [t.groups, t.paths, t.excludePaths]) {
    if (list.length > MAX_TARGETS) out.push({ field: "targets", code: "tooManyPaths" });
    for (const x of list)
      if (normalizePath(x) === null) out.push({ field: "targets", code: "badPath", token: x });
  }
  if (t.mode === "groups" && cleanTargets(t).groups.length === 0)
    out.push({ field: "targets", code: "pickGroup" });
  if (t.mode === "paths" && cleanTargets(t).paths.length === 0)
    out.push({ field: "targets", code: "pickPage" });

  if (!Number.isInteger(d.priority) || d.priority < PRIORITY_MIN || d.priority > PRIORITY_MAX)
    out.push({ field: "priority", code: "priorityRange" });
  return out;
}

export interface Validation {
  /** What blocks even a save. */
  save: Issue[];
  /** What blocks sending it for approval (on top of `save`). */
  submit: Issue[];
  /** Each language's state: empty, partial or complete. */
  locales: Record<WebsiteLocale, LocaleCompleteness>;
  /** Languages with no words at all (a person must choose: write them, or accept English). */
  missing: WebsiteLocale[];
  /** Languages with some words but not all five (always blocks: a started language is whole). */
  partial: WebsiteLocale[];
}

/**
 * The editor's checks. English is needed to submit and a started language must be whole (the
 * server's rule). A language with no words at all also blocks the submit unless the operator
 * accepted the English fallback for it (`blockingMissing`): the board makes that a choice, never a
 * default.
 */
export function validateDraft(d: PromotionDraft): Validation {
  const save = saveIssues(d);
  const locales = {
    en: localeCompleteness(d.copy.en),
    ar: localeCompleteness(d.copy.ar),
    ru: localeCompleteness(d.copy.ru),
  } satisfies Record<WebsiteLocale, LocaleCompleteness>;
  const submit: Issue[] = [];

  // English: every field.
  for (const f of COPY_FIELDS)
    if (!d.copy.en[f].trim()) submit.push({ field: f, code: "required", locale: "en" });
  // A started language: every field.
  for (const l of ["ar", "ru"] as const)
    if (locales[l] === "partial")
      for (const f of COPY_FIELDS)
        if (!d.copy[l][f].trim()) submit.push({ field: f, code: "required", locale: l });

  const href = hrefProblem(d.linkHref);
  if (href) submit.push({ field: "linkHref", code: href });
  if (!d.startsAt) submit.push({ field: "startsAt", code: "startRequired" });

  const missing = WEBSITE_LOCALES.filter((l) => locales[l] === "empty");
  const partial = WEBSITE_LOCALES.filter((l) => locales[l] === "partial");
  return { save, submit, locales, missing, partial };
}

/** Languages that block the submit: empty, not English, and the fallback not accepted. */
export const blockingMissing = (
  v: Validation,
  acceptFallback: readonly WebsiteLocale[],
): WebsiteLocale[] => v.missing.filter((l) => l !== "en" && !acceptFallback.includes(l));

/** True when the draft can go for approval. */
export const canSubmit = (v: Validation, acceptFallback: readonly WebsiteLocale[]): boolean =>
  v.save.length === 0 && v.submit.length === 0 && blockingMissing(v, acceptFallback).length === 0;

/** The issues of one field (and language, for copy fields). */
export const issuesFor = (
  issues: readonly Issue[],
  field: IssueField,
  locale?: WebsiteLocale,
): Issue[] =>
  issues.filter((i) => i.field === field && (locale === undefined || i.locale === locale));

/** A language's words with any empty field copied from English (the board's "Copy English to start"). */
export function copyFromEnglish(d: PromotionDraft, locale: WebsiteLocale): CopyForm {
  const en = d.copy.en;
  const own = d.copy[locale];
  return Object.fromEntries(
    COPY_FIELDS.map((f) => [f, own[f].trim() ? own[f] : en[f]]),
  ) as CopyForm;
}

/* ------------------------------------------------------------------------------------------ */
/* Preview                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** The pages the preview can be drawn on: the ones the promotion names, else the home page. */
export function previewPages(t: PromotionTargets): string[] {
  const named = targetPages(t);
  return named.length ? named : ["/"];
}

export interface PreviewWords {
  tag: string;
  /** The sentence with the real values, or null when nothing is left to show. */
  text: string | null;
  linkLabel: string;
  dismissLabel: string;
}

/** What a visitor reading `locale` would see (English where that language has no sentence yet). */
export function previewWords(
  d: PromotionDraft,
  locale: WebsiteLocale,
  values: Readonly<Record<string, string>>,
): { words: PreviewWords; usedLocale: WebsiteLocale } {
  const own = d.copy[locale];
  const usedLocale: WebsiteLocale = own.text.trim() || locale === "en" ? locale : "en";
  const c = d.copy[usedLocale];
  return {
    usedLocale,
    words: {
      tag: c.tag.trim(),
      text: fillPreview(c.text.trim(), values),
      linkLabel: c.linkLabel.trim(),
      dismissLabel: c.dismissLabel.trim(),
    },
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Targets: adding and removing entries                                                       */
/* ------------------------------------------------------------------------------------------ */

export type AddPathProblem = "badPath" | "duplicate" | "tooMany" | "rootGroup";

/** Adds a typed path (or group root) to a list the way the server will store it. */
export function addPath(
  list: readonly string[],
  raw: string,
  opts: { group?: boolean } = {},
): { list: string[]; added: string | null; problem: AddPathProblem | null } {
  const path = normalizePath(raw);
  const keep = [...list];
  if (path === null) return { list: keep, added: null, problem: "badPath" };
  if (opts.group && path === "/") return { list: keep, added: path, problem: "rootGroup" };
  if (keep.includes(path)) return { list: keep, added: path, problem: "duplicate" };
  if (keep.length >= MAX_TARGETS) return { list: keep, added: path, problem: "tooMany" };
  return { list: [...keep, path], added: path, problem: null };
}

export const removePath = (list: readonly string[], path: string): string[] =>
  list.filter((x) => x !== path);

/* ------------------------------------------------------------------------------------------ */
/* The editor: what it may do, history                                                        */
/* ------------------------------------------------------------------------------------------ */

/**
 * How the editor opens: a new record, a draft (or a rejected one, which becomes a draft when
 * saved), a live / scheduled / paused / ended one (saving makes a draft revision), one waiting
 * for approval (not editable), or read only (no `website` capability, said by the server).
 */
export type EditorMode = "new" | "draft" | "revision" | "waiting" | "readOnly";

export function editorMode(p: WebsitePromotion | null, canEdit: boolean): EditorMode {
  if (p === null) return canEdit ? "new" : "readOnly";
  if (!canEdit) return "readOnly";
  if (p.state === "submitted") return "waiting";
  if (p.state === "draft" || p.state === "rejected") return "draft";
  return "revision";
}

export type HistoryKind =
  | "created"
  | "edited"
  | "submitted"
  | "approved"
  | "rejected"
  | "paused"
  | "resumed"
  | "ended"
  | "superseded"
  | "other";

/** The server writes `submit`, `approve`... for a move and `created`, `edited`, `revision_edited` for a save. */
export function historyKind(action: string): HistoryKind {
  switch (action) {
    case "created":
      return "created";
    case "edited":
    case "revision_edited":
      return "edited";
    case "submit":
      return "submitted";
    case "approve":
      return "approved";
    case "reject":
      return "rejected";
    case "pause":
      return "paused";
    case "resume":
      return "resumed";
    case "end":
      return "ended";
    case "superseded":
      return "superseded";
    default:
      return "other";
  }
}

export const HISTORY_TONE: Readonly<
  Record<HistoryKind, "default" | "success" | "warning" | "danger">
> = {
  created: "default",
  edited: "default",
  submitted: "warning",
  approved: "success",
  rejected: "danger",
  paused: "default",
  resumed: "success",
  ended: "default",
  superseded: "default",
  other: "default",
};

/** The wire's field names as the editor's field words (a key of the strings), unknown ones dropped. */
export const HISTORY_FIELD_KEY = {
  name: "fieldName",
  kind: "fieldKind",
  copy: "fieldCopy",
  linkHref: "fieldLinkHrefName",
  targets: "fieldTargets",
  priority: "fieldPriority",
  startsAt: "fieldStartsAt",
  endsAt: "fieldEndsAt",
  liveSource: "fieldLiveSource",
  offerKey: "fieldOfferKey",
} as const;

export type HistoryFieldKey = (typeof HISTORY_FIELD_KEY)[keyof typeof HISTORY_FIELD_KEY];

export function historyFields(fields: readonly string[]): HistoryFieldKey[] {
  const out: HistoryFieldKey[] = [];
  for (const f of fields) {
    const k = (HISTORY_FIELD_KEY as Record<string, HistoryFieldKey | undefined>)[f];
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/* ------------------------------------------------------------------------------------------ */
/* The submit dialog: what the approver will see changed                                      */
/* ------------------------------------------------------------------------------------------ */

export interface SubmitChecklist {
  /** No live version to compare with: everything is new. */
  isNew: boolean;
  /** Languages whose five fields differ from the live version (or hold words, for a new one). */
  wordsChanged: WebsiteLocale[];
  /** Languages that are complete. */
  languagesComplete: WebsiteLocale[];
  /** The other things that differ, as short ids. */
  changed: ("dates" | "pages" | "priority" | "link" | "kind" | "name" | "liveNumber")[];
}

const copyKey = (c: CopyForm): string => COPY_FIELDS.map((f) => c[f].trim()).join("\u0001");

/** Compares the draft with the version it replaces (`base`, null for a new promotion). */
export function submitChecklist(
  base: WebsitePromotion | null,
  draft: PromotionDraft,
): SubmitChecklist {
  const b = base ? draftFromPromotion(base) : null;
  const wordsChanged = WEBSITE_LOCALES.filter((l) => {
    const now = copyKey(draft.copy[l]);
    if (!b) return localeCompleteness(draft.copy[l]) !== "empty";
    return copyKey(b.copy[l]) !== now;
  });
  const changed: SubmitChecklist["changed"] = [];
  if (b) {
    if (b.startsAt !== draft.startsAt || b.endsAt !== draft.endsAt) changed.push("dates");
    if (JSON.stringify(cleanTargets(b.targets)) !== JSON.stringify(cleanTargets(draft.targets)))
      changed.push("pages");
    if (b.priority !== draft.priority) changed.push("priority");
    if (b.linkHref.trim() !== draft.linkHref.trim()) changed.push("link");
    if (b.kind !== draft.kind) changed.push("kind");
    if (b.name.trim() !== draft.name.trim()) changed.push("name");
    if (b.liveSource !== draft.liveSource) changed.push("liveNumber");
  }
  return {
    isNew: b === null,
    wordsChanged,
    languagesComplete: WEBSITE_LOCALES.filter(
      (l) => localeCompleteness(draft.copy[l]) === "complete",
    ),
    changed,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Preview: which words the drawn page shows                                                  */
/* ------------------------------------------------------------------------------------------ */

/** On a phone the bar shows the tag and the link only (the board's note). */
export interface PhoneWords {
  tag: string;
  linkLabel: string;
}

export const phoneWords = (w: PreviewWords): PhoneWords => ({ tag: w.tag, linkLabel: w.linkLabel });

/** The page title the drawn page uses: the last path segment, upper case, "HOME" for the root. */
export function pageLabel(path: string, home = "/"): string {
  if (path === "/" || path === "") return home;
  const last = path.split("/").filter(Boolean).pop() ?? path;
  return last.replace(/[-_]+/g, " ");
}
