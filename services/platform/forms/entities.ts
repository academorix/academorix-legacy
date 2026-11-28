import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";
import type { StoredForm } from "@academorix/forms/stored";

import type { StoredChecklist } from "./checklist";

/* forms' entities (row 12.37, ADR 0027). Tenant-owned: tenant filter + RLS ENABLE + FORCE. */

const ts = () => p.datetime().columnType("timestamptz");

export const FormDefinitionRow = defineEntity({
  name: "FormDefinitionRow",
  tableName: "form_definitions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("formDefinition"),
    ...tenantColumns(),
    formKey: p.text(),
    /** form | checklist (domain.ts `FORM_KINDS`). */
    kind: p.text().default("form"),
    version: p.integer(),
    status: p.text(),
    document: p.json<StoredForm | StoredChecklist>(),
    /** A form's submission target; null for a checklist. */
    submitTarget: p.text().nullable(),
    /** A published checklist's content hash (sha256 of its canonical JSON); null otherwise. */
    contentHash: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    publishedBy: publicIdRef("user").nullable(),
    publishedAt: ts().nullable(),
  },
});

/** Which form a submission target uses (one row per target; none = no extra questions). */
export const FormAssignmentRow = defineEntity({
  name: "FormAssignmentRow",
  tableName: "form_assignments",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    target: p.text().primary(),
    formKey: p.text(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

export const ENTITIES = [FormDefinitionRow, FormAssignmentRow];
export type FormDefinitionEntity = InferEntity<typeof FormDefinitionRow>;
export type FormAssignmentEntity = InferEntity<typeof FormAssignmentRow>;
