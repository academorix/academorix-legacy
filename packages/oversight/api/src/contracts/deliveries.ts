import type { Idempotent, IsoDateTime, Page } from "./common";
import type { ReportFormat } from "./reports";

/*
 * DELIVERIES: what happened to a message after the write that sent it (apps/academorix/docs/src/internal/specs/oversight-api.md,
 * section 8.3). A report schedule, a requirement reminder and an invitation each queue messages;
 * every message has a delivery that moves `queued`, then `sent`, or `failed` (the provider could
 * not take it: asking again may work) or `bounced` (the address refused it: fix the address). The
 * record that sent it carries `deliveries`, and `retryDelivery` asks again for a failed one.
 *
 * Times of a delivery made in the demo are real instants (UTC); the sample history carries the
 * sample world's own times, with the authority's offset.
 */

export type DeliveryChannel = "email" | "sms" | "in_app";

export type DeliveryState = "queued" | "sent" | "failed" | "bounced";

/** Who a message went to: an official, an academy (its contact), or an address with its middle hidden. */
export type DeliveryRecipient =
  | { kind: "official"; id: string }
  | { kind: "academy"; id: string }
  | { kind: "address"; masked: string };

export interface Delivery {
  id: string;
  channel: DeliveryChannel;
  state: DeliveryState;
  /** When it reached this state (when it was queued, while it waits). */
  at: IsoDateTime;
  /** Why a delivery is `failed` or `bounced` (`provider_unavailable`, `mailbox_full`, `mailbox_unknown`). */
  reason?: string;
  /** How many times it was tried (a retry adds one). */
  attempts: number;
  to: DeliveryRecipient;
}

/** One send of a scheduled report: the run that made it, and a delivery per recipient. */
export interface ScheduledRun {
  id: string;
  scheduleId: string;
  reportId: string;
  titleKey: string;
  format: ReportFormat;
  /** `schedule` at its time, `now` when the schedule asked for a first copy at once. */
  trigger: "schedule" | "now";
  at: IsoDateTime;
  deliveries: readonly Delivery[];
}

export interface ScheduledRunsQuery {
  /** The runs of one schedule. */
  scheduleId?: string;
  cursor?: string;
  limit?: number;
}

export interface DeliveriesApi {
  /**
   * The runs of the caller's schedules, newest first, each with its deliveries. Needs
   * `can.exportReports`. A schedule that is not the caller's reach's is `not_found`.
   */
  listScheduledRuns(query?: ScheduledRunsQuery): Promise<Page<ScheduledRun>>;
  /**
   * Asks again for a `failed` delivery (the delivery becomes `queued`, `attempts` goes up).
   * `failed_precondition` with reason `not_failed` for a delivery that is queued or sent, and
   * `hard_bounce` for one the address refused (it is not retried: correct the address first).
   * `permission_denied` for a role that may not see what was sent; `not_found` for an unknown id.
   * Audited.
   */
  retryDelivery(input: { id: string } & Idempotent): Promise<Delivery>;
}
