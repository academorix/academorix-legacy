import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8), in every academy that holds
 * workforce records about them (`workforce_tenants_of_user`, migration 1: tenant ids only):
 *
 *   DELETED    availability windows, leave entitlements, bound phones, presence challenges and the
 *              person's staff status row (a person's own preferences, allowances, keys and the word
 *              they showed with their automatic-status choice, ACA-1837: no history worth keeping
 *              once the person is gone).
 *   PROOFS     a presence proof keeps its yes / no, time and device id; the person, the manager and the
 *              manager's reason are cleared.
 *   RELEASED   a live assignment: status `released`, person link cleared; a future shift left
 *              with nobody on it goes back to `open` (past shifts keep their status).
 *   CANCELLED  an unfinished swap or cover offer the person asked or was named in.
 *   CLEARED    the person link on what history must keep: leave requests (staff link and note
 *              cleared, a request still waiting is cancelled), swaps (both parties, reason),
 *              clock events (staff link, place result and distance, the phone's time, a manual
 *              entry's reason; the instant, kind, method, flags and shift stay so the academy's
 *              hours record keeps its shape), and the manager links (`assigned_by`, `decided_by`,
 *              `responded_by`, `set_by`, `entered_by`) where the erased person was the manager.
 *   TASKS      a duty task given to the person with no shift is deleted (a personal to-do); an open
 *              shift task naming them is cancelled; then their name and their tick (`done_by`) are
 *              cleared on every task (the task, its date and state stay as the shift's record).
 *   HANDOVERS  (ACA-1507) a handover the person wrote is DELETED (their own words); on one they
 *              received or read, the recipient and reader links are CLEARED (the author's
 *              handover of the venue stays for its 90 days). `to_next_shift` is never set here:
 *              a handover written to the erased person never goes to the venue's next shift, it
 *              stays readable by its author and `workforce.view` holders only (erasure never
 *              widens who reads a record).
 *   KEPT       `workforce_shifts.created_by` / `published_by`, `workforce_tasks.created_by` and
 *              `workforce_shift_templates.created_by` (ids that now point at the anonymised user).
 * Idempotent: a redelivery changes nothing (every statement is guarded by the link it clears).
 * Where something changed, one `workforce_member.erased` audit event (ids and counts only) is
 * published inside the academy's transaction, before it commits, with a stable dedupeKey.
 */

export interface WorkforceErasureCounts {
  availabilityDeleted: number;
  balancesDeleted: number;
  statusDeleted: number;
  assignmentsReleased: number;
  shiftsReopened: number;
  swapsCancelled: number;
  swapsCleared: number;
  leaveCancelled: number;
  leaveCleared: number;
  clockEventsCleared: number;
  managerLinksCleared: number;
  tasksDeleted: number;
  tasksCancelled: number;
  tasksCleared: number;
  devicesDeleted: number;
  presenceChallengesDeleted: number;
  presenceProofsCleared: number;
  handoversDeleted: number;
  handoversCleared: number;
}

export const totalOf = (c: WorkforceErasureCounts): number =>
  Object.values(c).reduce((s, n) => s + n, 0);

async function count(em: EntityManager, sql: string, params: unknown[]): Promise<number> {
  const r = await em.execute<{ n: number }[]>(
    `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
    params,
  );
  return r[0]?.n ?? 0;
}

const TENANT = `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** The erasure of one academy's records about `u` (a uuid). Exported for tests. */
export async function eraseMemberIn(em: EntityManager, u: string): Promise<WorkforceErasureCounts> {
  const availabilityDeleted = await count(
    em,
    `DELETE FROM workforce_availability WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  const balancesDeleted = await count(
    em,
    `DELETE FROM workforce_leave_balances WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  const statusDeleted = await count(
    em,
    `DELETE FROM workforce_staff_status WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  // Swaps first: an unfinished one that names the person is cancelled before the links go.
  const swapsCancelled = await count(
    em,
    `UPDATE workforce_swaps SET state = 'cancelled', updated_at = now()
      WHERE ${TENANT} AND state IN ('asked', 'accepted')
        AND (from_staff_id = ?::uuid OR to_staff_id = ?::uuid)`,
    [u, u],
  );
  const swapsCleared = await count(
    em,
    `UPDATE workforce_swaps SET
            from_staff_id = CASE WHEN from_staff_id = ?::uuid THEN NULL ELSE from_staff_id END,
            to_staff_id = CASE WHEN to_staff_id = ?::uuid THEN NULL ELSE to_staff_id END,
            responded_by = CASE WHEN responded_by = ?::uuid THEN NULL ELSE responded_by END,
            reason = CASE WHEN from_staff_id = ?::uuid THEN NULL ELSE reason END,
            updated_at = now()
      WHERE ${TENANT}
        AND (from_staff_id = ?::uuid OR to_staff_id = ?::uuid OR responded_by = ?::uuid)`,
    [u, u, u, u, u, u, u],
  );
  const assignmentsReleased = await count(
    em,
    `UPDATE workforce_assignments SET status = 'released', staff_id = NULL
      WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  const shiftsReopened = await count(
    em,
    `UPDATE workforce_shifts s SET status = 'open', updated_at = now(), version = version + 1
      WHERE ${TENANT} AND s.status = 'assigned' AND s.ends_at > now()
        AND NOT EXISTS (
          SELECT 1 FROM workforce_assignments a
           WHERE a.shift_id = s.id AND a.status <> 'released')
        AND EXISTS (
          SELECT 1 FROM workforce_assignments a
           WHERE a.shift_id = s.id AND a.status = 'released' AND a.staff_id IS NULL)`,
    [],
  );
  const leaveCancelled = await count(
    em,
    `UPDATE workforce_leave_requests SET state = 'cancelled', updated_at = now()
      WHERE ${TENANT} AND staff_id = ?::uuid AND state = 'requested'`,
    [u],
  );
  const leaveCleared = await count(
    em,
    `UPDATE workforce_leave_requests SET staff_id = NULL, note = NULL, updated_at = now()
      WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  // The person's phones go with them (the public key is theirs); a phone another manager decided keeps no link to the erased person.
  const devicesDeleted = await count(
    em,
    `DELETE FROM workforce_devices WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  // Presence proof: an open or answered challenge is the person's own; a proof keeps its yes / no, time and device id as part of
  // the hours record, without the person, the manager or the manager's words.
  const presenceChallengesDeleted = await count(
    em,
    `DELETE FROM workforce_presence_challenges WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  const presenceProofsCleared = await count(
    em,
    `UPDATE workforce_presence_proofs SET
            staff_id = CASE WHEN staff_id = ?::uuid THEN NULL ELSE staff_id END,
            recorded_by = CASE WHEN recorded_by = ?::uuid THEN NULL ELSE recorded_by END,
            reason = NULL
      WHERE ${TENANT} AND (staff_id = ?::uuid OR recorded_by = ?::uuid)`,
    [u, u, u, u],
  );
  const clockEventsCleared = await count(
    em,
    `UPDATE workforce_clock_events
        SET staff_id = NULL, at_venue = NULL, distance_m = NULL, phone_seen_at = NULL,
            reason = NULL, proof = '{}'::jsonb
      WHERE ${TENANT} AND staff_id = ?::uuid`,
    [u],
  );
  // Duty tasks: a personal to-do goes; an open shift task naming them is withdrawn; links cleared.
  const tasksDeleted = await count(
    em,
    `DELETE FROM workforce_tasks WHERE ${TENANT} AND shift_id IS NULL AND staff_id = ?::uuid`,
    [u],
  );
  const tasksCancelled = await count(
    em,
    `UPDATE workforce_tasks SET state = 'cancelled', updated_at = now()
      WHERE ${TENANT} AND staff_id = ?::uuid AND state = 'open'`,
    [u],
  );
  const tasksCleared = await count(
    em,
    `UPDATE workforce_tasks SET
            staff_id = CASE WHEN staff_id = ?::uuid THEN NULL ELSE staff_id END,
            done_by = CASE WHEN done_by = ?::uuid THEN NULL ELSE done_by END,
            updated_at = now()
      WHERE ${TENANT} AND (staff_id = ?::uuid OR done_by = ?::uuid)`,
    [u, u, u, u],
  );
  // Handovers (ACA-1507): the person's own are deleted; their link on others' is cleared, and
  // `to_next_shift` stays false, so the cleared recipient never re-addresses it to the next shift.
  const handoversDeleted = await count(
    em,
    `DELETE FROM workforce_handovers WHERE ${TENANT} AND from_staff_id = ?::uuid`,
    [u],
  );
  const handoversCleared = await count(
    em,
    `UPDATE workforce_handovers SET
            to_staff_id = CASE WHEN to_staff_id = ?::uuid THEN NULL ELSE to_staff_id END,
            read_by = CASE WHEN read_by = ?::uuid THEN NULL ELSE read_by END
      WHERE ${TENANT} AND (to_staff_id = ?::uuid OR read_by = ?::uuid)`,
    [u, u, u, u],
  );
  // The erased person as the manager on other people's records.
  const managerLinksCleared =
    (await count(
      em,
      `UPDATE workforce_assignments SET assigned_by = NULL
        WHERE ${TENANT} AND assigned_by = ?::uuid`,
      [u],
    )) +
    (await count(
      em,
      `UPDATE workforce_swaps SET decided_by = NULL, updated_at = now()
        WHERE ${TENANT} AND decided_by = ?::uuid`,
      [u],
    )) +
    (await count(
      em,
      `UPDATE workforce_leave_requests SET decided_by = NULL, updated_at = now()
        WHERE ${TENANT} AND decided_by = ?::uuid`,
      [u],
    )) +
    (await count(
      em,
      `UPDATE workforce_leave_balances SET set_by = NULL, updated_at = now()
        WHERE ${TENANT} AND set_by = ?::uuid`,
      [u],
    )) +
    (await count(
      em,
      `UPDATE workforce_clock_events SET entered_by = NULL
        WHERE ${TENANT} AND entered_by = ?::uuid`,
      [u],
    )) +
    (await count(
      em,
      `UPDATE workforce_devices SET decided_by = NULL, updated_at = now()
        WHERE ${TENANT} AND decided_by = ?::uuid`,
      [u],
    ));
  return {
    availabilityDeleted,
    balancesDeleted,
    statusDeleted,
    assignmentsReleased,
    shiftsReopened,
    swapsCancelled,
    swapsCleared,
    leaveCancelled,
    leaveCleared,
    clockEventsCleared,
    managerLinksCleared,
    tasksDeleted,
    tasksCancelled,
    tasksCleared,
    devicesDeleted,
    presenceChallengesDeleted,
    presenceProofsCleared,
    handoversDeleted,
    handoversCleared,
  };
}

export async function onAccountErased(
  msg: AccountErasedV1,
): Promise<{ tenants: number; rows: number }> {
  if (msg.version !== 1) return { tenants: 0, rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) =>
    em.execute<{ workforce_tenants_of_user: string }[]>(
      `SELECT workforce_tenants_of_user(?::uuid)`,
      [u],
    ),
  );
  let tenants = 0;
  let rows = 0;
  for (const f of found) {
    const tenantID = toPublicId("tenant", f.workforce_tenants_of_user);
    try {
      const c = await withTenant(orm, { tenantID }, async (em) => {
        const done = await eraseMemberIn(em, u);
        if (totalOf(done) > 0)
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "workforce_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: [
              { field: "availabilityDeleted", after: done.availabilityDeleted, class: "internal" },
              { field: "balancesDeleted", after: done.balancesDeleted, class: "internal" },
              { field: "statusDeleted", after: done.statusDeleted, class: "internal" },
              { field: "assignmentsReleased", after: done.assignmentsReleased, class: "internal" },
              { field: "shiftsReopened", after: done.shiftsReopened, class: "internal" },
              { field: "swapsCancelled", after: done.swapsCancelled, class: "internal" },
              { field: "swapsCleared", after: done.swapsCleared, class: "internal" },
              { field: "leaveCancelled", after: done.leaveCancelled, class: "internal" },
              { field: "leaveCleared", after: done.leaveCleared, class: "internal" },
              { field: "clockEventsCleared", after: done.clockEventsCleared, class: "internal" },
              { field: "managerLinksCleared", after: done.managerLinksCleared, class: "internal" },
              { field: "tasksDeleted", after: done.tasksDeleted, class: "internal" },
              { field: "tasksCancelled", after: done.tasksCancelled, class: "internal" },
              { field: "tasksCleared", after: done.tasksCleared, class: "internal" },
              { field: "devicesDeleted", after: done.devicesDeleted, class: "internal" },
              {
                field: "presenceChallengesDeleted",
                after: done.presenceChallengesDeleted,
                class: "internal",
              },
              {
                field: "presenceProofsCleared",
                after: done.presenceProofsCleared,
                class: "internal",
              },
              { field: "handoversDeleted", after: done.handoversDeleted, class: "internal" },
              { field: "handoversCleared", after: done.handoversCleared, class: "internal" },
            ],
            dedupeKey: `workforce.erased:${tenantID}:${msg.userId}`,
          });
        return done;
      });
      const n = totalOf(c);
      if (n > 0) tenants += 1;
      rows += n;
    } catch (e) {
      logError("workforce member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { tenants, rows };
}

export const _accountErased = new Subscription(accountErased, "workforce-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("workforce-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
