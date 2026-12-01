import { createHash } from "node:crypto";
import { coded } from "../../lib/errors";

import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { createOutbox } from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";
import { commerce } from "~encore/clients";

import { auditRecorded, type AuditRecordedV1 } from "../../platform/audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";
import { idempotencyActor } from "../../lib/idempotency";
import { authAs } from "../../lib/synthetic-auth";
import { getOrm } from "./orm";
import { actorNames } from "./caller-name";

/*
 * finance writes: one transaction holds the record change, the durable idempotency row, the
 * staged audit event (outbox) and the staged ledger postings. After COMMIT the audit events are
 * published and the postings delivered to commerce's ledger (idempotent on their key); the
 * `finance-deliver` cron retries anything left pending. So an approval can never exist without
 * its accrual reaching the ledger, and a retry never posts twice.
 */

export type Caller = AuthData & { tenantID: string };

export interface StagedPosting {
  key: string;
  kind: "expense_accrued" | "expense_paid" | "payroll_accrued" | "payroll_paid";
  memo: string;
  entries: { account: string; amountMinor: number; currency: string }[];
  expenseId?: string | null;
  payRunId?: string | null;
  costCentre?: string | null;
}

export interface Tx {
  em: EntityManager;
  a: Caller;
  now: Date;
  today: string;
  audit(input: AuditInput): Promise<void>;
  post(p: StagedPosting): Promise<void>;
}

/** `actorKey` for a day- or tenant-derived key any member or job may retry (the replay is shared). */
export const DERIVED_KEY = "derived-key";

const KEY = /^[A-Za-z0-9_.:-]{8,160}$/;

function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined && k !== "idempotencyKey")
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

/*
 * The request hash carries the CALLER (issue register C-37, review M3): the durable row is looked
 * up by (tenant, op, key), so without the caller another member of the academy who reuses a key
 * with an identical body would get the first member's stored answer. A different caller now
 * meets the ordinary "key used for a different request" refusal and learns nothing. A system or
 * job caller must keep a STABLE identity across retries (a fixed label / user id), or its own
 * redelivery would be refused. `actorKey` names a shared identity on purpose (an internal
 * endpoint keyed by a content-derived key that any delivering member or job may retry).
 * Rows written before this change carry the caller-less hash: they still replay for the same
 * request, whoever asks (the writer is unknown), and age out with the table.
 */
const hashOf = (actorId: string | null, request: unknown) =>
  createHash("sha256")
    .update(actorId === null ? canonical(request) : `${actorId}\u0000${canonical(request)}`)
    .digest("hex");

export async function writeOp<T>(
  a: Caller,
  spec: { op: string; key: string | undefined; request: unknown; actorKey?: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!spec.key)
    throw coded.invalidArgument("idempotency_key_required", "Idempotency-Key header is required");
  if (!KEY.test(spec.key))
    throw coded.invalidArgument(
      "finance_idempotency_key_must_be_8_160_characters",
      "Idempotency-Key must be 8–160 characters [A-Za-z0-9_.:-]",
    );
  const key = spec.key;
  const hash = hashOf(spec.actorKey ?? idempotencyActor(a), spec.request);
  const legacyHash = hashOf(null, spec.request);
  const out = await withTenant(await getOrm(), a, async (em) => {
    await em.execute(
      `INSERT INTO known_tenants (tenant_id, root_path, first_seen_at) VALUES (?, ?::ltree, now()) ON CONFLICT DO NOTHING`,
      [fromPublicId("tenant", a.tenantID), a.grantedPaths[0]?.split(".")[0] ?? null],
    );
    await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
      `${a.tenantID}|${spec.op}|${key}`,
    ]);
    const hit = await em.execute<{ request_hash: string; response: unknown }[]>(
      `SELECT request_hash, response FROM financial_idempotency 
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND op = ? AND key = ?`,
      [spec.op, key],
    );
    if (hit[0]) {
      if (hit[0].request_hash !== hash && hit[0].request_hash !== legacyHash)
        throw coded.failedPrecondition(
          "finance_this_idempotency_key_was_used",
          "This Idempotency-Key was used for a different request",
        );
      return { replay: true, value: hit[0].response as T };
    }
    const now = new Date();
    const tx: Tx = {
      em,
      a,
      now,
      today: now.toISOString().slice(0, 10),
      audit: async (input) => {
        const m: AuditRecordedV1 = auditMessage(
          a,
          a.tenantID,
          { idempotencyKey: key, ...input },
          await actorNames(a),
        );
        await outbox.emit(em, a.tenantID, "audit-recorded", m);
      },
      post: async (p) => {
        await em.execute(
          `INSERT INTO ledger_postings (tenant_id, key, kind, memo, entries, expense_id, pay_run_id, cost_centre, state, attempts, created_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?::jsonb, ?, ?, ?, 'pending', 0, now())
           ON CONFLICT (tenant_id, key) DO NOTHING`,
          [
            p.key,
            p.kind,
            p.memo,
            JSON.stringify(p.entries),
            p.expenseId ? fromPublicId("expense", p.expenseId) : null,
            p.payRunId ? fromPublicId("payRun", p.payRunId) : null,
            p.costCentre ?? null,
          ],
        );
      },
    };
    const value = await fn(tx);
    await em.flush();
    await em.execute(
      `INSERT INTO financial_idempotency (tenant_id, op, key, request_hash, response, created_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?::jsonb, now())`,
      [spec.op, key, hash, JSON.stringify(value ?? null)],
    );
    return { replay: false, value };
  });
  if (!out.replay) await deliverSoon(a);
  return out.value;
}

/** The workflows library's outbox over `event_outbox` (14.18): audit events, in order per tenant. */
const outbox = createOutbox({
  getOrm,
  publish: async (_topic, payload) => {
    await auditRecorded.publish(payload as AuditRecordedV1);
  },
  onDeferred: (e) => warn("finance outbox drain deferred", { error: String(e) }),
});

/** Publish pending audit events and deliver pending ledger postings for a tenant. */
export async function deliver(a: Caller): Promise<{ published: number; posted: number }> {
  const orm = await getOrm();
  const published = await outbox.drain(a.tenantID);
  const tenantUuidForPostings = fromPublicId("tenant", a.tenantID);
  const pending = await withTenant(orm, a, (em) =>
    em.execute<StagedPosting[]>(
      `SELECT key, kind, memo, entries, expense_id::text AS "expenseId", pay_run_id::text AS "payRunId", cost_centre AS "costCentre"
         FROM ledger_postings WHERE tenant_id = ?::uuid AND state = 'pending' ORDER BY created_at LIMIT 200`,
      [tenantUuidForPostings],
    ),
  );
  let posted = 0;
  for (const p of pending) {
    try {
      await commerce.postLedger(
        {
          kind: p.kind,
          memo: p.memo,
          entries: p.entries,
          expenseId: p.expenseId ? toPublicId("expense", p.expenseId) : null,
          payRunId: p.payRunId ? toPublicId("payRun", p.payRunId) : null,
          costCentre: p.costCentre ?? null,
          key: p.key,
        },
        { authData: a },
      );
      await withTenant(orm, a, (em) =>
        em.execute(
          `UPDATE ledger_postings SET state = 'posted', posted_at = now(), attempts = attempts + 1 WHERE tenant_id = ?::uuid AND key = ?`,
          [tenantUuidForPostings, p.key],
        ),
      );
      posted++;
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 300) : "failed";
      await withTenant(orm, a, (em) =>
        em.execute(
          `UPDATE ledger_postings SET attempts = attempts + 1, last_error = ? WHERE tenant_id = ?::uuid AND key = ?`,
          [msg, tenantUuidForPostings, p.key],
        ),
      );
      warn("ledger posting deferred", { key: p.key, error: msg });
    }
  }
  return { published, posted };
}

async function deliverSoon(a: Caller) {
  try {
    await deliver(a);
  } catch (e) {
    warn("finance delivery deferred to the cron", {
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/** Internal: deliver every tenant's pending audit events + ledger postings (the cron's body). */
export const deliverPending = api(
  { expose: false, method: "POST", path: "/internal/finance/deliver" },
  async (): Promise<{ published: number; posted: number }> => {
    const orm = await getOrm();
    const tenants = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string; root_path: string | null }[]>(
        `SELECT tenant_id::text AS tenant_id, root_path::text AS root_path FROM known_tenants`,
      );
    let published = 0;
    let posted = 0;
    for (const t of tenants) {
      const tenantID = toPublicId("tenant", t.tenant_id);
      // A server-built system caller: enough for commerce's tenant context, no grants.
      const r = await deliver({
        ...authAs({ tenantID, name: "Finance delivery" }),
        tenantID,
      } as Caller);
      published += r.published;
      posted += r.posted;
    }
    return { published, posted };
  },
);

export const _deliver = new CronJob("finance-deliver", {
  title: "Deliver finance's pending audit events and ledger postings",
  every: "5m",
  endpoint: deliverPending,
});
