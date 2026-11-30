import {
  AVATAR_SEASON_SETTINGS,
  activeAvatarSeason,
  avatarSeasonCountry,
  avatarSeasonSetting,
  avatarToday,
  type AvatarSeason,
} from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useApi } from "./api-context";
import { useEffectiveSettings } from "./settings-fw";

/**
 * The seasonal theme the active academy's avatars wear today (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"),
 * or null: the academy's `avatars.seasonal.*` settings, its country and time zone (first
 * region; else its currency) and its active season's first day, through `activeAvatarSeason`.
 * While anything is loading, or a read fails, it is null: an avatar never waits for a theme.
 * A person's own switch (`season-off` on their avatar) is applied by the avatar component.
 */
export function useAvatarSeason(now?: Date): AvatarSeason | null {
  const settings = useEffectiveSettings("tenant");
  const ctx = useTenantContextQuery();
  // Read once per mount: a theme changes at most daily, and the next screen reads it again.
  const [mounted] = useState(() => new Date());
  const day = now ?? mounted;
  return useMemo(() => {
    const entries = settings.data?.entries;
    if (!entries || !ctx.data) return null;
    const value = (key: string) => entries.find((e) => e.key === key)?.value;
    const region = ctx.data.regions[0];
    const season = ctx.data.seasons.find((s) => s.id === ctx.data!.activeSeasonId);
    return activeAvatarSeason({
      today: avatarToday(day, region?.timezone),
      setting: avatarSeasonSetting({
        enabled: value(AVATAR_SEASON_SETTINGS.enabled),
        themes: value(AVATAR_SEASON_SETTINGS.themes),
        anniversary: value(AVATAR_SEASON_SETTINGS.anniversary),
      }),
      country: avatarSeasonCountry({
        countries: region?.countries,
        currency: ctx.data.tenant.reportingCurrency,
      }),
      seasonStartsOn: season?.startsOn ?? null,
    });
  }, [settings.data, ctx.data, day]);
}

/** The tenant context (the same query as `useTenantContext`, kept here to avoid an import cycle). */
function useTenantContextQuery() {
  const api = useApi();
  return useQuery({
    // `queryKeys.tenant` in ./index: the same cache entry as `useTenantContext`.
    queryKey: ["tenant"] as const,
    queryFn: () => api.tenantContext(),
    staleTime: 10 * 60_000,
  });
}
