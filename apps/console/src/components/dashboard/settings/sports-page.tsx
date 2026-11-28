import { Outlet } from "react-router";

import { useT } from "@/lib/i18n";

import { SportsSettingsView } from "../sports-settings-view";
import { SettingsPage } from "./kit";

/** /settings/sports — the tenant sport overlay inside the settings column, under the settings header. */
export function SportsInSettings() {
  const t = useT();
  return (
    <SettingsPage
      description={t("console.sportsSettings.subtitle")}
      // The academy's sport overlay (`PUT /tenancy/sports/:sportKey/…`, structure.edit, no scope).
      editing="academy-wide"
      itemId="sports"
      title={t("settings.item.sports")}
    >
      <SportsSettingsView />
      <Outlet />
    </SettingsPage>
  );
}
