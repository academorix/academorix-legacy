/**
 * The library area's data helpers: the `libraryKit` of `/resources` (covers, words and each
 * document's extras), the library documents by slug, and what a document's Portable Text says
 * about itself (its sections, a playbook's steps and tasks, the templates its steps link to).
 * No words live here.
 */
import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import {
  getLibrary,
  getPage,
  type LibraryCover,
  type LibraryDoc,
  type LibraryKitSection,
  type PostDoc,
  type RichBlock,
  type RichText,
  type TemplateDoc,
} from "@/src/constants/marketing/content";
import {
  HELP_CENTRE_URL,
  helpCentreLanguage,
} from "@/src/constants/marketing/content/collections.constant";
import { fill } from "@/src/constants/marketing/copy.constant";

/** The kit on a document's sections (the hub page carries it). */
export function kitOf(sections: readonly { _type: string }[] | undefined) {
  return (sections?.find((s) => s._type === "libraryKit") ?? null) as LibraryKitSection | null;
}

/** The kit of `/resources` in `locale` (the entry and changelog pages read it from there). */
export async function loadKit(locale: Locale): Promise<LibraryKitSection | null> {
  const hub = await getPage("page", "resources", locale);
  return kitOf(hub?.sections);
}

/** The `/resources` page itself (its newsletter and closing band close the entry pages too). */
export async function loadHub(locale: Locale) {
  return getPage("page", "resources", locale);
}

export function coverOf(kit: LibraryKitSection | null, slug: string): LibraryCover | undefined {
  return kit?.covers.find((c) => c.slug === slug);
}

/** Every post, guide and template, by slug (the cards of a page come from here). */
export async function libraryIndex(locale: Locale): Promise<Map<string, LibraryDoc>> {
  const [posts, templates] = await Promise.all([
    getLibrary("post", locale),
    getLibrary("template", locale),
  ]);
  return new Map(
    [...(posts as LibraryDoc[]), ...(templates as LibraryDoc[])].map((d) => [d.slug, d]),
  );
}

/**
 * A page of the Help Centre in the visitor's language (`path` inside it, "" for its home), or in
 * English when the Help Centre does not serve that language (`helpCentreLanguage`).
 */
export function helpHref(locale: Locale, path = ""): string {
  return `${HELP_CENTRE_URL}/${helpCentreLanguage(locale)}${path}`;
}

/** What kind a card is on the hub's filters. */
export type HubKind = "articles" | "playbooks" | "templates" | "whats-new";

export function kindOf(doc: LibraryDoc): HubKind {
  if (doc._type === "template") return "templates";
  if (doc._type === "changelogEntry") return "whats-new";
  return doc._type === "post" && doc.kind === "guide" ? "playbooks" : "articles";
}

/* ---------------------------------------------------------------- Portable Text, read */

const plain = (b: RichBlock) => b.children.map((c) => c.text).join("");

/** A heading's anchor: its position, stable across languages (the keys are positional). */
export const sectionId = (i: number) => `s${i + 1}`;

/** The document as an intro and its sections, one per `h2`. */
export function splitSections(body: RichText) {
  const intro: RichBlock[] = [];
  const sections: { heading: string; blocks: RichBlock[] }[] = [];
  for (const b of body) {
    if (b.style === "h2") sections.push({ heading: plain(b), blocks: [] });
    else (sections.at(-1)?.blocks ?? intro).push(b);
  }
  return { intro, sections };
}

/** About how many words, for the time left to read. */
export function wordCount(body: RichText): number {
  return body.reduce((n, b) => n + plain(b).split(/\s+/).filter(Boolean).length, 0);
}

/** One step of a playbook: its heading split into kicker and title, its words and its tasks. */
export interface PlaybookStep {
  id: string;
  /** "Week 6", or the step's number when the heading names none. */
  kicker: string;
  title: string;
  /** Paragraphs under the heading. */
  body: RichBlock[];
  /** List items under the heading: the ticks. */
  tasks: RichBlock[];
  /** Templates the step's tasks link to, by slug. */
  templates: string[];
}

const TEMPLATE_LINK = /^\/resources\/templates\/([a-z0-9-]+)/;

/** Templates a run of blocks links to, in order, each once. */
export function linkedTemplates(blocks: readonly RichBlock[]): string[] {
  const out: string[] = [];
  for (const b of blocks)
    for (const m of b.markDefs) {
      const slug = TEMPLATE_LINK.exec(m.href)?.[1];
      if (slug && !out.includes(slug)) out.push(slug);
    }
  return out;
}

/** A guide as playbook steps: each `h2` a step, its list items the tasks. */
export function playbookSteps(
  doc: PostDoc,
  stepN: string,
): {
  intro: RichBlock[];
  steps: PlaybookStep[];
  outro: RichBlock[];
} {
  const { intro, sections } = splitSections(doc.body);
  let outro: RichBlock[] = [];
  const steps = sections.map((s, i) => {
    // "Week 6: fix the dates" → "Week 6" over "Fix the dates"; "1. Welcome" → "Step 1" over "Welcome".
    const colon = /^([^:]{1,24}):\s*(.+)$/.exec(s.heading);
    const numbered = /^(\d+)\.\s+(.+)$/.exec(s.heading);
    const kicker = colon ? colon[1]! : fill(stepN, { n: numbered ? Number(numbered[1]) : i + 1 });
    const raw = colon ? colon[2]! : numbered ? numbered[2]! : s.heading;
    const title = raw.charAt(0).toLocaleUpperCase() + raw.slice(1);
    const tasks = s.blocks.filter((b) => b.listItem);
    // Paragraphs after the last step's list close the playbook (they are not part of the step).
    const lastList = s.blocks.findLastIndex((b) => b.listItem);
    const isLast = i === sections.length - 1;
    const body = s.blocks.filter(
      (b, j) => !b.listItem && (!isLast || lastList < 0 || j < lastList),
    );
    if (isLast && lastList >= 0) outro = s.blocks.slice(lastList + 1).filter((b) => !b.listItem);
    return {
      id: sectionId(i),
      kicker,
      title,
      body,
      tasks,
      templates: linkedTemplates(tasks),
    };
  });
  return { intro, steps, outro };
}

/** How many tasks a guide has (the playbook's ticks). */
export function taskCount(doc: PostDoc): number {
  return doc.body.filter((b) => b.listItem).length;
}

/** A template's pages in words ("3 pages", "1 page"). */
export function pagesLabel(kit: LibraryKitSection, pages: number): string {
  return pages === 1 ? kit.words.onePage : fill(kit.words.pages, { count: pages });
}

/** Where a library document lives on the site, in `locale`. */
export function hrefOf(path: string, locale: Locale): string {
  return localePath(path, locale);
}

export type { TemplateDoc };
