// Academorix file contract:
// Purpose: The fumadocs content source and the loader of article pages per language.
// Boundary: what source.function declares and nothing the rest of the articles module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { docs } from "fumadocs-mdx:collections/server";
import { loader } from "fumadocs-core/source";

import { i18n, type Lang } from "../../site/functions/i18n.function";

/** Every help article, per language (English stands in where a translation is missing). */
export const source = loader({
  baseUrl: "/",
  i18n,
  source: docs.toFumadocsSource(),
});

export type HelpPage = NonNullable<ReturnType<typeof source.getPage>>;

/**
 * Whether `page` is written in `lang` (English always is). An Arabic or Russian page without its
 * own `.ar.mdx` / `.ru.mdx` file is the English article standing in.
 */
export function isTranslated(page: HelpPage, lang: Lang): boolean {
  if (lang === "en") return true;
  return new RegExp(`\\.${lang}\\.mdx?$`).test(page.absolutePath ?? page.path);
}
