import { refreshOversight, useSessionExpiry } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Notice } from "@/components/notice/notice";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * "Your session ends in 1:45" (spec 7.8.4): two minutes before the nearer of the idle and absolute ends
 * the authority's policy sets. There is no extend call on a real server: any request touches the realm's
 * idle clock (at most once a minute), so "Keep working" simply asks for the session again, which is a
 * request. It cannot move the absolute end, and then the notice stays until the person signs in again.
 */

const WARN_SECONDS = 120;

export function SessionEndingNotice() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const expiry = useSessionExpiry({ warnSeconds: WARN_SECONDS });
  const [busy, setBusy] = useState(false);
  if (!expiry || expiry.state !== "expiring") return null;
  const seconds = Math.max(0, Math.ceil(expiry.remainingMs / 1000));
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div
      className="fixed inset-x-0 bottom-4 z-50 mx-auto flex w-full max-w-lg px-4"
      data-testid="session-ending"
    >
      <div className="w-full rounded-surface shadow-overlay">
        <Notice kind="warning" role="status" title={t("oversight.auth.ending.title", { time })}>
          <span className="flex flex-wrap items-center gap-3">
            <span>{t("oversight.auth.ending.body")}</span>
            <Button
              isPending={busy}
              size="sm"
              variant="primary"
              onPress={() => {
                setBusy(true);
                // A request is the keep-alive: the session is asked for again.
                void refreshOversight(qc, ["session"])
                  .then(() => notify.success(t("oversight.auth.ending.kept")))
                  .finally(() => setBusy(false));
              }}
            >
              {t("oversight.auth.ending.keep")}
            </Button>
          </span>
        </Notice>
      </div>
    </div>
  );
}
