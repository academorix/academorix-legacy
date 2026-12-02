import {
  customAttributesFor,
  mergeCustomAttributeValues,
  type CustomAttributeDef,
  type CustomAttributeEntity,
  type CustomAttributeType,
  type CustomAttributeValue,
  type SportKey,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { structure } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { teamOr404 } from "../../athletes/actions/athletes.action";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { EnrollmentRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { enrollmentWire } from "../../athletes/services/views.service";
import type { EnrollmentWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";

/*
 * Academy custom fields on an enrollment (row 2.52b round-trip). structure owns the definitions;
 * people stores the values in the enrollment's `attributes` JSONB beside the coded sport values.
 * Definitions are read with a sync call to `structure.listCustomAttributes` under the caller's
 * AuthData (any member may read them), made before the write transaction opens.
 */

export type CustomValues = Record<string, CustomAttributeValue>;

/** The academy's live (unarchived) enrollment fields, every sport. */
export async function enrollmentFieldDefs(): Promise<CustomAttributeDef[]> {
  const { items } = await structure.listCustomAttributes({ entityType: "enrollment" });
  return items.map((i) => ({
    key: i.key,
    entityType: i.entityType as CustomAttributeEntity,
    sportKey: i.sportKey as SportKey | null,
    type: i.type as CustomAttributeType,
    label: i.label,
    validation: i.validation,
    version: i.version,
    archived: i.archived,
  }));
}

/** The fields a `sportKey` enrollment shows. */
export const fieldsForSport = (defs: readonly CustomAttributeDef[], sportKey: string) =>
  customAttributesFor(defs, "enrollment", sportKey as SportKey);

/** `stored` with `incoming` custom values applied, or `invalid_argument`. */
export function mergeOrThrow(
  live: readonly CustomAttributeDef[],
  stored: CustomValues,
  incoming: CustomValues,
): CustomValues {
  const r = mergeCustomAttributeValues(live, stored, incoming);
  if (!r.ok) throw coded.invalidArgument("people_invalid_argument", r.why);
  return r.attributes;
}

/** Keys whose value differs — audited by name only (a free-text answer may be personal). */
export const changedKeys = (before: CustomValues, after: CustomValues): string[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((k) => before[k] !== after[k])
    .sort();

/**
 * `PUT /people/enrollments/:enrollmentId/custom-attributes` — set the academy's custom fields on
 * an active enrollment. `athletes.enroll` on the team. `values` carries every live field the form
 * shows; an absent or empty answer clears it. Coded sport values and archived fields are kept.
 */
export const setEnrollmentCustomAttributes = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/enrollments/:enrollmentId/custom-attributes",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    enrollmentId: string;
    values: Record<string, string | number | boolean>;
  }): Promise<EnrollmentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      fromPublicId("enrollment", req.enrollmentId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setEnrollmentCustomAttributes",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const sportKey = await withTenant(orm, a, async (em) => {
            const e = await em.findOne(
              EnrollmentRow,
              { id: req.enrollmentId as never, endedOn: null },
              { filters: { scope: false } },
            );
            if (!e) throw coded.notFound("people_enrollment_not_found", "enrollment not found");
            const team = await teamOr404(em, e.teamId);
            if (!can(a, "athletes.enroll", team.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_edit_this",
                "your role can't edit this enrollment",
              );
            return e.sportKey;
          });
          const live = fieldsForSport(await enrollmentFieldDefs(), sportKey);
          const { updated, keys } = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(
              EnrollmentRow,
              { id: req.enrollmentId as never, endedOn: null },
              { filters: { scope: false } },
            );
            if (!row) throw coded.notFound("people_enrollment_not_found", "enrollment not found");
            const before = { ...row.attributes };
            row.attributes = mergeOrThrow(live, before, req.values ?? {});
            row.updatedAt = new Date();
            await em.flush();
            return { updated: row, keys: changedKeys(before, row.attributes) };
          });
          if (keys.length)
            await recordAudit(a, a.tenantID, {
              action: "enrollment.updated",
              scopePath: updated.scopePath,
              target: {
                type: "enrollment",
                id: updated.id,
                label: null,
                athleteId: updated.athleteId,
              },
              changes: [{ field: "customAttributes", after: keys, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          return enrollmentWire(updated);
        },
      );
    }),
);
