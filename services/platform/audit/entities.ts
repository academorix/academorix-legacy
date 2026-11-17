import type { AuditEvent } from "@academorix/audit";
import { ltree, publicIdPk, scopedFilters, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/** One sealed event. The full event (as hashed) is kept in `event`; the columns index it. */
export const AuditEventRow = defineEntity({
  name: "AuditEventRow",
  tableName: "audit_events",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("auditEvent"),
    ...tenantColumns(),
    seq: p.bigint("number"),
    dedupeKey: p.text(),
    occurredAt: p.datetime().columnType("timestamptz"),
    action: p.text(),
    module: p.text(),
    targetType: p.text(),
    targetId: p.text(),
    athleteId: p.text().nullable(),
    actorUserId: p.text().nullable(),
    /** user | agent | service | system | job (F24); null on rows sealed before it, read as user. */
    actorKind: p.text().nullable(),
    scopePath: ltree(),
    event: p.json<AuditEvent>(),
    hash: p.text(),
    prevHash: p.text(),
  },
  uniques: [
    { properties: ["tenantId", "seq"], name: "audit_events_tenant_seq_key" },
    { properties: ["tenantId", "dedupeKey"], name: "audit_events_tenant_dedupe_key" },
  ],
});

/** The chain head per tenant (anchor + append serialisation point + last verification). */
export const AuditHead = defineEntity({
  name: "AuditHead",
  tableName: "audit_heads",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    seq: p.bigint("number"),
    hash: p.text(),
    verifiedAt: p.datetime().columnType("timestamptz").nullable(),
    verifiedOk: p.boolean().nullable(),
    verifiedCount: p.integer().nullable(),
    brokenSeq: p.bigint("number").nullable(),
    brokenEventId: p.text().nullable(),
    brokenReason: p.text().nullable(),
    /** Last seq removed by the retention purge (0 = none); the chain verifies from here. */
    anchorSeq: p.bigint("number").default(0),
    /** Hash of the event at `anchorSeq`; null = the chain starts at genesis. */
    anchorHash: p.text().nullable(),
  },
});

export type AuditEventRowType = InferEntity<typeof AuditEventRow>;
