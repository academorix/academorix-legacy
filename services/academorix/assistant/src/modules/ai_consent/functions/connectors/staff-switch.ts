import { api, type Header } from "encore.dev/api";
import { ai } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { requirePermission, tenantCaller } from "../../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import {
  idempotent,
  idempotencyActor,
} from "../../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../../infra/cache";
import { CONNECTORS_STAFF_FLAG, connectorFlagOn } from "./layers";
import { putStaffSwitch, staffSwitchState } from "./switch-store";

/*
 * The academy switch for staff connector grants, `ai.connectors.staff` (ACA-2716). Staff (coaches,
 * owners and admins, finance and front desk) may connect an outside assistant only while BOTH the
 * flag `ai.connectors.staff` is on for the academy (off in every environment, out of every all-on
 * list; staging turns it on for the demo academy only) AND the academy's owner turned this switch
 * on. Off by default (no row). Flag off = both endpoints answer not_found.
 *
 *   GET /assistant/connectors/staff-switch   the switch, for whoever manages the academy's AI
 *                                            (owners and admins: the AI engine's own answer)
 *   PUT /assistant/connectors/staff-switch   on or off: the academy's owner only (an `owner` grant
 *                                            on the academy itself, plus settings.tenant.edit
 *                                            there); audited `assistant.connectors_staff_changed`
 *
 * Turning it off stops every staff scope at once: each use reads the switch again (layers.ts).
 * Family grants never depend on it.
 */

export interface StaffSwitchWire {
  on: boolean;
  /** When it last changed; null = never set (off). */
  changedAt: string | null;
  /** The caller is the academy's owner, who alone may change it (presentation: the server decides). */
  canChange: boolean;
}

/** The caller's `owner` grant on the academy itself (the root node), or null. */
function academyOwnerGrant(a: AuthData) {
  return a.grants.find((g) => g.role === "owner" && !g.scopePath.includes(".")) ?? null;
}

/** not_found while `ai.connectors.staff` is off for this academy. */
async function assertFlagOn(a: AuthData): Promise<void> {
  if (!(await connectorFlagOn(a, CONNECTORS_STAFF_FLAG)))
    throw coded.notFound("assistant_not_found", "not found");
}

export const connectorStaffSwitch = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/connectors/staff-switch",
  },
  async (): Promise<StaffSwitchWire> =>
    guard(async () => {
      const a = tenantCaller();
      await assertFlagOn(a);
      if (!(await ai.aiSettings()).canManage)
        throw coded.permissionDenied(
          "assistant_only_academys_owners_and_admins_can_change",
          "only the academy's owners and admins can change this",
        );
      const s = await staffSwitchState(a.tenantID);
      return {
        on: s.on,
        changedAt: s.changedAt ? s.changedAt.toISOString() : null,
        canChange: academyOwnerGrant(a) !== null,
      };
    }),
);

interface SetStaffSwitchRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  on: boolean;
}

export const setConnectorStaffSwitch = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/assistant/connectors/staff-switch",
  },
  async (req: SetStaffSwitchRequest): Promise<StaffSwitchWire> =>
    guard(async () => {
      const a = tenantCaller();
      await assertFlagOn(a);
      if (typeof req.on !== "boolean")
        throw coded.invalidArgument("assistant_connector_invalid_input", "on is true or false");
      // The academy's owner only: an owner grant on the academy itself, and the academy setting
      // permission held there. An admin, a branch owner or anyone else is refused.
      const owner = academyOwnerGrant(a);
      if (!owner)
        throw coded.permissionDenied(
          "assistant_only_academy_owner_can_change",
          "only the academy's owner can change this",
        );
      requirePermission(a, "settings.tenant.edit", owner.scopePath);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "connectorStaffSwitch",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const before = await putStaffSwitch(a.tenantID, req.on, now);
          if (before.on !== req.on)
            await recordAudit(a, a.tenantID, {
              action: "assistant.connectors_staff_changed",
              scopePath: owner.scopePath,
              target: {
                type: "ai_settings",
                id: a.tenantID,
                label: "Outside assistants for staff",
              },
              changes: [{ field: "staffOn", before: before.on, after: req.on, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
          const after = await staffSwitchState(a.tenantID);
          return {
            on: after.on,
            changedAt: after.changedAt ? after.changedAt.toISOString() : null,
            canChange: true,
          };
        },
      );
    }),
);
