/**
 * @file dsl-ops-confirm.ts
 * @description Academorix Ops confirms a safeguarding-lead change in a one-owner academy (ACA-2885
 * s2, owner ruling 30 Nov). The 90-day rule (dsl-confirmations.ts) holds a `dsl` grant back until a
 * DIFFERENT academy-wide owner confirms it; an academy with exactly one owner has no one to ask, so
 * an Ops operator confirms instead. The owner's side does not change: two or more owners keep the
 * different-owner rule and Ops can't confirm there.
 *
 *   POST /internal/ops/iam/safeguarding-lead/confirmations          the academy's open requests
 *   POST /internal/ops/iam/safeguarding-lead/confirmations/confirm  confirm one (reason required)
 *
 * Internal (not exposed): the support service gates them first (Operator Flag, a second factor on
 * this sign-in, roster capability `support`; the confirm also a fresh step-up and a reason under the
 * live platform rule: support/safeguarding-lead-ops.ts) and writes the operator trail. iam checks
 * again (`opsConfirmGate`): an operator in their own session, the step-up, a reason.
 *
 * The confirm takes the academy from the confirmation record (a privileged read of its tenant id
 * only), never from the client, then works inside that academy under RLS and its dsl lock:
 * `opsConfirmRefusal` (the operator is not in the grant and not an owner; exactly one owner; still
 * waiting). It records `confirmed_by` = the operator (the table's check keeps the grantee, the giver
 * and the person refused out), audits `dsl_grant.confirmed` with the operator id and the reason
 * (`confirmedVia: ops`), and tells the person refused and the owner that Academorix Ops confirmed it.
 * A refusal is audited as `dsl_grant.confirm_refused` (rule `ops_<why>`). The owner reads who and
 * when on the drawer (`confirmedByOps`, the name Ops shows academies, `confirmedAt`). Ids, the rule,
 * the outcome and the operator's reason only: never a case or a child.
 *
 * Purpose: the iam side of the Ops confirmation.
 * Boundary: tenant from the confirmation row; the operator from AuthData; no role is given here (the
 * grant still waits for the person refused to try again, and spends the confirmation once).
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2885 (s2); services/platform/iam/AGENTS.md.
 */
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { safeguardingLeadConfirmIntents } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { notifications, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { caller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { sendIntents } from "../../../../../service-kit/notify-intents";
import { authAs } from "../../../../../service-kit/synthetic-auth";
import { recordAudit } from "../../../../../../academorix/scheduling/src/modules/scheduling/functions/audit-publish.function";
import {
  confirmationUserIds,
  confirmationWire,
  excludedFor,
  namesOf,
  RECENT_NOMINATOR_RULE,
  type DslConfirmationWire,
} from "./dsl-confirmations";
import { DSL_ROLE, opsConfirmRefusal, type OpsConfirmRefusal } from "./dsl-nominations-rules";
import { opsConfirmGate, opsNotFound, requireOpsOperator } from "./dsl-ops-gate";
import { opsNamesOf, OPS_FALLBACK_NAME } from "./dsl-ops-roster";
import {
  academyOwnership,
  CONF_COLS,
  confirmationFact,
  factOf,
  loadRows,
  lockAcademy,
  type ConfirmationRow,
} from "./dsl-store";
import { getOrm } from "../../../database/orm";
import { ownerRankOn } from "./owner-rank-flag";

/** The rule a refusal or a confirmation by Ops names in the audit line. */
export const OPS_CONFIRM_RULE = "single_owner_ops_confirm";

/** The academy's open requests as Ops sees them (`canConfirm`: this operator may confirm it now). */
export interface OpsDslConfirmationsWire {
  /** Academy-wide owners in force now: Ops confirms only when this is exactly 1. */
  ownerCount: number;
  confirmations: DslConfirmationWire[];
}

/** One Ops confirmation, with the academy it was for (read from the record, for the trail). */
export interface OpsDslConfirmResult {
  tenantId: string;
  confirmation: DslConfirmationWire;
}

/** The refusal an Ops confirmation answers, by the rule's reason. */
export function opsRefusalError(r: OpsConfirmRefusal) {
  switch (r) {
    case "in_grant":
      return coded.permissionDenied(
        "iam_dsl_ops_confirmer_in_grant",
        "You are an owner of this academy or one of the people in this grant, so you can't confirm it.",
      );
    case "not_single_owner":
      return coded.failedPrecondition(
        "iam_dsl_ops_confirm_not_single_owner",
        "This academy has more than one owner, so another of its owners confirms this, not Academorix Ops.",
      );
    case "closed":
      return coded.failedPrecondition(
        "iam_dsl_confirmation_closed",
        "This confirmation request was already confirmed, used or ran out",
      );
  }
}

/** The academy (tenant uuid) a confirmation belongs to: the one cross-academy read, its id only. */
async function tenantOfConfirmation(uuid: string): Promise<string | null> {
  return withGlobal(await getOrm(), async (em: EntityManager) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const rows = await em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM dsl_grant_confirmations WHERE id = ?::uuid`,
      [uuid],
    );
    return rows[0]?.tenant_id ?? null;
  });
}

/** The academy's root path, asked of tenancy as the operator inside that academy. */
async function rootPathOf(a: AuthData, tenantId: string): Promise<string> {
  const root = await tenancy.rootScope({
    authData: authAs({ tenantID: tenantId, userID: a.userID, name: a.displayName }),
  });
  return root.path;
}

/** The public id of a request, or `not_found` for anything that is not one. */
function confirmationUuid(id: string): string {
  try {
    return fromPublicId("dslConfirmation", id);
  } catch {
    throw opsNotFound();
  }
}

/**
 * The academy's open safeguarding-lead confirmation requests, for the Ops academy page. `tenantId` is
 * the academy the operator opened in Ops (the support route's path), never a member's input. Names
 * come from identity per request; `canConfirm` is `opsConfirmRefusal` for this operator.
 */
export const opsSafeguardingLeadConfirmations = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ops/iam/safeguarding-lead/confirmations",
  },
  async (req: { tenantId: string }): Promise<OpsDslConfirmationsWire> =>
    guard(async () => {
      const a = requireOpsOperator(caller());
      let tenantUuid: string;
      try {
        tenantUuid = fromPublicId("tenant", req.tenantId);
      } catch {
        throw opsNotFound();
      }
      const rootPath = await rootPathOf(a, req.tenantId);
      const selfMadeRule = await ownerRankOn();
      const now = new Date();
      const read = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.execute<ConfirmationRow[]>(
          `SELECT ${CONF_COLS} FROM dsl_grant_confirmations
            WHERE tenant_id = ?::uuid AND status IN ('requested', 'confirmed') AND expires_at > ?
            ORDER BY created_at DESC, id DESC LIMIT 50`,
          [tenantUuid, now],
        );
        const { owners, ownerGrants } = await academyOwnership(em, rootPath, now);
        const nominations = (await loadRows(em)).map(factOf);
        const canConfirm = new Map<string, boolean>();
        for (const r of rows)
          canConfirm.set(
            r.id,
            opsConfirmRefusal({
              operator: a.userID,
              confirmation: {
                ...confirmationFact(r),
                requestedBy: toPublicId("user", r.requested_by),
              },
              owners,
              excluded: excludedFor(r, nominations, selfMadeRule ? ownerGrants : [], rootPath, now)
                .excluded,
              now,
            }) === null,
          );
        const outside = rows.flatMap((r) => {
          const by = confirmationFact(r).confirmedBy;
          return by && !owners.has(by) ? [by] : [];
        });
        return { rows, owners, canConfirm, outside: [...new Set(outside)] };
      });
      const names = await namesOf(read.rows.flatMap(confirmationUserIds));
      const ops = await opsNamesOf(read.outside);
      return {
        ownerCount: read.owners.size,
        confirmations: read.rows.map((r) =>
          confirmationWire(r, names, read.canConfirm.get(r.id) ?? false, ops),
        ),
      };
    }),
);

/**
 * Confirm one waiting request as Academorix Ops (one-owner academy only). Refusals, in order: not an
 * operator in their own session (`not_found`), no fresh second factor (`operator_step_up_required`),
 * no reason (`operator_reason_must_be_characters`), an unknown request (`not_found`), then the rule:
 * `iam_dsl_ops_confirmer_in_grant`, `iam_dsl_ops_confirm_not_single_owner`,
 * `iam_dsl_confirmation_closed`. The support route holds the idempotency key; a repeat here finds the
 * request no longer waiting.
 */
export const opsConfirmSafeguardingLeadGrant = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ops/iam/safeguarding-lead/confirmations/confirm",
  },
  async (req: {
    confirmationId: string;
    reason: string;
    /** The support route's Idempotency-Key, for the audit line. */
    idempotencyKey?: string;
  }): Promise<OpsDslConfirmResult> =>
    guard(async () => {
      const a = caller();
      const reason = opsConfirmGate(a, req.reason);
      const uuid = confirmationUuid(req.confirmationId);
      // The academy comes from the record, never from the request.
      const tenantUuid = await tenantOfConfirmation(uuid);
      if (!tenantUuid) throw opsNotFound();
      const tenantId = toPublicId("tenant", tenantUuid);
      const rootPath = await rootPathOf(a, tenantId);
      const selfMadeRule = await ownerRankOn();
      const now = new Date();

      const out = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
        await lockAcademy(em, tenantUuid);
        const [cur] = await em.execute<ConfirmationRow[]>(
          `SELECT ${CONF_COLS} FROM dsl_grant_confirmations
            WHERE id = ?::uuid AND tenant_id = ?::uuid FOR UPDATE`,
          [uuid, tenantUuid],
        );
        if (!cur) return null;
        const { owners, ownerGrants } = await academyOwnership(em, rootPath, now);
        const refusal = opsConfirmRefusal({
          operator: a.userID,
          confirmation: {
            ...confirmationFact(cur),
            requestedBy: toPublicId("user", cur.requested_by),
          },
          owners,
          excluded: excludedFor(
            cur,
            (await loadRows(em)).map(factOf),
            selfMadeRule ? ownerGrants : [],
            rootPath,
            now,
          ).excluded,
          now,
        });
        const [done] = refusal
          ? []
          : await em.execute<ConfirmationRow[]>(
              `UPDATE dsl_grant_confirmations
                  SET status = 'confirmed', confirmed_by = ?::uuid, confirmed_at = ?
                WHERE id = ?::uuid AND tenant_id = ?::uuid AND status = 'requested'
                  AND expires_at > ?
                RETURNING ${CONF_COLS}`,
              [fromPublicId("user", a.userID), now, uuid, tenantUuid, now],
            );
        return {
          cur,
          row: done ?? null,
          refusal: refusal ?? (done ? null : ("closed" as const)),
          owners: [...owners],
        };
      });
      if (!out) throw opsNotFound();

      const fact = confirmationFact(out.row ?? out.cur);
      const base = [
        { field: "subjectUserId", after: fact.subject, class: "internal" as const },
        { field: "grantorUserId", after: fact.grantor, class: "internal" as const },
        { field: "via", after: fact.via, class: "public" as const },
        { field: "confirmedVia", after: "ops", class: "public" as const },
        { field: "operatorUserId", after: a.userID, class: "internal" as const },
        { field: "ownerCount", after: out.owners.length, class: "public" as const },
      ];
      if (out.refusal || !out.row) {
        const why = out.refusal ?? "closed";
        await recordAudit(a, tenantId, {
          action: "dsl_grant.confirm_refused",
          scopePath: rootPath,
          target: { type: "dsl_grant_confirmation", id: fact.id, label: DSL_ROLE },
          changes: [
            ...base,
            { field: "rule", after: `ops_${why}`, class: "public" },
            { field: "outcome", after: "refused", class: "public" },
          ],
          reason,
          ...(req.idempotencyKey ? { idempotencyKey: req.idempotencyKey } : {}),
        });
        throw opsRefusalError(why);
      }

      await recordAudit(a, tenantId, {
        action: "dsl_grant.confirmed",
        scopePath: rootPath,
        target: { type: "dsl_grant_confirmation", id: fact.id, label: DSL_ROLE },
        changes: [
          ...base,
          { field: "rule", after: RECENT_NOMINATOR_RULE, class: "public" },
          { field: "confirmRule", after: OPS_CONFIRM_RULE, class: "public" },
          { field: "outcome", after: "confirmed", class: "public" },
        ],
        reason,
        ...(req.idempotencyKey ? { idempotencyKey: req.idempotencyKey } : {}),
      });
      const row = out.row;
      const names = await namesOf(confirmationUserIds(row));
      // The person refused tries again; the owner sees who and when (and hears it was Ops).
      // The operator has no academy of their own: the tenant is the record's (sendIntents' tenantId).
      await sendIntents(
        (r, o) => notifications.emitIntents(r, o),
        safeguardingLeadConfirmIntents({
          confirmationId: fact.id,
          change: "confirmed",
          by: "ops",
          subjectName: names.get(fact.subject) ?? "A staff member",
          recipientUserIds: [toPublicId("user", row.requested_by), ...out.owners],
          forNominee: fact.via === "nomination",
          at: now.toISOString(),
        }),
        "iam",
        { tenantId },
      );
      const opsName = (await opsNamesOf([a.userID])).get(a.userID) ?? OPS_FALLBACK_NAME;
      return {
        tenantId,
        confirmation: confirmationWire(row, names, false, new Map([[a.userID, opsName]])),
      };
    }),
);
