import { addDaysIso, usableCredit } from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Query } from "encore.dev/api";

import { guard } from "#lib/errors";
import { money } from "../../billing/functions/billing.function";
import { gate } from "../functions/gate.function";
import { grantsRemaining } from "../services/ledger.service";
import { loadNames, type Names } from "../services/names.service";
import { loadSettings } from "../../settings/functions/settings.function";
import { me, read, staff, today } from "../services/shared.service";
import { walkInPayerOf, WALK_IN_LABEL } from "./walk-in.action";
import { walletView } from "../functions/wallet.function";
import type { Money, PayerRefWire, WalletViewWire } from "../functions/wire.function";

/*
 * Console › Wallets (BE-1, pilot): every payer's wallet (balance from the ledger, usable and
 * expiring credit from the lots), the wallet activity feed and one payer's wallet. Read-only;
 * `adjustWallet` (api-admin.ts) is the write. Balances are SUMs over ledger_entries — never
 * stored. Needs `finance.manage`.
 */

export interface WalletRowWire {
  payer: PayerRefWire;
  balance: Money;
  usable: Money;
  expiringSoon: Money;
  grants: number;
  lastActivityAt: string | null;
}

export interface WalletActivityRowWire {
  id: string;
  at: string;
  payer: PayerRefWire;
  kind: string;
  source: string | null;
  /** Signed: + into the wallet, − out of it. */
  amount: Money;
  reason: string;
  expiresOn: string | null;
  actorName: string | null;
}

interface ActivityRaw {
  id: string;
  at: Date | string;
  kind: string;
  memo: string;
  actor: string | null;
  account: string;
  currency: string;
  amount: string;
  source: string | null;
  expires_on: Date | string | null;
}

const payerOfAccount = (account: string) => account.slice("wallet:".length);
const isoDay = (d: Date | string | null) =>
  d === null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);

/** Wallet movements (newest first): one row per ledger transaction that touched a wallet. */
export async function walletActivityRaw(
  em: EntityManager,
  tenantUuid: string,
  q: { payerUserId?: string | null; postingKey?: string | null; limit?: number },
): Promise<ActivityRaw[]> {
  const where: string[] = ["t.tenant_id = ?::uuid", "e.account LIKE 'wallet:%'"];
  const args: unknown[] = [tenantUuid];
  if (q.payerUserId) {
    where.push("e.account = ?");
    args.push(`wallet:${q.payerUserId}`);
  }
  if (q.postingKey) {
    where.push("t.idempotency_key = ?");
    args.push(q.postingKey);
  }
  args.push(Math.min(500, Math.max(1, q.limit ?? 200)));
  return em.execute<ActivityRaw[]>(
    `SELECT t.id::text AS id, t.at, t.kind, t.memo, t.actor_user_id::text AS actor,
            e.account, e.currency, (-e.amount_minor)::text AS amount,
            g.source, g.expires_on
       FROM ledger_transactions t
       JOIN ledger_entries e ON e.txn_id = t.id
       LEFT JOIN credit_grants g ON g.id = t.grant_id
      WHERE ${where.join(" AND ")}
      ORDER BY t.at DESC, t.id DESC
      LIMIT ?`,
    args,
  );
}

export function activityWire(r: ActivityRaw, names: Names): WalletActivityRowWire {
  return {
    id: toPublicId("ledgerTxn", r.id),
    at: new Date(r.at).toISOString(),
    payer: names.payer(payerOfAccount(r.account)),
    kind: r.kind,
    source: r.source ?? null,
    amount: money(Number(r.amount), r.currency),
    reason: r.memo,
    expiresOn: isoDay(r.expires_on),
    actorName: r.actor ? names.payer(toPublicId("user", r.actor)).name : null,
  };
}

/** Names for activity rows: payers (wallet accounts) and the staff who posted them. */
export async function activityNames(em: EntityManager, rows: readonly ActivityRaw[]) {
  const walkIn = await walkInPayerOf(em);
  return loadNames(
    [],
    [
      ...rows.map((r) => payerOfAccount(r.account)),
      ...rows.flatMap((r) => (r.actor ? [toPublicId("user", r.actor)] : [])),
    ],
    new Map(walkIn ? [[walkIn, WALK_IN_LABEL]] : []),
  );
}

/** `GET /commerce/admin/wallets` — every payer with wallet activity, biggest balance first. */
export const adminWallets = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/wallets" },
  async (): Promise<{ wallets: WalletRowWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "finance.manage");
      const day = today();
      const soon = addDaysIso(day, 30);
      const got = await read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows = await em.execute<
          { account: string; currency: string; balance: string; last: Date | string | null }[]
        >(
          `SELECT e.account, e.currency, (-SUM(e.amount_minor))::text AS balance, MAX(t.at) AS last
             FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.txn_id
            WHERE t.tenant_id = ?::uuid AND e.account LIKE 'wallet:%'
            GROUP BY e.account, e.currency
            ORDER BY -SUM(e.amount_minor) DESC
            LIMIT 500`,
          [tenantUuid],
        );
        const lots = await Promise.all(
          rows.map((r) => grantsRemaining(em, payerOfAccount(r.account), r.currency, day)),
        );
        const walkIn = await walkInPayerOf(em);
        return { rows, lots, labels: new Map(walkIn ? [[walkIn, WALK_IN_LABEL]] : []) };
      });
      const names = await loadNames(
        [],
        got.rows.map((r) => payerOfAccount(r.account)),
        got.labels,
      );
      return {
        wallets: got.rows.map((r, k) => {
          const l = got.lots[k]!;
          const expiring = l
            .filter((g) => !g.expired && g.expiresOn !== null && g.expiresOn <= soon)
            .reduce((s, g) => s + g.remainingMinor, 0);
          return {
            payer: names.payer(payerOfAccount(r.account)),
            balance: money(Number(r.balance), r.currency),
            usable: money(usableCredit(l), r.currency),
            expiringSoon: money(expiring, r.currency),
            grants: l.filter((g) => g.remainingMinor > 0 && !g.expired).length,
            lastActivityAt: r.last ? new Date(r.last).toISOString() : null,
          };
        }),
      };
    }),
);

/** `GET /commerce/admin/wallet-activity` — credit in and out, newest first (one payer or all). */
export const adminWalletActivity = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/wallet-activity",
  },
  async (req: {
    payerUserId?: Query<"payerUserId">;
  }): Promise<{ activity: WalletActivityRowWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "finance.manage");
      if (req.payerUserId) fromPublicId("user", req.payerUserId);
      const got = await read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows = await walletActivityRaw(em, tenantUuid, {
          payerUserId: req.payerUserId ?? null,
        });
        return { rows, names: await activityNames(em, rows) };
      });
      return { activity: got.rows.map((r) => activityWire(r, got.names)) };
    }),
);

/** `GET /commerce/admin/wallets/:payerUserId` — one payer's wallet (lots + history) and who they are. */
export const adminWallet = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/wallets/:payerUserId",
  },
  async (req: {
    payerUserId: string;
    currency?: Query<"currency">;
  }): Promise<WalletViewWire & { payer: PayerRefWire }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "finance.manage");
      fromPublicId("user", req.payerUserId);
      const got = await read(a, async (em) => {
        const s = await loadSettings(em);
        const walkIn = await walkInPayerOf(em);
        return {
          view: await walletView(em, req.payerUserId, req.currency ?? s.currency, today()),
          labels: new Map(walkIn ? [[walkIn, WALK_IN_LABEL]] : []),
        };
      });
      const names = await loadNames([], [req.payerUserId], got.labels);
      return { ...got.view, payer: names.payer(req.payerUserId) };
    }),
);
