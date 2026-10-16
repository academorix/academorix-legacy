import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";

import {
  PURPOSES,
  type BusinessVerificationProvider,
  type IndividualVerificationProvider,
  type ProviderBase,
  type ProviderUpdate,
} from "./domain";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationEvidenceRow,
} from "./entities";
import { flushOutbox, flushSoon, knownTenants } from "./outbox";
import { getOrm } from "./orm";
import { latestPolicy } from "./policy";
import { providerByKey } from "./providers/registry";
import { applyUpdate, auditCase, moveCase, systemActor } from "./store";

/*
 * verification's background work (backlog 17.4). Each job iterates the tenants this service has
 * written for and enters each one (RLS applies); one tenant failing never stops the others.
 *
 *   verification-outbox-relay   1m   publish audit + domain events left in the outbox
 *   verification-reconcile      15m  fetch the decision of sessions with no final webhook (the
 *                                    provider drops a delivery after two retries)
 *   verification-evidence       1h   delete provider-held evidence past its deadline (retention or
 *                                    an erasure request), audited; failures retry with a cap
 *   verification-expiry         daily verified results past their expiry → expired
 *   verification-retention      daily purge closed case records past the policy's record period
 *                                    (only when counsel has set one: `recordRetentionDays`)
 */

type AnyProvider = ProviderBase & IndividualVerificationProvider & BusinessVerificationProvider;
export type Resolve = (key: string) => AnyProvider | null;

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Deletion attempts before a row stops retrying and needs a person (logged). */
export const MAX_DELETE_ATTEMPTS = 20;

async function eachTenant(job: string, fn: (tenantId: string) => Promise<number>): Promise<{ tenants: number; items: number }> {
  const out = { tenants: 0, items: 0 };
  for (const t of await knownTenants()) {
    try {
      out.items += await fn(t);
      out.tenants++;
    } catch (e) {
      error(`${job} failed for a tenant`, { tenant: t, error: e instanceof Error ? e.message : "unknown" });
    }
  }
  return out;
}

/* ---- outbox relay --------------------------------------------------------------------------- */

export const relayOutbox = api(
  { expose: false, method: "POST", path: "/internal/verification/relay-outbox" },
  async (): Promise<{ tenants: number; items: number }> =>
    eachTenant("verification outbox relay", flushOutbox),
);

/* ---- reconciliation ------------------------------------------------------------------------- */

/** One tenant: poll the provider for open sessions that went quiet. */
export async function reconcileTenant(tenantId: string, resolve: Resolve = providerByKey, now = new Date()): Promise<number> {
  const due = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.find(
      VerificationAttemptRow,
      {
        completedAt: null,
        createdAt: { $lt: new Date(now.getTime() - 15 * MINUTE), $gt: new Date(now.getTime() - 30 * DAY) },
        $or: [{ lastPolledAt: null }, { lastPolledAt: { $lt: new Date(now.getTime() - 30 * MINUTE) } }],
      },
      { orderBy: { createdAt: "asc" }, limit: 25 },
    );
    for (const r of rows) r.lastPolledAt = now;
    await em.flush();
    return rows.map((r) => ({
      provider: r.provider,
      sessionId: r.providerSessionId,
      tenantId,
      caseId: r.caseId as string,
      attemptId: r.id as string,
      kind: r.kind,
    }));
  });
  let applied = 0;
  for (const d of due) {
    const p = resolve(d.provider);
    if (!p) continue;
    let u: ProviderUpdate;
    try {
      u = d.kind === "business" ? await p.getBusinessDecision(d.sessionId) : await p.getDecision(d.sessionId);
    } catch (e) {
      const gone = e instanceof Error && "status" in e && (e as { status: number }).status === 404;
      if (!gone) {
        warn("verification reconcile: decision fetch failed", { error: e instanceof Error ? e.name : "unknown" });
        continue;
      }
      // The session no longer exists at the provider (expired and removed, or deleted there).
      u = { sessionId: d.sessionId, kind: d.kind === "business" ? "business" : "individual", status: "expired", reasons: [], occurredAt: now, facts: null, parties: null };
    }
    if ((await applyUpdate(d, u, now, systemActor("Verification reconciliation"))) === "applied") applied++;
  }
  return applied;
}

export const reconcile = api(
  { expose: false, method: "POST", path: "/internal/verification/reconcile" },
  async (): Promise<{ tenants: number; items: number }> =>
    eachTenant("verification reconcile", (t) => reconcileTenant(t)),
);

/* ---- evidence deletion ---------------------------------------------------------------------- */

/** One tenant: delete due provider-held evidence; a tombstone (audit) records each deletion. */
export async function deleteDueEvidence(tenantId: string, resolve: Resolve = providerByKey, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const due = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      VerificationEvidenceRow,
      { deletedAt: null, deleteAfter: { $lte: now }, deleteAttempts: { $lt: MAX_DELETE_ATTEMPTS } },
      { orderBy: { deleteAfter: "asc" }, limit: 50 },
    ),
  );
  let deleted = 0;
  for (const ev of due) {
    const p = resolve(ev.provider);
    let outcome: "deleted" | "gone" | null = null;
    let failure: string | null = p ? null : "unknown_provider";
    if (p)
      try {
        outcome = await p.deleteEvidence({
          providerRef: ev.providerRef,
          erasure: ev.privacyErasure,
          instructionId: ev.id as string,
        });
      } catch (e) {
        failure =
          e instanceof Error && "status" in e ? `http_${(e as { status: number }).status}` : e instanceof Error ? e.name : "unknown";
      }
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const row = await em.findOneOrFail(VerificationEvidenceRow, { id: ev.id });
      if (outcome) {
        row.deletedAt = now;
        row.lastError = null;
        const c = await em.findOne(VerificationCaseRow, { id: row.caseId });
        if (c)
          await auditCase(em, c, systemActor("Verification retention"), {
            action: "verification_case.evidence_deleted",
            changes: [
              { field: "evidence", after: row.id as string, class: "public" },
              { field: "erasure", after: row.privacyErasure, class: "public" },
              { field: "outcome", after: outcome, class: "public" },
            ],
            dedupeKey: `verification:evidence:${row.id as string}:deleted`,
          });
      } else {
        row.deleteAttempts += 1;
        row.lastError = failure;
        if (row.deleteAttempts >= MAX_DELETE_ATTEMPTS)
          error("verification evidence deletion keeps failing; needs a person", {
            evidence: row.id as string,
            error: failure ?? "unknown",
          });
      }
      await em.flush();
    });
    if (outcome) deleted++;
  }
  if (deleted) await flushSoon(tenantId);
  return deleted;
}

export const deleteEvidence = api(
  { expose: false, method: "POST", path: "/internal/verification/delete-evidence" },
  async (): Promise<{ tenants: number; items: number }> =>
    eachTenant("verification evidence deletion", (t) => deleteDueEvidence(t)),
);

/* ---- expiry --------------------------------------------------------------------------------- */

/** One tenant: verified results past their expiry (policy period or the document's) → expired. */
export async function expireTenant(tenantId: string, now = new Date()): Promise<number> {
  const n = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.find(
      VerificationCaseRow,
      { status: "verified", expiresAt: { $lte: now } },
      { limit: 200 },
    );
    let moved = 0;
    for (const c of rows) {
      const docExpired = !!c.facts?.documentExpiry && new Date(`${c.facts.documentExpiry}T23:59:59Z`) <= now;
      if (await moveCase(em, c, "expired", docExpired ? ["document_expired"] : [], now, systemActor("Verification expiry")))
        moved++;
    }
    await em.flush();
    return moved;
  });
  if (n) await flushSoon(tenantId);
  return n;
}

export const expire = api(
  { expose: false, method: "POST", path: "/internal/verification/expire" },
  async (): Promise<{ tenants: number; items: number }> =>
    eachTenant("verification expiry", (t) => expireTenant(t)),
);

/* ---- record retention ----------------------------------------------------------------------- */

/**
 * One tenant: purge closed cases past their purpose's `recordRetentionDays` — only once all their
 * provider evidence is deleted. Nothing happens while the period is unset (counsel, 18.8). The
 * audit log keeps the tombstone (ids only).
 */
export async function purgeTenant(tenantId: string, now = new Date()): Promise<number> {
  const n = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const t = fromPublicId("tenant", tenantId);
    let purged = 0;
    for (const purpose of PURPOSES) {
      const days = latestPolicy(purpose).recordRetentionDays;
      if (days === null) continue;
      const cutoff = new Date(now.getTime() - days * DAY);
      const cases = await em.find(
        VerificationCaseRow,
        { purpose, parentCaseId: null, closedAt: { $lt: cutoff } },
        { limit: 100 },
      );
      for (const c of cases) {
        const id = fromPublicId("verificationCase", c.id as string);
        const [{ open } = { open: 0 }] = await em.execute<{ open: number }[]>(
          `SELECT count(*)::int AS open FROM verification_evidence e
            WHERE e.tenant_id = ? AND e.deleted_at IS NULL
              AND (e.case_id = ? OR e.case_id IN (SELECT id FROM verification_cases WHERE parent_case_id = ?))`,
          [t, id, id],
        );
        if (open > 0) continue;
        await auditCase(em, c, systemActor("Verification retention"), {
          action: "verification_case.purged",
          changes: [{ field: "purpose", after: c.purpose, class: "public" }],
          dedupeKey: `verification:${c.id as string}:purged`,
        });
        await em.execute(
          `WITH fam AS (SELECT id FROM verification_cases WHERE tenant_id = ? AND (id = ? OR parent_case_id = ?))
           , r AS (DELETE FROM verification_session_routes WHERE tenant_id = ? AND case_id IN (SELECT id FROM fam))
           , pa AS (DELETE FROM verification_parties WHERE tenant_id = ? AND case_id IN (SELECT id FROM fam))
           , co AS (DELETE FROM verification_consents WHERE tenant_id = ? AND case_id IN (SELECT id FROM fam))
           , ev AS (DELETE FROM verification_evidence WHERE tenant_id = ? AND case_id IN (SELECT id FROM fam))
           DELETE FROM verification_attempts WHERE tenant_id = ? AND case_id IN (SELECT id FROM fam)`,
          [t, id, id, t, t, t, t, t],
        );
        await em.execute(
          `DELETE FROM verification_cases WHERE tenant_id = ? AND parent_case_id = ?`,
          [t, id],
        );
        await em.execute(`DELETE FROM verification_cases WHERE tenant_id = ? AND id = ?`, [t, id]);
        purged++;
      }
    }
    return purged;
  });
  if (n) await flushSoon(tenantId);
  return n;
}

export const purge = api(
  { expose: false, method: "POST", path: "/internal/verification/purge" },
  async (): Promise<{ tenants: number; items: number }> =>
    eachTenant("verification retention", (t) => purgeTenant(t)),
);

/* ---- schedules ------------------------------------------------------------------------------ */

export const _relay = new CronJob("verification-outbox-relay", {
  title: "Relay verification audit + domain events left in the outbox",
  every: "1m",
  endpoint: relayOutbox,
});

export const _reconcile = new CronJob("verification-reconcile", {
  title: "Fetch provider decisions for verification sessions with no final webhook",
  every: "15m",
  endpoint: reconcile,
});

export const _evidence = new CronJob("verification-evidence", {
  title: "Delete provider-held verification evidence past its deadline",
  every: "1h",
  endpoint: deleteEvidence,
});

export const _expiry = new CronJob("verification-expiry", {
  title: "Expire verification results past their validity",
  schedule: "15 2 * * *",
  endpoint: expire,
});

export const _retention = new CronJob("verification-retention", {
  title: "Purge closed verification records past the policy's record period",
  schedule: "45 2 * * *",
  endpoint: purge,
});
