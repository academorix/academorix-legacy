import { newPublicId, withTenant } from "@academorix/db";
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
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { CustomAttributeRow, type CustomAttribute } from "./entities";
import { getOrm } from "./orm";

/*
 * Custom attributes (row 2.52b): academy-defined fields whose values live in the enrollment's
 * `attributes` JSONB. Reads: any member of the tenant (forms need the definitions); writes:
 * `structure.edit`. Guardrails: the key is fixed; there is no delete — archive hides a field from
 * new forms and stored values keep rendering; a breaking change bumps `version`.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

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

/** `GET /structure/custom-attributes` — the academy's fields (bounded by MAX_CUSTOM_ATTRIBUTES). */
export const listCustomAttributes = api(
  { expose: true, auth: true, method: "GET", path: "/structure/custom-attributes" },
  async (req: {
    entityType?: Query<string>;
    includeArchived?: Query<boolean>;
  }): Promise<{ items: CustomAttributeWire[]; canManage: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(
          CustomAttributeRow,
          {
            ...(req.entityType ? { entityType: req.entityType } : {}),
            ...(req.includeArchived ? {} : { archivedAt: null }),
          },
          { orderBy: { createdAt: "asc" } },
        ),
      );
      return { items: rows.map(toWire), canManage: can(a, "structure.edit", null) };
    }),
);

/** `POST /structure/custom-attributes` — add a field. */
export const createCustomAttribute = api(
  { expose: true, auth: true, method: "POST", path: "/structure/custom-attributes" },
  async (req: Idem & CustomAttributeDraftWire): Promise<CustomAttributeWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      const draft = clean(req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createCustomAttribute",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const row = await withTenant(orm, a, async (em) => {
            // Archived fields still hold their key: values may exist under it.
            const existing = (await em.find(CustomAttributeRow, {})).map(toDef);
            const why = validateCustomAttributeDraft(draft, existing);
            if (why) throw coded.invalidArgument("structure_invalid_argument", why);
            const now = new Date();
            const r = em.create(CustomAttributeRow, {
              id: newPublicId("customAttribute"),
              tenantId: a.tenantID,
              ...draft,
              version: 1,
              archivedAt: null,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return r;
          });
          await recordAudit(a, a.tenantID, {
            action: "custom_attribute.created",
            scopePath: rootOf(a),
            target: { type: "custom_attribute", id: row.id as string, label: row.label.en },
            changes: [{ field: "definition", before: null, after: draft, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return toWire(row);
        },
      );
    }),
);

/**
 * `PATCH /structure/custom-attributes/:id` — change the label, type or rules. The key, record
 * type and sport stay fixed; a change that could reject a stored value bumps `version`.
 */
export const updateCustomAttribute = api(
  { expose: true, auth: true, method: "PATCH", path: "/structure/custom-attributes/:id" },
  async (
    req: Idem & {
      id: string;
      type?: string;
      label?: CustomAttributeWire["label"];
      validation?: CustomAttributeWire["validation"];
    },
  ): Promise<CustomAttributeWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      const id = parseId("customAttribute", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateCustomAttribute",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { row, before } = await withTenant(orm, a, async (em) => {
            const r = await em.findOne(CustomAttributeRow, { id });
            if (!r)
              throw coded.notFound("structure_custom_field_not_found", "custom field not found");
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
              throw coded.invalidArgument(
                "structure_unknown_field_type",
                `Unknown field type: ${next.type}`,
              );
            const why = validateCustomAttributeRules(next.type, next.validation);
            if (why) throw coded.invalidArgument("structure_invalid_argument", why);
            if (isBreakingCustomAttributeChange(was, next)) r.version += 1;
            r.type = next.type;
            r.label = next.label;
            r.validation = next.validation;
            r.updatedAt = new Date();
            await em.flush();
            return { row: r, before: was };
          });
          await recordAudit(a, a.tenantID, {
            action: "custom_attribute.updated",
            scopePath: rootOf(a),
            target: { type: "custom_attribute", id: row.id as string, label: row.label.en },
            changes: [
              {
                field: "definition",
                before: { type: before.type, label: before.label, validation: before.validation },
                after: { type: row.type, label: row.label, validation: row.validation },
                class: "public",
              },
              ...(row.version !== before.version
                ? [
                    {
                      field: "version",
                      before: before.version,
                      after: row.version,
                      class: "public" as const,
                    },
                  ]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return toWire(row);
        },
      );
    }),
);

/**
 * `PUT /structure/custom-attributes/:id/archive` — hide a field from new forms. Idempotent: a
 * second call is a no-op. Stored values are kept and keep rendering.
 */
export const archiveCustomAttribute = api(
  { expose: true, auth: true, method: "PUT", path: "/structure/custom-attributes/:id/archive" },
  async (req: Idem & { id: string }): Promise<CustomAttributeWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      const id = parseId("customAttribute", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveCustomAttribute",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { row, changed } = await withTenant(orm, a, async (em) => {
            const r = await em.findOne(CustomAttributeRow, { id });
            if (!r)
              throw coded.notFound("structure_custom_field_not_found", "custom field not found");
            if (r.archivedAt) return { row: r, changed: false };
            r.archivedAt = new Date();
            r.updatedAt = r.archivedAt;
            await em.flush();
            return { row: r, changed: true };
          });
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "custom_attribute.archived",
              scopePath: rootOf(a),
              target: { type: "custom_attribute", id: row.id as string, label: row.label.en },
              idempotencyKey: req.idempotencyKey,
            });
          return toWire(row);
        },
      );
    }),
);
