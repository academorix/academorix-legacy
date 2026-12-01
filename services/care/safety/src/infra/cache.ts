import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "#lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "#lib/idempotency";
import type {
  DslRotaRaisedMark,
  PendingEntry,
} from "../modules/dsl_rota/functions/dsl-rota-delivery-model";

/**
 * Safety service idempotency store. Short-lived (operations on safety data should
 * not retry automatically—most are decision points with side effects).
 */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "safety/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/*
 * The `safety-dsl-rota` delivery monitor's facts (dsl-rota-delivery.ts, ACA-2933): Pub/Sub message
 * ids, times and counts only. No tenant, person, grant or case. One key each (`dsl-rota`).
 */

/** Messages that failed and are being retried: id + event time, the 50 oldest (48 h). */
export const dslRotaPending = new StructKeyspace<{ name: string }, { entries: PendingEntry[] }>(
  cluster,
  { keyPattern: "safety/dsl-delivery/pending/:name", defaultExpiry: expireInHours(48) },
);

/** The largest age (ms) a message already had when it arrived; kept 15 minutes. */
export const dslRotaLateArrival = new IntKeyspace<{ name: string }>(cluster, {
  keyPattern: "safety/dsl-delivery/late/:name",
  defaultExpiry: expireInMinutes(15),
});

/** Messages whose last allowed attempt failed (dead-lettered); kept 30 days. */
export const dslRotaDeadLetters = new IntKeyspace<{ name: string }>(cluster, {
  keyPattern: "safety/dsl-delivery/dead/:name",
  defaultExpiry: expireInHours(24 * 30),
});

/** The check's dedupe mark (what it already raised); kept a day longer than the dead letters. */
export const dslRotaRaised = new StructKeyspace<{ name: string }, DslRotaRaisedMark>(cluster, {
  keyPattern: "safety/dsl-delivery/raised/:name",
  defaultExpiry: expireInHours(24 * 31),
});
