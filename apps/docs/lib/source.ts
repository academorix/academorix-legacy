import { docs } from "fumadocs-mdx:collections/server";
import { loader } from "fumadocs-core/source";

import { createElement } from "react";

import { Pictogram } from "@/components/pictogram";

import { i18n, type Lang } from "./i18n";
import { folderIcon, PAGE_ICONS } from "./nav-icons";

/** Every help article, per language (English stands in where a translation is missing). */
export const source = loader({
  baseUrl: "/",
  i18n,
  source: docs.toFumadocsSource(),
  // An icon on every product, section and page in the nav, from the brand's pictogram set
  // (lib/nav-icons.ts).
  pageTree: {
    transformers: [
      {
        file(node, filePath) {
          const key = filePath?.replace(/(\.(ar|ru))?\.mdx?$/, "");
          const name = key
            ? (PAGE_ICONS[key] ?? folderIcon(key.split("/").slice(0, -1).join("/")))
            : undefined;
          if (name) node.icon = createElement(Pictogram, { name, size: 16 });
          return node;
        },
        folder(node, folderPath) {
          const name = folderIcon(folderPath);
          if (name) node.icon = createElement(Pictogram, { name, size: 16 });
          return node;
        },
      },
    ],
  },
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
