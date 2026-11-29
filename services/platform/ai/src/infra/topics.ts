import { Topic } from "encore.dev/pubsub";

/**
 * `ai.ai-credit-alert` v1 (ADR 0038 §9): the academy crossed 80% or 100% of this month's AI
 * credits (the smaller of its own cap and the plan allowance; `ai.credits.tokenPriced` on).
 * notifications tells each recipient (owners / admins who can edit academy settings or billing)
 * in-app and by email, never by push. Numbers only: never a member, a question or a child.
 * Published at most once per (tenant, month, pool, threshold): `ai_credit_alerts` holds the key.
 */
export interface AiCreditAlertV1 {
  version: 1;
  tenantId: string;
  /** YYYY-MM (UTC). */
  month: string;
  /** 80 | 100 */
  threshold: number;
  /** Credits used this month when it was sent. */
  used: number;
  /** The month's credits (the smaller of the academy cap and the plan allowance). */
  limit: number;
  /** When the credits reset (ISO 8601, 00:00 UTC on the 1st). */
  resetsAt: string;
  recipientUserIds: string[];
  occurredAt: string;
  /**
   * Which allowance (owner decision 2026-11-12): absent = the Sidekick credits (every message
   * before the video pool); "video" = Video Analytics, where `used` / `limit` are videos.
   */
  pool?: "credits" | "video";
}

export const aiCreditAlert = new Topic<AiCreditAlertV1>("ai-credit-alert", {
  deliveryGuarantee: "at-least-once",
});
