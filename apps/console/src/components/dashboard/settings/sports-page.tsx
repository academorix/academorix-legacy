import { Outlet } from "react-router";

import { SportsSettingsView } from "../sports-settings-view";

/** /settings/sports — the tenant sport overlay inside the settings column. */
export function SportsInSettings() {
  return (
    <div className="mx-auto w-full max-w-[720px] px-4 py-6 sm:px-6">
      <title>Sports & programmes · Settings · Academorix Console</title>
      <SportsSettingsView />
      <Outlet />
    </div>
  );
}
