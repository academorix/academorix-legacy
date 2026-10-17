import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantFilters,
} from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");

/** One register per session (its id IS the session's id). Belongs to the team's node. */
export const RegisterRow = defineEntity({
  name: "RegisterRow",
  tableName: "registers",
  filters: scopedFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    ...scopedColumns(),
    teamId: publicIdRef("team"),
    state: p.text(),
    submittedBy: publicIdRef("user").nullable(),
    submittedAt: ts().nullable(),
    confirmedBy: publicIdRef("user").nullable(),
    confirmedAt: ts().nullable(),
    /** Sent back for correction (2.61): set on reject, cleared on the next submit. */
    rejectedBy: publicIdRef("user").nullable(),
    rejectedAt: ts().nullable(),
    rejectReason: p.text().nullable(),
    version: p.integer(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** One athlete's mark on a register. */
export const MarkRow = defineEntity({
  name: "MarkRow",
  tableName: "marks",
  filters: scopedFilters(),
  properties: {
    eventId: publicIdPk("event").fieldName("event_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...scopedColumns(),
    status: p.text(),
    method: p.text(),
    note: p.text().nullable(),
    minutesLate: p.integer().nullable(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/**
 * Durable idempotency: the offline queue may replay a write days later, after the cache's
 * 24h window. The first response is kept per (tenant, op, key).
 */
export const IdempotencyRow = defineEntity({
  name: "IdempotencyRow",
  tableName: "idempotency_keys",
  filters: tenantFilters(),
  properties: {
    op: p.text().primary(),
    key: p.text().primary(),
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    response: p.json<unknown>(),
    createdAt: ts(),
  },
});

export const ENTITIES = [RegisterRow, MarkRow, IdempotencyRow];
export type Register = InferEntity<typeof RegisterRow>;
export type Mark = InferEntity<typeof MarkRow>;
