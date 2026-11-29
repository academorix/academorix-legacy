import { useHeldInviteCount } from "@academorix/api/react";
import { Flask } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { useI18n } from "@/components/i18n/i18n";

import { Notice } from "@/components/platform/notice";
import { StripHold, StripWords } from "@/components/platform/shell/strip-pending";

import { CoachMark } from "../help/coach-mark";
import { useSetupVisit } from "./setup-visit";

/*
 * The set-up strip (R1-45, ui.md 5f): one line on every page while the academy is not live,
 * "Set-up mode · nothing reaches families yet" and "Go live". Held family invites are counted when
 * the server says some wait. The server decides (`GET /tenancy/readiness`, `live`); only people who
 * manage the academy see it. Settings are never locked by it.
 *
 * It is a banner of the app strip's one slot above the top bar (`platform/shell/strip-model.ts`),
 * so it follows the console's one decision per page visit (`setup-visit.tsx`), never the read
 * live: it is in place from the page's first paint and never pushes a painted page down. Going live
 * (or an answer slower than the boot wait) shows on the next page; the set-up guide at the rail's
 * foot follows the read live meanwhile. The held invites' count is taken once per page too: one
 * that answers after the page painted shows on the next page, so the line never wraps after paint.
 * In the slot (`slotted`) a visit decided out of set-up mode keeps the strip's box, empty.
 */
export function SetupBanner({ slotted = false }: { slotted?: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Only people who manage the academy are ever decided into set-up mode (`useSetup`).
  const decided = useSetupVisit().decided;
  const active = slotted ? decided !== false : decided === true;
  const held = useHeldInviteCount(active);
  const known = held.data ? (held.data.canSend ? held.data.held : 0) : null;
  const [painted, setPainted] = useState({ page: pathname, held: known });
  if (painted.page !== pathname) setPainted({ page: pathname, held: known });
  if (!active)
    return slotted ? (
      <StripHold shape="kept">
        <Notice
          actions={
            <Button size="sm" variant="secondary">
              {t("console.setup.strip.action")}
            </Button>
          }
          icon={Flask}
          kind="tip"
          layout="banner"
        >
          <StripWords>{t("console.setup.strip.text")}</StripWords>
        </Notice>
      </StripHold>
    ) : null;
  const waiting = (painted.page === pathname ? painted.held : known) ?? 0;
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
              {t("console.setup.strip.action")}
            </Button>
          )}
        </CoachMark>
      }
      data-testid="setup-banner"
      icon={Flask}
      kind="tip"
      layout="banner"
    >
      {t("console.setup.strip.text")}
      {waiting > 0 ? ` · ${t("console.setup.strip.held", { count: waiting })}` : ""}
    </Notice>
  );
}
