import { Topic } from "encore.dev/pubsub";

/*
 * `assistant-approval-decided` v1 (ACA-2724): a person pressed Approve, Change or Cancel under a
 * write the assistant previewed in a chat app. The channel adapter that runs the question resumes
 * it: `approve` for `approved` (the press is already recorded on the confirmation), `deny` for
 * `change` and `cancelled` (the confirmation is already dropped). A WhatsApp, Telegram or Apple
 * adapter gets the same decision back from its own press (approvals/store.ts
 * `redeemApprovalControl`); the email adapter (ACA-2738) has no request of its own, since the press
 * happens on the signed-in page, so it resumes from this event.
 *
 * Ids only: never the confirmation token, the preview, the sender or a name. The adapter reads the
 * token from the person's own paused question, and the question names the academy and the member.
 */
export interface AssistantApprovalDecidedV1 {
  version: 1;
  /** The set's id: redelivery-safe (a set is decided once). */
  dedupeKey: string;
  tenantId: string;
  userId: string;
  channel: "whatsapp" | "telegram" | "apple" | "email";
  setId: string;
  turnId: string;
  toolCallId: string;
  outcome: "approved" | "change" | "cancelled";
  decidedAt: string;
}

export const assistantApprovalDecided = new Topic<AssistantApprovalDecidedV1>(
  "assistant-approval-decided",
  { deliveryGuarantee: "at-least-once" },
);
