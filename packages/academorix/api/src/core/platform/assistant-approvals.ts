import type { Money } from "@academorix/domain";

/*
 * Approving a change the assistant proposed by email (ACA-2724, services/academorix/assistant/src/modules/ai_consent/functions/approvals,
 * flag `ai.channels.email`). The email's links open `/ai/approve?c=<id>&s=<signature>` on the
 * academy's host; the page passes `c` and `s` as they came. The server checks everything: the link
 * is the signed-in member's, unused, unexpired and unedited. Reading it changes nothing; only the
 * press runs the link's control, once. The academy is always the session's.
 */

/** The write the assistant previewed: the server-built approval card. */
export interface ApprovalLinkPreview {
  title: string;
  lines: string[];
  /** In integer minor units (show with formatMoney). */
  amount: Money | null;
}

export interface ApprovalLinkView {
  /** open: show the preview and the link's control; closed: show `message` only. */
  state: "open" | "closed";
  action: "approve" | "change" | "cancel" | null;
  preview: ApprovalLinkPreview | null;
  expiresAt: string | null;
  /** The fixed words when closed (expired, used, or not yours). */
  message: string | null;
}

export interface ApprovalLinkInput {
  /** The control's id from the link. */
  c: string;
  /** The link's signature. */
  s: string;
  /** The reader's language for the fixed words. */
  locale?: string;
}

export interface ApprovalLinkPressResult {
  outcome: "approved" | "change" | "cancelled" | "refused";
  message: string;
}

export interface AssistantApprovalsApi {
  /** `POST /assistant/approvals/link/view` — what the page shows for one email link (reads only). */
  approvalLinkView(input: ApprovalLinkInput): Promise<ApprovalLinkView>;
  /**
   * `POST /assistant/approvals/link/press` — run the link's control once. No idempotency key: a
   * second press must answer the fixed message, never repeat the first outcome.
   */
  approvalLinkPress(input: ApprovalLinkInput): Promise<ApprovalLinkPressResult>;
}
