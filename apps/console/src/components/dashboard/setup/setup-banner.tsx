import { useReadiness } from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { useTenant } from "@academorix/tenancy";
import { Flask } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { Notice } from "@/components/platform/notice";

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
    <Notice
      actions={
        <CoachMark guideId="setup.goLive" id="goLive">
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
      }
      data-testid="setup-banner"
      icon={Flask}
      kind="tip"
      layout="banner"
    >
      {t("console.setup.banner", { name: tenant?.name ?? "" })}
    </Notice>
  );
}
