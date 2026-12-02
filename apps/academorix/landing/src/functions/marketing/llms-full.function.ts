/**
 * `/llms-full.txt` (SEO-T13, GEO audit A6): `/llms.txt` followed by the words of every public page,
 * one block per page, for an assistant that wants the site in one read (llmstxt.org). Dependency-free.
 *
 * Like `/llms.txt` it only arranges what the site already renders: the text of a page is read from
 * its own sections by key (titles, ledes, bodies, questions and answers, list lines), so a page that
 * is rewritten reads the same here, and nothing is written in this file that a page does not say.
 * No images, links, ids or settings; nothing personal.
 */
import { llmsTxt, type FactsLabels, type SiteFacts } from "./llms.function";

/** Keys whose string value is a sentence of the page. */
const TEXT_KEYS = new Set([
  "eyebrow",
  "title",
  "lede",
  "body",
  "text",
  "summary",
  "caption",
  "q",
  "a",
  "never",
  "note",
]);
/** Keys whose array of plain strings is a list of lines of the page. */
const LIST_KEYS = new Set(["checks", "specs", "chips", "points", "bullets", "items"]);
/** Never read: pictures, SEO and settings are not the page's words. */
const SKIP_KEYS = new Set(["seo", "shot", "shots", "photo", "image", "icon", "frame", "settings"]);

/**
 * A feature the site marks "Beta" or "Coming" is never quoted as a plain fact: the first line of the
 * item or section that carries the status gets the site's own word after it (the lead's rule: claim
 * only what is built).
 */
const STATUS_WORD: Readonly<Record<string, string>> = { beta: "Beta", coming: "Coming" };

/** One line of text: collapsed whitespace. */
const line = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The words of a page's sections, in reading order, without repeats of the line just before. */
export function pageText(sections: unknown, limit = 400): string[] {
  const out: string[] = [];
  const add = (s: unknown) => {
    if (typeof s !== "string") return;
    const t = line(s);
    if (t.length >= 2 && out[out.length - 1] !== t && out.length < limit) out.push(t);
  };
  const walk = (node: unknown, depth: number) => {
    if (depth > 12 || out.length >= limit) return;
    if (Array.isArray(node)) {
      for (const n of node) walk(n, depth + 1);
      return;
    }
    if (!node || typeof node !== "object") return;
    const status = (node as { status?: unknown }).status;
    const word = typeof status === "string" ? STATUS_WORD[status] : undefined;
    const first = out.length;
    for (const [k, v] of Object.entries(node)) {
      if (SKIP_KEYS.has(k)) continue;
      if (typeof v === "string") {
        if (TEXT_KEYS.has(k)) add(v);
      } else if (Array.isArray(v) && LIST_KEYS.has(k) && v.every((x) => typeof x === "string")) {
        for (const x of v) add(x);
      } else {
        walk(v, depth + 1);
      }
    }
    if (word && out.length > first) out[first] = `${out[first]} (${word})`;
  };
  walk(sections, 0);
  return out;
}

export interface FullPage {
  title: string;
  url: string;
  description?: string;
  text: readonly string[];
}

/** The `/llms-full.txt` body: the `/llms.txt` text, then a block per page. */
export function llmsFullTxt(f: SiteFacts, labels: FactsLabels, pages: readonly FullPage[]): string {
  const blocks = pages
    .filter((p) => p.text.length)
    .map((p) =>
      [
        `## ${line(p.title)}`,
        "",
        p.url,
        "",
        ...(p.description ? [line(p.description), ""] : []),
        ...p.text.map((t) => `- ${t}`),
      ].join("\n"),
    );
  return [llmsTxt(f, labels).trimEnd(), "", "# The pages in full", "", ...blocks]
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()
    .concat("\n");
}
