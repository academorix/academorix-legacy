import { Outlet } from "react-router";

import { useT } from "@/lib/i18n";

import { SportsSettingsView } from "../sports-settings-view";

/** /settings/sports — the tenant sport overlay inside the settings column. */
export function SportsInSettings() {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-[1024px] px-4 py-6 sm:px-6">
      <title>{t("console.settings.sports.documentTitle")}</title>
      <SportsSettingsView />
      <Outlet />
    </div>
  );
}
