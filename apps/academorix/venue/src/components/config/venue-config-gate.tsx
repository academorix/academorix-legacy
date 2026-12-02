import type { BootstrapInput } from "@academorix/api";
import { useBootstrapConfig } from "@academorix/api/react";
import {
  currentWorkspaceHint,
  customDomainFromHost,
  setHostAcademy,
} from "@academorix/tenancy/host";
import { BootSplash } from "@academorix/web-ui";
import { StatePage } from "@academorix/web-ui/states";
import { useMemo, type ReactNode } from "react";

import { useT } from "@/components/i18n/venue-i18n";
import { BOOT_ACADEMY } from "@/functions/boot-academy.function";
import { APP_VERSION, CONSOLE_APEX } from "@/functions/config.function";
import { setMaintenance } from "@/functions/maintenance.function";

/*
 * The Bootstrap Config (spec 042) for a product app, before the session: the page's host names an academy
 * (`<slug>.<apex>`, `?workspace=` in development, or a verified custom domain), and the config says which. That
 * academy is the tab's `X-Tenant-Hint` (ADR 0014 §5, a hint the server checks), and Venue waits for it before it
 * reads the session so the first request already carries it. Maintenance replaces the page and the API client
 * sends only the config calls until the platform is back. An unreachable config is not a stop: Venue goes on
 * without a hint and the session read has its own outage state.
 */
export function VenueConfigGate({ children }: { children: ReactNode }) {
  const t = useT();
  const input = useMemo<BootstrapInput>(
    () => ({
      platform: "web",
      version: APP_VERSION,
      hint: {
        workspace: currentWorkspaceHint(CONSOLE_APEX),
        host: customDomainFromHost(window.location.host, CONSOLE_APEX),
      },
    }),
    [],
  );
  const q = useBootstrapConfig(input);
  const config = q.data;
  setMaintenance(config?.status ?? null);
  // Only a host (or ?workspace=) hint names this tab's academy.
  setHostAcademy(config?.academy?.id ?? null);

  const hosted = Boolean(input.hint?.workspace || input.hint?.host);
  if (hosted && q.isPending) return <BootSplash academy={BOOT_ACADEMY} />;
  if (config?.status.state === "maintenance")
    return (
      <StatePage
        body={config.status.message || t("console.configGate.maintenanceBody")}
        fullScreen
        illustration="error"
        role="alert"
        title={t("console.configGate.maintenanceTitle")}
      />
    );
  return children;
}
