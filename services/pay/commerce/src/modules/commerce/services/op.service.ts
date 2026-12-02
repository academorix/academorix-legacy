import { createHash } from "node:crypto";
import { coded } from "#lib/errors";

import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { tenancy } from "~encore/clients";

import type { AuditRecordedV1 } from "../../../../../../platform/audit/src/infra/topics";
import type { AuthData } from "#lib/auth-data";
import { idempotencyActor } from "#lib/idempotency";
import { authAs } from "#lib/synthetic-auth";
import { auditMessage, type AuditInput, type ActorNames } from "#lib/audit";
import { getOrm } from "../../../database/orm";
import { flushSoon, rememberTenant, stage, type OutboxMessage } from "../actions/outbox.action";
import { actorNames } from "../actions/caller-name";

/*
 * Every commerce write runs through `writeOp`:
 *
 *   withTenant (one transaction, app.tenant_id from AuthData)
 *     → advisory lock on (tenant, op, Idempotency-Key)
 *     → replay the stored response if the key was used (a different request with it is refused)
 *     → the handler: ledger postings + record changes + staged audit / domain events (outbox)
 *     → store the response in `financial_idempotency`
 *   COMMIT  (the ledger's deferred balance trigger runs here)
 *   → publish the outbox.
 *
 * So a money movement, its business-record change, its idempotency record and its audit event
 * commit or roll back together. Crons, webhooks and subscriptions use a system actor.
 */

export interface Actor {
  tenantID: string;
  /** The signed-in user, or null for a system actor (cron, webhook, subscription). */
  auth: (AuthData & { tenantID: string }) | null;
  /** System actor label for the audit trail ("Stripe webhook", "Dunning"). */
  system: string | null;
}

export const userActor = (a: AuthData & { tenantID: string }): Actor => ({
  tenantID: a.tenantID,
  auth: a,
  system: null,
});

export const systemActor = (tenantID: string, system: string): Actor => ({
  tenantID,
  auth: null,
  system,
});

export const actorUserId = (actor: Actor): string | null => actor.auth?.userID ?? null;

/** `names`: the acting member's names, fetched once per write (AuthData carries ids only, ACA-2952). */
export function auditFor(
  actor: Actor,
  input: AuditInput,
  names: ActorNames | null = null,
): AuditRecordedV1 {
  if (actor.auth)
    return auditMessage(
      actor.auth,
      actor.tenantID,
      input,
      names ?? { name: "", operatorName: null },
    );
  return {
    version: 1,
    dedupeKey: input.dedupeKey ?? newPublicId("event"),
    tenantId: actor.tenantID,
    scopePath: input.scopePath,
    actor: {
      userId: null,
      personId: null,
      name: actor.system ?? "System",
      role: "system",
      onBehalfOf: null,
    },
    action: input.action,
    target: {
      type: input.target.type,
      id: input.target.id,
      label: input.target.label ?? null,
      athleteId: input.target.athleteId ?? null,
      eventId: input.target.eventId ?? null,
      parent: input.target.parent ?? null,
    },
    changes: input.changes ?? [],
    reason: input.reason ?? null,
    requestId: newPublicId("event"),
    idempotencyKey: input.idempotencyKey ?? null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
  };
}

export interface Tx {
  em: EntityManager;
  actor: Actor;
  tenantID: string;
  now: Date;
  today: string;
  /** The operation's key (Idempotency-Key, or a system key) — prefix for ledger posting keys. */
  key: string;
  audit(input: AuditInput): Promise<void>;
  emit(m: Exclude<OutboxMessage, { topic: "audit-recorded" }>): Promise<void>;
}

/**
 * `actorKey` for an operation whose key is derived from the thing itself (a booking, an external
 * reference, the academy's one Connect account, a posting key) and may legitimately be retried by
 * any member or job of the academy: the replay is shared on purpose, authorisation runs first.
 */
export const DERIVED = "derived-key";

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
  actor: Actor,
  spec: { op: string; key: string | undefined; request: unknown; actorKey?: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!spec.key)
    throw coded.invalidArgument("idempotency_key_required", "Idempotency-Key header is required");
  if (!KEY.test(spec.key))
    throw coded.invalidArgument(
      "commerce_idempotency_key_must_be_8_160_characters",
      "Idempotency-Key must be 8–160 characters [A-Za-z0-9_.:-]",
    );
  const key = spec.key;
  const actorId =
    spec.actorKey ?? (actor.auth ? idempotencyActor(actor.auth) : `system:${actor.system ?? "-"}`);
  const hash = hashOf(actorId, spec.request);
  const legacyHash = hashOf(null, spec.request);
  const orm = await getOrm();
  const out = await withTenant(orm, { tenantID: actor.tenantID }, async (em) => {
    await rememberTenant(em, actor.tenantID, actor.auth?.grantedPaths[0]?.split(".")[0] ?? null);
    await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
      `${actor.tenantID}|${spec.op}|${key}`,
    ]);
    const hit = await em.execute<{ request_hash: string; response: unknown }[]>(
      `SELECT request_hash, response FROM financial_idempotency
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND op = ? AND key = ?`,
      [spec.op, key],
    );
    if (hit[0]) {
      if (hit[0].request_hash !== hash && hit[0].request_hash !== legacyHash)
        throw coded.failedPrecondition(
          "commerce_this_idempotency_key_was_used",
          "This Idempotency-Key was used for a different request",
        );
      return { replay: true, value: hit[0].response as T };
    }
    const now = new Date();
    const names = actor.auth ? await actorNames(actor.auth) : null;
    const tx: Tx = {
      em,
      actor,
      tenantID: actor.tenantID,
      now,
      today: now.toISOString().slice(0, 10),
      key: `${spec.op}:${key}`,
      audit: (input) =>
        stage(em, actor.tenantID, {
          topic: "audit-recorded",
          message: auditFor(actor, { idempotencyKey: key, ...input }, names),
        }),
      emit: (m) => stage(em, actor.tenantID, m),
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
  if (!out.replay) await flushSoon(actor.tenantID);
  return out.value;
}

/**
 * The tenant's root scope path (audit scope for tenant-wide money facts such as a wallet, and the
 * scope whose invoicing entity answers the academy's VAT facts).
 *
 * The signed-in caller's grant names it; else commerce's own `known_tenants` row. An academy
 * commerce has not seen yet (no write through `writeOp`), or has seen only from a system actor (no
 * grant, so no root was remembered), is answered by tenancy, the source of truth, for the actor's
 * tenant (the tenant the caller resolved server-side, never client input), and remembered. It
 * never answers a placeholder: a tenant with no root fails with tenancy's coded
 * `tenancy_tenant_root_not_found` rather than hand "unknown" to an audit row or an issuer lookup.
 */
export async function tenantRoot(tx: Pick<Tx, "em" | "actor">): Promise<string> {
  const fromGrant = tx.actor.auth?.grantedPaths[0]?.split(".")[0];
  if (fromGrant) return fromGrant;
  const rows = await tx.em.execute<{ root_path: string | null }[]>(
    `SELECT root_path::text AS root_path FROM known_tenants
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  if (rows[0]?.root_path) return rows[0].root_path;
  const authData =
    tx.actor.auth ?? authAs({ tenantID: tx.actor.tenantID, name: tx.actor.system ?? "System" });
  const root = (await tenancy.rootScope({ authData })).path;
  await rememberTenant(tx.em, tx.actor.tenantID, root);
  return root;
}
