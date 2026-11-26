import { MODULE_KEYS } from "@academorix/api";
import { useFlag, useMarkStorySeen, useResetTours, useDeviceTours } from "@academorix/api/react";
import { isStoryAvailable, type Persona, type Viewer } from "@academorix/domain";
import { useMemo } from "react";

import { moduleOn } from "@/lib/config";
import { routeOn } from "@/lib/modules";
import { useLiveModulesVersion } from "@/lib/remote-config";
import { useSession } from "@/lib/session";
import { toursStoreFor } from "@/lib/tours-store";

import { MOBILE_STORIES, type MobileStory } from "./stories";

/**
 * Everything the story screens need about the viewer: the flag, who they are, which modules and
 * routes are on, their Seen Records and Autoplay, and the hooks that write them. The device
 * copy of the Seen Records is merged in by `useDeviceTours` (spec 053, 6.4).
 */
export function useStories() {
  const { me, persona } = useSession();
  const enabled = useFlag("walkthroughs");
  const store = useMemo(() => (me ? toursStoreFor(me.user.id) : undefined), [me]);
  const tours = useDeviceTours(store);
  const markSeen = useMarkStorySeen(store);
  const reset = useResetTours(store);
  const modulesVersion = useLiveModulesVersion();
  const viewer: Viewer<Persona, string> = useMemo(
    () => ({
      roles: persona ? [persona] : [],
      modulesEnabled: new Set(MODULE_KEYS.filter((k) => moduleOn(k))),
      canOpen: routeOn,
      autoplay: tours.autoplay,
    }),
    // modulesVersion: the live Member Config changed which modules are on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [persona, tours.autoplay, modulesVersion],
  );
  /** The persona's stories a person may replay: the module is on (Requirement 2.1). */
  const replayable: readonly MobileStory[] = enabled
    ? MOBILE_STORIES.stories.filter(
        (s) =>
          persona && s.audience.includes(persona) && isStoryAvailable(MOBILE_STORIES, s, viewer),
      )
    : [];
  return {
    enabled,
    persona,
    viewer,
    seen: tours.seen,
    ready: tours.ready,
    /** When the account was made (server); "What's new" skips older releases (ACA-2229). */
    accountCreatedAt: me?.user.createdAt ?? null,
    replayable,
    markSeen,
    reset,
  };
}
