import { MODULE_KEYS } from "@academorix/api";
import {
  useFlag,
  useMarkStorySeen,
  usePlatformGuides,
  useResetTours,
  useDeviceTours,
} from "@academorix/api/react";
import {
  RELEASE_NOTES,
  isStoryAvailable,
  mergePlatformReleases,
  type Persona,
  type Viewer,
} from "@academorix/domain";
import { useMemo } from "react";

import { moduleOn } from "@/src/functions/config.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { routeOn } from "@/src/functions/modules.function";
import { useLiveModulesVersion } from "@/src/functions/remote-config.function";
import { useSession } from "@/src/components/session/session";
import { toursStoreFor } from "@/src/functions/tours-store.function";

import { mobileStoriesWith, type MobileStory } from "./stories";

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
  const { locale } = useI18n();
  // The platform tours Ops manages (`/assistant/guides/platform`) laid over the code's; an error or
  // no answer leaves the code's stories and release notes.
  const platform = usePlatformGuides("mobile", enabled && Boolean(me));
  const platformTours = platform.data?.tours;
  const catalogue = useMemo(
    () => mobileStoriesWith(platformTours, locale),
    [platformTours, locale],
  );
  const releaseNotes = useMemo(
    () => mergePlatformReleases(RELEASE_NOTES, platformTours, { app: "mobile", locale }),
    [platformTours, locale],
  );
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
    ? catalogue.stories.filter(
        (s) => persona && s.audience.includes(persona) && isStoryAvailable(catalogue, s, viewer),
      )
    : [];
  return {
    enabled,
    persona,
    viewer,
    catalogue,
    releaseNotes,
    seen: tours.seen,
    ready: tours.ready,
    /** When the account was made (server); "What's new" skips older releases (ACA-2229). */
    accountCreatedAt: me?.user.createdAt ?? null,
    replayable,
    markSeen,
    reset,
  };
}
