import { useTrack } from "@academorix/analytics/react";
import {
  useLoadedMemberConfig,
  useLogoUrl,
  useMemberAppearance,
  useMemberTheme,
  useSaveMyAppearance,
} from "@academorix/api/react";
import { pickAppearance } from "@academorix/domain";
import { readAppearance, type AppearancePreference } from "@academorix/theming";
import { useEffect, useRef } from "react";

import { academyThemeInput } from "../../functions/academy-theme.function";
import { appearanceChangedAt, useTheme } from "../theme/theme";

/*
 * Feeds the server's inputs into the theme runtime (spec 043): the active academy's theme and
 * the member's saved appearance, and saves appearance changes back (idempotent PATCH) with the
 * `appearance_changed` event. Mounted once, signed in, inside the API providers: by the console
 * gate and by the onboarding gate (map S15), so a journey paints the same theme the dashboard will.
 *
 * The server's appearance never overwrites a newer choice made on this device (`pickAppearance`,
 * by `updatedAt`): Member Config can arrive from the browser's stored copy, older than a choice
 * just saved. `persist={false}` (the journeys) leaves saving to the step's own Continue.
 */
export function ThemeSync({ persist = true }: { persist?: boolean } = {}) {
  const { feed, appearance } = useTheme();
  const local = useRef(appearance);
  useEffect(() => {
    local.current = appearance;
  }, [appearance]);
  const tenant = useMemberTheme();
  // ACA-2145: what the saved theme leaves empty comes from the academy's public branding.
  const branding = useLoadedMemberConfig()?.academy?.branding ?? null;
  const mine = useMemberAppearance();
  const save = useSaveMyAppearance();
  const track = useTrack();
  const { mutate } = save;
  const favicon = useLogoUrl(tenant?.theme?.favicon);

  useEffect(() => {
    if (!tenant) return;
    feed({ tenantId: tenant.tenantId, tenantInput: academyThemeInput(tenant.theme, branding) });
  }, [tenant, branding, feed]);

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
    const value = readAppearance(mine.appearance);
    if (!value) return;
    const server = { appearance: value, updatedAt: mine.appearance?.updatedAt ?? null };
    const mineHere = { appearance: local.current, updatedAt: appearanceChangedAt() };
    // Only once the server answered may a local change be saved over it, and only a newer
    // server copy replaces the person's own latest choice.
    if (pickAppearance(mineHere, server) === server) feed({ serverAppearance: value });
  }, [mine, feed]);

  useEffect(() => {
    if (!persist) return;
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
  }, [feed, mutate, track, persist]);

  return null;
}
