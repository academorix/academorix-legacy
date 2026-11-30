/**
 * A tiny authoring shorthand for Portable Text in the fallback snapshot, so articles read like
 * text here and land in Sanity as ordinary blocks.
 *
 * One line = one block: `## ` h2 · `### ` h3 · `> ` quote · `- ` bullet · `1. ` numbered ·
 * anything else a paragraph. Inline: `**bold**`, `_italic_` and `[label](href)`.
 * Keys are positional (`b3`, `b3s1`, `b3l0`), so the English and Arabic versions of a document
 * share them.
 */
import type { CopyLocale } from "../../../../functions/i18n/locale.function";
import type { LibraryDoc, RichBlock, RichSpan, RichText } from "../schema";

const INLINE = /\*\*(.+?)\*\*|_(.+?)_|\[(.+?)\]\((.+?)\)/g;

function spans(text: string, key: string): Pick<RichBlock, "children" | "markDefs"> {
  const children: RichSpan[] = [];
  const markDefs: RichBlock["markDefs"] = [];
  let last = 0;
  const push = (t: string, marks: string[]) => {
    if (t) children.push({ _type: "span", _key: `${key}s${children.length}`, text: t, marks });
  };
  for (const m of text.matchAll(INLINE)) {
    push(text.slice(last, m.index), []);
    if (m[1] !== undefined) push(m[1], ["strong"]);
    else if (m[2] !== undefined) push(m[2], ["em"]);
    else {
      const linkKey = `${key}l${markDefs.length}`;
      markDefs.push({ _type: "link", _key: linkKey, href: m[4]! });
      push(m[3]!, [linkKey]);
    }
    last = (m.index ?? 0) + m[0].length;
  }
  push(text.slice(last), []);
  return { children, markDefs };
}

/** Lines → Portable Text. Blank lines are ignored. */
export function rich(source: string): RichText {
  return source
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i): RichBlock => {
      const key = `b${i}`;
      const block = (
        style: RichBlock["style"],
        text: string,
        listItem?: RichBlock["listItem"],
      ): RichBlock => ({
        _type: "block",
        _key: key,
        style,
        ...(listItem ? { listItem, level: 1 } : {}),
        ...spans(text, key),
      });
      if (line.startsWith("### ")) return block("h3", line.slice(4));
      if (line.startsWith("## ")) return block("h2", line.slice(3));
      if (line.startsWith("> ")) return block("blockquote", line.slice(2));
      if (line.startsWith("- ")) return block("normal", line.slice(2), "bullet");
      const numbered = /^\d+\.\s/.exec(line);
      if (numbered) return block("normal", line.slice(numbered[0].length), "number");
      return block("normal", line);
    });
}

type Localized<T> = Record<CopyLocale, T>;

/** Per-language fields every library document has. */
export interface Copy {
  title: string;
  summary: string;
  /** Defaults to `title`. Keep under 70 characters. */
  seoTitle?: string;
  body: string;
}

/**
 * The English, Arabic and Russian documents of one library entry. Shared fields (dates, kinds, urls) go
 * in `shared`; per-language ones in `en` / `ar` / `ru` (with `extra` for typed per-language fields).
 */
export function entry<D extends LibraryDoc>(
  type: D["_type"],
  slug: string,
  shared: Omit<D, "_type" | "_id" | "slug" | "title" | "summary" | "seo" | "body"> | object,
  copy: Localized<Copy & { extra?: Partial<D> }>,
): Localized<D> {
  const build = (c: Copy & { extra?: Partial<D> }, suffix: string): D =>
    ({
      _type: type,
      _id: `${type}-${slug}${suffix}`,
      slug,
      title: c.title,
      summary: c.summary,
      seo: { title: c.seoTitle ?? c.title, description: c.summary },
      ...shared,
      ...c.extra,
      body: rich(c.body),
    }) as D;
  return { en: build(copy.en, ""), ar: build(copy.ar, "-ar"), ru: build(copy.ru, "-ru") };
}
