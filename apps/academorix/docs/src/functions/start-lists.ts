import type { HelpPictogram } from "@/src/components/pictogram/pictogram";

import { guideEntry, helpFolder } from "../constants/catalog.constant";
import { POPULAR } from "./guides.function";
import { langPath, type Lang } from "./i18n.function";
import { folderIcon, PAGE_ICONS } from "./nav-icons.function";
import { roleSlug } from "./role-photos";

/** The role pages and the editor's Popular list, in one language (the 404 and the search dialog). */
export interface StartLists {
  home: string;
  contact: string;
  /** The role pages: `slug` picks the role's picture (lib/role-photos.ts). */
  roles: { title: string; url: string; slug: string }[];
  /** `icon` is the page's pictogram (lib/nav-icons.ts), the tile of the 404's row. */
  popular: {
    title: string;
    url: string;
    product: string;
    section: string;
    icon: HelpPictogram;
  }[];
}

/**
 * An article's pictogram, as the menu draws it: its own (PAGE_ICONS), else its section's, else
 * its product's (lib/nav-icons.ts). HelpNotFound's Popular rows carry it in their tile.
 *
 * @param path - The article's path without the language (`/academorix/attendance/registers`).
 * @returns The pictogram name; `ui-info` when neither the page nor its folders have one.
 */
export function pageIcon(path: string): HelpPictogram {
  const slugs = path.split("/").filter(Boolean);
  return PAGE_ICONS[slugs.join("/")] ?? folderIcon(slugs.slice(0, 2).join("/")) ?? "ui-info";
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
        ? [{ title: node.name, url: node.url, slug: roleSlug(node.url) }]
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
              icon: pageIcon(entry.path),
            },
          ]
        : [];
    }),
  };
}
