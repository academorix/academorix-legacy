import { defineStories, mergePlatformStories, type PlatformTour } from "@academorix/domain";
import { CONSOLE_ROLE_KEYS } from "@academorix/iam";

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

/**
 * The stories the console plays: the code catalogue above (the SEED and the FALLBACK) with the
 * platform tours Ops manages laid over it (`mergePlatformStories`): a record replaces the story with
 * its id, a disabled one hides it, a new id adds one, a record that does not fit this build is
 * ignored. Without records it is `CONSOLE_STORIES` itself.
 */
export function consoleStoriesWith(
  tours: readonly PlatformTour[] | null | undefined,
  locale: string,
) {
  return mergePlatformStories(CONSOLE_STORIES, tours, {
    roleOrder: CONSOLE_ROLE_KEYS,
    routes,
    knownRoute,
    locale,
    app: "console",
  });
}
