import { warn } from "encore.dev/log";

import {
  notificationDispatch,
  notificationDispatchUrgent,
  type NotificationDispatchV1,
} from "../../../infra/topics";

/*
 * Wake the dispatcher of a lane for one academy (ACA-2242). The work itself is the academy's due
 * delivery rows, committed before this is called; the message only wakes a dispatcher. A message
 * that can't be published loses nothing: the rows stay `queued` and the one-minute deliveries cron
 * sends them. Kept apart from dispatcher.ts so `core.ts` can call it without importing the
 * dispatcher (which imports core).
 */

export type DispatchLane = "urgent" | "bulk";

type Publish = (lane: DispatchLane, msg: NotificationDispatchV1) => Promise<unknown>;
let publishOverride: Publish | null = null;

/** Test hook: observe or replace the lane publish (null restores the bus). */
export function overrideDispatchPublisher(fn: Publish | null): void {
  publishOverride = fn;
}

export async function requestDispatch(
  tenantId: string,
  lanes: readonly DispatchLane[],
): Promise<void> {
  const msg: NotificationDispatchV1 = {
    version: 1,
    tenantId,
    requestedAt: new Date().toISOString(),
  };
  // Urgent first: its message is on the bus before the bulk one.
  for (const lane of [...lanes].sort((a) => (a === "urgent" ? -1 : 1))) {
    try {
      if (publishOverride) await publishOverride(lane, msg);
      else if (lane === "urgent") await notificationDispatchUrgent.publish(msg);
      else await notificationDispatch.publish(msg);
    } catch (e) {
      warn("dispatch lane not woken; the deliveries cron sends the rows", {
        lane,
        error: e instanceof Error ? e.name || "Error" : "error",
      });
    }
  }
}
