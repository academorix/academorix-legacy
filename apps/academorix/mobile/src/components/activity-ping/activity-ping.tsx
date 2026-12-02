import { useAppActivityPing } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";

/*
 * Signed in only: tells the academy's activity record the app is open (once per launch, then every
 * 30 minutes while it stays open) so "app-active families" can be measured (ANALYTICS.md
 * `comm.app_active_families`). Waits for an active academy; sends nothing but the surface — the
 * session names the member and the academy. A refusal is ignored.
 */
export function AppActivityPing() {
  const { tenant } = useTenant();
  useAppActivityPing("mobile", !!tenant);
  return null;
}
