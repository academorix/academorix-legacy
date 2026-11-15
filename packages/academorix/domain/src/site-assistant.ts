// ───────────── the Assistant in the Website editor (decision 06-K, canvas EditorAssistant) ─────────────
//
// "Draft this section" and "Draft a translation": Academorix AI writes a draft that a person
// reviews. Nothing it writes is ever published by itself:
//
// - a section draft is put into the section by the editor ("Put it in the section"); while the
//   section's text is still exactly the AI's words, publishing leaves that section off the live
//   site (`withoutUnapprovedAiDrafts`). Editing the text or approving it lifts that.
// - a translation draft stays beside the page until someone approves it; only then are its texts
//   written into the draft document (`setSiteText`), so an unapproved translation never reaches a
//   publish at all.
//
// The model only ever sees the academy's own public website words (the page, its sections, the
// public names the academy typed for chosen records). Never a child, a family, a message or any
// record's internal name: the server builds the facts from the website document alone.
//
// Pure: no I/O. The server (marketing `site-assistant.ts`) and the console share it.

import { SITE_LOCALES, type SiteLocale, type SiteText } from "./site";
import type { SiteDocumentV2, SiteSectionKindV2, SiteSectionV2 } from "./site-v2";

export const SITE_ASSISTANT_LIMITS = {
  /** What the person asks for, in characters. */
  ask: 500,
  /** One drafted text, in characters (a section's prose field). */
  draft: 2000,
  /** Texts in one translation draft (a page). */
  translationTexts: 80,
  /** Open drafts listed for the editor. */
  listed: 100,
} as const;

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteAssistantDraftKind = "section" | "translation";
/**
 * open       written by the Assistant, not used yet
 * placed     a section draft the editor put into the section (still the AI's words)
 * approved   a person approved it (a section draft: published like any text; a translation:
 *            its texts were written into the draft)
 * discarded  thrown away
 */
export type SiteAssistantDraftStatus = "open" | "placed" | "approved" | "discarded";

export const SITE_ASSISTANT_DRAFT_STATUSES = [
  "open",
  "placed",
  "approved",
  "discarded",
] as const satisfies readonly SiteAssistantDraftStatus[];

/**
 * The prose field "Draft this section" writes, per kind. Kinds without one (numbers, faq, the
 * reviews, contact, events, schedule, trials, branches) are not drafted: their words are lists the
 * academy states itself, or records read live.
 */
const DRAFT_FIELD: Partial<Record<SiteSectionKindV2, string>> = {
  text: "body",
  hero: "subtitle",
  cta: "body",
  features: "intro",
  gallery: "intro",
  programmes: "intro",
  coaches: "intro",
  fees: "note",
};

/** The field a section draft writes, or null when the kind has none. */
export const siteDraftField = (kind: SiteSectionKindV2): string | null => DRAFT_FIELD[kind] ?? null;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** A per-language text: an object whose keys are site languages and whose values are strings. */
export function isSiteText(v: unknown): v is SiteText {
  if (!isPlainObject(v)) return false;
  const keys = Object.keys(v);
  return (
    keys.length > 0 &&
    keys.every((k) => (SITE_LOCALES as readonly string[]).includes(k) && typeof v[k] === "string")
  );
}

/** Parts of a section never translated or drafted: pictures, who recorded a permission, refs. */
const SKIPPED = new Set(["image", "permission", "ref", "id", "kind", "href", "items"]);

export interface SiteTextAt {
  /** "title", "body", "cta.label", "items.2.answer". */
  path: string;
  text: SiteText;
}

/** Fields in the order a visitor reads them; any other field follows, alphabetically. */
const READING_ORDER = [
  "eyebrow",
  "title",
  "subtitle",
  "heading",
  "intro",
  "body",
  "text",
  "note",
  "question",
  "answer",
  "label",
  "value",
];
const rank = (k: string) => {
  const i = READING_ORDER.indexOf(k);
  return i < 0 ? READING_ORDER.length : i;
};
/**
 * An object's entries in reading order. Stored documents come back from jsonb with their keys
 * reordered, so the order never depends on how the object was written.
 */
const inReadingOrder = (o: Record<string, unknown>) =>
  Object.entries(o).sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));

/**
 * Every per-language text of a section, in reading order: its own fields, its buttons' labels,
 * then each item's texts. Pictures and recorded permissions are skipped.
 */
export function siteTextsOf(section: SiteSectionV2): SiteTextAt[] {
  const out: SiteTextAt[] = [];
  const walk = (o: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of inReadingOrder(o)) {
      if (SKIPPED.has(k)) continue;
      if (isSiteText(v)) out.push({ path: `${prefix}${k}`, text: v });
      else if (isPlainObject(v) && !prefix) walk(v, `${k}.`);
    }
  };
  const s = section as unknown as Record<string, unknown>;
  walk(s, "");
  const items = s["items"];
  if (Array.isArray(items))
    items.forEach((it, i) => {
      if (isPlainObject(it))
        for (const [k, v] of inReadingOrder(it)) {
          if (SKIPPED.has(k)) continue;
          if (isSiteText(v)) out.push({ path: `items.${i}.${k}`, text: v });
        }
    });
  return out;
}

/** The text at a path ("items.2.answer") in one language, or "" when there is none. */
export function siteTextAt(section: SiteSectionV2, path: string, locale: SiteLocale): string {
  let cur: unknown = section;
  for (const part of path.split(".")) {
    if (Array.isArray(cur)) cur = cur[Number(part)];
    else if (isPlainObject(cur)) cur = cur[part];
    else return "";
  }
  return isPlainObject(cur) && typeof cur[locale] === "string" ? (cur[locale] as string) : "";
}

const PATH = /^(?:[a-z][A-Za-z]{0,30})(?:\.(?:\d{1,3}|[a-z][A-Za-z]{0,30})){0,2}$/;

/** A path `setSiteText` accepts: up to three parts, letters and item numbers only. */
export const isSiteTextPath = (p: string): boolean =>
  PATH.test(p) && !p.split(".").some((x) => SKIPPED.has(x) && x !== "items");

/**
 * The section with one language of one text set (pure; the other languages stay). A path that
 * does not lead to a text the section already has (or a missing optional field at the top) is a
 * no-op: the Assistant never adds structure, only words.
 */
export function setSiteText(
  section: SiteSectionV2,
  path: string,
  locale: SiteLocale,
  text: string,
): SiteSectionV2 {
  if (!isSiteTextPath(path)) return section;
  const parts = path.split(".");
  const set = (node: unknown, i: number): unknown => {
    const key = parts[i]!;
    if (i === parts.length - 1) {
      if (!isPlainObject(node)) return node;
      const cur = node[key];
      if (cur !== undefined && cur !== null && !isSiteText(cur) && !isPlainObject(cur)) return node;
      return { ...node, [key]: { ...(cur as SiteText | undefined), [locale]: text } };
    }
    if (Array.isArray(node)) {
      const at = Number(key);
      if (!Number.isInteger(at) || at < 0 || at >= node.length) return node;
      return node.map((x, j) => (j === at ? set(x, i + 1) : x));
    }
    if (!isPlainObject(node) || node[key] === undefined || node[key] === null) return node;
    return { ...node, [key]: set(node[key], i + 1) };
  };
  return set(section, 0) as SiteSectionV2;
}

/** Words compared as typed, with runs of spaces folded and the ends trimmed. */
export const sameWords = (a: string, b: string): boolean =>
  a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** One section draft that was put into its section and not approved yet. */
export interface SitePlacedAiDraft {
  sectionId: string;
  /** The field it wrote (`siteDraftField`). */
  field: string;
  locale: SiteLocale;
  /** The AI's words as they were put in. */
  text: string;
}

/**
 * The sections still showing an unapproved AI draft: the field still holds exactly the AI's
 * words. A person who edited the text has made it theirs.
 */
export function unapprovedAiSections(
  doc: SiteDocumentV2,
  placed: readonly SitePlacedAiDraft[],
): { pageId: string; sectionId: string }[] {
  const out: { pageId: string; sectionId: string }[] = [];
  for (const p of doc.pages)
    for (const s of p.sections) {
      const mine = placed.filter((d) => d.sectionId === s.id);
      if (mine.some((d) => d.text && sameWords(siteTextAt(s, d.field, d.locale), d.text)))
        out.push({ pageId: p.id, sectionId: s.id });
    }
  return out;
}

/**
 * The document that may go live: every section still showing an unapproved AI draft is left
 * out (pure). Publish calls this; the draft keeps the section.
 */
export function withoutUnapprovedAiDrafts(
  doc: SiteDocumentV2,
  placed: readonly SitePlacedAiDraft[],
): SiteDocumentV2 {
  if (!placed.length) return doc;
  const drop = new Set(unapprovedAiSections(doc, placed).map((x) => x.sectionId));
  if (!drop.size) return doc;
  return {
    ...doc,
    pages: doc.pages.map((p) => ({ ...p, sections: p.sections.filter((s) => !drop.has(s.id)) })),
  };
}

export type SiteWordDiffPart = { kind: "same" | "old" | "new"; text: string };

/**
 * A word-level difference between two texts (longest common subsequence over words, whitespace
 * kept with the word before it), for the translation draft's "Redrafted" rows.
 */
export function siteWordDiff(before: string, after: string): SiteWordDiffPart[] {
  const a = before.split(/(?<=\s)/);
  const b = after.split(/(?<=\s)/);
  if (a.length * b.length > 250_000) return [{ kind: "new", text: after }];
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i]![j] =
        a[i]!.trim() === b[j]!.trim()
          ? lcs[i + 1]![j + 1]! + 1
          : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const out: SiteWordDiffPart[] = [];
  const push = (kind: SiteWordDiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i]!.trim() === b[j]!.trim()) {
      push("same", b[j]!);
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) push("old", a[i++]!);
    else push("new", b[j++]!);
  }
  while (i < n) push("old", a[i++]!);
  while (j < m) push("new", b[j++]!);
  return out;
}

// --- the wire (server ↔ console) ------------------------------------------------------------------

/** What a section draft was made from (the "Made from your … page" line). Counts and names only. */
export interface SiteAssistantMadeFrom {
  /** The page's title in the editor's language. */
  page: string;
  /** Chosen programmes on that page. */
  programmes: number;
  /** Public names of the branches the site shows (the academy's own words). */
  places: string[];
}

/** One text of a translation draft. */
export interface SiteTranslationItem {
  sectionId: string;
  /** `SiteTextAt.path`. */
  path: string;
  /** The text in the site's main language when it was drafted. */
  source: string;
  /** The drafted translation. */
  draft: string;
  /** When this text was redrafted because its source changed: the earlier source and draft. */
  previousSource: string | null;
  previousDraft: string | null;
}

export interface SiteAssistantDraftWire {
  /** `sad_…` */
  id: string;
  kind: SiteAssistantDraftKind;
  status: SiteAssistantDraftStatus;
  pageId: string;
  /** The section a section draft is for; null for a translation. */
  sectionId: string | null;
  /** The language written: the editor's language for a section draft, the target for a translation. */
  locale: SiteLocale;
  /** What was asked (a section draft); "" for a translation. */
  ask: string;
  /** The field a section draft writes; null for a translation. */
  field: string | null;
  /** A section draft's words; "" for a translation. */
  text: string;
  madeFrom: SiteAssistantMadeFrom | null;
  /** A translation's texts; [] for a section draft. */
  items: SiteTranslationItem[];
  /** When someone recorded the native read (Arabic and Russian translations); null until then. */
  nativeReadAt: string | null;
  /** Credits the draft used (from the AI ledger). */
  credits: number;
  createdAt: string;
  /** Who asked (the name as identity has it now; never stored); null when unknown. */
  createdBy: string | null;
  createdById: string;
  approvedAt: string | null;
}

export interface SiteAssistantDraftListWire {
  drafts: SiteAssistantDraftWire[];
}
