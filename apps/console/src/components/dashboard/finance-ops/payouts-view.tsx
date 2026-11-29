import { isApiError, type ConnectPayout, type MerchantBalance } from "@academorix/api";
import {
  useConnectBalance,
  useConnectPayouts,
  useConnectStatus,
  useFlag,
} from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { Button } from "@heroui/react";
import { Wallet } from "@gravity-ui/icons";
import { useMemo } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { ExternalLink, Notice, SummaryTable } from "@/components/platform";
import { KpiGroup } from "@/components/platform/kpi";
import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

import {
  recordRouteGate,
  type ResourceColumn,
  ResourcePageHeader,
  ResourceTable,
  useResource,
} from "../crud";
import { DrawerFacts, ResourceDrawer, RouteDrawer } from "../drawer";
import { formatDate, formatMonthYear } from "../format";
import { STRIPE_DASHBOARD } from "../settings/connect-card";
import {
  dueTopics,
  failureOf,
  figuresOf,
  isProviderUnavailable,
  matchOf,
  MATCH_VIEW,
  payoutBankShown,
  payoutRowBank,
  scheduleParts,
  statementAddsUp,
  statementRows,
  weekdayKey,
  type StripeRead,
} from "../settings/pay-model";
import {
  PayoutBankText,
  PayoutStatusChip,
  useForgetBankReads,
  ViewChip,
} from "../settings/pay-parts";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { NoAccess } from "../commerce/kit";

/*
 * /finance/payouts, "Balance and payouts" (R1-17, decision 19): the four figures (Available, On the
 * way to your bank, Held, Next payout), this month's statement, the payout list and a payout's
 * drawer, the bank and the schedule, and a notice when Stripe needs information. Everything is the
 * server's: `GET /commerce/admin/connect/balance` (figures, statement, reconciliation), `.../connect`
 * (state, what is due, the bank, the schedule) and `.../connect/payouts`. When Stripe could not be
 * read the page shows the ledger's figures, leaves the two Stripe-only figures empty and says so.
 * Money is integer minor units through `formatMoney`. Under `console.shell.v2` only; the module
 * gate (`payments`) is the route's (`lib/modules.ts`). Board comparison pending.
 */

export function BalancePayoutsView() {
  // The page lives under the new shell; the old shell keeps Settings > Payments as it was.
  const shellV2 = useFlag("console.shell.v2");
  return shellV2 ? <BalancePayouts /> : <Navigate replace to="/settings/pay" />;
}

const WALLET_ICON = <Wallet aria-hidden className="size-6" />;

function BalancePayouts() {
  const t = useT();
  const navigate = useNavigate();
  // CN-20a: the server decides, not the browser's role matrix. The connect status read requires
  // finance.manage on the server: its permission_denied is the "no access" answer, and the
  // balance and payouts are asked for only once it has answered yes.
  const status = useConnectStatus();
  const denied = isApiError(status.error, "permission_denied");
  const allowed = { can: status.isSuccess };
  const balance = useConnectBalance(allowed.can);
  const payouts = useConnectPayouts(allowed.can);
  useForgetBankReads();

  const header = (
    <ResourcePageHeader
      description={t("console.money.r117.description")}
      title={t("console.money.r117.title")}
    />
  );
  if (denied)
    return (
      <div className="space-y-6">
        {header}
        <NoAccess what={t("console.money.r117.noAccess")} />
      </div>
    );
  if (status.isError)
    return (
      <div className="space-y-6">
        {header}
        <ErrorNote error={status.error} onRetry={() => void status.refetch()} />
      </div>
    );
  if (balance.isError)
    return (
      <div className="space-y-6">
        {header}
        <ErrorNote error={balance.error} onRetry={() => void balance.refetch()} />
      </div>
    );
  if (!balance.data)
    return (
      <div className="space-y-6">
        {header}
        <RowsSkeleton label={t("console.money.r117.loading")} rows={4} />
      </div>
    );

  const stripe: StripeRead = balance.data.stripe ?? "ok";
  const notConnected = stripe === "not_connected" || status.data?.connected === false;
  if (notConnected)
    return (
      <div className="space-y-6">
        {header}
        <EmptyState
          action={
            <Button variant="primary" onPress={() => void navigate("/settings/pay")}>
              {t("console.money.r117.notConnected.action")}
            </Button>
          }
          icon={WALLET_ICON}
          title={t("console.money.r117.notConnected.title")}
          why={t("console.money.r117.notConnected.body")}
        />
      </div>
    );

  const due = dueTopics(status.data?.currentlyDue ?? []);

  return (
    <div className="space-y-6">
      {header}

      {stripe === "unavailable" ? (
        <Notice
          actions={
            <Button size="sm" variant="secondary" onPress={() => void balance.refetch()}>
              {t("console.state.retry")}
            </Button>
          }
          data-testid="payouts-stripe-unavailable"
          kind="warning"
          role="alert"
          title={t("console.money.r117.stripe.unavailable.title")}
        >
          {t("console.money.r117.stripe.unavailable.body")}
        </Notice>
      ) : null}

      {due.length ? (
        <Notice
          actions={
            <Button size="sm" variant="secondary" onPress={() => void navigate("/settings/pay")}>
              {t("console.money.r117.due.go")}
            </Button>
          }
          data-testid="payouts-due"
          kind="warning"
          title={t("console.money.r117.due.title")}
        >
          <span className="block">{t("console.money.r117.due.body")}</span>
          <ul className="mt-1 list-disc space-y-0.5 ps-5">
            {due.map((topic) => (
              <li key={topic}>{t.dynamic(`console.money.r117.due.${topic}`, topic)}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      {balance.data.balances.length === 0 ? (
        <EmptyState
          icon={WALLET_ICON}
          title={t("console.pay.balance.empty")}
          why={t("console.money.r117.payouts.empty.body")}
        />
      ) : (
        balance.data.balances.map((b) => (
          <CurrencyBalance
            key={b.currency}
            balance={b}
            showHeading={balance.data.balances.length > 1}
            stripe={stripe}
          />
        ))
      )}

      <BankAndSchedule
        stripe={stripe}
        status={status.data}
        statusError={status.isError}
        statusPending={status.isPending}
        onRetry={() => void status.refetch()}
      />

      <PayoutList payouts={payouts} />
    </div>
  );
}

/** One currency: the four figures, then this month's statement with the reconciliation. */
function CurrencyBalance({
  balance: b,
  stripe,
  showHeading,
}: {
  balance: MerchantBalance;
  stripe: StripeRead;
  showHeading: boolean;
}) {
  const t = useT();
  const f = figuresOf(b, stripe);
  const m = (minor: number) => formatMoney(money(minor, b.currency));
  const next = f.nextPayout;
  const fromLedger = f.source === "ledger";
  return (
    <section aria-label={b.currency} className="space-y-4">
      {showHeading ? <h2 className="type-h3">{b.currency}</h2> : null}
      <KpiGroup label={t("console.money.r117.figures.label", { currency: b.currency })}>
        <MetricKpi
          currency={b.currency}
          detail={
            f.fromStatement
              ? t("console.money.r117.fig.fromStatement")
              : fromLedger
                ? t("console.money.r117.fig.fromLedger")
                : undefined
          }
          display={m(f.availableMinor)}
          kind="money"
          label={t("console.money.r117.fig.available")}
          value={f.availableMinor}
        />
        <MetricKpi
          currency={b.currency}
          display={f.onTheWayMinor === null ? undefined : m(f.onTheWayMinor)}
          emptyNote={t("console.money.r117.fig.notRead")}
          kind="money"
          label={t("console.money.r117.fig.onTheWay")}
          value={f.onTheWayMinor}
        />
        <MetricKpi
          currency={b.currency}
          detail={t("console.money.r117.fig.heldDetail")}
          display={m(f.heldMinor)}
          kind="money"
          label={t("console.money.r117.fig.held")}
          tone={f.heldMinor > 0 ? "warning" : undefined}
          value={f.heldMinor}
        />
        <MetricKpi
          currency={b.currency}
          detail={
            next
              ? t("console.money.r117.fig.nextArrives", { date: formatDate(next.arrivalDate) })
              : undefined
          }
          display={next ? m(next.amountMinor) : undefined}
          emptyNote={
            fromLedger ? t("console.money.r117.fig.notRead") : t("console.money.r117.fig.nextNone")
          }
          kind="money"
          label={t("console.money.r117.fig.next")}
          value={next ? next.amountMinor : null}
        />
      </KpiGroup>
      <Statement balance={b} />
    </section>
  );
}

function Statement({ balance: b }: { balance: MerchantBalance }) {
  const t = useT();
  const s = b.statement;
  if (!s) return null;
  const month = formatMonthYear(s.periodStart.slice(0, 7));
  const rows = statementRows(s);
  const lines = rows.slice(0, -1);
  const closing = rows[rows.length - 1];
  const match = matchOf(b);
  const m = (minor: number) => formatMoney(money(minor, b.currency));
  return (
    <Panel
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <ViewChip
            label={
              match.state === "differs"
                ? t("console.money.r117.match.differs", { amount: m(match.driftMinor) })
                : t(`console.money.r117.match.${match.state}`)
            }
            view={MATCH_VIEW[match.state]}
          />
          {b.lastReconciledAt ? (
            <span className="type-small text-muted">
              {t("console.money.r117.match.checked", { date: formatDate(b.lastReconciledAt) })}
            </span>
          ) : null}
        </span>
      }
      description={t("console.money.r117.statement.helper")}
      title={t("console.money.r117.statement.title", { month })}
    >
      <SummaryTable
        caption={t("console.money.r117.statement.caption", { month, currency: b.currency })}
        columns={[
          {
            id: "line",
            header: t("console.money.r117.statement.col.line"),
            cell: (r) => t.dynamic(`console.money.r117.statement.row.${r.id}`, r.id),
          },
          {
            id: "amount",
            header: t("console.money.r117.statement.col.amount"),
            align: "end",
            cell: (r) => <span className="type-data">{m(r.minor)}</span>,
          },
        ]}
        getRowId={(r) => r.id}
        minWidth={320}
        rows={lines}
        totals={[
          {
            id: "closing",
            label: t("console.money.r117.statement.row.closing"),
            value: m(closing.minor),
            tone: "strong",
          },
          {
            id: "held",
            label: t("console.money.r117.statement.held"),
            value: m(s.heldMinor),
          },
        ]}
      />
      <p className="type-small mt-2 text-muted">{t("console.money.r117.statement.heldNote")}</p>
      {statementAddsUp(s) ? null : (
        <Notice className="mt-3" kind="danger" role="alert">
          {t("console.money.r117.statement.mismatch")}
        </Notice>
      )}
    </Panel>
  );
}

/** The bank as "•••• 1234" with its name, and the schedule in words. Both read from Stripe per view. */
function BankAndSchedule({
  stripe,
  status,
  statusError,
  statusPending,
  onRetry,
}: {
  stripe: StripeRead;
  status: ReturnType<typeof useConnectStatus>["data"];
  statusError: boolean;
  statusPending: boolean;
  onRetry: () => void;
}) {
  const t = useT();
  const unread = stripe !== "ok" || statusError;
  const parts = scheduleParts(status?.payoutSchedule);
  const delay = parts ? t("console.money.r117.schedule.delay", { days: parts.days }) : "";
  const weekday = parts ? weekdayKey(parts.weekday) : null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel
        description={t("console.money.r117.bank.helper")}
        title={t("console.money.r117.bank.title")}
      >
        {statusPending ? (
          <RowsSkeleton label={t("console.money.r117.loading")} rows={1} />
        ) : unread ? (
          <p className="type-small text-muted">{t("console.money.r117.notRead")}</p>
        ) : (
          // CN-17: a failed read offers a retry, a withheld one says why; never "no bank" by mistake.
          <p className="type-small">
            <PayoutBankText shown={payoutBankShown(status)} onRetry={onRetry} />
          </p>
        )}
      </Panel>
      <Panel title={t("console.money.r117.schedule.title")}>
        <div className="space-y-2">
          {statusPending ? (
            <RowsSkeleton label={t("console.money.r117.loading")} rows={1} />
          ) : unread || !parts ? (
            <p className="type-small text-muted">{t("console.money.r117.notRead")}</p>
          ) : parts.kind === "manual" ? (
            <p>{t("console.money.r117.schedule.manual")}</p>
          ) : parts.kind === "daily" ? (
            <p>{t("console.money.r117.schedule.daily", { delay })}</p>
          ) : parts.kind === "weekly" ? (
            <p>
              {t("console.money.r117.schedule.weekly", {
                weekday: weekday
                  ? t.dynamic(`console.money.r117.weekday.${weekday}`, weekday)
                  : (parts.weekday ?? "—"),
                delay,
              })}
            </p>
          ) : (
            <p>{t("console.money.r117.schedule.monthly", { day: parts.day ?? "—", delay })}</p>
          )}
          <ExternalLink href={`${STRIPE_DASHBOARD}/settings/payouts`}>
            {t("console.money.r117.schedule.change")}
          </ExternalLink>
        </div>
      </Panel>
    </div>
  );
}

function PayoutList({ payouts }: { payouts: ReturnType<typeof useConnectPayouts> }) {
  const t = useT();
  const read = payouts.data?.status.payoutRead;
  const navigate = useNavigate();
  const list = useMemo(
    () => ({
      data: payouts.data?.payouts,
      isPending: payouts.isPending,
      isError: payouts.isError,
      error: payouts.error,
      isFetching: payouts.isFetching,
      refetch: payouts.refetch,
    }),
    [
      payouts.data,
      payouts.isPending,
      payouts.isError,
      payouts.error,
      payouts.isFetching,
      payouts.refetch,
    ],
  );
  const resource = useResource<ConnectPayout>({
    noun: "payout",
    plural: "payouts",
    list,
  });
  const columns = useMemo<readonly ResourceColumn<ConnectPayout>[]>(
    () => [
      {
        id: "amount",
        header: t("console.money.r117.payouts.col.amount"),
        isPrimary: true,
        align: "end",
        value: (p) => p.amount.amountMinor,
        csvValue: (p) => formatMoney(p.amount),
        cell: (p) => <span className="type-data whitespace-nowrap">{formatMoney(p.amount)}</span>,
      },
      {
        id: "status",
        header: t("console.money.r117.payouts.col.status"),
        card: "status",
        value: (p) => p.status,
        cell: (p) => <PayoutStatusChip status={p.status} />,
      },
      {
        id: "arrives",
        header: t("console.money.r117.payouts.col.arrives"),
        card: "subtitle",
        value: (p) => p.arrivalDate,
        cell: (p) => formatDate(p.arrivalDate),
      },
      {
        id: "created",
        header: t("console.money.r117.payouts.col.created"),
        defaultHidden: true,
        value: (p) => p.createdAt,
        cell: (p) => formatDate(p.createdAt),
      },
      {
        // CN-17: the bank of this payout's own currency (last 4 + bank name), or why there is none.
        id: "bank",
        header: t("console.money.payoutBank.col"),
        value: (p) => p.bank?.last4 ?? "",
        csvValue: (p) => (p.bank ? `${p.bank.last4} ${p.bank.bankName ?? ""}`.trim() : ""),
        cell: (p) => <PayoutBankText row shown={payoutRowBank(p, read)} />,
      },
      {
        // M5 (R1-35): the bank's own reference; empty where the bank returns none.
        id: "bankReference",
        header: t("console.money.r135.payouts.col.bankReference"),
        defaultHidden: true,
        value: (p) => p.bankReference ?? "",
        cell: (p) =>
          p.bankReference ? <span className="type-data">{p.bankReference}</span> : null,
      },
    ],
    [t, read],
  );

  if (payouts.isError && isProviderUnavailable(payouts.error))
    return (
      <Panel title={t("console.money.r117.payouts.title")}>
        <Notice
          actions={
            <Button size="sm" variant="secondary" onPress={() => void payouts.refetch()}>
              {t("console.state.retry")}
            </Button>
          }
          kind="warning"
          role="alert"
        >
          {t("console.money.r117.payouts.unavailable")}
        </Notice>
      </Panel>
    );

  return (
    <section aria-label={t("console.money.r117.payouts.title")} className="space-y-3">
      <h2 className="type-h3">{t("console.money.r117.payouts.title")}</h2>
      <ResourceTable
        ariaLabel={t("console.money.r117.payouts.title")}
        columns={columns}
        csvFilename="payouts"
        empty={{
          title: t("console.money.r117.payouts.empty.title"),
          description: t("console.money.r117.payouts.empty.body"),
          pictogram: "payment",
        }}
        getRowId={(p) => p.id}
        initialSort={{ column: "arrives", direction: "descending" }}
        resource={resource}
        // Single-row only (ACA-1221): a payout only opens; there is nothing to do in bulk.
        rowActions={[
          {
            id: "open",
            label: t("console.money.r117.payouts.open"),
            onAction: (p) => void navigate(p.id),
          },
        ]}
        searchPlaceholder={t("console.money.r117.payouts.search")}
        onView={(p) => void navigate(p.id)}
      />
    </section>
  );
}

/** /finance/payouts/:id, the payout drawer. */
export function PayoutDetailRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer kind="payout" ariaLabel={t("console.money.r117.drawer.title")} size="md">
      <PayoutDetail id={id} />
    </RouteDrawer>
  );
}

function PayoutDetail({ id }: { id: string | undefined }) {
  const t = useT();
  const q = useConnectPayouts();
  useForgetBankReads();
  const close = t("console.money.r117.drawer.close");
  const title = t("console.money.r117.drawer.title");
  const found = q.data?.payouts.find((x) => x.id === id);
  const gate = recordRouteGate({
    q,
    found: Boolean(found),
    title,
    cancelLabel: close,
    skeleton: <RowsSkeleton label={t("console.money.r117.drawer.loading")} rows={4} />,
    notFound: t("console.money.r117.drawer.notFound"),
  });
  if (gate) return gate;
  const p = found!;
  const failure = failureOf(p.status, p.failureCode);
  return (
    <ResourceDrawer
      cancelLabel={close}
      meta={<PayoutStatusChip status={p.status} />}
      title={formatMoney(p.amount)}
      subtitle={title}
    >
      <div className="space-y-4">
        {failure ? (
          <Notice
            data-testid="payout-failure"
            kind="danger"
            role="alert"
            title={t("console.money.r117.drawer.failure")}
          >
            {t.dynamic(`console.money.r117.failure.${failure}`, failure)}
          </Notice>
        ) : null}
        <DrawerFacts
          items={[
            { label: t("console.money.r117.drawer.amount"), value: formatMoney(p.amount) },
            {
              label: t("console.money.r117.drawer.status"),
              value: <PayoutStatusChip status={p.status} />,
            },
            { label: t("console.money.r117.drawer.arrives"), value: formatDate(p.arrivalDate) },
            { label: t("console.money.r117.drawer.created"), value: formatDate(p.createdAt) },
            {
              label: t("console.money.payoutBank.col"),
              value: (
                <PayoutBankText
                  row
                  shown={payoutRowBank(p, q.data?.status.payoutRead)}
                  onRetry={() => void q.refetch()}
                />
              ),
              wide: true,
            },
            { label: t("console.money.r117.drawer.reference"), value: p.id, wide: true },
            {
              label: t("console.money.r135.drawer.bankReference"),
              value: p.bankReference ? (
                <span className="type-data">{p.bankReference}</span>
              ) : (
                <span className="text-muted">
                  {t("console.money.r135.drawer.bankReferenceNone")}
                </span>
              ),
              wide: true,
            },
          ]}
        />
        <ExternalLink href={`${STRIPE_DASHBOARD}/payouts/${encodeURIComponent(p.id)}`}>
          {t("console.money.r117.drawer.viewOnStripe")}
        </ExternalLink>
      </div>
    </ResourceDrawer>
  );
}
