import type {
  WebsiteHeaderLabels,
  WebsiteStructure,
  WebsiteStructureEdit,
  WebsiteStructureGroup,
  WebsiteStructurePage,
  WebsiteStructureProblem,
  WebsiteStructureTopic,
} from "@academorix/api";

/*
 * Ops > Website > Structure (pure): searching the site map, turning a drag or a move into the
 * server's edits, editing a page's bar topics, and reading where a link problem sits.
 */

/* ------------------------------------------------------------------------------------------ */
/* Searching and flattening                                                                   */
/* ------------------------------------------------------------------------------------------ */

const fold = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export const pageMatches = (p: WebsiteStructurePage, query: string): boolean => {
  const q = fold(query.trim());
  if (!q) return true;
  return fold(p.name).includes(q) || fold(p.href).includes(q);
};

/** The groups with only the pages that match; a group with none left is dropped while searching. */
export function filterGroups(
  groups: readonly WebsiteStructureGroup[],
  query: string,
): WebsiteStructureGroup[] {
  if (!query.trim()) return [...groups];
  return groups
    .map((g) => ({ ...g, pages: g.pages.filter((p) => pageMatches(p, query)) }))
    .filter((g) => g.pages.length > 0);
}

export interface FlatPage {
  page: WebsiteStructurePage;
  groupKey: string;
  groupLabel: string;
}

export const flatPages = (groups: readonly WebsiteStructureGroup[]): FlatPage[] =>
  groups.flatMap((g) => g.pages.map((page) => ({ page, groupKey: g.key, groupLabel: g.label })));

export const pageCount = (groups: readonly WebsiteStructureGroup[]): number =>
  groups.reduce((n, g) => n + g.pages.length, 0);

/** The first `max` topics' labels and how many more there are (the "+5" chip). */
export function topicChips(
  topics: readonly WebsiteStructureTopic[],
  max = 3,
): { shown: WebsiteStructureTopic[]; more: number } {
  return { shown: topics.slice(0, max), more: Math.max(0, topics.length - max) };
}

/* ------------------------------------------------------------------------------------------ */
/* Moving a page                                                                              */
/* ------------------------------------------------------------------------------------------ */

/** A move inside one group, from the order the grid reports (`reorderedHrefs`). */
export function moveWithinGroup(
  groupKey: string,
  reorderedHrefs: readonly string[],
  movedHref: string,
): WebsiteStructureEdit | null {
  const i = reorderedHrefs.indexOf(movedHref);
  if (i < 0) return null;
  return {
    op: "move",
    href: movedHref,
    menu: groupKey,
    after: i === 0 ? null : (reorderedHrefs[i - 1] ?? null),
  };
}

/** One step up (-1) or down (+1) inside a group; null at the ends. */
export function moveStep(
  group: Pick<WebsiteStructureGroup, "key" | "pages">,
  href: string,
  step: -1 | 1,
): WebsiteStructureEdit | null {
  const hrefs = group.pages.map((p) => p.href);
  const from = hrefs.indexOf(href);
  const to = from + step;
  if (from < 0 || to < 0 || to >= hrefs.length) return null;
  const next = [...hrefs];
  next.splice(from, 1);
  next.splice(to, 0, href);
  return moveWithinGroup(group.key, next, href);
}

/** Into another group, as its last page. */
export function moveToGroup(
  target: Pick<WebsiteStructureGroup, "key" | "pages">,
  href: string,
): WebsiteStructureEdit {
  const last = target.pages.filter((p) => p.href !== href).at(-1);
  return { op: "move", href, menu: target.key, after: last?.href ?? null };
}

/** The order after a move, for the sentence under a drag ("Move Payments to Product, after ..."). */
export function afterWhom(
  group: Pick<WebsiteStructureGroup, "pages">,
  href: string,
  after: string | null,
): { name: string; after: string | null } | null {
  const page = group.pages.find((p) => p.href === href);
  if (!page) return null;
  const prev = after ? group.pages.find((p) => p.href === after) : null;
  return { name: page.name, after: prev?.name ?? null };
}

/* ------------------------------------------------------------------------------------------ */
/* Editing bar topics                                                                         */
/* ------------------------------------------------------------------------------------------ */

export interface TopicDraft {
  /** A stable key for the list while editing (never sent). */
  key: string;
  label: string;
  /** `#anchor` on the page or a path: both typed here, the wire has two fields. */
  target: string;
  coming: boolean;
}

let topicCounter = 0;
export const newTopicKey = (): string => `t${(topicCounter += 1)}`;

/** The wire topic as the drawer edits it: one target field (`#id` or a path). */
export function toDraft(t: WebsiteStructureTopic): TopicDraft {
  return {
    key: newTopicKey(),
    label: t.label,
    target: t.href ? t.href : t.id ? `#${t.id}` : "",
    coming: t.coming,
  };
}

/** The drawer's topic back to the wire: `#x` is an anchor, anything else a page. */
export function fromDraft(d: TopicDraft): WebsiteStructureTopic {
  const target = d.target.trim();
  if (target.startsWith("#")) {
    return { label: d.label.trim(), id: target.slice(1) || null, href: null, coming: d.coming };
  }
  return { label: d.label.trim(), id: null, href: target || null, coming: d.coming };
}

export type TopicProblem = "label" | "target";

/** What is wrong with a topic: a label is required, and so is something to go to (unless coming). */
export function topicProblems(d: TopicDraft): TopicProblem[] {
  const out: TopicProblem[] = [];
  if (!d.label.trim()) out.push("label");
  const target = d.target.trim();
  if (!d.coming && !target) out.push("target");
  if (target && !(target.startsWith("#") ? target.length > 1 : target.startsWith("/"))) {
    out.push("target");
  }
  return out;
}

export const draftsValid = (drafts: readonly TopicDraft[]): boolean =>
  drafts.every((d) => topicProblems(d).length === 0);

export function reorderDrafts(
  drafts: readonly TopicDraft[],
  key: string,
  step: -1 | 1,
): TopicDraft[] {
  const i = drafts.findIndex((d) => d.key === key);
  const j = i + step;
  if (i < 0 || j < 0 || j >= drafts.length) return [...drafts];
  const next = [...drafts];
  const [item] = next.splice(i, 1);
  if (item) next.splice(j, 0, item);
  return next;
}

/** The topics edit, or null when nothing changed from the page's own list. */
export function topicsEdit(
  page: Pick<WebsiteStructurePage, "href" | "topics">,
  drafts: readonly TopicDraft[],
): WebsiteStructureEdit | null {
  const next = drafts.map(fromDraft);
  const same =
    next.length === page.topics.length &&
    next.every((t, i) => {
      const o = page.topics[i];
      return (
        o && o.label === t.label && o.id === t.id && o.href === t.href && o.coming === t.coming
      );
    });
  return same ? null : { op: "set_topics", href: page.href, topics: next };
}

/** The header button edit, or null when it did not change. */
export function headerEdit(
  page: Pick<WebsiteStructurePage, "href" | "headerCta">,
  labels: WebsiteHeaderLabels,
  goesTo: string,
): WebsiteStructureEdit | null {
  const clean: WebsiteHeaderLabels = {
    en: labels.en?.trim() || null,
    ar: labels.ar?.trim() || null,
    ru: labels.ru?.trim() || null,
  };
  const target = goesTo.trim() || null;
  const cur = page.headerCta;
  if (
    cur &&
    cur.labels.en === clean.en &&
    cur.labels.ar === clean.ar &&
    cur.labels.ru === clean.ru &&
    (cur.href ?? null) === target
  ) {
    return null;
  }
  if (!cur && !clean.en && !clean.ar && !clean.ru && !target) return null;
  return { op: "set_header_cta", href: page.href, labels: clean, goesTo: target };
}

/** A header button's target must be a site path (with an optional anchor) or an https address. */
export const goesToValid = (value: string): boolean => {
  const v = value.trim();
  return v === "" || v.startsWith("/") || v.startsWith("https://");
};

/* ------------------------------------------------------------------------------------------ */
/* Link problems                                                                              */
/* ------------------------------------------------------------------------------------------ */

export type ProblemWhere =
  | { kind: "menu"; ref: string }
  | { kind: "bar"; ref: string }
  | { kind: "footer"; ref: null }
  | { kind: "cta"; ref: string | null }
  | { kind: "other"; ref: string };

/** `menu:sports` · `bar:/product/schedule` · `footer` · `cta` · `cta:/enterprise`. */
export function parseWhere(where: string): ProblemWhere {
  const [kind, ...rest] = where.split(":");
  const ref = rest.join(":");
  if (kind === "menu" && ref) return { kind: "menu", ref };
  if (kind === "bar" && ref) return { kind: "bar", ref };
  if (kind === "footer") return { kind: "footer", ref: null };
  if (kind === "cta") return { kind: "cta", ref: ref || null };
  return { kind: "other", ref: where };
}

export const blockingProblems = (
  problems: readonly WebsiteStructureProblem[],
): WebsiteStructureProblem[] => problems.filter((p) => p.blocking);

/** Problems found on one page's own bar and header button. */
export const problemsOfPage = (
  problems: readonly WebsiteStructureProblem[],
  href: string,
): WebsiteStructureProblem[] =>
  problems.filter((p) => {
    const w = parseWhere(p.where);
    return (w.kind === "bar" || w.kind === "cta") && w.ref === href;
  });

/** Whether the publish button is on: something waits, nothing blocks, and the operator may. */
export const canPublishStructure = (s: WebsiteStructure, canEdit: boolean): boolean =>
  canEdit && s.hasDraft && blockingProblems(s.check.problems).length === 0;
