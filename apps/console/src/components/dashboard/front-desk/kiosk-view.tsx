import { SETTINGS_FORM, type ReceptionSession } from "@academorix/api";
import { useEffectiveSettings, useReceptionBoard } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { ArrowRightFromSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { NoAccess } from "../commerce/kit";
import { SearchFilter } from "../filters";
import { exitKiosk, isDesktop } from "@/lib/desktop";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";
import { kioskIdleMs, useIdleTimeout } from "@/lib/kiosk";

import { DeskBranchFilter, useDeskBranch, useDeskCan } from "./kit";
import { ArrivalsBoard } from "./reception-view";

/*
 * /front-desk/kiosk — the check-in station (spec 057 V.28, backlog 3D.7). The desktop app opens
 * it fullscreen in its own window (`openKiosk`); in a browser it is the same page in a tab. Only
 * today's arrivals, walk-in lookup and pickup — no shell, no navigation. After
 * `frontDesk.kiosk.autoSignOutMinutes` without use (the branch's value when one is picked) the
 * station signs out and lands on the signed-out screen.
 */

const KEY = "frontDesk.kiosk.autoSignOutMinutes";
const EMPTY: readonly ReceptionSession[] = [];

export function KioskView() {
  const t = useT();
  const navigate = useNavigate();
  const { signOut } = useConsoleSession();
  const academy = useTenant().tenant?.name;
  const allowed = useDeskCan("reception.use");
  const board = useReceptionBoard(undefined, allowed.can);
  const [q, setQ] = useState("");
  const desk = useDeskBranch(board.data?.sessions ?? EMPTY);
  const settings = useEffectiveSettings(desk.branch ? `node:${desk.branch}` : "tenant");
  const idleMs = kioskIdleMs(
    settings.data?.entries.find((e) => e.key === KEY)?.value,
    SETTINGS_FORM[KEY],
  );
  const minutes = idleMs / 60_000;

  useIdleTimeout(idleMs, () => {
    void signOut().then(() => navigate("/signed-out", { replace: true }));
  });

  const exit = () => {
    if (isDesktop()) void exitKiosk();
    else void navigate("/front-desk");
  };

  return (
    <main className="min-h-dvh bg-background p-4 text-foreground sm:p-6">
      <header className="mb-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="type-title">{t("console.rest.kiosk.title")}</h1>
          <p className="type-small text-muted">
            {academy ? `${academy} · ` : ""}
            {t("console.rest.kiosk.idleNote", { count: minutes })}
          </p>
        </div>
        <DeskBranchFilter desk={desk} />
        {allowed.can ? (
          <SearchFilter
            label={t("console.rest.reception.findWalkIn")}
            placeholder={t("console.rest.reception.findWalkInPlaceholder")}
            value={q}
            onChange={setQ}
          />
        ) : null}
        <Button variant="secondary" onPress={exit}>
          <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.rest.kiosk.exit")}
        </Button>
      </header>
      {allowed.can ? (
        <div className="space-y-6">
          <ArrivalsBoard board={board} desk={desk} q={q} />
        </div>
      ) : (
        <NoAccess what="the front desk" />
      )}
    </main>
  );
}
