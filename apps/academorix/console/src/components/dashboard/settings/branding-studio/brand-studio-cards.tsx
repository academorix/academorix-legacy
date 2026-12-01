import { useTenantTheme } from "@academorix/api/react";
import { EMPTY_TENANT_THEME, previewTheme, readTenantTheme } from "@academorix/theming";
import { useTenant } from "@academorix/tenancy";
import { useMemo } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";
import { THEME_DEFS } from "@/functions/theme-defs.function";

import { BrandOwnAppPage } from "#components/dashboard/apps/brand-own-app";
import { BrandKit, BrandKitInUse } from "./brand-kit-card";
import { BrandPasses } from "./brand-passes-card";
import { BrandDomainStates, BrandWhiteLabel } from "./brand-white-label-card";

/*
 * The R1-48 cards on the Branding page, read from the SAVED brand (the editor above holds the
 * unsaved one): the kit and where it is used, the wallet pass look, white label, the domain
 * states and the own app as Coming. Nothing renders until the theme has loaded.
 */
export function BrandStudioCards() {
  const { t } = useI18n();
  const view = useTenantTheme();
  const { tenant } = useTenant();
  const { resolvedTheme } = useTheme();
  const saved = view.data ? (readTenantTheme(view.data.theme) ?? EMPTY_TENANT_THEME) : null;
  const output = useMemo(
    () =>
      saved
        ? previewTheme(
            saved,
            { mode: resolvedTheme, preset: "academy", textSize: "md" },
            THEME_DEFS,
          )
        : null,
    [saved, resolvedTheme],
  );
  if (!saved || !output) return null;
  return (
    <>
      <BrandKit theme={saved} />
      <BrandKitInUse theme={saved} />
      <BrandPasses
        academyName={tenant?.name || t("console.onb.branding.yourAcademy")}
        mode={resolvedTheme}
        output={output}
      />
      <BrandWhiteLabel theme={saved} />
      <BrandDomainStates />
      <BrandOwnAppPage />
    </>
  );
}
