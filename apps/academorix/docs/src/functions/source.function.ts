import { docs } from "fumadocs-mdx:collections/server";
import { loader } from "fumadocs-core/source";

import { createElement } from "react";

import { isMethod, MethodTag } from "@/src/components/brand-illustration/method-tag";
import { Pictogram } from "@/src/components/pictogram/pictogram";

import { pageMethod } from "./developers";
import { i18n, type Lang } from "./i18n.function";
import { folderIcon, PAGE_ICONS } from "./nav-icons.function";

/** Every help article, per language (English stands in where a translation is missing). */
export const source = loader({
  baseUrl: "/",
  i18n,
  source: docs.toFumadocsSource(),
  // An icon on every product, section and page in the nav, from the brand's pictogram set
  // (src/functions/nav-icons.function.ts); a developer reference page shows its method tag instead.
  pageTree: {
    transformers: [
      {
        file(node, filePath) {
          const key = filePath?.replace(/(\.(ar|ru))?\.mdx?$/, "");
          // A developer reference page shows its call's method in the sidebar (HelpApiIntro board),
          // read from the generated catalogue.
          const method = key?.startsWith("developers/") ? pageMethod(key) : undefined;
          if (method && isMethod(method)) {
            node.icon = createElement(MethodTag, { method });
            return node;
          }
          const name = key
            ? (PAGE_ICONS[key] ?? folderIcon(key.split("/").slice(0, -1).join("/")))
            : undefined;
          if (name) node.icon = createElement(Pictogram, { name });
          return node;
        },
        folder(node, folderPath) {
          const name = folderIcon(folderPath);
          if (name) node.icon = createElement(Pictogram, { name });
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
