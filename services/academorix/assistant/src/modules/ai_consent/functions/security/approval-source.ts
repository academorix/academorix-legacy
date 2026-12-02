/*
 * Threat SA (self-approval), apps/academorix/docs/src/internal/security/threat-model-ai-surface.md: the model never approves
 * its own writes. Pure; confirm-rule.ts and confirmations.ts apply it.
 *
 * An approval counts only when it arrives through a control the model can't operate, carrying a
 * server-issued single-use id bound to the previewed write:
 *
 * - `in_app_press`     the person's press on the approval card in console / mobile;
 * - `elicitation`      an MCP elicitation form the host shows the person (the model can't fill it);
 * - `channel_button`   a reply button on WhatsApp / Telegram / Apple whose payload is the server's
 *                      single-use id (typed text never approves);
 * - `out_of_band_push` "Approve in Academorix" from a push or inbox item, pressed in the app.
 *
 * Everything the model can write or relay is refused: a token in tool input, the person's typed
 * chat text ("yes", "approve", "ok"), the model's own text, a typed channel message. There is no
 * code path that turns any of those into an approval.
 */

export type AcceptedApprovalSource =
  | "in_app_press"
  | "elicitation"
  | "channel_button"
  | "out_of_band_push";

export type RefusedApprovalSource = "tool_input" | "chat_text" | "model_text" | "channel_text";

export type ApprovalSource = AcceptedApprovalSource | RefusedApprovalSource;

export const ACCEPTED_APPROVAL_SOURCES: readonly AcceptedApprovalSource[] = [
  "in_app_press",
  "elicitation",
  "channel_button",
  "out_of_band_push",
];

export const REFUSED_APPROVAL_SOURCES: readonly RefusedApprovalSource[] = [
  "tool_input",
  "chat_text",
  "model_text",
  "channel_text",
];

/** Whether an approval from this source counts (exact word; anything else is refused). */
export function approvalSourceAccepted(source: unknown): source is AcceptedApprovalSource {
  return (
    typeof source === "string" && ACCEPTED_APPROVAL_SOURCES.some((accepted) => accepted === source)
  );
}

/**
 * Whether a confirmation on this channel needs a recorded press before its write runs.
 *
 * `chat` (the in-app Assistant): the token goes only to the person's app in the approval frame and
 * comes back only with their press (`approve`); it never enters the model's context, so its return
 * IS the in-app press. Every other channel hands the model the pending id (the MCP client's
 * second call carries it back), so the id alone proves nothing: the write waits for a press
 * recorded from an accepted source (`pressedBy`). An unknown channel needs one too.
 */
export function channelNeedsPress(channel: string): boolean {
  return channel !== "chat";
}

/** Shown to an outside assistant while a write waits for the person's approval. */
export const APPROVE_IN_ACADEMORIX =
  "Nothing has changed yet. The person approves this change in Academorix (the app, a notification or a channel button), never in this chat. Once they have, call the tool again with the same arguments and the confirmationToken.";
