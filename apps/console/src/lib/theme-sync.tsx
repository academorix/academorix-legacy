import { useTrack } from "@academorix/analytics/react";
import {
  useLogoUrl,
  useMemberAppearance,
  useMemberTheme,
  useSaveMyAppearance,
} from "@academorix/api/react";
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
  const favicon = useLogoUrl(tenant?.theme?.favicon);

  useEffect(() => {
    if (!tenant) return;
    feed({ tenantId: tenant.tenantId, tenantInput: readTenantTheme(tenant.theme) });
  }, [tenant, feed]);

  // The academy's tab icon (row 12.33): appended last so it wins over index.html's product icons;
  // removed again when the academy has none or the member signs out (ThemeSync unmounts).
  useEffect(() => {
    if (!favicon) return;
    const link = document.createElement("link");
    link.rel = "icon";
    link.href = favicon;
    document.head.appendChild(link);
    return () => link.remove();
  }, [favicon]);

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
