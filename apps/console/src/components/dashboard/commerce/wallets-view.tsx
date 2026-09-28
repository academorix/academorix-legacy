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
import { formatMoney, type CreditSource, type Id } from "@academorix/domain";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Chip, Tabs, toast, Tooltip } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { moneyTotals } from "../labels";
import {
  CREDIT_SOURCE_LABEL,
  formatDateTime,
  LEDGER_KIND_LABEL,
  money,
  MoneyText,
  NoAccess,
  useCommerceCan,
} from "./kit";

/*
 * /wallets — family wallet balances (derived from the double-entry ledger) and every
 * wallet movement. The "Ledger balanced" indicator reads adminLedgerSummary (its net
 * is always zero). /wallets/adjust — a stepped drawer to credit or debit a wallet
 * (payer → amount, source, reason, optional expiry → review); needs `wallet.adjust`.
 */

const BALANCE_COLUMNS: readonly ResourceColumn<WalletRow>[] = [
  {
    id: "payer",
    header: "Payer",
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
    header: "Balance",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.balance.amountMinor,
    cell: (r) => <MoneyText value={r.balance} />,
  },
  {
    id: "usable",
    header: "Usable now",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.usable.amountMinor,
    cell: (r) => <MoneyText value={r.usable} />,
  },
  {
    id: "expiring",
    header: "Expiring soon",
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
  { id: "grants", header: "Credit lots", align: "end", sortable: true, value: (r) => r.grants },
  {
    id: "last",
    header: "Last activity",
    sortable: true,
    value: (r) => r.lastActivityAt ?? "",
    cell: (r) =>
      r.lastActivityAt ? (
        <span className="type-data">{formatDate(r.lastActivityAt.slice(0, 10))}</span>
      ) : (
        "—"
      ),
  },
];

const ACTIVITY_COLUMNS: readonly ResourceColumn<WalletActivityRow>[] = [
  {
    id: "at",
    header: "When",
    isPrimary: true,
    sortable: true,
    value: (r) => r.at,
    cell: (r) => (
      <span className="type-data font-semibold whitespace-nowrap">{formatDateTime(r.at)}</span>
    ),
  },
  { id: "payer", header: "Payer", sortable: true, card: "subtitle", value: (r) => r.payer.name },
  { id: "kind", header: "Movement", card: "field", value: (r) => LEDGER_KIND_LABEL(r.kind) },
  { id: "source", header: "Source", value: (r) => (r.source ? CREDIT_SOURCE_LABEL[r.source] : "") },
  {
    id: "amount",
    header: "Amount",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.amount.amountMinor,
    cell: (r) => (
      <span
        className={r.amount.amountMinor < 0 ? "type-data text-danger" : "type-data text-success"}
      >
        {r.amount.amountMinor > 0 ? "+" : ""}
        {money(r.amount)}
      </span>
    ),
  },
  { id: "reason", header: "Reason", value: (r) => r.reason },
  {
    id: "expires",
    header: "Expires",
    value: (r) => r.expiresOn ?? "",
    cell: (r) => (r.expiresOn ? <span className="type-data">{formatDate(r.expiresOn)}</span> : "—"),
  },
  { id: "actor", header: "By", defaultHidden: true, value: (r) => r.actorName ?? "System" },
];

function LedgerIndicator() {
  const q = useAdminLedgerSummary();
  if (!q.data) return null;
  const ok = q.data.net.amountMinor === 0;
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={ok ? "Ledger balanced" : "Ledger out of balance"}
        className="inline-flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Chip color={ok ? "success" : "danger"} size="sm" variant="soft">
          {ok ? (
            <CircleCheck aria-hidden className="size-3" />
          ) : (
            <TriangleExclamation aria-hidden className="size-3" />
          )}
          <Chip.Label>{ok ? "Ledger balanced" : `Ledger off by ${money(q.data.net)}`}</Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">
        <div className="space-y-1 text-sm">
          <p>
            {q.data.transactions} transactions · net {money(q.data.net)}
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
  const navigate = useNavigate();
  const read = useCommerceCan("refunds.request");
  const adjust = useCommerceCan("wallet.adjust");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "activity" ? "activity" : "balances";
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
        <ResourcePageHeader module="M6" status="live" title="Wallets" />
        <NoAccess what="wallets" />
      </div>
    );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={balances.rows?.length}
        description={
          <>
            Family wallet credit — refunds to wallet, make-up credit, promotions and manual
            adjustments. Balances are derived from the ledger (
            {moneyTotals((balances.rows ?? []).map((r) => r.balance))} held).
            {!adjust.can ? " Your role can view wallets but not adjust them." : ""}
          </>
        }
        module="M6"
        primary={
          adjust.can
            ? { label: "Adjust wallet", module: "M6", onPress: () => void navigate("adjust") }
            : undefined
        }
        secondary={<LedgerIndicator />}
        status="live"
        title="Wallets"
      />
      <Tabs
        selectedKey={tab}
        onSelectionChange={(k) =>
          setParams(k === "activity" ? { tab: "activity" } : {}, { replace: true })
        }
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label="Wallet views">
            <Tabs.Tab id="balances">
              Balances
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="activity">
              Activity
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="pt-4" id="balances">
          <ResourceTable
            ariaLabel="Wallet balances"
            columns={BALANCE_COLUMNS}
            csvFilename="wallet-balances"
            empty={{ title: "No wallets with credit", pictogram: "payment" }}
            filters={[
              {
                id: "expiring",
                label: "Credit",
                allLabel: "All wallets",
                options: [
                  { id: "expiring", label: "Expiring soon" },
                  { id: "positive", label: "With a balance" },
                ],
                match: (r, v) =>
                  v === "expiring" ? r.expiringSoon.amountMinor > 0 : r.balance.amountMinor > 0,
              },
            ]}
            getRowId={(r) => r.payer.userId}
            initialSort={{ column: "balance", direction: "descending" }}
            resource={balances}
            rowActions={[
              {
                id: "activity",
                label: "View activity",
                onAction: (r) => setParams({ tab: "activity", q: r.payer.name }),
              },
              ...(adjust.can
                ? [
                    {
                      id: "adjust",
                      label: "Adjust…",
                      onAction: (r: WalletRow) => void navigate(`adjust?payer=${r.payer.userId}`),
                    },
                  ]
                : []),
            ]}
            searchPlaceholder="Payer name or email"
            selectable={false}
          />
        </Tabs.Panel>
        <Tabs.Panel className="pt-4" id="activity">
          <ResourceTable
            ariaLabel="Wallet activity"
            columns={ACTIVITY_COLUMNS}
            csvFilename="wallet-activity"
            empty={{ title: "No wallet activity yet", pictogram: "payment" }}
            filters={[
              {
                id: "direction",
                label: "Direction",
                allLabel: "Credits and debits",
                options: [
                  { id: "in", label: "Credits (+)" },
                  { id: "out", label: "Debits (−)" },
                ],
                match: (r, v) => (v === "in" ? r.amount.amountMinor > 0 : r.amount.amountMinor < 0),
              },
              {
                id: "source",
                label: "Source",
                allLabel: "Any source",
                options: (Object.keys(CREDIT_SOURCE_LABEL) as CreditSource[]).map((s) => ({
                  id: s,
                  label: CREDIT_SOURCE_LABEL[s],
                })),
                match: (r, v) => r.source === v,
              },
            ]}
            getRowId={(r) => r.id}
            initialSort={{ column: "at", direction: "descending" }}
            resource={activity}
            searchPlaceholder="Payer, reason or movement"
            selectable={false}
          />
        </Tabs.Panel>
      </Tabs>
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

const today = () => new Date().toISOString().slice(0, 10);

const adjustFlow = defineCreateFlow<AdjustValues, AdjustData>({
  id: "commerce.wallet.adjust",
  resource: "wallets",
  tier: "drawer",
  module: "M6",
  title: "Adjust wallet",
  description:
    "Credit or debit a family's wallet. Every adjustment is a balanced ledger entry with a reason in the audit log.",
  submitLabel: "Post adjustment",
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
      title: "Payer",
      fields: (d) => [
        {
          name: "payerUserId",
          label: "Payer",
          kind: "select",
          required: true,
          wide: true,
          options: d.payers.map((p) => ({
            id: p.userId,
            label: `${p.name} · ${p.email} · balance ${formatMoney(p.walletBalance)}`,
          })),
        },
      ],
    },
    {
      id: "amount",
      title: "Amount",
      fields: (d, v) => {
        const payer = d.payers.find((p) => p.userId === v.payerUserId);
        const currency = payer?.walletBalance.currency ?? d.fallbackCurrency;
        return [
          {
            name: "direction",
            label: "Adjustment",
            kind: "select",
            required: true,
            options: [
              { id: "credit", label: "Credit (add to wallet)" },
              { id: "debit", label: "Debit (take from wallet)" },
            ],
          },
          {
            name: "amountMinor",
            label: "Amount",
            kind: "money",
            currency,
            required: true,
            description: payer ? `Current balance ${formatMoney(payer.walletBalance)}` : undefined,
          },
          {
            name: "source",
            label: "Source",
            kind: "select",
            required: true,
            options: (["make_up", "promo", "manual_adjustment"] as const).map((s) => ({
              id: s,
              label: CREDIT_SOURCE_LABEL[s],
            })),
          },
          {
            name: "expiresOn",
            label: "Expires on",
            kind: "date",
            hidden: (x) => x.direction !== "credit",
            description: "Optional — unused credit expires to breakage after this day.",
          },
          {
            name: "reason",
            label: "Reason",
            kind: "textarea",
            required: true,
            description: "Goes in the audit log (at least 5 characters).",
          },
        ];
      },
      validate: (v, d) => {
        const e: Record<string, string> = {};
        const bal =
          d.payers.find((p) => p.userId === v.payerUserId)?.walletBalance.amountMinor ?? 0;
        if (v.amountMinor !== null && v.amountMinor <= 0)
          e.amountMinor = "Enter a positive amount.";
        if (v.direction === "debit" && v.amountMinor !== null && v.amountMinor > bal)
          e.amountMinor = "A debit can't take the wallet below zero.";
        if (v.reason.trim().length < 5) e.reason = "At least 5 characters.";
        if (v.direction === "credit" && v.expiresOn && v.expiresOn < today())
          e.expiresOn = "The expiry is in the past.";
        return e;
      },
      summarize: (v, d) => {
        const payer = d.payers.find((p) => p.userId === v.payerUserId);
        if (!payer || v.amountMinor === null) return [];
        const signed = v.direction === "debit" ? -v.amountMinor : v.amountMinor;
        return [
          {
            label: "Balance after",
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
});

export function WalletAdjustRoute() {
  const payers = useAdminPayers();
  const wallets = useAdminWallets();
  const adjust = useAdjustWallet();
  const [params] = useSearchParams();
  const fallbackCurrency = wallets.data?.[0]?.balance.currency ?? "AED";
  return (
    <CreateFlow
      data={
        payers.data
          ? { payers: payers.data, presetPayer: params.get("payer"), fallbackCurrency }
          : undefined
      }
      flow={adjustFlow}
      onSubmit={async (v) => {
        const amount = v.direction === "debit" ? -(v.amountMinor ?? 0) : (v.amountMinor ?? 0);
        const row = await adjust.mutateAsync({
          payerUserId: v.payerUserId as Id<"user">,
          amountMinor: amount,
          source: v.source as Exclude<CreditSource, "refund">,
          reason: v.reason.trim(),
          expiresOn: v.direction === "credit" ? v.expiresOn || null : null,
          idempotencyKey: v.idempotencyKey,
        });
        toast.success(`Wallet ${amount > 0 ? "credited" : "debited"}`, {
          description: `${row.payer.name}: ${amount > 0 ? "+" : ""}${money(row.amount)}`,
        });
        return { to: "/wallets?tab=activity" };
      }}
    />
  );
}
