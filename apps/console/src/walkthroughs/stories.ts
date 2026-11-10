import { defineStories } from "@academorix/domain";
import { CONSOLE_ROLE_KEYS } from "@academorix/access";

import { NAV } from "@/components/dashboard/nav";

import type { ConsoleSurface } from "./model";
import { CONSOLE_STORY_DEFS } from "./story-defs";

/** A section's route: a link's own, or a group's first item. */
const routes = Object.fromEntries(
  NAV.map((e) => [e.id, e.kind === "link" ? e.href : (e.items[0]?.href ?? "/")]),
) as Record<ConsoleSurface, string>;

const bare = (href: string) => href.split(/[?#]/)[0] ?? href;

/** A route CTA must land on a nav destination (or inside Settings). */
const knownRoute = (href: string) => {
  const path = bare(href);
  return (
    path.startsWith("/settings") ||
    NAV.some((e) =>
      e.kind === "link"
        ? bare(e.href) === path
        : e.items.some((i) => path === bare(i.href) || path.startsWith(`${bare(i.href)}/`)),
    )
  );
};

/** Throws at start-up (and in the catalogue test) when a story is malformed. */
export const CONSOLE_STORIES = defineStories(CONSOLE_STORY_DEFS, {
  roleOrder: CONSOLE_ROLE_KEYS,
  routes,
  knownRoute,
});
