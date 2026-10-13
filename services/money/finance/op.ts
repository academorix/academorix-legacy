import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";
import { commerce } from "~encore/clients";

import { auditRecorded, type AuditRecordedV1 } from "../../platform/audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";
import { authAs } from "../../lib/synthetic-auth";
import { getOrm } from "./orm";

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

export async function writeOp<T>(
  a: Caller,
  spec: { op: string; key: string | undefined; request: unknown },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!spec.key) throw APIError.invalidArgument("Idempotency-Key header is required");
  if (!KEY.test(spec.key))
    throw APIError.invalidArgument("Idempotency-Key must be 8–160 characters [A-Za-z0-9_.:-]");
  const key = spec.key;
  const hash = createHash("sha256").update(canonical(spec.request)).digest("hex");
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
      if (hit[0].request_hash !== hash)
        throw APIError.failedPrecondition("This Idempotency-Key was used for a different request");
      return { replay: true, value: hit[0].response as T };
    }
    const now = new Date();
    const tx: Tx = {
      em,
      a,
      now,
      today: now.toISOString().slice(0, 10),
      audit: async (input) => {
        const m: AuditRecordedV1 = auditMessage(a, a.tenantID, { idempotencyKey: key, ...input });
        await em.execute(
          `INSERT INTO outbox (id, tenant_id, topic, message, created_at)
           VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'audit-recorded', ?::jsonb, now())`,
          [fromPublicId("event", newPublicId("event")), JSON.stringify(m)],
        );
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

/** Publish pending audit events and deliver pending ledger postings for a tenant. */
export async function deliver(a: Caller): Promise<{ published: number; posted: number }> {
  const orm = await getOrm();
  const published = await withTenant(orm, a, async (em) => {
    const tenantUuid = fromPublicId("tenant", a.tenantID);
    const rows = await em.execute<{ id: string; message: AuditRecordedV1 }[]>(
      `SELECT id::text AS id, message FROM outbox WHERE tenant_id = ?::uuid AND published_at IS NULL ORDER BY created_at LIMIT 500 FOR UPDATE SKIP LOCKED`,
      [tenantUuid],
    );
    for (const r of rows) {
      await auditRecorded.publish(r.message);
      await em.execute(
        `UPDATE outbox SET published_at = now() WHERE id = ? AND tenant_id = ?::uuid`,
        [r.id, tenantUuid],
      );
    }
    return rows.length;
  });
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
