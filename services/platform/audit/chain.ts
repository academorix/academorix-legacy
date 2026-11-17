import {
  AUDIT_ACTIONS,
  GENESIS_HASH,
  isAuditAction,
  sealEvent,
  toAuditValue,
  verifyChain,
  type AuditDraft,
  type AuditEvent,
  type FieldChange,
  type FieldClass,
} from "@academorix/audit";
import type { ActorKind } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { sealedActorOf } from "./actor-kind";
import { AuditEventRow, AuditHead } from "./entities";
import type { AuditRecordedV1 } from "./events";
import { getOrm } from "./orm";
import type { AuditChainStatusWire } from "./wire";

/*
 * Sealing and verifying the per-tenant chain. The head row is locked (`FOR UPDATE`) for each
 * append, so concurrent publishers serialise per tenant and `seq` has no gaps.
 */

const CLASSES = new Set<FieldClass>(["public", "internal", "pii", "special"]);

function toDraft(msg: AuditRecordedV1): AuditDraft & { actorKind: ActorKind | null } {
  if (!isAuditAction(msg.action)) throw new Error(`unknown audit action "${msg.action}"`);
  const changes: FieldChange[] = msg.changes.map((c) => ({
    field: c.field,
    before: c.before === undefined ? undefined : toAuditValue(c.before),
    after: c.after === undefined ? undefined : toAuditValue(c.after),
    class: CLASSES.has(c.class as FieldClass) ? (c.class as FieldClass) : "internal",
  }));
  // F24: only a known actor kind is sealed; anything else is dropped, never trusted.
  const { actor, actorKind } = sealedActorOf(msg.actor);
  return {
    actorKind,
    tenantId: msg.tenantId,
    scopePath: msg.scopePath,
    actor: actor as AuditDraft["actor"],
    action: msg.action,
    target: msg.target as AuditDraft["target"],
    changes,
    reason: msg.reason,
    requestId: msg.requestId,
    idempotencyKey: msg.idempotencyKey,
    ipHash: msg.ipHash,
    uaHash: msg.uaHash,
    occurredAt: msg.occurredAt,
  };
}

export interface AppendResult {
  id: string;
  seq: number;
  duplicate: boolean;
}

/** Seal one event onto its tenant's chain (idempotent on dedupeKey). */
export async function appendAuditEvent(msg: AuditRecordedV1): Promise<AppendResult> {
  const { actorKind, ...draft } = toDraft(msg);
  const orm = await getOrm();
  return withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const tenantUuid = fromPublicId("tenant", msg.tenantId);
    await em.execute(
      "INSERT INTO audit_heads (tenant_id, seq, hash) VALUES (?, 0, ?) ON CONFLICT (tenant_id) DO NOTHING",
      [tenantUuid, GENESIS_HASH],
    );
    const [head] = await em.execute<{ seq: string; hash: string }[]>(
      "SELECT seq, hash FROM audit_heads WHERE tenant_id = ? FOR UPDATE",
      [tenantUuid],
    );
    const dup = await em.findOne(
      AuditEventRow,
      { dedupeKey: msg.dedupeKey },
      { filters: { scope: false } },
    );
    if (dup) return { id: dup.id, seq: dup.seq, duplicate: true };
    // System events (virus scan, retention purges, roll-calls) carry no scope: they belong to the
    // whole academy. scope_path is NOT NULL ltree, so file them under the academy's root — the
    // first label of this tenant's existing paths. Without this they failed and retried forever.
    if (!draft.scopePath) {
      const [root] = await em.execute<{ root: string | null }[]>(
        "SELECT subpath(scope_path, 0, 1)::text AS root FROM audit_events WHERE tenant_id = ? AND nlevel(scope_path) > 0 ORDER BY seq DESC LIMIT 1",
        [tenantUuid],
      );
      draft.scopePath = root?.root ?? "academy";
    }
    const prevSeq = Number(head!.seq);
    const sealed = sealEvent(draft, prevSeq > 0 ? { seq: prevSeq, hash: head!.hash } : null, {
      id: newPublicId("auditEvent"),
    });
    em.create(AuditEventRow, {
      id: sealed.id as never,
      tenantId: msg.tenantId as never,
      seq: sealed.seq,
      dedupeKey: msg.dedupeKey,
      occurredAt: new Date(sealed.occurredAt),
      action: sealed.action,
      module: AUDIT_ACTIONS[sealed.action].module,
      targetType: sealed.target.type,
      targetId: sealed.target.id,
      athleteId: sealed.target.athleteId ?? null,
      actorUserId: sealed.actor.userId,
      actorKind,
      scopePath: sealed.scopePath,
      event: sealed,
      hash: sealed.hash,
      prevHash: sealed.prevHash,
    });
    await em.flush();
    await em.execute("UPDATE audit_heads SET seq = ?, hash = ? WHERE tenant_id = ?", [
      sealed.seq,
      sealed.hash,
      tenantUuid,
    ]);
    return { id: sealed.id, seq: sealed.seq, duplicate: false };
  });
}

const BATCH = 1000;

/** Re-verify the whole chain of the tenant `em` is bound to, and record the result on the head. */
export async function verifyTenantChain(em: EntityManager): Promise<AuditChainStatusWire> {
  const head = await em.findOne(AuditHead, {});
  // After a retention purge the chain starts at the recorded anchor, not at genesis.
  let anchor = head?.anchorHash ?? GENESIS_HASH;
  let lastSeq = head?.anchorSeq ?? 0;
  let count = 0;
  let broken: AuditChainStatusWire["broken"] = null;
  for (;;) {
    const rows = await em.find(
      AuditEventRow,
      { seq: { $gt: lastSeq } },
      {
        orderBy: { seq: "asc" },
        limit: BATCH,
        filters: { scope: false },
        fields: ["event", "seq"],
      },
    );
    if (rows.length === 0) break;
    const events = rows.map((r) => r.event as AuditEvent);
    if (events[0]!.seq !== lastSeq + 1) {
      broken = { seq: events[0]!.seq, eventId: events[0]!.id, reason: "sequence_gap" };
      break;
    }
    const v = verifyChain(events, { anchor });
    if (!v.ok) {
      broken = { seq: v.brokenAt, eventId: v.eventId, reason: v.reason };
      count += v.count;
      break;
    }
    count += v.count;
    anchor = v.head!.hash;
    lastSeq = v.head!.seq;
    em.clear();
  }
  // A deleted tail leaves every remaining link intact; the head anchor still catches it.
  if (!broken && head && (head.seq !== lastSeq || (lastSeq > 0 && head.hash !== anchor)))
    broken = { seq: lastSeq + 1, eventId: "", reason: "sequence_gap" };
  const status: AuditChainStatusWire = {
    ok: broken === null,
    count,
    headSeq: lastSeq > 0 ? lastSeq : null,
    headHash: lastSeq > 0 ? `${anchor.slice(0, 4)}…` : null,
    checkedAt: new Date().toISOString(),
    broken,
  };
  if (head) {
    await em.nativeUpdate(
      AuditHead,
      { tenantId: head.tenantId },
      {
        verifiedAt: new Date(status.checkedAt),
        verifiedOk: status.ok,
        verifiedCount: count,
        brokenSeq: broken?.seq ?? null,
        brokenEventId: broken?.eventId ?? null,
        brokenReason: broken?.reason ?? null,
      },
    );
  }
  return status;
}

/** The last recorded verification, or a fresh one when there is none. */
export async function chainStatus(em: EntityManager): Promise<AuditChainStatusWire> {
  const head = await em.findOne(AuditHead, {});
  // The count covers the events still held: those after the purge anchor, if any.
  if (
    !head ||
    !head.verifiedAt ||
    head.verifiedCount === null ||
    head.verifiedCount !== head.seq - (head.anchorSeq ?? 0)
  )
    return verifyTenantChain(em);
  return {
    ok: !!head.verifiedOk,
    count: head.verifiedCount,
    headSeq: head.seq > 0 ? head.seq : null,
    headHash: head.seq > 0 ? `${head.hash.slice(0, 4)}…` : null,
    checkedAt: head.verifiedAt.toISOString(),
    broken:
      head.brokenSeq !== null && head.brokenSeq !== undefined
        ? {
            seq: head.brokenSeq,
            eventId: head.brokenEventId ?? "",
            reason: head.brokenReason ?? "",
          }
        : null,
  };
}
