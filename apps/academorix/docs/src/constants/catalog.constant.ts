import type { Folder, Root } from "fumadocs-core/page-tree";

import {
  guidePath,
  guideVisual,
  isSection,
  SECTION_SLUGS,
  type GuideVisual,
  type SectionSlug,
} from "../functions/guides.function";
import { langPath, type Lang } from "../functions/i18n.function";
import { isTranslated, source } from "../functions/source.function";

/** A guide as a card or a search result shows it, in one language. */
export interface GuideEntry {
  /** The path without the language (`/getting-started/owners`). */
  path: string;
  url: string;
  title: string;
  description: string;
  /** False when the English article stands in for this language. */
  translated: boolean;
  section: SectionSlug;
  sectionTitle: string;
  visual: GuideVisual;
}

export interface SectionEntry {
  slug: SectionSlug;
  url: string;
  title: string;
  visual: GuideVisual;
  guides: GuideEntry[];
}

/** The section's folder in `lang`'s menu (its title comes from that language's meta file). */
function sectionFolder(slug: SectionSlug, lang: Lang): Folder | undefined {
  const prefix = langPath(`/${slug}/`, lang);
  return source
    .getPageTree(lang)
    .children.find(
      (node): node is Folder =>
        node.type === "folder" &&
        node.children.some((c) => c.type === "page" && c.url.startsWith(prefix)),
    );
}

const text = (node: unknown): string => (typeof node === "string" ? node : "");

/** One guide in `lang` (English standing in where it has no translation), or undefined. */
export function guideEntry(path: string, lang: Lang): GuideEntry | undefined {
  const slugs = guidePath(path).split("/").filter(Boolean);
  const section = slugs[0];
  if (!isSection(section) || slugs.length < 2) return undefined;
  const page = source.getPage(slugs, lang);
  if (!page) return undefined;
  return {
    path: guidePath(path),
    url: page.url,
    title: page.data.title,
    description: page.data.description ?? "",
    translated: isTranslated(page, lang),
    section,
    sectionTitle: text(sectionFolder(section, lang)?.name),
    visual: guideVisual(path),
  };
}

/** A section with its guides in the menu's order, in `lang`. */
export function sectionEntry(slug: SectionSlug, lang: Lang): SectionEntry | undefined {
  const folder = sectionFolder(slug, lang);
  if (!folder) return undefined;
  const guides = folder.children
    .filter((c) => c.type === "page")
    .map((c) => guideEntry(c.url, lang))
    .filter((g): g is GuideEntry => g !== undefined);
  return {
    slug,
    url: langPath(`/${slug}`, lang),
    title: text(folder.name),
    visual: guideVisual(`/${slug}`),
    guides,
  };
}

/**
 * The menu for `lang` with each section's name opening the section's own page (ACA-2351): the
 * folder gets an index item, so the sidebar and the breadcrumb link to it. A copy; the source's
 * tree is left as it is.
 */
export function helpTree(lang: Lang): Root {
  const root = source.getPageTree(lang);
  return {
    ...root,
    children: root.children.map((node) => {
      if (node.type !== "folder") return node;
      const slug = SECTION_SLUGS.find((s) =>
        node.children.some((c) => c.type === "page" && c.url.startsWith(langPath(`/${s}/`, lang))),
      );
      if (!slug || node.index) return node;
      return { ...node, index: { type: "page", name: node.name, url: langPath(`/${slug}`, lang) } };
    }),
  };
}
