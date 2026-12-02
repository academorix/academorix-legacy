// The Help Centre articles (apps/academorix/docs/src/content/docs, help.academorix.com) as `HelpArticle`s for
// the assistant's help corpus, in the Help Centre's own reading order (each folder's meta.json
// `pages`). English reads `<name>.mdx`; Arabic and Russian read only `<name>.ar.mdx` /
// `<name>.ru.mdx`: an untranslated article stands in English on the site but stays out of that
// language's corpus. An article with `assistant: false` in its frontmatter stays out of every
// corpus (one that is mostly special-category, which the output checks would strip to fragments).
// Used by help-corpus-gen.ts and academorix/assistant/src/__tests__/help-corpus.test.ts.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import type {
  HelpArticle,
  HelpLocale,
} from "../academorix/assistant/src/modules/help/functions/help-corpus-build.function";

/** The Help Centre's content folder, from the repository root. */
export const HELP_ARTICLES_DIR = "apps/academorix/docs/src/content/docs";

/** Where the articles are published (the production Help Centre). */
export const HELP_CENTRE_URL = "https://help.academorix.com";

interface Frontmatter {
  title?: string;
  description?: string;
  /** `false` keeps an article out of the assistant's corpus (it stays on the Help Centre). */
  assistant?: string;
}

/** `---` frontmatter (flat `key: value` lines) and the body after it. */
export function splitFrontmatter(source: string): { data: Frontmatter; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!m) return { data: {}, body: source };
  const data: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) data[kv[1]!] = kv[2]!.replace(/^(["'])(.*)\1$/, "$2").trim();
  }
  return { data, body: source.slice(m[0].length) };
}

/** The entries of one folder in reading order: meta.json `pages` first, then the rest by name. */
function ordered(dir: string): string[] {
  const names = readdirSync(dir).filter((n) => !n.startsWith("."));
  const stems = [
    ...new Set(
      names
        .filter((n) => statSync(join(dir, n)).isDirectory() || /^[^.]+\.mdx$/.test(n))
        .map((n) => n.replace(/\.mdx$/, "")),
    ),
  ].sort();
  const meta = join(dir, "meta.json");
  const pages: string[] = existsSync(meta)
    ? ((JSON.parse(readFileSync(meta, "utf8")) as { pages?: string[] }).pages ?? [])
    : [];
  const first = pages.filter((p) => stems.includes(p));
  return [
    ...(stems.includes("index") ? ["index"] : []),
    ...first,
    ...stems.filter((s) => s !== "index" && !first.includes(s)),
  ];
}

/** What `readHelpArticles` reads. */
export interface ReadHelpOptions {
  /**
   * Keep the articles with `assistant: false`. The assistant corpora never do; a list of every
   * published article (source links, ACA-2997) must, because the article is on the site either way.
   */
  includeAssistantOptOuts?: boolean;
}

/**
 * Every article of `locale` under `root` (the repository root), in reading order.
 *
 * @param root - the repository root.
 * @param locale - the Help Centre language.
 * @param options - `includeAssistantOptOuts` keeps the articles the assistant leaves out.
 * @returns the articles; an untranslated one is missing from its language.
 */
export function readHelpArticles(
  root: string,
  locale: HelpLocale,
  options: ReadHelpOptions = {},
): HelpArticle[] {
  const base = resolve(root, HELP_ARTICLES_DIR);
  if (!existsSync(base)) return [];
  const out: HelpArticle[] = [];
  const walk = (dir: string, slugs: string[]) => {
    for (const name of ordered(dir)) {
      const path = join(dir, name);
      if (existsSync(path) && statSync(path).isDirectory()) {
        walk(path, [...slugs, name]);
        continue;
      }
      const file = join(dir, locale === "en" ? `${name}.mdx` : `${name}.${locale}.mdx`);
      if (!existsSync(file)) continue;
      const { data, body } = splitFrontmatter(readFileSync(file, "utf8"));
      if (!data.title) continue;
      if (data.assistant === "false" && !options.includeAssistantOptOuts) continue;
      const page = name === "index" ? slugs : [...slugs, name];
      out.push({
        title: data.title,
        description: data.description,
        body,
        url: `${HELP_CENTRE_URL}/${locale}${page.length ? `/${page.join("/")}` : ""}`,
      });
    }
  };
  walk(base, []);
  return out;
}

/**
 * The pages (`/getting-started/front-desk`, `/` for a home) with `assistant: false` in ANY of their
 * language files: the Help Centre Assistant leaves such an article out in every language, so a
 * translation that forgot the line cannot bring it back (ACA-2732).
 */
export function assistantOptOuts(root: string): Set<string> {
  const base = resolve(root, HELP_ARTICLES_DIR);
  const out = new Set<string>();
  if (!existsSync(base)) return out;
  const walk = (dir: string, slugs: string[]) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path, [...slugs, name]);
        continue;
      }
      const m = /^([^.]+)(?:\.(?:ar|ru))?\.mdx$/.exec(name);
      if (!m?.[1]) continue;
      if (splitFrontmatter(readFileSync(path, "utf8")).data.assistant !== "false") continue;
      const page = m[1] === "index" ? slugs : [...slugs, m[1]];
      out.add(page.length ? `/${page.join("/")}` : "/");
    }
  };
  walk(base, []);
  return out;
}
