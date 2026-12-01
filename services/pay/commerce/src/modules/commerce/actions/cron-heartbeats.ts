/**
 * Better Stack heartbeats of commerce's critical crons (ACA-2933, incident management day 1):
 * after every run that finished, one ping; if a cron stops or keeps failing, its pings stop and
 * Better Stack alerts.
 *
 *   `commerce-outbox-relay` (every minute)  BetterStackHeartbeatCommerceRelay: payment, invoice
 *                                           and audit events leave the outbox
 *   `commerce-reconcile` (daily 04:30 UTC)  BetterStackHeartbeatReconcile: Stripe ↔ ledger
 *
 * Each URL is an Encore secret set by a human in production only (unset = no ping), read through
 * `readAppSecret`. Nothing about a payer, an amount or an academy is sent or logged.
 */
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import { runThenBeat } from "../../../../../../platform/service-kit/heartbeat";
import { readAppSecret } from "../../../../../../platform/service-kit/secrets";

const betterStackHeartbeatCommerceRelay = secret("BetterStackHeartbeatCommerceRelay");
const betterStackHeartbeatReconcile = secret("BetterStackHeartbeatReconcile");

/** Runs the outbox relay, then pings its heartbeat when the run finished. */
export function afterCommerceRelay<T>(work: () => Promise<T>): Promise<T> {
  return runThenBeat(
    "commerce-relay",
    readAppSecret(betterStackHeartbeatCommerceRelay),
    warn,
    work,
  );
}

/** Runs the daily reconciliation, then pings its heartbeat when the run finished. */
export function afterReconcile<T>(work: () => Promise<T>): Promise<T> {
  return runThenBeat("reconcile", readAppSecret(betterStackHeartbeatReconcile), warn, work);
}
