import type { MyOperatorRecovery } from "@academorix/api";
import { useRequestOperatorRecovery } from "@academorix/api/react";
import { Button, Spinner } from "@heroui/react";

import { useI18n } from "@/components/i18n/i18n";
import { canAsk, recoveryView } from "@/functions/recovery";
import { ActionError, StatusNote } from "@/components/ui";

/*
 * "Can't use any of these?" on the Ops sign-in gate (ACA-2707): the operator signed in with the
 * email link but can use none of their second factors. They ask for recovery here; another
 * operator holding `platform_config` approves it in Ops (Recovery requests) after the waiting
 * period, having checked it is them another way. The email link alone never restores anything: an
 * approval only lets the NEXT sign-in set up a new passkey or authenticator app (with new backup
 * codes), and grants no Ops rights by itself. The server decides every step; this page only asks
 * and shows its answer (`GET` / `POST /identity/me/operator-recovery`). No address or factor is
 * shown here.
 */
export function OperatorRecoveryPanel({
  my,
  isError,
  onRetry,
  onBack,
}: {
  /** The server's answer; undefined while it loads. */
  my: MyOperatorRecovery | undefined;
  isError: boolean;
  onRetry: () => void;
  /** Back to the ways to confirm (absent: the account has no way left to show). */
  onBack?: () => void;
}) {
  const { t, format } = useI18n();
  const ask = useRequestOperatorRecovery();
  const view = recoveryView(my);
  const hours = my?.waitHours ?? 24;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t("ops.recovery.title")}</h2>
        <p className="text-sm text-muted">{t("ops.recovery.body", { hours })}</p>
      </div>

      {isError ? (
        <div className="space-y-2" role="alert">
          <p className="text-sm text-danger">{t("ops.confirm.loadError")}</p>
          <Button size="sm" variant="secondary" onPress={onRetry}>
            {t("ops.confirm.retry")}
          </Button>
        </div>
      ) : !my ? (
        <p className="flex items-center gap-2 text-sm text-muted" role="status">
          <Spinner size="sm" />
          {t("ops.confirm.loading")}
        </p>
      ) : (
        <>
          {view === "pending" && my.request ? (
            <StatusNote
              body={t("ops.recovery.pending", { time: format.dateTime(my.request.waitUntil) })}
              status="accent"
              title={t("ops.recovery.pendingTitle")}
            />
          ) : null}
          {view === "signInAgain" ? (
            <StatusNote
              body={t("ops.recovery.approvedSignIn")}
              status="success"
              title={t("ops.recovery.approvedTitle")}
            />
          ) : null}
          {view === "declined" ? (
            <StatusNote status="warning" title={t("ops.recovery.declined")} />
          ) : null}
          {view === "lapsed" ? (
            <StatusNote status="warning" title={t("ops.recovery.lapsed")} />
          ) : null}

          <div className="flex flex-wrap gap-2">
            {canAsk(view) ? (
              <Button isPending={ask.isPending} variant="primary" onPress={() => ask.mutate({})}>
                {t("ops.recovery.ask")}
              </Button>
            ) : null}
            {onBack ? (
              <Button variant="ghost" onPress={onBack}>
                {t("ops.recovery.back")}
              </Button>
            ) : null}
          </div>
          <ActionError error={ask.error} />
        </>
      )}
    </div>
  );
}
