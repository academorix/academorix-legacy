import {
  useConnectBalance,
  useConnectPayouts,
  useConnectStatus,
  useSandbox,
  useStartConnectOnboarding,
} from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  formatMinorPlain,
  formatMoney,
  isCapabilityUnlocked,
  money,
  stripeIntegrationState,
} from "@academorix/domain";
import {
  ArrowUpRightFromSquare,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
} from "@gravity-ui/icons";
import { Button, buttonVariants } from "@heroui/react";
import { useLocation } from "react-router";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useI18n, useT } from "@/lib/i18n";

import { downloadCsv, toCsv } from "../crud/csv";
import { RowsSkeleton } from "../ui";
import { useConnectOAuthReturn, useLinkExistingStripe } from "./connect-oauth";
import { SettingsErrorNote, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Payments → Stripe (S.14, X.55): the academy's live Stripe Connect state
 * (`GET /commerce/admin/connect`, refreshed from Stripe) and the hosted onboarding link
 * (`POST /commerce/admin/connect/onboarding`, which creates the connected account on first use).
 * Both need `finance.manage`; the server answers who may.
 *
 * Academorix Pay (D6, ADR 0006): once the account takes charges, card payments are DIRECT charges
 * on it — the academy is the seller, pays Stripe's processing fee and handles VAT, refunds and
 * disputes — and Academorix keeps its application fee. The account uses the full Stripe Dashboard
 * (no Express login link exists for it), so "Open Stripe Dashboard" is a plain link there.
 * `MerchantWalletRows` is the merchant wallet — the ledger's view of the Stripe balance
 * (`GET …/connect/balance`, never a stored number); `PayoutRows` lists the account's payouts to
 * the academy's bank, read from Stripe (`GET …/connect/payouts`).
 */

export const STRIPE_DASHBOARD = "https://dashboard.stripe.com";

export const useFeeLabel = (bps: number) => {
  const { locale } = useI18n();
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(
    bps / 10_000,
  );
};

export function StripeConnectRows() {
  const t = useT();
  const status = useConnectStatus();
  const start = useStartConnectOnboarding();
  const here = useLocation().pathname;
  const existing = useLinkExistingStripe(here);
  useConnectOAuthReturn();
  // A sandbox academy takes no payments while Stripe test-mode routing is off
  // (`stripeSandboxRouting`, services/lib/env-config.ts, row 20.28); the server refuses
  // onboarding there. When it is turned on, show "start" in a sandbox and hide "link existing".
  const inSandbox = useSandbox().data?.isSandbox === true;
  const fee = useFeeLabel(useConnectBalance().data?.feeBps ?? ACADEMY_PLANS.starter.payFeeBps);

  if (status.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.connect.loading")} rows={2} />
      </div>
    );
  if (status.isError)
    return <SettingsErrorNote error={status.error} onRetry={() => void status.refetch()} />;

  const s = status.data;
  const cardsOn = isCapabilityUnlocked({ stripe: stripeIntegrationState(s) }, "card_payments");
  const chip = cardsOn ? (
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
      const back = `${window.location.origin}${here}`;
      const r = await start.mutateAsync({ returnUrl: back, refreshUrl: back });
      window.location.assign(r.url);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <>
      <section aria-label={t("console.settings.connect.group.account")}>
        <h3 className="type-caption px-4 pt-3 pb-1 font-semibold text-muted sm:px-5">
          {t("console.settings.connect.group.account")}
        </h3>
        <SettingsRows>
          <SettingsRow
            description={
              inSandbox
                ? t("console.settings.connect.sandboxBody")
                : cardsOn
                  ? t("console.settings.connect.activeBody", { account: s.accountRef ?? "—" })
                  : s.state === "not_started"
                    ? t("console.settings.connect.startBody")
                    : t("console.settings.connect.dueBody", { count: s.currentlyDue.length })
            }
            label={t("console.settings.specs.payments.stripeAccount")}
            trailing={
              <span className="flex flex-wrap items-center justify-end gap-2">
                {chip}
                {cardsOn || inSandbox ? null : (
                  <Button
                    isPending={start.isPending}
                    size="sm"
                    variant="primary"
                    onPress={() => void open()}
                  >
                    {s.state === "not_started"
                      ? t("console.settings.connect.start")
                      : t("console.settings.connect.continue")}
                  </Button>
                )}
                {s.state === "not_started" ? (
                  <Button
                    isPending={existing.isPending}
                    size="sm"
                    variant="secondary"
                    onPress={() => void existing.open()}
                  >
                    {t("console.settings.connect.haveAccount")}
                  </Button>
                ) : null}
              </span>
            }
          />
          {s.connected ? (
            <SettingsRow
              description={t("console.settings.connect.dashboardHint")}
              label="Stripe" // i18n-ignore: product name
              trailing={
                <a
                  className={buttonVariants({ size: "sm", variant: "secondary" })}
                  href={STRIPE_DASHBOARD}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {t("console.settings.connect.dashboard")}
                  <ArrowUpRightFromSquare aria-hidden className="size-3.5 rtl:-scale-x-100" />
                  <span className="sr-only">{t("console.settings.connect.opensNewTab")}</span>
                </a>
              }
            />
          ) : null}
        </SettingsRows>
      </section>
      <section aria-label={t("console.settings.connect.group.capabilities")}>
        <h3 className="type-caption border-t border-separator px-4 pt-3 pb-1 font-semibold text-muted sm:px-5">
          {t("console.settings.connect.group.capabilities")}
        </h3>
        <SettingsRows>
          <SettingsRow
            description={t("console.settings.connect.sellerBody", { fee })}
            label={t("console.settings.connect.sellerTitle")}
          />
          <SettingsRow
            label={t("console.settings.connect.charges")}
            value={
              s.chargesEnabled
                ? t("console.settings.connect.on")
                : t("console.settings.connect.off")
            }
          />
          <SettingsRow
            label={t("console.settings.connect.payouts")}
            value={
              s.payoutsEnabled
                ? t("console.settings.connect.on")
                : t("console.settings.connect.off")
            }
          />
        </SettingsRows>
      </section>
    </>
  );
}

export function MerchantWalletRows() {
  const { t, locale } = useI18n();
  const balance = useConnectBalance();
  const fee = useFeeLabel(balance.data?.feeBps ?? ACADEMY_PLANS.starter.payFeeBps);
  if (balance.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.connect.walletLoading")} rows={2} />
      </div>
    );
  if (balance.isError)
    return <SettingsErrorNote error={balance.error} onRetry={() => void balance.refetch()} />;
  const { balances } = balance.data;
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
            stripeFees: m(b.stripeFeesMinor, b.currency),
            refunded: m(b.refundedMinor, b.currency),
            paidOut: m(b.paidOutMinor, b.currency),
            fee,
          })}
          label={t("console.settings.connect.walletBalance", { currency: b.currency })}
          value={<span className="tabular-nums">{m(b.balanceMinor, b.currency)}</span>}
        />
      ))}
      <ExportRow
        label={t("console.settings.connect.exportReconciliation")}
        onPress={() => {
          // Spec 058 E.41: the ledger's view of the Stripe balance and the last reconciliation.
          type B = (typeof balances)[number];
          const amt = (k: keyof B) => (b: B) => formatMinorPlain(b[k] as number, b.currency);
          downloadCsv(
            "stripe-reconciliation",
            toCsv<B>(
              [
                {
                  id: "currency",
                  header: t("console.settings.connect.csv.currency"),
                  value: (b) => b.currency,
                },
                {
                  id: "collected",
                  header: t("console.settings.connect.csv.collected"),
                  value: amt("collectedMinor"),
                },
                {
                  id: "fees",
                  header: t("console.settings.connect.csv.academorixFee"),
                  value: amt("feesMinor"),
                },
                {
                  id: "stripeFees",
                  header: t("console.settings.connect.csv.stripeFees"),
                  value: amt("stripeFeesMinor"),
                },
                {
                  id: "refunded",
                  header: t("console.settings.connect.csv.refunded"),
                  value: amt("refundedMinor"),
                },
                {
                  id: "paidOut",
                  header: t("console.settings.connect.csv.paidOut"),
                  value: amt("paidOutMinor"),
                },
                {
                  id: "balance",
                  header: t("console.settings.connect.csv.balance"),
                  value: amt("balanceMinor"),
                },
                {
                  id: "reconciled",
                  header: t("console.settings.connect.csv.lastReconciled"),
                  value: (b) => b.lastReconciledAt ?? "",
                },
                {
                  id: "drift",
                  header: t("console.settings.connect.csv.drift"),
                  value: (b) =>
                    b.driftMinor == null ? "" : formatMinorPlain(b.driftMinor, b.currency),
                },
              ],
              balances,
            ),
          );
        }}
      />
    </SettingsRows>
  );
}

/** A trailing "Download CSV" row under a settings list (the file is built on the device). */
function ExportRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { t } = useI18n();
  return (
    <SettingsRow
      label={label}
      trailing={
        <Button size="sm" variant="secondary" onPress={onPress}>
          {t("console.settings.connect.downloadCsv")}
        </Button>
      }
    />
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
    return <SettingsErrorNote error={payouts.error} onRetry={() => void payouts.refetch()} />;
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
      <ExportRow
        label={t("console.settings.connect.exportPayouts")}
        onPress={() =>
          downloadCsv(
            "stripe-payouts",
            toCsv<(typeof list)[number]>(
              [
                { id: "id", header: t("console.settings.connect.csv.payout"), value: (p) => p.id },
                {
                  id: "status",
                  header: t("console.settings.connect.csv.status"),
                  value: (p) => p.status,
                },
                {
                  id: "amount",
                  header: t("console.settings.connect.csv.amount"),
                  value: (p) => formatMinorPlain(p.amount.amountMinor, p.amount.currency),
                },
                {
                  id: "currency",
                  header: t("console.settings.connect.csv.currency"),
                  value: (p) => p.amount.currency,
                },
                {
                  id: "created",
                  header: t("console.settings.connect.csv.created"),
                  value: (p) => p.createdAt,
                },
                {
                  id: "arrives",
                  header: t("console.settings.connect.csv.arrives"),
                  value: (p) => p.arrivalDate,
                },
              ],
              list,
            ),
          )
        }
      />
    </SettingsRows>
  );
}
