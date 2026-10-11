import { useConnectStatus, useStartConnectOnboarding } from "@academorix/api/react";
import { CircleCheck, CircleExclamation, CircleInfo } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useT } from "@/lib/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Payments → Stripe (S.14, X.55): the academy's live Stripe Connect state
 * (`GET /commerce/admin/connect`, refreshed from Stripe) and the hosted onboarding link
 * (`POST /commerce/admin/connect/onboarding`, which creates the connected account on first use).
 * Both need `finance.manage`; the server answers who may.
 */

export function StripeConnectRows() {
  const t = useT();
  const status = useConnectStatus();
  const start = useStartConnectOnboarding();

  if (status.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.connect.loading")} rows={2} />
      </div>
    );
  if (status.isError)
    return <ErrorNote error={status.error} onRetry={() => void status.refetch()} />;

  const s = status.data;
  const chip =
    s.state === "active" ? (
      <StatusChip
        icon={CircleCheck}
        label={t("console.settings.connect.state.active")}
        tone="success"
      />
    ) : s.state === "not_started" ? (
      <StatusChip
        icon={CircleInfo}
        label={t("console.settings.connect.state.not_started")}
        tone="default"
      />
    ) : (
      <StatusChip
        icon={CircleExclamation}
        label={t.dynamic(`console.settings.connect.state.${s.state}`, s.state)}
        tone="warning"
      />
    );

  const open = async () => {
    try {
      const back = `${window.location.origin}/settings/payments`;
      const r = await start.mutateAsync({ returnUrl: back, refreshUrl: back });
      window.location.assign(r.url);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <SettingsRows>
      <SettingsRow
        description={
          s.state === "active"
            ? t("console.settings.connect.activeBody", { account: s.accountRef ?? "—" })
            : s.state === "not_started"
              ? t("console.settings.connect.startBody")
              : t("console.settings.connect.dueBody", { count: s.currentlyDue.length })
        }
        label={t("console.settings.specs.payments.stripeAccount")}
        trailing={
          <span className="flex flex-wrap items-center justify-end gap-2">
            {chip}
            {s.state === "active" ? null : (
              <Button
                isPending={start.isPending}
                size="sm"
                variant="secondary"
                onPress={() => void open()}
              >
                {s.state === "not_started"
                  ? t("console.settings.connect.start")
                  : t("console.settings.connect.continue")}
              </Button>
            )}
          </span>
        }
      />
      <SettingsRow
        label={t("console.settings.connect.charges")}
        value={
          s.chargesEnabled ? t("console.settings.connect.on") : t("console.settings.connect.off")
        }
      />
      <SettingsRow
        label={t("console.settings.connect.payouts")}
        value={
          s.payoutsEnabled ? t("console.settings.connect.on") : t("console.settings.connect.off")
        }
      />
    </SettingsRows>
  );
}
