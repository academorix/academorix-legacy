import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";
import type { StoredForm } from "@academorix/forms/stored";

/* forms' entity (row 12.37, ADR 0027). Tenant-owned: tenant filter + RLS ENABLE + FORCE. */

const ts = () => p.datetime().columnType("timestamptz");

export const FormDefinitionRow = defineEntity({
  name: "FormDefinitionRow",
  tableName: "form_definitions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("formDefinition"),
    ...tenantColumns(),
    formKey: p.text(),
    version: p.integer(),
    status: p.text(),
    document: p.json<StoredForm>(),
    submitTarget: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    publishedBy: publicIdRef("user").nullable(),
    publishedAt: ts().nullable(),
  },
});

export const ENTITIES = [FormDefinitionRow];
export type FormDefinitionEntity = InferEntity<typeof FormDefinitionRow>;
