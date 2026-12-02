import {
  addDaysIso,
  creditExpiryEntries,
  creditGrantEntries,
  grantsToExpire,
  usableCredit,
  walletAccount,
  type CreditSource,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { money } from "../../billing/functions/billing.function";
import { CreditGrantRow, type CreditGrantE } from "../../../database/entities/entities";
import { grantsRemaining, lockPayerWallet, post, walletBalance } from "../services/ledger.service";
import { actorUserId, tenantRoot, type Tx } from "../services/op.service";
import type { CreditGrantWire, WalletViewWire } from "./wire.function";

/*
 * Wallet credit: lots (credit_grants) with an optional expiry, spent FIFO by expiry
 * (allocations recorded on the spending transaction). The balance is the wallet account's SUM.
 */

export function grantWire(g: CreditGrantE): CreditGrantWire {
  return {
    id: g.id,
    payerUserId: g.payerUserId,
    source: g.source,
    amountMinor: g.amountMinor,
    currency: g.currency,
    grantedAt: g.grantedAt.toISOString(),
    expiresOn: g.expiresOn ?? null,
    reason: g.reason,
    grantedBy: g.grantedBy ?? null,
  };
}

/**
 * Add a lot of credit. `ledger: false` when the money is already posted by the caller (a
 * refund-to-wallet posts refunds/vat → wallet itself).
 */
export async function grantCredit(
  tx: Tx,
  input: {
    payerUserId: string;
    amountMinor: number;
    currency: string;
    source: CreditSource;
    reason: string;
    expiresOn: string | null;
    ledger?: boolean;
    refundId?: string | null;
    orderId?: string | null;
    /** The account the credit comes from; default by source (adjustments / promotions). */
    from?: "opening_balances";
  },
): Promise<CreditGrantE> {
  const id = newPublicId("creditGrant");
  const g = tx.em.create(CreditGrantRow, {
    id,
    tenantId: tx.tenantID as never,
    payerUserId: input.payerUserId as never,
    source: input.source,
    amountMinor: input.amountMinor,
    currency: input.currency,
    grantedAt: tx.now,
    expiresOn: input.expiresOn,
    reason: input.reason,
    grantedBy: actorUserId(tx.actor) as never,
  });
  await tx.em.flush();
  if (input.ledger !== false)
    await post(tx.em, {
      kind: input.source === "manual_adjustment" ? "wallet_adjustment" : "credit_grant",
      memo: input.reason,
      entries: creditGrantEntries(
        input.payerUserId,
        input.amountMinor,
        input.currency,
        input.from ?? (input.source === "manual_adjustment" ? "adjustments" : "promotions"),
      ),
      ref: { grantId: id, refundId: input.refundId ?? null, orderId: input.orderId ?? null },
      actorUserId: actorUserId(tx.actor),
      key: `credit_grant:${id}`,
      at: tx.now,
    });
  await tx.emit({
    topic: "wallet-credited",
    message: {
      version: 1,
      dedupeKey: `wallet-credited:${id}`,
      tenantId: tx.tenantID,
      grantId: id,
      payerUserId: input.payerUserId,
      amount: money(input.amountMinor, input.currency),
      source: input.source,
      reason: input.reason,
      expiresOn: input.expiresOn,
      occurredAt: tx.now.toISOString(),
    },
  });
  return g;
}

/** The payer's wallet: balance (ledger), usable credit (unexpired lots) and the lot list + history. */
export async function walletView(
  em: EntityManager,
  payerUserId: string,
  currency: string,
  today: string,
): Promise<WalletViewWire> {
  const lots = await grantsRemaining(em, payerUserId, currency, today);
  const soon = addDaysIso(today, 30);
  const rows = await em.execute<
    {
      id: string;
      at: Date | string;
      kind: string;
      memo: string;
      amount: string;
      grant_id: string | null;
    }[]
  >(
    `SELECT t.id::text AS id, t.at, t.kind, t.memo, (-SUM(e.amount_minor))::text AS amount, t.grant_id::text AS grant_id
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND e.account = ? AND e.currency = ?
      GROUP BY t.id ORDER BY t.at, t.id`,
    [walletAccount(payerUserId), currency],
  );
  let running = 0;
  const history = rows.map((r) => {
    running += Number(r.amount);
    return {
      id: r.id,
      at: new Date(r.at).toISOString(),
      kind: r.kind,
      description: r.memo,
      amount: money(Number(r.amount), currency),
      balanceAfter: money(running, currency),
      source: null,
      expiresOn: null,
    };
  });
  return {
    balance: money(await walletBalance(em, payerUserId, currency), currency),
    usable: money(usableCredit(lots), currency),
    grants: lots.map((g) => ({
      id: g.id,
      payerUserId: g.payerUserId,
      source: g.source,
      amountMinor: g.amountMinor,
      currency: g.currency,
      grantedAt: g.grantedAt,
      expiresOn: g.expiresOn,
      reason: g.reason,
      grantedBy: g.grantedBy,
      remainingMinor: g.remainingMinor,
      expired: g.expired,
      expiringSoon:
        !g.expired && g.expiresOn !== null && g.expiresOn <= soon && g.remainingMinor > 0,
    })),
    history: history.reverse(),
  };
}

/** Post breakage for every lot whose expiry has passed with a remainder (the expiry cron's body). */
export async function expireCredit(tx: Tx): Promise<number> {
  const tenantUuid = fromPublicId("tenant", tx.tenantID);
  const payers = await tx.em.execute<{ payer: string; currency: string }[]>(
    `SELECT DISTINCT payer_user_id::text AS payer, currency FROM credit_grants
      WHERE tenant_id = ?::uuid AND expires_on IS NOT NULL AND expires_on < ?::date`,
    [tenantUuid, tx.today],
  );
  let n = 0;
  const root = await tenantRoot(tx);
  for (const p of payers) {
    const payer = toPublicId("user", p.payer);
    await lockPayerWallet(tx.em, tx.tenantID, payer);
    for (const g of grantsToExpire(await grantsRemaining(tx.em, payer, p.currency, tx.today))) {
      const r = await post(tx.em, {
        kind: "credit_expiry",
        memo: `Credit expired · ${g.reason}`,
        entries: creditExpiryEntries(payer, g.remainingMinor, p.currency),
        ref: { grantId: g.id },
        allocations: [{ grantId: g.id, amountMinor: g.remainingMinor }],
        key: `credit_expiry:${g.id}`,
        at: tx.now,
      });
      if (!r.created) continue;
      n++;
      await tx.audit({
        action: "wallet.credit_expired",
        scopePath: root,
        target: { type: "wallet", id: payer, label: g.reason },
        changes: [{ field: "expiredMinor", after: g.remainingMinor, class: "public" }],
        dedupeKey: `wallet.credit_expired:${g.id}`,
      });
    }
  }
  return n;
}
