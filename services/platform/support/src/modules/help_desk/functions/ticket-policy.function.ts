// Academorix file contract:
// Purpose: Pure rules of the ticket lifecycle: statuses, message bounds, who sees a ticket, the status after a message or a resolve, and the reply notice.
// Boundary: what ticket-policy.function declares and nothing the rest of the help_desk module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import type { AuthData } from "../../../../../../lib/auth-data";
import { seesAcademyGrants } from "../../../../policy";
import { coded } from "../../../../../../lib/errors";

/*
 * Pure rules of the Support Ticket lifecycle (row 2.50). No database, unit-tested directly.
 *
 *   open ──operator reply──▶ waiting_on_member ──member message──▶ open
 *     └──────────operator resolve──────────▶ resolved ──member message──▶ open
 *   any but closed ──close (member or operator)──▶ closed   (final; refuses messages)
 */

export const TICKET_STATUSES = ["open", "waiting_on_member", "resolved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type TicketAuthor = "member" | "operator";

export const TICKET_MESSAGE_MIN = 1;
export const TICKET_MESSAGE_MAX = 5000;
export const TICKET_FILES_MAX = 5;

export function isTicketStatus(s: string): s is TicketStatus {
  return (TICKET_STATUSES as readonly string[]).includes(s);
}

/** The status after a message from `author`; `failed_precondition` on a closed ticket. */
export function statusAfterMessage(status: string, author: TicketAuthor): TicketStatus {
  if (status === "closed")
    throw coded.failedPrecondition("support_this_request_is_closed", "this request is closed");
  return author === "operator" ? "waiting_on_member" : "open";
}

/** The status after an operator resolves; resolving a resolved ticket is a no-op. */
export function statusAfterResolve(status: string): TicketStatus {
  if (status === "closed")
    throw coded.failedPrecondition("support_this_request_is_closed", "this request is closed");
  return "resolved";
}

/** The trimmed body and validated file refs of a message, or `invalid_argument`. */
export function validMessage(
  body: string | undefined,
  fileRefs: readonly string[] | null | undefined,
): { body: string; fileRefs: string[] } {
  const b = (body ?? "").trim();
  if (b.length < TICKET_MESSAGE_MIN || b.length > TICKET_MESSAGE_MAX)
    throw coded.invalidArgument(
      "support_message_must_be_characters",
      `message must be ${TICKET_MESSAGE_MIN}–${TICKET_MESSAGE_MAX} characters`,
    );
  const refs = [...new Set(fileRefs ?? [])];
  if (refs.length > TICKET_FILES_MAX)
    throw coded.invalidArgument(
      "support_at_most_attachments",
      `at most ${TICKET_FILES_MAX} attachments`,
    );
  if (refs.some((r) => !/^fil_[0-9a-z]{26}$/.test(r)))
    throw coded.invalidArgument(
      "support_attachments_must_be_uploaded_files",
      "attachments must be uploaded files",
    );
  return { body: b, fileRefs: refs };
}

/** A member sees their own tickets; the academy's owners and admins see all of its tickets. */
export function seesTicket(
  a: Pick<AuthData, "userID" | "grants" | "tenantID">,
  ticketUserId: string,
): boolean {
  return ticketUserId === a.userID || seesAcademyGrants(a);
}

/** The in-app notice for an operator reply: the request id only, never the reply body. */
export function replyNotice(
  locale: string | null,
  ticketId: string,
): { title: string; body: string } {
  if (locale === "ar")
    return {
      title: "رد فريق الدعم على طلبك",
      body: `افتح المساعدة والدعم لقراءة الرد على الطلب ${ticketId}.`,
    };
  if (locale === "ru")
    return {
      title: "Служба поддержки ответила на ваш запрос",
      body: `Откройте «Помощь и поддержка», чтобы прочитать ответ на запрос ${ticketId}.`,
    };
  return {
    title: "Support replied to your request",
    body: `Open Help & support to read the reply to request ${ticketId}.`,
  };
}
