import { useLocation } from "react-router";

import { currentNavItem } from "@/components/dashboard/nav";
import { helpIdForPath, overviewKey } from "@/components/dashboard/help/registry";
import { useCanOpen } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { useStories } from "../story-host";
import { PAGE_HELP, resolvePageHelp, type PageHelp } from "./page-help";

/** The help record of the page the person is on: the one the info card, Help panel and Search read. */
export function usePageHelp(helpOverride?: string): PageHelp {
  const t = useT();
  const { pathname } = useLocation();
  const stories = useStories();
  const canOpen = useCanOpen();
  const item = currentNavItem(pathname);
  const helpId = helpOverride ?? helpIdForPath(pathname) ?? null;
  const decl = item ? PAGE_HELP[item.id] : undefined;
  return resolvePageHelp({
    summary: decl?.summary
      ? t.dynamic(decl.summary, "")
      : helpId && t.dynamic(overviewKey(helpId, 1), "")
        ? t.dynamic(overviewKey(helpId, 1), "")
        : item
          ? t.dynamic(`nav.desc.${item.id}`, "")
          : "",
    create:
      item?.create && canOpen(item.create.href)
        ? { label: t.dynamic(`nav.create.${item.id}`, item.create.label), href: item.create.href }
        : null,
    declared: (decl?.actions ?? [])
      .filter((a) => canOpen(a.href))
      .map((a) => ({ label: t.dynamic(a.label, ""), href: a.href })),
    guide: decl?.guide,
    helpId,
    video: decl?.video,
    tour: Boolean(stories?.enabled && stories.storyFor(pathname)),
  });
}
