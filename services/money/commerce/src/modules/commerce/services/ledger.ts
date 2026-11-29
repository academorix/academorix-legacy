import { coded } from "../../../../../../lib/errors";
import {
  allocateCredit,
  assertBalanced,
  LedgerError,
  type GrantRemaining,
  type LedgerAccount,
  type LedgerEntry,
  type LedgerTxnKind,
  type PaidByChannel,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";

/*
 * The ONE ledger. `post` writes one balanced transaction (checked here with the domain's
 * `assertBalanced`, and again by the database's deferred constraint trigger at COMMIT). Posting
 * is idempotent on its key: a second post with the same key returns the first transaction.
 * Nothing stores a balance — every figure below is a SUM over ledger_entries.
 */

export interface PostRef {
  invoiceId?: string | null;
  orderId?: string | null;
  refundId?: string | null;
  grantId?: string | null;
  expenseId?: string | null;
  payRunId?: string | null;
}

export interface PostInput {
  kind: LedgerTxnKind;
  memo: string;
  entries: readonly LedgerEntry[];
  ref?: PostRef;
  costCentre?: string | null;
  actorUserId?: string | null;
  allocations?: readonly { grantId: string; amountMinor: number }[];
  /** Posting key — unique per tenant; the same key twice posts once. */
  key: string;
  at?: Date;
}

const u = (kind: Parameters<typeof fromPublicId>[0], id: string | null | undefined) =>
  id ? fromPublicId(kind, id) : null;

export async function post(
  em: EntityManager,
  input: PostInput,
): Promise<{ id: string; created: boolean }> {
  const entries = input.entries.filter((e) => e.amountMinor !== 0);
  try {
    assertBalanced(entries);
  } catch (e) {
    if (e instanceof LedgerError) throw APIError.internal(`ledger: ${e.message}`);
    throw e;
  }
  const id = newPublicId("ledgerTxn");
  const r = input.ref ?? {};
  const inserted = await em.execute<{ id: string }[]>(
    `INSERT INTO ledger_transactions
       (id, tenant_id, kind, memo, at, currency, invoice_id, order_id, refund_id, grant_id,
        expense_id, pay_run_id, cost_centre, actor_user_id, idempotency_key)
     VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
     RETURNING id::text AS id`,
    [
      fromPublicId("ledgerTxn", id),
      input.kind,
      input.memo,
      (input.at ?? new Date()).toISOString(),
      entries[0]!.currency,
      u("invoice", r.invoiceId),
      u("order", r.orderId),
      u("refund", r.refundId),
      u("creditGrant", r.grantId),
      r.expenseId ? fromPublicId("expense", r.expenseId) : null,
      r.payRunId ? fromPublicId("payRun", r.payRunId) : null,
      input.costCentre ?? null,
      u("user", input.actorUserId),
      input.key,
    ],
  );
  if (inserted.length === 0) {
    const existing = await em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM ledger_transactions
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND idempotency_key = ?`,
      [input.key],
    );
    return { id: toPublicId("ledgerTxn", existing[0]!.id), created: false };
  }
  const txnUuid = inserted[0]!.id;
  for (const e of entries)
    await em.execute(
      `INSERT INTO ledger_entries (tenant_id, txn_id, account, amount_minor, currency)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?)`,
      [txnUuid, e.account, e.amountMinor, e.currency],
    );
  for (const a of input.allocations ?? [])
    await em.execute(
      `INSERT INTO credit_allocations (tenant_id, txn_id, grant_id, amount_minor)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?)`,
      [txnUuid, fromPublicId("creditGrant", a.grantId), a.amountMinor],
    );
  return { id, created: true };
}

const num = (v: unknown) => Number(v ?? 0);

/** A Postgres array literal for `= ANY(?::uuid[])` (the driver would expand a JS array into a list). */
const pgArray = (ids: readonly string[]) => `{${ids.join(",")}}`;

/** Debit-positive sum of one account (optionally one currency). */
export async function accountBalance(
  em: EntityManager,
  account: LedgerAccount,
  currency?: string,
): Promise<number> {
  const rows = await em.execute<{ s: string }[]>(
    `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND account = ? AND (?::text IS NULL OR currency = ?)`,
    [account, currency ?? null, currency ?? null],
  );
  return num(rows[0]?.s);
}

/** Wallet credit owed to the payer (the wallet is a liability: credit-normal). */
export const walletBalance = async (em: EntityManager, userId: string, currency: string) =>
  -(await accountBalance(em, `wallet:${userId}`, currency));

/** Payments posted against an invoice, by kind (receivable credits). */
export async function invoicePayments(
  em: EntityManager,
  invoiceId: string,
): Promise<{
  wallet: number;
  card: number;
  desk: number;
  /** Money taken (wallet + card + desk, less reversals). Refundable is limited to this. */
  total: number;
  /** An unpaid balance credited by a credit note (no money): it settles the invoice, it is not refundable. */
  credited: number;
  /** `total + credited`: what no longer counts as owed. Amount due = invoice total - settled. */
  settled: number;
}> {
  const invoiceUuid = fromPublicId("invoice", invoiceId);
  const rows = await em.execute<{ kind: string; s: string }[]>(
    `SELECT t.kind, COALESCE(SUM(-e.amount_minor), 0)::text AS s
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND t.invoice_id = ? AND e.account LIKE 'receivable:%'
        AND t.kind IN ('card_payment', 'wallet_payment', 'desk_payment', 'payment_reversal', 'invoice_credit')
      GROUP BY t.kind`,
    [invoiceUuid],
  );
  const by = (k: string) => num(rows.find((r) => r.kind === k)?.s);
  // A reversal (a cash / transfer / terminal payment recorded in error) is negative: it takes
  // the amount back out of what was paid, so the invoice owes it again.
  const out = {
    wallet: by("wallet_payment"),
    card: by("card_payment"),
    desk: by("desk_payment") + by("payment_reversal"),
  };
  const total = out.wallet + out.card + out.desk;
  const credited = by("invoice_credit");
  return { ...out, total, credited, settled: total + credited };
}

/**
 * What card disputes took from the Stripe balance for an invoice and did not give back (withdrawn
 * less reinstated). The bank already returned that money to the cardholder: it is no longer
 * refundable, and no longer available to the card channel.
 */
export async function invoiceDisputed(em: EntityManager, invoiceId: string): Promise<number> {
  const rows = await em.execute<{ s: string }[]>(
    `SELECT COALESCE(SUM(e.amount_minor), 0)::text AS s
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND t.invoice_id = ? AND t.kind = 'dispute_funds' AND e.account = 'disputes'`,
    [fromPublicId("invoice", invoiceId)],
  );
  return Math.max(0, num(rows[0]?.s));
}

/**
 * How much of an invoice each channel can still give back: payments by channel (card = what the
 * academy's Stripe account captured; cash, bank transfer, card terminal = recorded by staff),
 * minus reversals, minus refunds already sent that way. Wallet payments are not a channel (they
 * return to the wallet).
 */
export async function refundChannelsLeft(
  em: EntityManager,
  invoiceId: string,
  exceptRefundId?: string,
): Promise<PaidByChannel> {
  const invoiceUuid = fromPublicId("invoice", invoiceId);
  const paid = await em.execute<{ acct: string; s: string }[]>(
    `SELECT x.acct, SUM(x.amt)::text AS s FROM (
       SELECT -r.amount_minor AS amt,
              (SELECT e.account FROM ledger_entries e WHERE e.txn_id = t.id AND e.amount_minor > 0
                ORDER BY e.amount_minor DESC LIMIT 1) AS acct
         FROM ledger_transactions t JOIN ledger_entries r ON r.txn_id = t.id
        WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND t.invoice_id = ? AND t.kind IN ('card_payment', 'desk_payment')
          AND r.account LIKE 'receivable:%' AND r.amount_minor < 0
       UNION ALL
       SELECT -r.amount_minor AS amt,
              (SELECT e.account FROM ledger_entries e WHERE e.txn_id = t.id AND e.amount_minor < 0
                ORDER BY e.amount_minor LIMIT 1) AS acct
         FROM ledger_transactions t JOIN ledger_entries r ON r.txn_id = t.id
        WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND t.invoice_id = ? AND t.kind = 'payment_reversal'
          AND r.account LIKE 'receivable:%' AND r.amount_minor > 0
     ) x GROUP BY x.acct`,
    [invoiceUuid, invoiceUuid],
  );
  const by = (acct: string) => num(paid.find((r) => r.acct === acct)?.s);
  const out: PaidByChannel = {
    card: by("cash"),
    cash: by("cash_desk"),
    bank_transfer: by("bank"),
    card_terminal: by("terminal_clearing"),
  };
  const sent = await em.execute<{ destination: string; s: string }[]>(
    `SELECT destination, SUM(amount_minor)::text AS s FROM refunds
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND invoice_id = ? AND status NOT IN ('rejected', 'failed')
        AND (?::uuid IS NULL OR id <> ?::uuid)
      GROUP BY destination`,
    [
      invoiceUuid,
      exceptRefundId ? fromPublicId("refund", exceptRefundId) : null,
      exceptRefundId ? fromPublicId("refund", exceptRefundId) : null,
    ],
  );
  for (const c of ["card", "cash", "bank_transfer", "card_terminal"] as const)
    out[c] = Math.max(0, out[c] - num(sent.find((r) => r.destination === c)?.s));
  // A lost dispute took money from the card balance: it cannot be refunded to the card again.
  out.card = Math.max(0, out.card - (await invoiceDisputed(em, invoiceId)));
  return out;
}

/** Cash rounding taken at the desk on an invoice (drawer minus receivable; + = rounded up). */
export async function invoiceDeskRounding(em: EntityManager, invoiceId: string): Promise<number> {
  const invoiceUuid = fromPublicId("invoice", invoiceId);
  const rows = await em.execute<{ s: string }[]>(
    `SELECT COALESCE(SUM(-e.amount_minor), 0)::text AS s
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND t.invoice_id = ? AND t.kind = 'desk_payment' AND e.account = 'adjustments'`,
    [invoiceUuid],
  );
  return num(rows[0]?.s);
}

/** Gross refunded through the ledger for an invoice (processed refunds: refunds + vat debits). */
export async function invoiceRefunded(em: EntityManager, invoiceId: string): Promise<number> {
  const invoiceUuid = fromPublicId("invoice", invoiceId);
  const rows = await em.execute<{ s: string }[]>(
    `SELECT COALESCE(SUM(e.amount_minor), 0)::text AS s
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND t.invoice_id = ? AND t.kind IN ('refund_to_card', 'refund_to_wallet')
        AND e.account IN ('refunds', 'vat')`,
    [invoiceUuid],
  );
  return num(rows[0]?.s);
}

/*
 * Locks for money that two requests could move at once (audit 1, L5). Transaction-scoped advisory
 * locks, taken before the amounts are read, so the second request waits for the first to commit and
 * then sees its postings. Always take the wallet lock before the invoice lock (one order, no
 * deadlock). The idempotency lock in `writeOp` only serialises the SAME key.
 */

/** Serialise every spend of one payer's wallet (lots are read, allocated and debited under it). */
export async function lockPayerWallet(
  em: EntityManager,
  tenantId: string,
  payerUserId: string,
): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `${tenantId}|wallet|${payerUserId}`,
  ]);
}

/** Serialise every payment, reversal and credit on one invoice (amount due is read under it). */
export async function lockInvoice(
  em: EntityManager,
  tenantId: string,
  invoiceId: string,
): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `${tenantId}|invoice|${invoiceId}`,
  ]);
}

/** Wallet-credit lots with what is left of each (amount − allocations), FIFO-ready. */
export async function grantsRemaining(
  em: EntityManager,
  payerUserId: string,
  currency: string,
  today: string,
): Promise<GrantRemaining[]> {
  const rows = await em.execute<
    {
      id: string;
      source: string;
      amount_minor: string;
      currency: string;
      granted_at: Date | string;
      expires_on: string | null;
      reason: string;
      granted_by: string | null;
      used: string;
    }[]
  >(
    `SELECT g.id::text AS id, g.source, g.amount_minor::text AS amount_minor, g.currency, g.granted_at,
            g.expires_on::text AS expires_on, g.reason, g.granted_by::text AS granted_by,
            COALESCE((SELECT SUM(a.amount_minor) FROM credit_allocations a
                       WHERE a.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                         AND a.grant_id = g.id), 0)::text AS used
       FROM credit_grants g
      WHERE g.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND g.payer_user_id = ? AND g.currency = ?
      ORDER BY g.granted_at`,
    [fromPublicId("user", payerUserId), currency],
  );
  return rows.map((r) => {
    const amount = num(r.amount_minor);
    return {
      id: toPublicId("creditGrant", r.id) as GrantRemaining["id"],
      payerUserId: payerUserId as GrantRemaining["payerUserId"],
      source: r.source as GrantRemaining["source"],
      amountMinor: amount,
      currency: r.currency,
      grantedAt: new Date(r.granted_at).toISOString(),
      expiresOn: r.expires_on,
      reason: r.reason,
      grantedBy: r.granted_by
        ? (toPublicId("user", r.granted_by) as GrantRemaining["grantedBy"])
        : null,
      remainingMinor: amount - num(r.used),
      expired: r.expires_on !== null && r.expires_on < today,
    };
  });
}

/** FIFO-by-expiry allocation of a wallet spend (domain rule); short credit is a precondition error. */
export function allocate(grants: readonly GrantRemaining[], amountMinor: number) {
  try {
    return allocateCredit(grants, amountMinor);
  } catch (e) {
    if (e instanceof LedgerError)
      throw coded.failedPrecondition("commerce_ledger_not_allowed_now", e.message);
    throw e;
  }
}

/** Every account's balance per currency — the trial balance. Σ per currency is always 0. */
export async function trialBalance(
  em: EntityManager,
): Promise<{ account: string; currency: string; balance: number }[]> {
  const rows = await em.execute<{ account: string; currency: string; s: string }[]>(
    `SELECT account, currency, SUM(amount_minor)::text AS s FROM ledger_entries
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      GROUP BY account, currency ORDER BY currency, account`,
  );
  return rows.map((r) => ({ account: r.account, currency: r.currency, balance: num(r.s) }));
}

export interface LedgerTxnRow {
  id: string;
  kind: string;
  memo: string;
  at: string;
  currency: string;
  invoiceId: string | null;
  orderId: string | null;
  refundId: string | null;
  grantId: string | null;
  expenseId: string | null;
  payRunId: string | null;
  costCentre: string | null;
  actorUserId: string | null;
  entries: { account: string; amountMinor: number; currency: string }[];
  allocations: { grantId: string; amountMinor: number }[];
}

/** Transactions (with entries) in a time window — for P&L, exports and invariant checks. */
export async function transactions(
  em: EntityManager,
  opts: {
    from?: string | null;
    to?: string | null;
    limit?: number;
    /** Keyset page: rows strictly after this (at, raw uuid id); `at` is compared at ms precision, as returned. */
    after?: { at: string; id: string } | null;
  } = {},
): Promise<LedgerTxnRow[]> {
  const txns = await em.execute<
    {
      id: string;
      kind: string;
      memo: string;
      at: Date | string;
      currency: string;
      invoice_id: string | null;
      order_id: string | null;
      refund_id: string | null;
      grant_id: string | null;
      expense_id: string | null;
      pay_run_id: string | null;
      cost_centre: string | null;
      actor_user_id: string | null;
    }[]
  >(
    `SELECT id::text AS id, kind, memo, at, currency, invoice_id::text AS invoice_id,
            order_id::text AS order_id, refund_id::text AS refund_id, grant_id::text AS grant_id,
            expense_id::text AS expense_id, pay_run_id::text AS pay_run_id, cost_centre,
            actor_user_id::text AS actor_user_id
       FROM ledger_transactions
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND (?::timestamptz IS NULL OR at >= ?::timestamptz)
        AND (?::timestamptz IS NULL OR at < ?::timestamptz)
        AND (?::timestamptz IS NULL
             OR (date_trunc('milliseconds', at), id) > (?::timestamptz, ?::uuid))
      ORDER BY date_trunc('milliseconds', at), id LIMIT ?`,
    [
      opts.from ?? null,
      opts.from ?? null,
      opts.to ?? null,
      opts.to ?? null,
      opts.after?.at ?? null,
      opts.after?.at ?? null,
      opts.after?.id ?? null,
      opts.limit ?? 10_000,
    ],
  );
  if (txns.length === 0) return [];
  const ids = txns.map((t) => t.id);
  const entries = await em.execute<
    { txn_id: string; account: string; amount_minor: string; currency: string }[]
  >(
    `SELECT txn_id::text AS txn_id, account, amount_minor::text AS amount_minor, currency
       FROM ledger_entries
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND txn_id = ANY(?::uuid[]) ORDER BY id`,
    [pgArray(ids)],
  );
  const allocs = await em.execute<{ txn_id: string; grant_id: string; amount_minor: string }[]>(
    `SELECT txn_id::text AS txn_id, grant_id::text AS grant_id, amount_minor::text AS amount_minor
       FROM credit_allocations
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND txn_id = ANY(?::uuid[]) ORDER BY id`,
    [pgArray(ids)],
  );
  const pid = (kind: Parameters<typeof toPublicId>[0], v: string | null) =>
    v ? toPublicId(kind, v) : null;
  return txns.map((t) => ({
    id: toPublicId("ledgerTxn", t.id),
    kind: t.kind,
    memo: t.memo,
    at: new Date(t.at).toISOString(),
    currency: t.currency,
    invoiceId: pid("invoice", t.invoice_id),
    orderId: pid("order", t.order_id),
    refundId: pid("refund", t.refund_id),
    grantId: pid("creditGrant", t.grant_id),
    expenseId: pid("expense", t.expense_id),
    payRunId: pid("payRun", t.pay_run_id),
    costCentre: t.cost_centre,
    actorUserId: pid("user", t.actor_user_id),
    entries: entries
      .filter((e) => e.txn_id === t.id)
      .map((e) => ({ account: e.account, amountMinor: num(e.amount_minor), currency: e.currency })),
    allocations: allocs
      .filter((a) => a.txn_id === t.id)
      .map((a) => ({
        grantId: toPublicId("creditGrant", a.grant_id),
        amountMinor: num(a.amount_minor),
      })),
  }));
}
