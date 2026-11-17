// Academorix file contract:
// Purpose: entities, part of this unit.
// Boundary: what entities declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * ocr's entities (row 12.13, ADR 0024). Both tables are tenant-owned (tenant filter + RLS ENABLE +
 * FORCE). No document image is ever stored here — the file stays in platform/files.
 */

const ts = () => p.datetime().columnType("timestamptz");

export const OcrJobRow = defineEntity({
  name: "OcrJobRow",
  tableName: "ocr_jobs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("ocrJob"),
    ...tenantColumns(),
    kind: p.text(),
    fileId: publicIdRef("file"),
    submittedBy: publicIdRef("user"),
    rootPath: p.text(),
    status: p.text(),
    failureReason: p.text().nullable(),
    provider: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
    reviewDueAt: ts().nullable(),
    finishedAt: ts().nullable(),
  },
});

export const OcrFieldRow = defineEntity({
  name: "OcrFieldRow",
  tableName: "ocr_fields",
  filters: tenantFilters(),
  properties: {
    jobId: publicIdRef("ocrJob").primary(),
    key: p.text().primary(),
    ...tenantColumns(),
    value: p.text().nullable(),
    confidence: p.double().$type<number>().runtimeType("number"),
    source: p.text(),
    issue: p.text().nullable(),
  },
});

export type OcrJobEntity = InferEntity<typeof OcrJobRow>;
export type OcrFieldEntity = InferEntity<typeof OcrFieldRow>;
