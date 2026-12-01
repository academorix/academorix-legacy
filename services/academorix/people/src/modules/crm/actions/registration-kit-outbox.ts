/**
 * Kit handed out at registration (ACA-1912): the put-back outbox (CTO ruling, 30 Nov). A family's
 * or a staff member's decline or withdrawal is never refused because commerce is down, so the
 * decision never calls commerce. It commits one row in `registration_kit_outbox` (migration 25) in
 * its own transaction, and a hand-out that finds its request closed once its kit was taken commits
 * one too. This file drives those rows to commerce:
 *
 * - `stageKitReversal`: insert the row in the caller's transaction (tenant from `app.tenant_id`,
 *   RLS WITH CHECK). The row's key is `reverseKitKey(registration, phase, client key)`, unique per
 *   academy, so a retried decision or hand-out stages nothing twice.
 * - `relayKitReversal`: claim one due row (a lease, so two relays never run it at once), ask
 *   commerce's internal `reverseRegistrationKit` under the row's key, then settle it: done, retry
 *   after a backoff, or dead letter (`kitReversalOutcome`). Commerce's reversal is idempotent: the
 *   key replays its first answer and each issued line is put back at most once (unique
 *   `reverses_id`), so a replayed row never reverses twice. Its advisory lock per registration
 *   still keeps a hand-out and a reversal from interleaving.
 * - The dead letter raises the ops alert once: the log line `people.kit_reversal_dead_letter`
 *   (the platform's log-based alert path, as commerce's reconciliation drift and the overdue virus
 *   scan use), with ids, the attempt count and the last error code only.
 * - `relayTenantKitReversals` / the `people-registration-kit-relay` cron (every minute): every
 *   academy with a row due, each under its own RLS context, then the 30-day purge of done rows.
 *
 * Commerce takes the reversal as the member who decided: their public user id is kept on the row
 * and the call carries server-built AuthData for that user in the row's academy, with no grants
 * (the reversal needs none; it only puts back what that registration took). Never request input.
 *
 * Follow-ups (CTO rulings, 30 Nov, migration 26):
 * - The early path. `armKitHandOut` runs BEFORE commerce takes stock, in one transaction: it marks
 *   the registration's `kit_state` as attempted only while the request is still open (the UPDATE
 *   re-checks the status under the row lock a concurrent decision holds) and arms a guard row
 *   (phase `hand_out_guard`) held back for `KIT_GUARD_HOLD_MS`. `settleKitHandOut` runs once
 *   commerce answered: it stages the hand-out's own put-back when the request closed meanwhile,
 *   records issued kit, and removes the guard. A hand-out that dies in between leaves the guard,
 *   and the relay runs it after the hold: it puts the kit back when the request is closed by then,
 *   and finishes it without calling commerce when the request is still open. So no kit is ever out
 *   on a closed request without a row, even when a decline relayed in between found nothing.
 * - Outbox noise. `decisionKitState` reads `kit_state` under the row lock: a decision skips its row
 *   only when people knows no hand-out was ever started (`none`); unknown or attempted still stage.
 * - The retry of a dead letter (`requeueKitPutBacks`, used by `registration-kit-retry.ts`): puts a
 *   dead-lettered row back on the relay's queue with a fresh attempt budget, under the same key.
 *
 * No personal data: ids, counts and error codes only, in the row, the logs and the alert.
 */
import { toPublicId, fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { commerce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { guard } from "../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { getOrm } from "../../../database/orm";
import {
  guardNeedsReversal,
  KIT_GUARD_HOLD_MS,
  KIT_HAND_OUT_STATUSES,
  kitReversalOutcome,
  kitStateOf,
  reverseKitKey,
  type KitReversalOutcome,
  type KitReversalPhase,
  type KitState,
} from "./registration-kit-rules";

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** How long a claimed row stays out of the due list while its attempt runs. */
const LEASE_SECONDS = 5 * 60;

/** Academies the cron visits per run, and due rows it takes per academy. */
const TENANTS_PER_RUN = 100;
const ROWS_PER_TENANT = 100;

/** Days a finished row is kept before the cron deletes it. */
const DONE_RETENTION_DAYS = 30;

/** The name commerce's audit shows next to the deciding member's user id. */
const PUT_BACK_ACTOR = "Registration kit put-back";

/**
 * Stage the put-back of a registration's kit in the caller's transaction: it commits with the
 * decision (or the closed hand-out) or not at all. Repeating it with the same key stages nothing.
 */
export async function stageKitReversal(
  em: EntityManager,
  actor: Pick<AuthData, "userID">,
  registrationId: string,
  clientKey: string,
  phase: KitReversalPhase,
): Promise<void> {
  await em.execute(
    `INSERT INTO registration_kit_outbox
       (id, tenant_id, registration_id, phase, key, actor_user_id, attempts, next_attempt_at,
        created_at, updated_at)
     VALUES (gen_random_uuid(), ${T}, ?::uuid, ?, ?, ?, 0, now(), now(), now())
     ON CONFLICT (tenant_id, key) DO NOTHING`,
    [
      fromPublicId("registration", registrationId),
      phase,
      reverseKitKey(registrationId, phase, clientKey),
      actor.userID,
    ],
  );
}

/** The open statuses as one Postgres array literal for `= ANY(?::text[])` (the ORM expands arrays). */
const OPEN_STATUSES = `{${KIT_HAND_OUT_STATUSES.join(",")}}`;

/**
 * The early path of a hand-out, in the caller's transaction and BEFORE commerce takes stock: mark
 * the registration's kit as attempted (`issued` stays `issued`) only while the request is still
 * open, and arm the hand-out's guard row, held back for `KIT_GUARD_HOLD_MS`. The UPDATE re-checks
 * the status against the latest committed row and waits for a decision holding it (that decision
 * read `kit_state` with `FOR UPDATE`), so a request closed first answers false and nothing is armed.
 *
 * A retried hand-out (same client key) re-arms its guard while that guard is open, or was finished
 * without asking commerce; a guard that already put kit back stays finished.
 */
export async function armKitHandOut(
  em: EntityManager,
  actor: Pick<AuthData, "userID">,
  registrationId: string,
  clientKey: string,
): Promise<boolean> {
  const registrationUuid = fromPublicId("registration", registrationId);
  const marked = await em.execute<{ id: string }[]>(
    `UPDATE registrations
        SET kit_state = CASE WHEN kit_state = 'issued' THEN 'issued' ELSE 'attempted' END
      WHERE tenant_id = ${T} AND id = ?::uuid AND status = ANY(?::text[])
      RETURNING id::text AS id`,
    [registrationUuid, OPEN_STATUSES],
  );
  if (marked.length === 0) return false;
  await em.execute(
    `INSERT INTO registration_kit_outbox
       (id, tenant_id, registration_id, phase, key, actor_user_id, attempts, next_attempt_at,
        created_at, updated_at)
     VALUES (gen_random_uuid(), ${T}, ?::uuid, 'hand_out_guard', ?, ?, 0,
             now() + (? * interval '1 millisecond'), now(), now())
     ON CONFLICT (tenant_id, key) DO UPDATE
        SET next_attempt_at = EXCLUDED.next_attempt_at, done_at = NULL, updated_at = now()
      WHERE registration_kit_outbox.dead_lettered_at IS NULL
        AND (registration_kit_outbox.done_at IS NULL OR registration_kit_outbox.reversed_lines IS NULL)`,
    [
      registrationUuid,
      reverseKitKey(registrationId, "hand_out_guard", clientKey),
      actor.userID,
      KIT_GUARD_HOLD_MS,
    ],
  );
  return true;
}

/**
 * Settle a hand-out once commerce answered (or failed), in the caller's transaction: when the
 * request closed meanwhile, stage the hand-out's own put-back (phase `hand_out_raced`; commerce's
 * reversal is idempotent, so staging it after a failed call costs nothing); record issued kit;
 * then remove the guard, which this row (or the decision's, which reads `kit_state` past `none`)
 * now stands in for. Answers whether the request is still open.
 */
export async function settleKitHandOut(
  em: EntityManager,
  actor: Pick<AuthData, "userID">,
  registrationId: string,
  clientKey: string,
  issuedLines: number,
): Promise<boolean> {
  const registrationUuid = fromPublicId("registration", registrationId);
  const rows = await em.execute<{ status: string }[]>(
    `SELECT status FROM registrations WHERE tenant_id = ${T} AND id = ?::uuid`,
    [registrationUuid],
  );
  const open = KIT_HAND_OUT_STATUSES.some((s) => s === rows[0]?.status);
  if (!open) await stageKitReversal(em, actor, registrationId, clientKey, "hand_out_raced");
  if (issuedLines > 0)
    await em.execute(
      `UPDATE registrations SET kit_state = 'issued' WHERE tenant_id = ${T} AND id = ?::uuid`,
      [registrationUuid],
    );
  await em.execute(
    `DELETE FROM registration_kit_outbox
      WHERE tenant_id = ${T} AND key = ? AND phase = 'hand_out_guard' AND dead_lettered_at IS NULL`,
    [reverseKitKey(registrationId, "hand_out_guard", clientKey)],
  );
  return open;
}

/**
 * What people knows about a registration's kit, read for a decision under the row lock (`FOR
 * UPDATE`, held to the decision's commit): a hand-out's `armKitHandOut` either committed first (the
 * decision sees it) or waits and then finds the request closed. Null when unknown or not found.
 */
export async function decisionKitState(
  em: EntityManager,
  registrationId: string,
): Promise<KitState | null> {
  const rows = await em.execute<{ kit_state: string | null }[]>(
    `SELECT kit_state FROM registrations WHERE tenant_id = ${T} AND id = ?::uuid FOR UPDATE`,
    [fromPublicId("registration", registrationId)],
  );
  return kitStateOf(rows[0]?.kit_state ?? null);
}

/**
 * Put every dead-lettered put-back row of one registration back on the relay's queue, in the
 * caller's transaction (tenant from `app.tenant_id`): due now, a fresh attempt budget, the same
 * key (commerce replays a reversal it already took, and puts each line back at most once). Rows
 * still retrying or finished are left as they are, so asking again changes nothing. Answers the
 * re-queued row ids and how many rows of the registration are open (queued or retrying) after.
 */
export async function requeueKitPutBacks(
  em: EntityManager,
  registrationId: string,
): Promise<{ requeued: string[]; open: number; rows: number }> {
  const registrationUuid = fromPublicId("registration", registrationId);
  const requeued = await em.execute<{ id: string }[]>(
    `UPDATE registration_kit_outbox
        SET dead_lettered_at = NULL, attempts = 0, next_attempt_at = now(), updated_at = now()
      WHERE tenant_id = ${T} AND registration_id = ?::uuid
        AND dead_lettered_at IS NOT NULL AND done_at IS NULL
      RETURNING id::text AS id`,
    [registrationUuid],
  );
  const counts = await em.execute<{ rows: number; open: number }[]>(
    `SELECT count(*)::int AS rows,
            count(*) FILTER (WHERE done_at IS NULL AND dead_lettered_at IS NULL)::int AS open
       FROM registration_kit_outbox WHERE tenant_id = ${T} AND registration_id = ?::uuid`,
    [registrationUuid],
  );
  return {
    requeued: requeued.map((r) => r.id).sort(),
    open: Number(counts[0]?.open ?? 0),
    rows: Number(counts[0]?.rows ?? 0),
  };
}

/** What the outbox's alert carries: ids, the attempt count and the last error code only. */
export interface KitReversalDeadLetter {
  tenantId: string;
  registrationId: string;
  outboxId: string;
  attempts: number;
  lastErrorCode: string;
}

/** The two things the relay does outside people's database, swappable in tests. */
export interface KitReversalPorts {
  /** Ask commerce to put the registration's kit back; answers how many lines went back. */
  reverse(
    tenantId: string,
    actorUserId: string,
    req: { key: string; registrationId: string },
  ): Promise<number>;
  /** Raise the ops alert for a row given up as a dead letter. */
  alert(deadLetter: KitReversalDeadLetter): void;
}

/** The ports the cron uses: commerce's internal reversal, and the log-based ops alert. */
export const liveKitReversalPorts: KitReversalPorts = {
  async reverse(tenantId, actorUserId, req) {
    const { reversed } = await commerce.reverseRegistrationKit(req, {
      authData: authAs({ tenantID: tenantId, userID: actorUserId, name: PUT_BACK_ACTOR }),
    });
    return reversed;
  },
  alert(deadLetter) {
    error("people: registration kit put-back dead-lettered, the kit is still out", {
      code: "people.kit_reversal_dead_letter",
      ...deadLetter,
    });
  },
};

interface ClaimedRow {
  registration_id: string;
  phase: KitReversalPhase;
  key: string;
  actor_user_id: string;
  attempts: number;
}

/** Take one due row of this academy for one attempt (null: not due, finished, or not here). */
async function claim(tenantId: string, outboxId: string): Promise<ClaimedRow | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<ClaimedRow[]>(
      `UPDATE registration_kit_outbox
          SET next_attempt_at = now() + (? * interval '1 second'), updated_at = now()
        WHERE tenant_id = ${T} AND id = ?::uuid
          AND done_at IS NULL AND dead_lettered_at IS NULL AND next_attempt_at <= now()
        RETURNING registration_id::text AS registration_id, phase, key, actor_user_id, attempts`,
      [LEASE_SECONDS, outboxId],
    ),
  );
  return rows[0] ?? null;
}

/** Record one attempt's outcome on a row still open; false when another run finished it first. */
async function settle(
  tenantId: string,
  outboxId: string,
  outcome: KitReversalOutcome,
  errorCode: string | null,
  reversed: number | null,
): Promise<boolean> {
  const open = `WHERE tenant_id = ${T} AND id = ?::uuid AND done_at IS NULL AND dead_lettered_at IS NULL
                RETURNING id::text AS id`;
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) => {
    if (outcome.kind === "done")
      return em.execute<{ id: string }[]>(
        `UPDATE registration_kit_outbox
            SET attempts = ?, done_at = now(), reversed_lines = ?, last_error_code = NULL,
                updated_at = now() ${open}`,
        [outcome.attempts, reversed, outboxId],
      );
    if (outcome.kind === "retry")
      return em.execute<{ id: string }[]>(
        `UPDATE registration_kit_outbox
            SET attempts = ?, next_attempt_at = now() + (? * interval '1 millisecond'),
                last_error_code = ?, updated_at = now() ${open}`,
        [outcome.attempts, outcome.delayMs, errorCode, outboxId],
      );
    return em.execute<{ id: string }[]>(
      `UPDATE registration_kit_outbox
          SET attempts = ?, dead_lettered_at = now(), last_error_code = ?, updated_at = now() ${open}`,
      [outcome.attempts, errorCode, outboxId],
    );
  });
  return rows.length > 0;
}

/** The registration's status now, in its academy (null when it no longer exists). */
async function statusOf(tenantId: string, row: ClaimedRow): Promise<string | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ status: string }[]>(
      `SELECT status FROM registrations WHERE tenant_id = ${T} AND id = ?::uuid`,
      [row.registration_id],
    ),
  );
  return rows[0]?.status ?? null;
}

/** The code of a failed call: an API error's own code, else `unknown` (never the message). */
const codeOf = (e: unknown): string => (e instanceof APIError ? e.code : "unknown");

/** What one relay attempt did with a row. */
export type KitRelayResult = KitReversalOutcome["kind"] | "skipped";

/**
 * Run one attempt on one outbox row of this academy: claim it, ask commerce, settle it. A row
 * that is not due, already finished, or of another academy is skipped untouched.
 */
export async function relayKitReversal(
  tenantId: string,
  outboxId: string,
  ports: KitReversalPorts = liveKitReversalPorts,
): Promise<KitRelayResult> {
  const row = await claim(tenantId, outboxId);
  if (!row) return "skipped";
  const registrationId = toPublicId("registration", row.registration_id);
  // A hand-out's guard whose request is still open: its kit was handed out legitimately, and a
  // later decline stages its own row. Finished without asking commerce (reversed_lines stays null).
  if (row.phase === "hand_out_guard" && !guardNeedsReversal(await statusOf(tenantId, row)))
    return (await settle(tenantId, outboxId, kitReversalOutcome(row.attempts, null), null, null))
      ? "done"
      : "skipped";
  let reversed: number | null = null;
  let errorCode: string | null = null;
  try {
    reversed = await ports.reverse(tenantId, row.actor_user_id, { key: row.key, registrationId });
  } catch (e) {
    errorCode = codeOf(e);
  }
  const outcome = kitReversalOutcome(row.attempts, errorCode);
  if (!(await settle(tenantId, outboxId, outcome, errorCode, reversed))) return "skipped";
  const facts = {
    tenantId,
    registrationId,
    outboxId,
    attempts: outcome.attempts,
    lastErrorCode: errorCode ?? "none",
  };
  if (outcome.kind === "dead_letter") ports.alert(facts);
  else if (outcome.kind === "retry")
    warn("people: registration kit put-back failed, it will be retried", {
      code: "people.kit_reversal_retry",
      ...facts,
    });
  return outcome.kind;
}

/** Counts of one relay pass. */
export interface KitRelayCounts {
  done: number;
  retrying: number;
  deadLettered: number;
}

/** Run every row of this academy that is due now, oldest due first. */
export async function relayTenantKitReversals(
  tenantId: string,
  ports: KitReversalPorts = liveKitReversalPorts,
): Promise<KitRelayCounts> {
  const due = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM registration_kit_outbox
        WHERE tenant_id = ${T} AND done_at IS NULL AND dead_lettered_at IS NULL
          AND next_attempt_at <= now()
        ORDER BY next_attempt_at, created_at LIMIT ?`,
      [ROWS_PER_TENANT],
    ),
  );
  const out: KitRelayCounts = { done: 0, retrying: 0, deadLettered: 0 };
  for (const { id } of due) {
    const r = await relayKitReversal(tenantId, id, ports);
    if (r === "done") out.done++;
    else if (r === "retry") out.retrying++;
    else if (r === "dead_letter") out.deadLettered++;
  }
  return out;
}

/**
 * Internal: one relay run (the cron's endpoint). Every academy with a row due, each under its own
 * RLS context (a failing academy never stops the others), then the purge of rows done for 30 days.
 */
export const relayRegistrationKitReversals = api(
  { expose: false, method: "POST", path: "/internal/people/registration-kit/relay" },
  async (): Promise<KitRelayCounts & { tenants: number; purged: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const tenants = await withGlobal(orm, (em) =>
        em.execute<{ tenant_id: string }[]>(
          `SELECT registration_kit_outbox_due_tenants(?) AS tenant_id`,
          [TENANTS_PER_RUN],
        ),
      );
      const out = { tenants: 0, done: 0, retrying: 0, deadLettered: 0, purged: 0 };
      for (const { tenant_id } of tenants) {
        const tenantId = toPublicId("tenant", tenant_id);
        try {
          const r = await relayTenantKitReversals(tenantId);
          out.tenants++;
          out.done += r.done;
          out.retrying += r.retrying;
          out.deadLettered += r.deadLettered;
        } catch (e) {
          error("people: registration kit relay failed for an academy", {
            code: "people.kit_reversal_relay_failed",
            tenantId,
            reason: codeOf(e),
          });
        }
      }
      const purged = await withGlobal(orm, (em) =>
        em.execute<{ n: number }[]>(`SELECT purge_done_registration_kit_outbox(?) AS n`, [
          DONE_RETENTION_DAYS,
        ]),
      );
      out.purged = Number(purged[0]?.n ?? 0);
      return out;
    }),
);

/** The relay's schedule: every minute, so a put-back waits at most a minute after its decision. */
export const _registrationKitRelay = new CronJob("people-registration-kit-relay", {
  title: "Put back kit of declined or withdrawn registrations; retry, then alert on a dead letter",
  every: "1m",
  endpoint: relayRegistrationKitReversals,
});
