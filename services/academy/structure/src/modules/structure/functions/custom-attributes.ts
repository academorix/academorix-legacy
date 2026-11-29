import { newPublicId } from "@academorix/db";
import {
  CUSTOM_ATTRIBUTE_TYPES,
  isBreakingCustomAttributeChange,
  parseId,
  validateCustomAttributeDraft,
  validateCustomAttributeRules,
  type CustomAttributeDef,
  type CustomAttributeDraft,
  type CustomAttributeEntity,
  type CustomAttributeType,
  type SportKey,
} from "@academorix/domain";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import type { ActionContext, ActionResult } from "../../../../../../lib/kit/action";
import { CustomAttributeRow, type CustomAttribute } from "../../../database/entities/entities";

/*
 * Custom attributes (row 2.52b): academy-defined fields whose values live in the enrollment's
 * `attributes` JSONB. Reads: any member of the tenant (forms need the definitions); writes:
 * `structure.edit`. Guardrails: the key is fixed; there is no delete — archive hides a field from
 * new forms and stored values keep rendering; a breaking change bumps `version`.
 *
 * The five endpoints are declared in service.declaration.ts and wrapped in the generated api.ts
 * (session, permission, replay, transaction, audit). What is here are the handlers: plain
 * functions that run inside the transaction and, for a write, say what to audit.
 */

/** Wire shape (plain strings for Encore). */
export interface CustomAttributeWire {
  id: string;
  key: string;
  entityType: string;
  sportKey: string | null;
  type: string;
  label: { en: string; ar?: string; ru?: string };
  validation: {
    required?: boolean;
    min?: number;
    max?: number;
    maxLength?: number;
    options?: string[];
  };
  version: number;
  archived: boolean;
  updatedAt: string;
}

export interface CustomAttributeDraftWire {
  key: string;
  entityType: string;
  sportKey: string | null;
  type: string;
  label: CustomAttributeWire["label"];
  validation: CustomAttributeWire["validation"];
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

function toDef(r: CustomAttribute): CustomAttributeDef {
  return {
    key: r.key,
    entityType: r.entityType as CustomAttributeEntity,
    sportKey: r.sportKey as SportKey | null,
    type: r.type as CustomAttributeType,
    label: r.label,
    validation: r.validation,
    version: r.version,
    archived: r.archivedAt !== null && r.archivedAt !== undefined,
  };
}

function toWire(r: CustomAttribute): CustomAttributeWire {
  const d = toDef(r);
  return {
    id: r.id as string,
    ...d,
    validation: { ...d.validation, options: d.validation.options && [...d.validation.options] },
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Trimmed copy of what the editor sent (labels and options lose stray whitespace). */
function clean(d: CustomAttributeDraftWire): CustomAttributeDraft {
  const v = d.validation ?? {};
  return {
    key: d.key.trim(),
    entityType: d.entityType as CustomAttributeEntity,
    sportKey: (d.sportKey || null) as SportKey | null,
    type: d.type as CustomAttributeType,
    label: {
      en: d.label.en.trim(),
      ...(d.label.ar?.trim() ? { ar: d.label.ar.trim() } : {}),
      ...(d.label.ru?.trim() ? { ru: d.label.ru.trim() } : {}),
    },
    validation: {
      ...(v.required ? { required: true } : {}),
      ...(v.min !== undefined ? { min: v.min } : {}),
      ...(v.max !== undefined ? { max: v.max } : {}),
      ...(v.maxLength !== undefined ? { maxLength: v.maxLength } : {}),
      ...(v.options ? { options: v.options.map((o) => o.trim()) } : {}),
    },
  };
}

/** Body of `listCustomAttributes`: the academy's fields (bounded by MAX_CUSTOM_ATTRIBUTES). */
export async function listCustomAttributesHandler(
  { a, em }: ActionContext,
  req: { entityType?: string; includeArchived?: boolean },
): Promise<{ items: CustomAttributeWire[]; canManage: boolean }> {
  const rows = await em.find(
    CustomAttributeRow,
    {
      ...(req.entityType ? { entityType: req.entityType } : {}),
      ...(req.includeArchived ? {} : { archivedAt: null }),
    },
    { orderBy: { createdAt: "asc" } },
  );
  return { items: rows.map(toWire), canManage: can(a, "structure.edit", null) };
}

/** Input checks of `createCustomAttribute` that run before the idempotency key is looked at. */
export const prepareCreateCustomAttribute = (req: CustomAttributeDraftWire): CustomAttributeDraft =>
  clean(req);

/** Body of `createCustomAttribute`: add a field. */
export async function createCustomAttributeHandler(
  { a, em }: ActionContext,
  _req: CustomAttributeDraftWire,
  draft: CustomAttributeDraft,
): Promise<ActionResult<CustomAttributeWire>> {
  // Archived fields still hold their key: values may exist under it.
  const existing = (await em.find(CustomAttributeRow, {})).map(toDef);
  const why = validateCustomAttributeDraft(draft, existing);
  if (why) throw coded.invalidArgument("structure_invalid_argument", why);
  const now = new Date();
  const row = em.create(CustomAttributeRow, {
    id: newPublicId("customAttribute"),
    tenantId: a.tenantID,
    ...draft,
    version: 1,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  await em.flush();
  return {
    out: toWire(row),
    audit: {
      scopePath: rootOf(a),
      target: { type: "custom_attribute", id: row.id as string, label: row.label.en },
      changes: [{ field: "definition", before: null, after: draft, class: "public" }],
    },
  };
}

/** Input checks of `updateCustomAttribute`: the id, before the idempotency key is looked at. */
export const prepareUpdateCustomAttribute = (req: { id: string }) =>
  parseId("customAttribute", req.id);

/** Body of `updateCustomAttribute`: change the label, type or rules. */
export async function updateCustomAttributeHandler(
  { a, em }: ActionContext,
  req: {
    type?: string;
    label?: CustomAttributeWire["label"];
    validation?: CustomAttributeWire["validation"];
  },
  id: ReturnType<typeof prepareUpdateCustomAttribute>,
): Promise<ActionResult<CustomAttributeWire>> {
  const r = await em.findOne(CustomAttributeRow, { id });
  if (!r) throw coded.notFound("structure_custom_field_not_found", "custom field not found");
  const was = toDef(r);
  const next = clean({
    ...was,
    type: req.type ?? was.type,
    label: req.label ?? was.label,
    validation: req.validation ?? {
      ...was.validation,
      options: was.validation.options && [...was.validation.options],
    },
  });
  if (!next.label.en)
    throw coded.invalidArgument(
      "structure_give_field_english_label",
      "Give the field an English label",
    );
  if ([next.label.en, next.label.ar, next.label.ru].some((l) => l && l.length > 80))
    throw coded.invalidArgument(
      "structure_labels_are_at_most_80_characters",
      "Labels are at most 80 characters",
    );
  if (!(CUSTOM_ATTRIBUTE_TYPES as readonly string[]).includes(next.type))
    throw coded.invalidArgument("structure_unknown_field_type", `Unknown field type: ${next.type}`);
  const why = validateCustomAttributeRules(next.type, next.validation);
  if (why) throw coded.invalidArgument("structure_invalid_argument", why);
  if (isBreakingCustomAttributeChange(was, next)) r.version += 1;
  r.type = next.type;
  r.label = next.label;
  r.validation = next.validation;
  r.updatedAt = new Date();
  await em.flush();
  return {
    out: toWire(r),
    audit: {
      scopePath: rootOf(a),
      target: { type: "custom_attribute", id: r.id as string, label: r.label.en },
      changes: [
        {
          field: "definition",
          before: { type: was.type, label: was.label, validation: was.validation },
          after: { type: r.type, label: r.label, validation: r.validation },
          class: "public",
        },
        ...(r.version !== was.version
          ? [
              {
                field: "version",
                before: was.version,
                after: r.version,
                class: "public" as const,
              },
            ]
          : []),
      ],
    },
  };
}

/** Input checks of `archiveCustomAttribute`: the id, before the idempotency key is looked at. */
export const prepareArchiveCustomAttribute = (req: { id: string }) =>
  parseId("customAttribute", req.id);

/** Body of `archiveCustomAttribute`: hide a field from new forms; a second call audits nothing. */
export async function archiveCustomAttributeHandler(
  { a, em }: ActionContext,
  _req: object,
  id: ReturnType<typeof prepareArchiveCustomAttribute>,
): Promise<ActionResult<CustomAttributeWire>> {
  const r = await em.findOne(CustomAttributeRow, { id });
  if (!r) throw coded.notFound("structure_custom_field_not_found", "custom field not found");
  if (r.archivedAt) return { out: toWire(r), audit: null };
  r.archivedAt = new Date();
  r.updatedAt = r.archivedAt;
  await em.flush();
  return {
    out: toWire(r),
    audit: {
      scopePath: rootOf(a),
      target: { type: "custom_attribute", id: r.id as string, label: r.label.en },
    },
  };
}
