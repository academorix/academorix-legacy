import { useReadiness } from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { useTenant } from "@academorix/tenancy";
import { Flask } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { CoachMark } from "../help/coach-mark";

/*
 * Setup mode (feedback #37): until the owner presses Go live, nothing reaches families or
 * athletes, so every console screen says so. The server decides (`GET /tenancy/readiness`,
 * `live`); only people who manage the academy (they may read it) see the banner.
 */
export function SetupBanner() {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const { tenant } = useTenant();
  const navigate = useNavigate();
  const manage = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const readiness = useReadiness(Boolean(me) && manage);
  if (!readiness.data || readiness.data.live) return null;
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-accent/30 bg-accent-soft px-4 py-2 text-accent-soft-foreground"
      data-testid="setup-banner"
      role="status"
    >
      <Flask aria-hidden className="size-4 shrink-0" />
      <p className="type-small min-w-0 flex-1">
        {t("console.setup.banner", { name: tenant?.name ?? "" })}
      </p>
      <CoachMark inline id="goLive">
        {(done) => (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              done();
              void navigate("/setup/go-live");
            }}
          >
            {t("console.setup.banner.action")}
          </Button>
        )}
      </CoachMark>
    </div>
  );
}
