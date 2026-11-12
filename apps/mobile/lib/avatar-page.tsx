import type { AvatarSeason } from "@academorix/brand/avatars";
import { useAvatarSeason } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { createContext, useContext, useMemo, type ReactNode } from "react";

/*
 * What every avatar on screen shares (docs/standards/ui.md, "Avatars"): the academy's colour for
 * athletes' kits and today's seasonal theme. Mounted once under the tenant; signed out, or before
 * the academy has loaded, avatars draw the brand green and no theme.
 */

interface AvatarPage {
  kitColour: string | null;
  season: AvatarSeason | null;
}

const NONE: AvatarPage = { kitColour: null, season: null };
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
  const kitColour = tenant?.brandColor ?? null;
  const value = useMemo(() => ({ kitColour, season }), [kitColour, season]);
  return <AvatarPageContext.Provider value={value}>{children}</AvatarPageContext.Provider>;
}
