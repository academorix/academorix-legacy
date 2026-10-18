import { useSandbox } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { Cube } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

/*
 * "You're in the sandbox" (row 20.28): on every console screen while the active academy is a
 * sandbox — test mode, notifications reach staff only, no real money. "Go to live academy"
 * switches the session back (the server checks the membership).
 */
export function SandboxBanner() {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const sandbox = useSandbox(Boolean(me));
  const { switchTenant, switching } = useTenant();
  const navigate = useNavigate();
  const s = sandbox.data;
  if (!s?.isSandbox) return null;
  const live = s.live;

  async function goLive() {
    if (!live) return;
    try {
      await switchTenant(live.tenantId);
      void navigate("/", { replace: true });
    } catch (e) {
      notify.apiError(e);
    }
  }

  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-warning/30 bg-warning-soft px-4 py-2 text-warning-soft-foreground"
      data-testid="sandbox-banner"
      role="status"
    >
      <Cube aria-hidden className="size-4 shrink-0" />
      <p className="type-small min-w-0 flex-1">
        <span className="font-medium">{t("console.sandbox.banner.title")}</span>{" "}
        {t("console.sandbox.banner.text")}
      </p>
      {live ? (
        <Button isPending={switching} size="sm" variant="secondary" onPress={() => void goLive()}>
          {t("console.sandbox.banner.goLive")}
        </Button>
      ) : null}
    </div>
  );
}
