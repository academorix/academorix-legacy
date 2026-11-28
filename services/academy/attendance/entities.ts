import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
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
    /** Bumped when a recorded mark's status changes (spec 058 E.13); part of the outcome id. */
    revision: p.integer().default(0),
    /** The status last published to commerce; null until the register is submitted. */
    recordedStatus: p.text().nullable(),
    /**
     * When the mark as it stands was observed: the device's time for a queued mark, the server's
     * for everything else. Null until someone marks the athlete (pre-filled rows).
     */
    observedAt: ts().nullable(),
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

/** A wristband / card / QR a member taps at a gate (§13.7). Only the UID's hash is kept. */
export const AccessCredentialRow = defineEntity({
  name: "AccessCredentialRow",
  tableName: "access_credentials",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("accessCredential"),
    ...scopedColumns(),
    uidHash: p.text(),
    uidLast4: p.text(),
    kind: p.text(),
    holderKind: p.text(),
    holderId: p.text(),
    status: p.text(),
    replacedBy: publicIdRef("accessCredential").nullable(),
    issuedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** A check-in gate (reader) on a branch. */
export const GateRow = defineEntity({
  name: "GateRow",
  tableName: "gates",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("gate"),
    ...scopedColumns(),
    label: p.text(),
    status: p.text(),
    createdAt: ts(),
  },
});

/** One tap at a gate (append-only; a revoked band's taps stay as history). */
export const CheckinLogRow = defineEntity({
  name: "CheckinLogRow",
  tableName: "checkin_logs",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("checkinLog"),
    ...scopedColumns(),
    gateId: publicIdRef("gate"),
    credentialId: publicIdRef("accessCredential"),
    holderKind: p.text(),
    holderId: p.text(),
    outcome: p.text(),
    eventId: publicIdRef("event").nullable(),
    method: p.text(),
    at: ts(),
  },
});

/**
 * One attendance-history run that wrote marks (row MS-1e): the marks it created as "<event id>:<athlete id>" pairs and the
 * registers it created, ids only, so an undo can take exactly those out again.
 */
export const ImportBatchRow = defineEntity({
  name: "ImportBatchRow",
  tableName: "import_batches",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("importBatch"),
    ...tenantColumns(),
    kind: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    status: p.text(),
    createdIds: p.json<string[]>(),
    createdRegisters: p.json<string[]>(),
    undoneAt: ts().nullable(),
    undoneBy: publicIdRef("user").nullable(),
    removedIds: p.json<string[]>().nullable(),
    publishedAt: ts().nullable(),
  },
});

export const ENTITIES = [
  RegisterRow,
  MarkRow,
  IdempotencyRow,
  AccessCredentialRow,
  GateRow,
  CheckinLogRow,
  ImportBatchRow,
];
export type Register = InferEntity<typeof RegisterRow>;
export type Mark = InferEntity<typeof MarkRow>;
export type AccessCredential = InferEntity<typeof AccessCredentialRow>;
