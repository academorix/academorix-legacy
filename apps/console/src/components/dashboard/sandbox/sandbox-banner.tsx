import { useSandbox } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { Cube } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import type { StripRead } from "@/components/platform/shell/strip-model";
import {
  StripHold,
  StripWords,
  useStripShape,
  type BannerRead,
} from "@/components/platform/shell/strip-pending";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

/*
 * "You're in the sandbox" (row 20.28): on every console screen while the active academy is a
 * sandbox — test mode, notifications reach staff only, no real money. "Go to live academy"
 * switches the session back (the server checks the membership). A banner of the app strip's one
 * slot (`platform/shell/strip-model.ts`).
 */
/** The app strip's read (`platform/shell/strip-model.ts`). */
export function useSandboxStripRead(): StripRead {
  const { me } = useConsoleSession();
  const sandbox = useSandbox(Boolean(me));
  return { settled: !me || sandbox.status !== "pending", show: sandbox.data?.isSandbox === true };
}

/** In the app strip's slot (`slotted`) it keeps its box from the first paint (`strip-pending.tsx`). */
export function SandboxBanner({ slotted = false }: { slotted?: boolean }) {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const sandbox = useSandbox(Boolean(me));
  const { switchTenant, switching } = useTenant();
  const navigate = useNavigate();
  const s = sandbox.data;
  const read: BannerRead =
    me && sandbox.status === "pending" ? "pending" : s?.isSandbox ? "show" : "hide";
  const shape = useStripShape(slotted, read);
  if (shape === "pending" || shape === "kept")
    return (
      <StripHold shape={shape}>
        <Notice
          actions={
            <Button size="sm" variant="secondary">
              {t("console.sandbox.banner.goLive")}
            </Button>
          }
          icon={Cube}
          kind="warning"
          layout="banner"
        >
          <StripWords>
            <span className="font-medium">{t("console.sandbox.banner.title")}</span>{" "}
            {t("console.sandbox.banner.text")}
          </StripWords>
        </Notice>
      </StripHold>
    );
  if (shape === "none" || !s) return null;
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
    <Notice
      actions={
        live ? (
          <Button isPending={switching} size="sm" variant="secondary" onPress={() => void goLive()}>
            {t("console.sandbox.banner.goLive")}
          </Button>
        ) : null
      }
      data-testid="sandbox-banner"
      icon={Cube}
      kind="warning"
      layout="banner"
    >
      <span className="font-medium">{t("console.sandbox.banner.title")}</span>{" "}
      {t("console.sandbox.banner.text")}
    </Notice>
  );
}
