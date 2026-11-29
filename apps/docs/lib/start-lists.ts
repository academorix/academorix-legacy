import { guideEntry, helpFolder } from "./catalog";
import { POPULAR } from "./guides";
import { langPath, type Lang } from "./i18n";

/** The role pages and the editor's Popular list, in one language (the 404 and the search dialog). */
export interface StartLists {
  home: string;
  contact: string;
  roles: { title: string; url: string }[];
  popular: { title: string; url: string; product: string; section: string }[];
}

/**
 * "Start here by role" and "Popular", read from the menu and the editor's Popular list in `lang`
 * (titles never typed twice): the branded 404 and the search dialog with nothing typed (Help
 * canvas v3 HelpNotFound and HelpSearch §2) show the same lists.
 */
export function startLists(lang: Lang): StartLists {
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
      return entry
        ? [
            {
              title: entry.title,
              url: entry.url,
              product: entry.product,
              section: entry.sectionTitle,
            },
          ]
        : [];
    }),
  };
}
