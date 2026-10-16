import { useTrack } from "@academorix/analytics/react";
import { useMemberAppearance, useMemberTheme, useSaveMyAppearance } from "@academorix/api/react";
import { readAppearance, readTenantTheme, type AppearancePreference } from "@academorix/theming";
import { useEffect } from "react";

import { useTheme } from "./theme";

/*
 * Feeds the server's inputs into the theme runtime (spec 043): the active academy's theme and
 * the member's saved appearance, and saves appearance changes back (idempotent PATCH) with the
 * `appearance_changed` event. Mounted once, signed in, inside the API providers.
 */
export function ThemeSync() {
  const { feed } = useTheme();
  const tenant = useMemberTheme();
  const mine = useMemberAppearance();
  const save = useSaveMyAppearance();
  const track = useTrack();
  const { mutate } = save;

  useEffect(() => {
    if (!tenant) return;
    feed({ tenantId: tenant.tenantId, tenantInput: readTenantTheme(tenant.theme) });
  }, [tenant, feed]);

  useEffect(() => {
    if (!mine) return;
    feed({ serverAppearance: readAppearance(mine.appearance) });
    // Only once the server answered may a local change be saved over it.
  }, [mine, feed]);

  useEffect(() => {
    feed({
      persist: (a: AppearancePreference) => {
        mutate({ mode: a.mode, preset: a.preset, textSize: a.textSize });
        track("appearance_changed", {
          mode: a.mode,
          preset: a.preset as "academy",
          text_size: a.textSize,
        });
      },
    });
    return () => feed({ persist: null });
  }, [feed, mutate, track]);

  return null;
}
