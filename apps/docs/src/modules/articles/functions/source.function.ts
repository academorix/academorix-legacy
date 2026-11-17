import { docs } from "fumadocs-mdx:collections/server";
import { loader } from "fumadocs-core/source";

import { i18n, type Lang } from "./i18n";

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
