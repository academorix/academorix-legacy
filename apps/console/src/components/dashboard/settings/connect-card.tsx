import {
  useConnectBalance,
  useConnectPayouts,
  useConnectStatus,
  useStartConnectOnboarding,
} from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleInfo } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useI18n, useT } from "@/lib/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Payments → Stripe (S.14, X.55): the academy's live Stripe Connect state
 * (`GET /commerce/admin/connect`, refreshed from Stripe) and the hosted onboarding link
 * (`POST /commerce/admin/connect/onboarding`, which creates the connected account on first use).
 * Both need `finance.manage`; the server answers who may.
 *
 * Academorix Pay (D6): once the account takes charges, card payments are destination charges on
 * it less Academorix's fee. `MerchantWalletRows` is the merchant wallet — the ledger's view of the
 * Stripe balance (`GET …/connect/balance`, never a stored number); `PayoutRows` lists the
 * account's payouts to the academy's bank, read from Stripe (`GET …/connect/payouts`).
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

export function MerchantWalletRows() {
  const { t, locale } = useI18n();
  const balance = useConnectBalance();
  if (balance.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.connect.walletLoading")} rows={2} />
      </div>
    );
  if (balance.isError)
    return <ErrorNote error={balance.error} onRetry={() => void balance.refetch()} />;
  const { balances, feeBps } = balance.data;
  const fee = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(
    feeBps / 10_000,
  );
  if (!balances.length)
    return (
      <p className="type-small px-4 py-4 text-muted sm:px-5">
        {t("console.settings.connect.walletEmpty", { fee })}
      </p>
    );
  const m = (minor: number, currency: string) => formatMoney(money(minor, currency), locale);
  return (
    <SettingsRows>
      {balances.map((b) => (
        <SettingsRow
          key={b.currency}
          description={t("console.settings.connect.walletBreakdown", {
            collected: m(b.collectedMinor, b.currency),
            fees: m(b.feesMinor, b.currency),
            refunded: m(b.refundedMinor, b.currency),
            paidOut: m(b.paidOutMinor, b.currency),
            fee,
          })}
          label={t("console.settings.connect.walletBalance", { currency: b.currency })}
          value={<span className="tabular-nums">{m(b.balanceMinor, b.currency)}</span>}
        />
      ))}
    </SettingsRows>
  );
}

const PAYOUT_TONE: Record<string, "success" | "warning" | "danger" | "default"> = {
  paid: "success",
  pending: "warning",
  in_transit: "warning",
  failed: "danger",
  canceled: "default",
};

export function PayoutRows() {
  const { t, locale } = useI18n();
  const payouts = useConnectPayouts();
  if (payouts.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.connect.payoutsLoading")} rows={2} />
      </div>
    );
  if (payouts.isError)
    return <ErrorNote error={payouts.error} onRetry={() => void payouts.refetch()} />;
  const list = payouts.data.payouts;
  if (!list.length)
    return (
      <p className="type-small px-4 py-4 text-muted sm:px-5">
        {payouts.data.status.state === "active"
          ? t("console.settings.connect.noPayouts")
          : t("console.settings.connect.payoutsAfterSetup")}
      </p>
    );
  return (
    <SettingsRows>
      {list.slice(0, 10).map((p) => (
        <SettingsRow
          key={p.id}
          description={t("console.settings.connect.arrives", {
            date: new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
              new Date(p.arrivalDate),
            ),
          })}
          label={formatMoney(p.amount, locale)}
          trailing={
            <StatusChip
              icon={
                p.status === "paid"
                  ? CircleCheck
                  : p.status === "failed"
                    ? CircleExclamation
                    : CircleInfo
              }
              label={
                p.status in PAYOUT_TONE
                  ? t.dynamic(`console.settings.connect.payoutStatus.${p.status}`, p.status)
                  : p.status
              }
              tone={PAYOUT_TONE[p.status] ?? "default"}
            />
          }
        />
      ))}
    </SettingsRows>
  );
}
