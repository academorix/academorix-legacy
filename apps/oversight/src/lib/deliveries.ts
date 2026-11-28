import type { Delivery, DeliveryState, ScheduledRun } from "@academorix/oversight-api";

/*
 * What happened to each message of a scheduled report, as the screen reads it (no React; the node test runs
 * this file as it is). A message is `queued`, then `sent`, or `failed` (the provider could not take it: asking
 * again may work) or `bounced` (the address refused it: asking again is no use until the address is mended).
 *
 *   tone        the chip's tone for a state
 *   counts      how many messages are in each state
 *   retry       Retry is offered for a failed message and for no other
 *   waiting     a queued message is on its way: the list is read again until it is settled
 *   attention   a run with a failed or bounced message
 */

export type DeliveryTone = "success" | "warning" | "danger" | "default";

export const deliveryTone = (state: DeliveryState): DeliveryTone =>
  state === "sent"
    ? "success"
    : state === "queued"
      ? "default"
      : state === "failed"
        ? "warning"
        : "danger";

export const DELIVERY_STATES: readonly DeliveryState[] = ["queued", "sent", "failed", "bounced"];

export function deliveryCounts(
  deliveries: readonly Pick<Delivery, "state">[],
): Record<DeliveryState, number> {
  const out: Record<DeliveryState, number> = { queued: 0, sent: 0, failed: 0, bounced: 0 };
  for (const d of deliveries) out[d.state] += 1;
  return out;
}

/** Retry is for a message that failed: a bounced one is refused by its address, a queued or sent one needs nothing. */
export const canRetry = (d: Pick<Delivery, "state">, canExport: boolean): boolean =>
  canExport && d.state === "failed";

/** A bounced message: the address refused it, so the person is told to correct the address. */
export const isBounced = (d: Pick<Delivery, "state">): boolean => d.state === "bounced";

/** Some message is queued: the list is read again while it is. */
export const hasQueued = (runs: readonly Pick<ScheduledRun, "deliveries">[] | undefined): boolean =>
  (runs ?? []).some((r) => r.deliveries.some((d) => d.state === "queued"));

/** A run with a message that did not arrive. */
export const needsAttention = (run: Pick<ScheduledRun, "deliveries">): boolean =>
  run.deliveries.some((d) => d.state === "failed" || d.state === "bounced");

/** The server's reason for a failed or bounced message, as the key under `oversight.delivery.reason.`. */
export const REASON_KEYS = ["provider_unavailable", "mailbox_full", "mailbox_unknown"] as const;
export function reasonKey(reason: string | undefined): (typeof REASON_KEYS)[number] | "unknown" {
  return (REASON_KEYS as readonly string[]).includes(reason ?? "")
    ? (reason as (typeof REASON_KEYS)[number])
    : "unknown";
}

/** How often the runs are asked for again while a message is queued. */
export const WAITING_POLL_MS = 2000;
