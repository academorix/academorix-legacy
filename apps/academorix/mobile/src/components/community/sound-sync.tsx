import { useCommunityHome } from "@academorix/api/react";
import { useEffect } from "react";

import {
  preloadCommunitySounds,
  setCommunitySoundContext,
} from "@/src/functions/community-sound.function";
import { useModuleOn } from "@/src/functions/modules.function";
import { useSession } from "@/src/components/session/session";

/**
 * Tells `lib/community-sound` who is signed in and whether the Community home says `minor` (sounds
 * default off for under-18 athletes), and warms the players. Renders nothing; mounted once while
 * signed in.
 */
export function CommunitySoundSync() {
  const { me } = useSession();
  const on = useModuleOn("community");
  const home = useCommunityHome(on);
  const userId = me?.user.id ?? null;
  const minor = home.data ? home.data.minor : null;
  useEffect(() => {
    setCommunitySoundContext({ userId, minor });
    if (on) preloadCommunitySounds();
  }, [userId, minor, on]);
  return null;
}
