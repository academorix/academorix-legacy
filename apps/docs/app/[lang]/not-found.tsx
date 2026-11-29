import { DocsPage } from "fumadocs-ui/layouts/notebook/page";

import { NotFoundView, type NotFoundData } from "@/components/not-found-view";
import { helpFolder, guideEntry } from "@/lib/catalog";
import { POPULAR } from "@/lib/guides";
import { langPath, type Lang } from "@/lib/i18n";

/** The role pages ("Or start with your role") and the editor's Popular list, in `lang`. */
function data(lang: Lang): NotFoundData {
  const roles = helpFolder("start/choose-your-role", lang)?.folder.children ?? [];
  return {
    home: langPath("/", lang),
    contact: langPath("/start/contact-support/contact-support", lang),
    roles: roles.flatMap((node) =>
      node.type === "page" && typeof node.name === "string"
        ? [{ title: node.name, url: node.url }]
        : [],
    ),
    popular: POPULAR.flatMap((path) => {
      const entry = guideEntry(path, lang);
      return entry ? [{ title: entry.title, url: entry.url, product: entry.product }] : [];
    }),
  };
}

/**
 * A missing help page, branded (Help canvas v3 "page not found"): the error drawing in the guide
 * frame, "Error 404", the title and one line, the search, the way back and to support, then the
 * role pages and the Popular list. Next gives a not-found page no params, so every language's lists
 * are prerendered here and the view picks the reader's from the address.
 */
export default function NotFound() {
  // Typed per language, so a new language in lib/i18n.ts fails here until it has its lists.
  const all: Record<Lang, NotFoundData> = { en: data("en"), ar: data("ar"), ru: data("ru") };
  return (
    <DocsPage full tableOfContent={{ enabled: false }}>
      <NotFoundView data={all} />
    </DocsPage>
  );
}
