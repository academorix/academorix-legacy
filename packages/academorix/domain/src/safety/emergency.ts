/**
 * Emergency broadcast: a weather/lightning cancellation (or a facility or
 * security alert) that every recipient must acknowledge, with a live roll-call
 * of who has confirmed.
 */
import type { Id, Iso } from "../core/ids";

export type EmergencyKind = "weather" | "lightning" | "facility" | "security" | "other";

export const EMERGENCY_KIND_LABELS: Record<EmergencyKind, string> = {
  weather: "Severe weather",
  lightning: "Lightning",
  facility: "Facility closure",
  security: "Security",
  other: "Other",
};

export type AckStatus = "safe" | "need_help";

/**
 * A roll-call answer: the person's own (`AckStatus`), or "reached": staff confirmed, when closing
 * the alert, that they reached this person another way (ACA-2251). Only staff record "reached".
 */
export type RollCallAckStatus = AckStatus | "reached";

/** Why an alert could not be delivered to someone (ACA-2251). */
export type DeliveryFailureReason = "failed" | "no_device";

export interface EmergencyRecipient {
  userId: Id<"user">;
  name: string;
  role: "guardian" | "staff" | "athlete";
  /** The children this guardian was told about. */
  athleteIds: readonly Id<"athlete">[];
  ack: {
    at: Iso;
    status: RollCallAckStatus;
    note: string | null;
    /** Who confirmed reaching them another way (status "reached"); null = their own answer. */
    byName?: string | null;
  } | null;
  /**
   * "not_delivered": the alert could not be delivered to them (their emergency push failed, the
   * one automatic re-send too) and they have not acknowledged (ACA-2242). Set by the server only.
   */
  delivery?: "not_delivered" | null;
  /**
   * Why (ACA-2251): "failed" (the push and its one re-send failed) or "no_device" (no working
   * device, or the provider answered "bounced"). Set by the server only, with `delivery`.
   */
  deliveryReason?: DeliveryFailureReason | null;
}

export interface EmergencyBroadcast {
  id: string; // emb_…
  kind: EmergencyKind;
  title: string;
  message: string;
  /** Sessions the broadcast cancels or affects. */
  eventIds: readonly Id<"event">[];
  sentBy: Id<"user">;
  sentByName: string;
  sentAt: Iso;
  recipients: readonly EmergencyRecipient[];
  closedAt: Iso | null;
}

export function validateBroadcast(input: {
  title: string;
  message: string;
  recipientCount: number;
}): string | null {
  if (input.title.trim().length < 4) return "Give the alert a short title";
  if (input.message.trim().length < 10) return "Say what's happening and what families should do";
  if (input.message.length > 500) return "Keep it under 500 characters — it goes out as a push";
  if (input.recipientCount === 0) return "Nobody would receive this — choose at least one session";
  return null;
}

export function acknowledge(
  b: EmergencyBroadcast,
  userId: string,
  status: AckStatus,
  at: Iso,
  note: string | null = null,
): EmergencyBroadcast {
  if (b.closedAt) throw new Error("This alert is closed");
  const r = b.recipients.find((x) => x.userId === userId);
  if (!r) throw new Error("You weren't sent this alert");
  return {
    ...b,
    // Re-acknowledging updates the status (safe → need help), keeping the first time only when unchanged.
    recipients: b.recipients.map((x) =>
      x.userId === userId
        ? { ...x, ack: x.ack && x.ack.status === status ? x.ack : { at, status, note } }
        : x,
    ),
  };
}

export interface RollCall {
  total: number;
  acknowledged: number;
  needHelp: number;
  /** Recipients the alert could not be delivered to who have not acknowledged (server only). */
  notDelivered?: number;
  pending: EmergencyRecipient[];
  /** 0–1 */
  rate: number;
}

export function rollCall(b: Pick<EmergencyBroadcast, "recipients">): RollCall {
  const total = b.recipients.length;
  const acked = b.recipients.filter((r) => r.ack !== null);
  return {
    total,
    acknowledged: acked.length,
    needHelp: acked.filter((r) => r.ack!.status === "need_help").length,
    pending: b.recipients.filter((r) => r.ack === null),
    rate: total === 0 ? 1 : acked.length / total,
  };
}
