import { useTrack } from "@academorix/analytics/react";
import { useMyAppearance, useSaveMyAppearance, useTenantTheme } from "@academorix/api/react";
import { readAppearance, readTenantTheme, type AppearancePreference } from "@academorix/theming";
import { useEffect } from "react";

import { useTheme } from "./theme";

/*
 * Feeds the server's inputs into the theme runtime (spec 043): the active academy's theme and
 * the member's saved appearance, and saves appearance changes back (idempotent PATCH) with the
 * `appearance_changed` event. Mounted once, signed in, inside the API providers.
 *
 * INTEGRATION(042): `useTenantTheme` / `useMyAppearance` become reads of `useMyConfig()`.
 */
export function ThemeSync() {
  const { feed } = useTheme();
  const tenant = useTenantTheme();
  const mine = useMyAppearance();
  const save = useSaveMyAppearance();
  const track = useTrack();
  const { mutate } = save;

  useEffect(() => {
    if (!tenant.data) return;
    feed({ tenantId: tenant.data.tenantId, tenantInput: readTenantTheme(tenant.data.theme) });
  }, [tenant.data, feed]);

  useEffect(() => {
    if (!mine.isSuccess) return;
    feed({ serverAppearance: readAppearance(mine.data.appearance) });
    // Only once the server answered may a local change be saved over it.
  }, [mine.isSuccess, mine.data, feed]);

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
