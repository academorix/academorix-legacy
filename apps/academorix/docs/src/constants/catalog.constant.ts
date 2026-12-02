import type { Folder, Node, Root } from "fumadocs-core/page-tree";
import { createElement, Fragment } from "react";

import {
  guidePath,
  guideVisual,
  isProduct,
  type GuideVisual,
  type ProductSlug,
} from "../functions/guides.function";
import { langPath, type Lang } from "../functions/i18n.function";
import { isTranslated, source } from "../functions/source.function";

/** A guide as a card or a search result shows it, in one language. */
export interface GuideEntry {
  /** The path without the language (`/start/choose-your-role/owner`). */
  path: string;
  url: string;
  title: string;
  description: string;
  /** False when the English article stands in for this language. */
  translated: boolean;
  product: ProductSlug;
  /** The title of the guide's section folder in `lang` (its card's eyebrow). */
  sectionTitle: string;
  visual: GuideVisual;
}

const text = (node: unknown): string => (typeof node === "string" ? node : "");

/** The folders of the help menu (products, then their sections), each with its path. */
export interface HelpFolder {
  /** `start` or `start/privacy`: the folder's path without the language. */
  path: string;
  title: string;
  folder: Folder;
}

/** The URL path a folder stands for: the common prefix of its pages (`/start/privacy`). */
function folderPath(folder: Folder, lang: Lang, depth: number): string | undefined {
  const prefix = `/${lang}/`;
  const first = folder.children.find((c) => c.type === "page" || c.type === "folder");
  const url =
    first?.type === "page"
      ? first.url
      : first?.type === "folder"
        ? first.children.find((c) => c.type === "page")?.url
        : undefined;
  if (!url?.startsWith(prefix)) return undefined;
  const slugs = url.slice(prefix.length).split("/").slice(0, depth);
  return slugs.length === depth ? slugs.join("/") : undefined;
}

/** Every product folder and section folder of `lang`'s menu, in the menu's order. */
export function helpFolders(lang: Lang): HelpFolder[] {
  const out: HelpFolder[] = [];
  for (const product of source.getPageTree(lang).children) {
    if (product.type !== "folder") continue;
    const path = folderPath(product, lang, 1);
    if (!path) continue;
    out.push({ path, title: text(product.name), folder: product });
    for (const section of product.children) {
      if (section.type !== "folder") continue;
      const sub = folderPath(section, lang, 2);
      if (sub) out.push({ path: sub, title: text(section.name), folder: section });
    }
  }
  return out;
}

/**
 * The search's product filters (ACA-2692): one per product tab of `lang`'s menu, its folder and its
 * tab name, in the menu's order. The dialog and the `/search` page both read it; every page's
 * `product` is its folder (lib/frontmatter.ts), the tag the search index carries (app/api/search).
 */
export function searchTags(lang: Lang): { name: string; value: string }[] {
  return helpFolders(lang).flatMap((f) =>
    f.path.includes("/") ? [] : [{ name: f.title, value: f.path }],
  );
}

/** The folder at `path` (`start` or `start/privacy`) in `lang`'s menu, if there is one. */
export function helpFolder(path: string, lang: Lang): HelpFolder | undefined {
  return helpFolders(lang).find((f) => f.path === path);
}

/** Every product and section folder path (`start`, `start/privacy` …): static pages, the sitemap. */
export function helpFolderPaths(): string[] {
  return helpFolders("en").map((f) => f.path);
}

/** Whether `slug` names a product or section folder (which has its own page, not an article). */
export function isHelpFolder(slug: string[] | undefined): slug is string[] {
  if (!slug || slug.length < 1 || slug.length > 2) return false;
  return helpFolderPaths().includes(slug.join("/"));
}

/** One guide in `lang` (English standing in where it has no translation), or undefined. */
export function guideEntry(path: string, lang: Lang): GuideEntry | undefined {
  const slugs = guidePath(path).split("/").filter(Boolean);
  const product = slugs[0];
  if (!isProduct(product) || slugs.length !== 3) return undefined;
  const page = source.getPage(slugs, lang);
  if (!page) return undefined;
  return {
    path: guidePath(path),
    url: page.url,
    title: page.data.title,
    description: page.data.description ?? "",
    translated: isTranslated(page, lang),
    product,
    sectionTitle: helpFolder(slugs.slice(0, 2).join("/"), lang)?.title ?? "",
    visual: guideVisual(path),
  };
}

/** How many pages a folder holds, its sub-folders included. */
export function pageCount(node: Folder): number {
  return node.children.reduce(
    (n, c) => n + (c.type === "page" ? 1 : c.type === "folder" ? pageCount(c) : 0),
    0,
  );
}

/**
 * The menu for `lang` with each product's and section's name opening that folder's own page
 * (ACA-2351): the folder gets an index item, so the sidebar and the breadcrumb link to it. Each
 * section also carries its page count (Help Centre style v2: muted counts in the sidebar), drawn
 * after its icon and placed at the row's end by the help stylesheet (`.help-count`); the breadcrumb
 * shows names only, so it never repeats the count. A copy; the source's tree is left as it is.
 */
export function helpTree(lang: Lang): Root {
  const root = source.getPageTree(lang);
  const withIndex = (node: Node, depth: number): Node => {
    if (node.type !== "folder") return node;
    const path = folderPath(node, lang, depth);
    const children = depth < 2 ? node.children.map((c) => withIndex(c, depth + 1)) : node.children;
    const icon =
      depth === 2
        ? createElement(
            Fragment,
            null,
            node.icon,
            createElement("span", { className: "help-count" }, pageCount(node)),
          )
        : node.icon;
    if (!path || node.index) return { ...node, icon, children };
    return {
      ...node,
      icon,
      children,
      index: { type: "page", name: node.name, url: langPath(`/${path}`, lang) },
    };
  };
  return { ...root, children: root.children.map((node) => withIndex(node, 1)) };
}
