import type { AvatarClubTheme, AvatarSeason } from "@academorix/brand/avatars";
import {
  useAvatarSeason,
  useEffectiveSettings,
  useLoadedMemberConfig,
} from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import {
  KITS_IN_OUR_COLOURS,
  avatarClubTheme,
  kitsInOurColours,
} from "../../functions/avatar-club.function";

/*
 * What every avatar on screen shares (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"): the academy's colour for
 * athletes' kits, its theme colours for the `club` colourway (with `avatars.kitsInOurColours`)
 * and today's seasonal theme. Mounted once under the tenant; signed out, or before the academy
 * has loaded, avatars draw the brand green, a club kit as the home kit and no theme.
 */

interface AvatarPage {
  kitColour: string | null;
  club: AvatarClubTheme | null;
  season: AvatarSeason | null;
}

const NONE: AvatarPage = { kitColour: null, club: null, season: null };
const AvatarPageContext = createContext<AvatarPage>(NONE);

export const useAvatarPage = () => useContext(AvatarPageContext);

/** `active`: signed in to an academy (the settings and tenant context reads need one). */
export function AvatarPageProvider({ active, children }: { active: boolean; children: ReactNode }) {
  if (!active)
    return <AvatarPageContext.Provider value={NONE}>{children}</AvatarPageContext.Provider>;
  return <SignedInAvatarPage>{children}</SignedInAvatarPage>;
}

function SignedInAvatarPage({ children }: { children: ReactNode }) {
  const { tenant } = useTenant();
  const season = useAvatarSeason();
  const settings = useEffectiveSettings("tenant");
  const member = useLoadedMemberConfig();
  const kitColour = tenant?.brandColor ?? null;
  const on = kitsInOurColours(
    settings.data?.entries.find((e) => e.key === KITS_IN_OUR_COLOURS)?.value,
  );
  const theme = member?.academy?.status === "ok" ? member.academy.theme : null;
  const club = useMemo(() => avatarClubTheme(theme, on), [theme, on]);
  const value = useMemo(() => ({ kitColour, club, season }), [kitColour, club, season]);
  return <AvatarPageContext.Provider value={value}>{children}</AvatarPageContext.Provider>;
}
