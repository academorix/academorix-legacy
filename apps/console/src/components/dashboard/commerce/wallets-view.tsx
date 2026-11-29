import { AttentionChip, LifecycleChip, notify, ResourceKpis } from "@/components/platform";
import {
  newIdempotencyKey,
  type PayerOption,
  type WalletActivityRow,
  type WalletRow,
} from "@academorix/api";
import {
  useAdjustWallet,
  useAdminLedgerSummary,
  useAdminPayers,
  useAdminWalletActivity,
  useAdminWallets,
} from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { formatMoney, type CreditSource, type Id } from "@academorix/domain";
import { Tooltip } from "@heroui/react";
import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import {
  ConfirmDialog,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
} from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { MerchantWalletRows, PayoutRows } from "../settings/connect-card";
import { moneyTotals } from "../labels";
import {
  CREDIT_SOURCE_LABEL,
  formatDateTime,
  money,
  MoneyText,
  NoAccess,
  useCommerceCan,
  useCommerceLabels,
} from "./kit";
import { PageTabs } from "../layout";
import { academyToday } from "../datetime";

/*
 * /wallets — family wallet balances (derived from the double-entry ledger) and every
 * wallet movement. The "Ledger balanced" indicator reads adminLedgerSummary (its net
 * is always zero). /wallets/adjust — a stepped drawer to credit or debit a wallet
 * (payer → amount, source, reason, optional expiry → review); needs `wallet.adjust`.
 */

function useBalanceColumns() {
  const t = useT();
  return useMemo<readonly ResourceColumn<WalletRow>[]>(
    () => [
      {
        id: "payer",
        header: t("console.commerce.wallets.col.payer"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.payer.name,
        cell: (r) => (
          <span>
            <span className="block font-semibold">{r.payer.name}</span>
            <span className="type-small block text-muted">{r.payer.email}</span>
          </span>
        ),
      },
      {
        id: "balance",
        header: t("console.commerce.wallets.col.balance"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.balance.amountMinor,
        cell: (r) => <MoneyText value={r.balance} />,
      },
      {
        id: "usable",
        header: t("console.commerce.wallets.col.usable"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.usable.amountMinor,
        cell: (r) => <MoneyText value={r.usable} />,
      },
      {
        id: "expiring",
        header: t("console.commerce.wallets.col.expiring"),
        align: "end",
        sortable: true,
        value: (r) => r.expiringSoon.amountMinor,
        cell: (r) =>
          r.expiringSoon.amountMinor ? (
            <span className="type-data text-warning">{money(r.expiringSoon)}</span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "grants",
        header: t("console.commerce.wallets.col.grants"),
        align: "end",
        sortable: true,
        value: (r) => r.grants,
      },
      {
        id: "last",
        header: t("console.commerce.wallets.col.last"),
        sortable: true,
        value: (r) => r.lastActivityAt ?? "",
        cell: (r) =>
          r.lastActivityAt ? (
            <span className="type-data">{formatDate(r.lastActivityAt.slice(0, 10))}</span>
          ) : (
            "—"
          ),
      },
    ],
    [t],
  );
}

function useActivityColumns() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<WalletActivityRow>[]>(
    () => [
      {
        id: "at",
        header: t("console.commerce.wallets.col.when"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.at,
        cell: (r) => (
          <span className="type-data font-semibold whitespace-nowrap">{formatDateTime(r.at)}</span>
        ),
      },
      {
        id: "payer",
        header: t("console.commerce.wallets.col.payer"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.payer.name,
      },
      {
        id: "kind",
        header: t("console.commerce.wallets.col.movement"),
        card: "field",
        value: (r) => L.ledgerKind(r.kind),
      },
      {
        id: "source",
        header: t("console.commerce.wallets.col.source"),
        value: (r) => (r.source ? L.creditSource(r.source) : ""),
      },
      {
        id: "amount",
        header: t("console.commerce.wallets.col.amount"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.amount.amountMinor,
        cell: (r) => (
          <span
            className={
              r.amount.amountMinor < 0 ? "type-data text-danger" : "type-data text-success"
            }
          >
            {r.amount.amountMinor > 0 ? "+" : ""}
            {money(r.amount)}
          </span>
        ),
      },
      { id: "reason", header: t("console.commerce.wallets.col.reason"), value: (r) => r.reason },
      {
        id: "expires",
        header: t("console.commerce.wallets.col.expires"),
        value: (r) => r.expiresOn ?? "",
        cell: (r) =>
          r.expiresOn ? <span className="type-data">{formatDate(r.expiresOn)}</span> : "—",
      },
      {
        id: "actor",
        header: t("console.commerce.wallets.col.by"),
        defaultHidden: true,
        value: (r) => r.actorName ?? t("console.commerce.wallets.system"),
      },
    ],
    [t, L],
  );
}

function LedgerIndicator() {
  const t = useT();
  const q = useAdminLedgerSummary();
  if (!q.data) return null;
  const ok = q.data.net.amountMinor === 0;
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={
          ok
            ? t("console.commerce.wallets.ledger.balanced")
            : t("console.commerce.wallets.ledger.outOfBalance")
        }
        className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <span className="inline-flex">
          {ok ? (
            <LifecycleChip label={t("console.commerce.wallets.ledger.balanced")} status="active" />
          ) : (
            <AttentionChip
              label={t("console.commerce.wallets.ledger.offBy", { amount: money(q.data.net) })}
              status="action_required"
            />
          )}
        </span>
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">
        <div className="space-y-1 type-small">
          <p>
            {t("console.commerce.wallets.ledger.summary", {
              count: q.data.transactions,
              net: money(q.data.net),
            })}
          </p>
          <ul className="type-data">
            {q.data.accounts.slice(0, 8).map((a) => (
              <li key={a.account}>
                {a.account}: {money(a.balance)}
              </li>
            ))}
          </ul>
        </div>
      </Tooltip.Content>
    </Tooltip>
  );
}

export function WalletsView() {
  const t = useT();
  const L = useCommerceLabels();
  const balanceColumns = useBalanceColumns();
  const activityColumns = useActivityColumns();
  const navigate = useNavigate();
  const read = useCommerceCan("refunds.request");
  const adjust = useCommerceCan("wallet.adjust");
  const [params, setParams] = useSearchParams();
  // The academy's own Stripe balance and payouts (read model, `finance.manage`), beside the payer wallets.
  const merchant = roleCan(useConsoleSession().me?.consoleRole ?? null, "finance.manage");
  const rawTab = params.get("tab");
  const tab = rawTab === "activity" || (rawTab === "merchant" && merchant) ? rawTab : "balances";
  const balancesQ = useAdminWallets();
  const activityQ = useAdminWalletActivity();
  const balances = useResource<WalletRow>({
    noun: "wallet",
    plural: "wallets",
    module: "M6",
    list: balancesQ,
  });
  const activity = useResource<WalletActivityRow>({
    noun: "movement",
    plural: "movements",
    module: "M6",
    list: activityQ,
  });

  if (!read.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title={t("console.commerce.wallets.title")} />
        <NoAccess what={t("console.commerce.wallets.noAccessWhat")} />
      </div>
    );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={balances.rows?.length}
        description={
          <>
            {t("console.commerce.wallets.description", {
              held: moneyTotals((balances.rows ?? []).map((r) => r.balance)),
            })}
            {!adjust.can ? ` ${t("console.commerce.wallets.viewOnly")}` : ""}
          </>
        }
        module="M6"
        primary={
          adjust.can
            ? {
                label: t("console.commerce.wallets.adjust"),
                module: "M6",
                onPress: () => void navigate("adjust"),
              }
            : undefined
        }
        secondary={<LedgerIndicator />}
        status="live"
        title={t("console.commerce.wallets.title")}
      />
      <PageTabs
        ariaLabel={t("console.commerce.wallets.tabs")}
        value={tab}
        onChange={(k) => setParams(k === "balances" ? {} : { tab: k }, { replace: true })}
        tabs={[
          { id: "balances", label: t("console.commerce.wallets.tab.balances") },
          { id: "activity", label: t("console.commerce.wallets.tab.activity") },
          ...(merchant
            ? [{ id: "merchant", label: t("console.commerce.wallets.tab.merchant") }]
            : []),
        ]}
      >
        <PageTabs.Panel className="space-y-4 pt-4" id="balances">
          <ResourceKpis
            items={[
              {
                id: "total",
                label: t("console.commerce.wallets.kpi.total"),
                value: (r) => r.length,
              },
              {
                id: "holding",
                label: t("console.commerce.wallets.kpi.holding"),
                value: (r) => r.filter((x) => x.balance.amountMinor > 0).length,
              },
              {
                id: "balance",
                label: t("console.commerce.wallets.kpi.balance"),
                money: (r) => r.map((x) => x.balance),
              },
              {
                id: "expiring",
                label: t("console.commerce.wallets.kpi.expiring"),
                warn: "warning",
                money: (r) => r.map((x) => x.expiringSoon),
              },
            ]}
            label={t("console.commerce.wallets.kpi.label")}
            rows={balances.rows}
          />
          <ResourceTable
            ariaLabel={t("console.commerce.wallets.balancesLabel")}
            columns={balanceColumns}
            csvFilename="wallet-balances"
            empty={{
              title: t("console.commerce.wallets.balancesEmpty"),
              description: t("console.commerce.wallets.balancesEmptyWhy"),
              pictogram: "payment",
            }}
            filters={[
              {
                id: "expiring",
                label: t("console.commerce.wallets.filter.credit"),
                allLabel: t("console.commerce.wallets.filter.allWallets"),
                options: [
                  { id: "expiring", label: t("console.commerce.wallets.col.expiring") },
                  { id: "positive", label: t("console.commerce.wallets.filter.withBalance") },
                ],
                match: (r, v) =>
                  v === "expiring" ? r.expiringSoon.amountMinor > 0 : r.balance.amountMinor > 0,
              },
            ]}
            getRowId={(r) => r.payer.userId}
            initialSort={{ column: "balance", direction: "descending" }}
            resource={balances}
            // Single-row only (ACA-1221): adjusting a wallet is money, never done in bulk.
            rowActions={[
              {
                id: "activity",
                label: t("console.commerce.wallets.viewActivity"),
                onAction: (r) => setParams({ tab: "activity", q: r.payer.name }),
              },
              ...(adjust.can
                ? [
                    {
                      id: "adjust",
                      label: t("console.commerce.wallets.adjustRow"),
                      onAction: (r: WalletRow) => void navigate(`adjust?payer=${r.payer.userId}`),
                    },
                  ]
                : []),
            ]}
            searchPlaceholder={t("console.commerce.wallets.balancesSearch")}
          />
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="activity">
          <ResourceTable
            ariaLabel={t("console.commerce.wallets.activityLabel")}
            columns={activityColumns}
            csvFilename="wallet-activity"
            empty={{
              title: t("console.commerce.wallets.activityEmpty"),
              description: t("console.commerce.wallets.activityEmptyWhy"),
              illustration: "payment",
            }}
            filters={[
              {
                id: "direction",
                label: t("console.commerce.wallets.filter.direction"),
                allLabel: t("console.commerce.wallets.filter.both"),
                options: [
                  { id: "in", label: t("console.commerce.wallets.filter.credits") },
                  { id: "out", label: t("console.commerce.wallets.filter.debits") },
                ],
                match: (r, v) => (v === "in" ? r.amount.amountMinor > 0 : r.amount.amountMinor < 0),
              },
              {
                id: "source",
                label: t("console.commerce.wallets.col.source"),
                allLabel: t("console.commerce.wallets.filter.anySource"),
                options: (Object.keys(CREDIT_SOURCE_LABEL) as CreditSource[]).map((s) => ({
                  id: s,
                  label: L.creditSource(s),
                })),
                match: (r, v) => r.source === v,
              },
            ]}
            getRowId={(r) => r.id}
            initialSort={{ column: "at", direction: "descending" }}
            resource={activity}
            searchPlaceholder={t("console.commerce.wallets.activitySearch")}
          />
        </PageTabs.Panel>
        {merchant ? (
          <PageTabs.Panel className="space-y-6 pt-4" id="merchant">
            <section aria-labelledby="merchant-wallet">
              <h2 className="type-h4 mb-2" id="merchant-wallet">
                {t("console.settings.connect.walletTitle")}
              </h2>
              <MerchantWalletRows />
            </section>
            <section aria-labelledby="merchant-payouts">
              <h2 className="type-h4 mb-2" id="merchant-payouts">
                {t("console.settings.connect.payoutsTitle")}
              </h2>
              <PayoutRows />
            </section>
          </PageTabs.Panel>
        ) : null}
      </PageTabs>
    </div>
  );
}

// --- adjust (stepped drawer) -------------------------------------------------------------------

interface AdjustValues {
  [k: string]: unknown;
  payerUserId: string | null;
  direction: string;
  amountMinor: number | null;
  source: string | null;
  reason: string;
  expiresOn: string | null;
  idempotencyKey: string;
}

interface AdjustData {
  payers: readonly PayerOption[];
  presetPayer: string | null;
  fallbackCurrency: string;
}

const today = () => academyToday();

function useAdjustFlow() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo(
    () =>
      defineCreateFlow<AdjustValues, AdjustData>({
        id: "commerce.wallet.adjust",
        resource: "wallets",
        tier: "drawer",
        module: "M6",
        title: t("console.commerce.wallets.adjust"),
        description: t("console.commerce.wallets.flow.description"),
        submitLabel: t("console.commerce.wallets.flow.submit"),
        review: true,
        draft: false,
        initialValues: (d) => ({
          payerUserId: d.presetPayer,
          direction: "credit",
          amountMinor: null,
          source: "manual_adjustment",
          reason: "",
          expiresOn: null,
          idempotencyKey: newIdempotencyKey(),
        }),
        steps: [
          {
            id: "payer",
            title: t("console.commerce.wallets.col.payer"),
            fields: (d) => [
              {
                name: "payerUserId",
                label: t("console.commerce.wallets.col.payer"),
                kind: "select",
                required: true,
                wide: true,
                options: d.payers.map((p) => ({
                  id: p.userId,
                  label: `${p.name} · ${p.email} · ${t("console.commerce.wallets.flow.balance", { amount: formatMoney(p.walletBalance) })}`,
                })),
              },
            ],
          },
          {
            id: "amount",
            title: t("console.commerce.wallets.col.amount"),
            fields: (d, v) => {
              const payer = d.payers.find((p) => p.userId === v.payerUserId);
              const currency = payer?.walletBalance.currency ?? d.fallbackCurrency;
              return [
                {
                  name: "direction",
                  label: t("console.commerce.wallets.flow.adjustment"),
                  kind: "select",
                  required: true,
                  options: [
                    { id: "credit", label: t("console.commerce.wallets.flow.credit") },
                    { id: "debit", label: t("console.commerce.wallets.flow.debit") },
                  ],
                },
                {
                  name: "amountMinor",
                  label: t("console.commerce.wallets.col.amount"),
                  kind: "money",
                  currency,
                  required: true,
                  description: payer
                    ? t("console.commerce.wallets.flow.currentBalance", {
                        amount: formatMoney(payer.walletBalance),
                      })
                    : undefined,
                },
                {
                  name: "source",
                  label: t("console.commerce.wallets.col.source"),
                  kind: "select",
                  required: true,
                  options: (["make_up", "promo", "manual_adjustment"] as const).map((s) => ({
                    id: s,
                    label: L.creditSource(s),
                  })),
                },
                {
                  name: "expiresOn",
                  label: t("console.commerce.wallets.flow.expiresOn"),
                  kind: "date",
                  hidden: (x) => x.direction !== "credit",
                  description: t("console.commerce.wallets.flow.expiresHint"),
                },
                {
                  name: "reason",
                  label: t("console.commerce.wallets.col.reason"),
                  kind: "textarea",
                  required: true,
                  description: t("console.commerce.wallets.flow.reasonHint"),
                },
              ];
            },
            validate: (v, d) => {
              const e: Record<string, string> = {};
              const bal =
                d.payers.find((p) => p.userId === v.payerUserId)?.walletBalance.amountMinor ?? 0;
              if (v.amountMinor !== null && v.amountMinor <= 0)
                e.amountMinor = t("console.commerce.wallets.error.positiveAmount");
              if (v.direction === "debit" && v.amountMinor !== null && v.amountMinor > bal)
                e.amountMinor = t("console.commerce.wallets.error.belowZero");
              if (v.reason.trim().length < 5) e.reason = t("console.commerce.wallets.error.reason");
              if (v.direction === "credit" && v.expiresOn && v.expiresOn < today())
                e.expiresOn = t("console.commerce.wallets.error.expiryPast");
              return e;
            },
            summarize: (v, d) => {
              const payer = d.payers.find((p) => p.userId === v.payerUserId);
              if (!payer || v.amountMinor === null) return [];
              const signed = v.direction === "debit" ? -v.amountMinor : v.amountMinor;
              return [
                {
                  label: t("console.commerce.wallets.flow.balanceAfter"),
                  value: (
                    <span className="type-data">
                      {formatMoney({
                        amountMinor: payer.walletBalance.amountMinor + signed,
                        currency: payer.walletBalance.currency,
                      })}
                    </span>
                  ),
                },
              ];
            },
          },
        ],
      }),
    [t, L],
  );
}

export function WalletAdjustRoute() {
  const t = useT();
  const adjustFlow = useAdjustFlow();
  const payers = useAdminPayers();
  const wallets = useAdminWallets();
  const adjust = useAdjustWallet();
  const [params] = useSearchParams();
  const academy = useAcademyDefaults();
  const fallbackCurrency = wallets.data?.[0]?.balance.currency ?? academy.currency;
  // Cost money: a dialog names the amount and the person before anything is posted (ui.md "Confirming").
  const [asking, setAsking] = useState<AdjustValues | null>(null);
  const waiting = useRef<((ok: boolean) => void) | null>(null);
  const answer = (ok: boolean) => {
    const resolve = waiting.current;
    waiting.current = null;
    setAsking(null);
    resolve?.(ok);
  };
  const askedPayer = payers.data?.find((p) => p.userId === asking?.payerUserId);
  const askedAmount = askedPayer
    ? formatMoney({
        amountMinor: asking?.amountMinor ?? 0,
        currency: askedPayer.walletBalance.currency,
      })
    : "";
  const debit = asking?.direction === "debit";
  return (
    <>
      <CreateFlow
        data={
          payers.data
            ? { payers: payers.data, presetPayer: params.get("payer"), fallbackCurrency }
            : undefined
        }
        flow={adjustFlow}
        onSubmit={async (v) => {
          const ok = await new Promise<boolean>((resolve) => {
            waiting.current = resolve;
            setAsking(v);
          });
          // X14(c): a cancelled confirm sent nothing; the code tells CreateFlow it is not a failure.
          if (!ok)
            throw Object.assign(new Error(t("console.money.r118.adjust.cancelled")), {
              code: "cancelled" as const,
            });
          const amount = v.direction === "debit" ? -(v.amountMinor ?? 0) : (v.amountMinor ?? 0);
          const row = await adjust.mutateAsync({
            payerUserId: v.payerUserId as Id<"user">,
            amountMinor: amount,
            source: v.source as Exclude<CreditSource, "refund">,
            reason: v.reason.trim(),
            expiresOn: v.direction === "credit" ? v.expiresOn || null : null,
            idempotencyKey: v.idempotencyKey,
          });
          notify.success(
            amount > 0
              ? t("console.commerce.wallets.toast.credited")
              : t("console.commerce.wallets.toast.debited"),
            {
              description: `${row.payer.name}: ${amount > 0 ? "+" : ""}${money(row.amount)}`,
            },
          );
          return { to: "/commerce/wallets?tab=activity" };
        }}
      />
      <ConfirmDialog
        isOpen={asking !== null}
        spec={{
          title: debit
            ? t("console.money.r118.adjust.titleDebit", {
                amount: askedAmount,
                person: askedPayer?.name ?? "",
              })
            : t("console.money.r118.adjust.titleCredit", {
                amount: askedAmount,
                person: askedPayer?.name ?? "",
              }),
          body: debit
            ? t("console.money.r118.adjust.bodyDebit", {
                amount: askedAmount,
                person: askedPayer?.name ?? "",
              })
            : t("console.money.r118.adjust.bodyCredit", {
                amount: askedAmount,
                person: askedPayer?.name ?? "",
              }),
          confirmLabel: debit
            ? t("console.money.r118.adjust.labelDebit", { amount: askedAmount })
            : t("console.money.r118.adjust.labelCredit", { amount: askedAmount }),
          tone: debit ? "danger" : "default",
        }}
        onConfirm={() => answer(true)}
        onOpenChange={(open) => {
          if (!open) answer(false);
        }}
      />
    </>
  );
}
