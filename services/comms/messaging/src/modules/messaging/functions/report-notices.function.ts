// Academorix file contract:
// Purpose: Pure rules that turn a message report into inbox-only notice intents for the oversight rota, never the reporter or the sender and never a body.
// Boundary: what report-notices.function declares and nothing the rest of the messaging module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { staffIntents, type Iso, type NotificationIntent } from "@academorix/domain";

/*
 * A message was reported (notification gap NL11). Pure, so the rules are tested on their own;
 * `reportMessage` hands the intents over after the report committed (best effort).
 *
 * Who hears it: the people the messaging PII row lets read any thread — holders of the restricted
 * `messages.oversee` (the DSL rota; never implied by owner or admin) — minus the reporter and
 * minus the person who sent the reported message (an overseer must never be tipped off about a
 * report on their own message).
 * How: in the inbox only. The report also raises a safeguarding concern, and safety already pushes
 * and emails the rota about that (`concern_raised`, mandatory); this notice is the pointer to the
 * thread in the oversight view, so it doesn't push a second time.
 * What it says: the kind-only staff copy, the message and thread ids and how many reports the
 * message has. Never the body, an attachment, the sender's or reporter's name, the note or the
 * concern reference. A new reporter on the same message is a new notice (the count keys it).
 */

export function reportNotices(input: {
  messageId: string;
  threadId: string;
  reports: number;
  reporterUserId: string;
  senderUserId: string;
  overseerUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return staffIntents({
    kind: "message_reported",
    recordId: `${input.messageId}:${input.reports}`,
    data: { reportId: input.messageId, threadId: input.threadId, reports: input.reports },
    recipientUserIds: [...new Set(input.overseerUserIds)].filter(
      (u) => !!u && u !== input.reporterUserId && u !== input.senderUserId,
    ),
    at: input.at,
  }).map((i) => ({ ...i, channels: ["in_app"] }));
}
