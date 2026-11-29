import { toPublicId, withGlobal } from "@academorix/db";
import { createOutbox } from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import {
  attendanceCorrected,
  attendanceRecorded,
  type AttendanceCorrectedV1,
  type AttendanceRecordedV1,
} from "./src/modules/attendance/events/events.event";
import { getOrm } from "./orm";
import { chargeable, type Outcome } from "./src/modules/attendance/functions/outcomes.function";

/*
 * attendance's transactional outbox (spec 058 E.13 / E.14, BL 14.18). The per-athlete outcomes
 * commerce consumes and bills by (`attendance-recorded`, `attendance-corrected`) are staged in the
 * register write's own transaction, the same one that bumps the marks' revisions, and published
 * after commit. A crash between commit and publish no longer loses an outcome (units never
 * consumed, a correction never reversed): the `attendance-outbox-relay` cron publishes what is
 * left. At least once: commerce dedupes on `attendanceEventId` (the payload's dedupeKey).
 */

export type AttendanceOutboxMessage =
  | { topic: "attendance-recorded"; message: AttendanceRecordedV1 }
  | { topic: "attendance-corrected"; message: AttendanceCorrectedV1 };

const outbox = createOutbox({
  getOrm,
  publish: async (topic, payload) => {
    switch (topic) {
      case "attendance-recorded":
        await attendanceRecorded.publish(payload as AttendanceRecordedV1);
        return;
      case "attendance-corrected":
        await attendanceCorrected.publish(payload as AttendanceCorrectedV1);
        return;
      default:
        throw new Error(`Unknown attendance outbox topic "${topic}"`);
    }
  },
  onDeferred: (e) =>
    warn("attendance outbox drain deferred to the relay cron", {
      error: e instanceof Error ? e.message : "unknown",
    }),
});

/** The session facts every outcome carries (ids and the start only). */
export interface OutcomeSession {
  eventId: string;
  teamId: string;
  scopePath: string;
  startsAt: string;
}

/** The outcome messages for one settled write; ids and statuses only, never a note. */
export function outcomeMessages(
  tenantId: string,
  s: OutcomeSession,
  outcomes: readonly Outcome[],
  source: "correction" | "register_edit",
  billingPaused: boolean | undefined,
  occurredAt: string,
): AttendanceOutboxMessage[] {
  return outcomes.map((o): AttendanceOutboxMessage => {
    const base = {
      version: 1 as const,
      dedupeKey: o.id,
      attendanceEventId: o.id,
      tenantId,
      eventId: s.eventId,
      athleteId: o.athleteId,
      teamId: s.teamId,
      scopePath: s.scopePath,
      status: o.status,
      chargeable: chargeable(o.status),
      revision: o.revision,
      occurredAt,
      // D6: commerce bills a mark by the academy's pause state at the mark.
      ...(billingPaused !== undefined ? { billingPaused } : {}),
      sessionStartsAt: s.startsAt,
    };
    return o.kind === "recorded"
      ? { topic: "attendance-recorded", message: base }
      : {
          topic: "attendance-corrected",
          message: {
            ...base,
            supersedesEventId: o.supersedesId,
            previousStatus: o.previousStatus,
            source,
          },
        };
  });
}

/** Stage messages in the caller's transaction (they commit with the marks or not at all). */
export async function stageOutcomes(
  em: EntityManager,
  tenantId: string,
  messages: readonly AttendanceOutboxMessage[],
): Promise<void> {
  for (const m of messages) await outbox.emit(em, tenantId, m.topic, m.message);
}

/** Best-effort publish right after the commit; the relay cron covers a failure here. */
export const flushOutcomesSoon = (tenantId: string): Promise<void> => outbox.drainSoon(tenantId);

/** Publish a tenant's pending outcomes now, in order (the relay and tests). */
export const flushOutcomes = (tenantId: string): Promise<number> => outbox.drain(tenantId);

/** Academies with an outcome still to publish (ids only; the one cross-academy read here). */
export async function pendingOutboxTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      "SELECT DISTINCT tenant_id::text AS tenant_id FROM event_outbox WHERE published_at IS NULL",
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** Internal: the cron's body — publish every academy's outcomes a crash left behind. */
export const relayAttendanceOutbox = api(
  { expose: false, method: "POST", path: "/internal/attendance/relay-outbox" },
  async (): Promise<{ published: number }> => ({
    published: await outbox.drainAll(await pendingOutboxTenants()),
  }),
);

export const _relay = new CronJob("attendance-outbox-relay", {
  title: "Relay attendance outcomes (recorded / corrected) left in the outbox",
  every: "1m",
  endpoint: relayAttendanceOutbox,
});
