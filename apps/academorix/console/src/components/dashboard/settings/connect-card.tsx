import {
  useBusinessVerification,
  useConnectBalance,
  useConnectPayouts,
  useConnectStatus,
  useFlag,
  useSandbox,
  useStartConnectOnboarding,
} from "@academorix/api/react";
import { ACADEMY_PLANS, formatMinorPlain, formatMoney, money } from "@academorix/domain";
import { Wallet } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useLocation, useNavigate } from "react-router";

import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { ExternalLink, Notice } from "@/components/platform";
import { KpiGroup } from "@/components/platform/kpi";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";

import { downloadCsv, toCsv } from "../crud";
import { RowsSkeleton } from "../ui";
import { useConnectOAuthReturn, useLinkExistingStripe } from "./connect-oauth";
import { SettingsErrorNote, SettingsRow, SettingsRows } from "./kit";
import {
  connectStateView,
  isBusinessVerified,
  isProviderUnavailable,
  needsBusinessCheck,
  payoutRowBank,
  payoutView,
} from "./pay-model";
import { cardPaymentsOn, OnOffChip, PayoutBankText, ViewChip } from "./pay-parts";
import { flowReturnUrl } from "@/functions/return-origin.function";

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

/**
 * A read from Stripe failed with `unavailable` while the browser did reach the server: Stripe did
 * not answer. A true sentence with Retry, not the offline state (S8, E8). A real loss of connection
 * is not this case (`isProviderUnavailable`) and keeps `SettingsErrorNote`.
 */
function ProviderUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useT();
  return (
    <div className="p-4">
      <Notice
        actions={
          <Button size="sm" variant="secondary" onPress={onRetry}>
            {t("console.state.retry")}
          </Button>
        }
        kind="warning"
        role="alert"
      >
        {message}
      </Notice>
    </div>
  );
}

/** Where the business check lives: Settings → Payments (the page scrolls to it when already there). */
export function useGoToBusinessCheck() {
  const navigate = useNavigate();
  const here = useLocation().pathname;
  return () => {
    if (here === "/settings/payments")
      document.getElementById("business-verification")?.scrollIntoView({ block: "start" });
    else void navigate("/settings/payments");
  };
}

export function StripeConnectRows() {
  const t = useT();
  const status = useConnectStatus();
  const start = useStartConnectOnboarding();
  const here = useLocation().pathname;
  const existing = useLinkExistingStripe(here);
  useConnectOAuthReturn();
  // A sandbox academy takes no payments while Stripe test-mode routing is off
  // (`stripeSandboxRouting`, services/platform/service-kit/env-config.ts, row 20.28); the server refuses
  // onboarding there. When it is turned on, show "start" in a sandbox and hide "link existing".
  const inSandbox = useSandbox().data?.isSandbox === true;
  const fee = useFeeLabel(useConnectBalance().data?.feeBps ?? ACADEMY_PLANS.starter.payFeeBps);
  // The business check, read only to word a refusal (S8): null while unknown (not read, or not
  // the owner / admin). Nothing here turns a button on or off.
  const business = useBusinessVerification();
  const verified = business.data ? isBusinessVerified(business.data.businessCase?.status) : null;
  const goToCheck = useGoToBusinessCheck();

  if (status.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.connect.loading")} rows={2} />
      </div>
    );
  if (status.isError)
    return <SettingsErrorNote error={status.error} onRetry={() => void status.refetch()} />;

  const s = status.data;
  // The server's answer: no Stripe Connect in this academy's country yet (and none linked).
  const cardsOff = s.cardsAvailable === false && !s.connected;
  const chip = (
    <ViewChip
      label={t.dynamic(`console.settings.connect.state.${s.state}`, s.state)}
      view={connectStateView(s.state, cardPaymentsOn(s.state))}
    />
  );

  const open = async () => {
    try {
      const back = flowReturnUrl(here);
      const r = await start.mutateAsync({ returnUrl: back, refreshUrl: back });
      window.location.assign(r.url);
    } catch (e) {
      // "Verify the academy's business first": the server's own sentence, with the way there.
      if (needsBusinessCheck(e, verified))
        notify.apiError(e, {
          action: { label: t("console.pay.businessFirst.go"), onPress: goToCheck },
        });
      else notify.apiError(e);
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
              cardsOff
                ? t("console.money.cardsUnavailable.body")
                : inSandbox
                  ? t("console.settings.connect.sandboxBody")
                  : cardPaymentsOn(s.state)
                    ? t("console.settings.connect.activeBody", { account: s.accountRef ?? "—" })
                    : s.state === "not_started"
                      ? t("console.settings.connect.startBody")
                      : t("console.settings.connect.dueBody", { count: s.currentlyDue.length })
            }
            label={t("console.settings.specs.payments.stripeAccount")}
            trailing={
              <span className="flex flex-wrap items-center justify-end gap-2">
                {chip}
                {cardPaymentsOn(s.state) || inSandbox || cardsOff ? null : (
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
                {s.state === "not_started" && !cardsOff ? (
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
                <ExternalLink href={STRIPE_DASHBOARD}>
                  {t("console.settings.connect.dashboard")}
                </ExternalLink>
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
            trailing={<OnOffChip on={s.chargesEnabled} />}
          />
          <SettingsRow
            label={t("console.settings.connect.payouts")}
            trailing={<OnOffChip on={s.payoutsEnabled} />}
          />
        </SettingsRows>
      </section>
    </>
  );
}

/**
 * The merchant wallet. `figures` (the Academorix Pay page) shows each currency as KPI figures: the
 * balance, then collected, fees, refunded and paid out. Otherwise (Settings → Payments) it is rows.
 * Every amount is integer minor units shown through `formatMoney`; the figures are the server's.
 */
/** Kept outside the element so the EmptyState reads as one tag (`scripts/__tests__/domain-states.test.mjs`). */
const WALLET_ICON = <Wallet aria-hidden className="size-6" />;

export function MerchantWalletRows({ figures = false }: { figures?: boolean }) {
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
    return isProviderUnavailable(balance.error) ? (
      <ProviderUnavailable
        message={t("console.settings.connect.walletUnavailable")}
        onRetry={() => void balance.refetch()}
      />
    ) : (
      <SettingsErrorNote error={balance.error} onRetry={() => void balance.refetch()} />
    );
  const { balances } = balance.data;
  if (!balances.length)
    return figures ? (
      <EmptyState
        className="py-8"
        icon={WALLET_ICON}
        title={t("console.pay.balance.empty")}
        why={t("console.settings.connect.walletEmpty", { fee })}
      />
    ) : (
      <p className="type-small px-4 py-4 text-muted sm:px-5">
        {t("console.settings.connect.walletEmpty", { fee })}
      </p>
    );
  const m = (minor: number, currency: string) => formatMoney(money(minor, currency), locale);
  return (
    <SettingsRows>
      {figures
        ? balances.map((b) => (
            <li key={b.currency} className="space-y-3 px-4 py-4 sm:px-5">
              <KpiGroup label={t("console.pay.balance.figures", { currency: b.currency })}>
                <MetricKpi
                  currency={b.currency}
                  display={m(b.balanceMinor, b.currency)}
                  kind="money"
                  label={t("console.settings.connect.walletBalance", { currency: b.currency })}
                  value={b.balanceMinor}
                />
              </KpiGroup>
              <KpiGroup label={t("console.pay.balance.figures", { currency: b.currency })}>
                {(
                  [
                    ["console.pay.balance.collected", b.collectedMinor],
                    ["console.pay.balance.stripeFees", b.stripeFeesMinor],
                    ["console.pay.balance.fee", b.feesMinor],
                    ["console.pay.balance.refunded", b.refundedMinor],
                    ["console.pay.balance.paidOut", b.paidOutMinor],
                  ] as const
                ).map(([key, minor]) => (
                  <MetricKpi
                    key={key}
                    currency={b.currency}
                    display={m(minor, b.currency)}
                    kind="money"
                    label={t(key)}
                    value={minor}
                  />
                ))}
              </KpiGroup>
            </li>
          ))
        : balances.map((b) => (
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

const PAYOUT_STATUSES = new Set(["paid", "pending", "in_transit", "failed", "canceled"]);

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
    return isProviderUnavailable(payouts.error) ? (
      <ProviderUnavailable
        message={t("console.settings.connect.payoutsUnavailable")}
        onRetry={() => void payouts.refetch()}
      />
    ) : (
      <SettingsErrorNote error={payouts.error} onRetry={() => void payouts.refetch()} />
    );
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
          description={
            <>
              {t("console.settings.connect.arrives", {
                date: new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
                  new Date(p.arrivalDate),
                ),
              })}
              {/* CN-17: the bank of this payout's own currency, or why it is not shown. */}
              <span className="block">
                <PayoutBankText
                  row
                  shown={payoutRowBank(p, payouts.data.status.payoutRead)}
                  onRetry={() => void payouts.refetch()}
                />
              </span>
            </>
          }
          label={formatMoney(p.amount, locale)}
          trailing={
            <ViewChip
              label={
                PAYOUT_STATUSES.has(p.status)
                  ? t.dynamic(`console.settings.connect.payoutStatus.${p.status}`, p.status)
                  : p.status
              }
              view={payoutView(p.status)}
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

/**
 * Settings > Payments, balance and payouts: under the new shell a link to the Balance and payouts
 * page (`/finance/payouts`); under the old one the wallet and payout rows as they were.
 */
export function BalanceAndPayoutsEntry() {
  const t = useT();
  const shellV2 = useFlag("console.shell.v2");
  if (!shellV2)
    return (
      <>
        <MerchantWalletRows />
        <PayoutRows />
      </>
    );
  return (
    <SettingsRows>
      <SettingsRow
        description={t("console.money.r117.entry.body")}
        icon={<Wallet aria-hidden className="size-5" />}
        label={t("console.money.r117.entry.open")}
        to="/finance/payouts"
      />
    </SettingsRows>
  );
}
