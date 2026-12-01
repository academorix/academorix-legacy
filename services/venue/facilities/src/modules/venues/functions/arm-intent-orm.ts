import { serviceOrm } from "@academorix/db";

import { db } from "../../../database/database";
import { StreamArmIntentRow } from "../../../database/entities/entities";

/*
 * The write-ahead marker's own connection pool (ACA-2830, DPIA addendum section 8, S2). A gate step commits an arm's
 * marker (`camera_stream_arm_intents`) while it still holds its input's row lock and the pooled connection that lock
 * lives on, so the marker can never come from that same pool: when a burst of urgent gate runs (a register marked for
 * a whole team, a run of check-ins) fills it, every other run sits on the row lock holding a connection, and the lock
 * holder would wait for an eleventh one forever, wedging the gate, the minute tick and every consent withdrawal.
 *
 * This pool holds only the marker table and only ever inserts into it, and that insert waits on no lock a gate step
 * holds (the table has no foreign key to the input, and only the step holding an input's lock writes that input's
 * marker), so its connections always come back. A step that still cannot get one within the acquire timeout throws
 * before the provider hears of the arm: the arm is never sent, the step's transaction rolls back and frees the lock.
 * Kept apart from the generated `orm.ts`.
 */

/** Connections the marker pool keeps at most, per process: inserts are one short statement each. */
export const ARM_INTENT_POOL_MAX = 3;

/** How long a gate step waits for a marker connection before its arm fails closed, in milliseconds. */
export const ARM_INTENT_ACQUIRE_MS = 5_000;

/**
 * The ORM a gate step commits an arm's write-ahead marker through: the facilities database, the marker table only, on a
 * pool of its own (never the pool the step's row lock holds a connection from), with an acquire timeout.
 */
export const getArmIntentOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [StreamArmIntentRow],
  poolMax: ARM_INTENT_POOL_MAX,
  acquireTimeoutMillis: ARM_INTENT_ACQUIRE_MS,
});
