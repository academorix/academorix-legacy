import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { SupportFileRequestWire } from "../functions/wire.function";

/*
 * Staff-initiated file requests inside a support case (ACA-949), the store half: the rows of
 * `support_file_requests` (RLS ENABLE + FORCE per academy) and the pure rules. An operator asks
 * for a file in the ticket's thread (their message is the ask); the member who can see the ticket
 * uploads it into a private `support_file` slot (a single-use signed upload URL, never a public
 * link) and sends it; the request then holds the file id. Ids only: no file name, no bytes, no
 * text of the ask is ever copied here. Endpoints: file-requests.ts.
 */

export const FILE_REQUEST_STATUSES = ["open", "sent"] as const;
export type FileRequestStatus = (typeof FILE_REQUEST_STATUSES)[number];

/** The files purpose of a file sent to support (services/platform/files PURPOSES). */
export const SUPPORT_FILE_PURPOSE = "support_file";

/** Open requests one ticket may carry at once (a support case asks for a few files, not a pile). */
export const OPEN_FILE_REQUESTS_MAX = 5;

/** Pure: may a file be sent for this request on this ticket now? A reason word, or null when yes. */
export function sendRefusal(r: {
  requestStatus: FileRequestStatus;
  ticketStatus: string;
}): "already_sent" | "ticket_closed" | null {
  if (r.ticketStatus === "closed") return "ticket_closed";
  if (r.requestStatus !== "open") return "already_sent";
  return null;
}

/** Pure: may an operator ask for another file on this ticket? */
export function askRefusal(r: {
  ticketStatus: string;
  openRequests: number;
}): "ticket_closed" | "too_many_open" | null {
  if (r.ticketStatus === "closed") return "ticket_closed";
  if (r.openRequests >= OPEN_FILE_REQUESTS_MAX) return "too_many_open";
  return null;
}

interface Row {
  id: string;
  message_id: string;
  status: string;
  file_id: string | null;
  created_at: Date | string;
  sent_at: Date | string | null;
}

export function fileRequestWire(r: Row): SupportFileRequestWire {
  return {
    id: toPublicId("supportFileRequest", r.id),
    messageId: toPublicId("supportTicketMessage", r.message_id),
    status: r.status === "sent" ? "sent" : "open",
    fileId: r.file_id ? toPublicId("file", r.file_id) : null,
    createdAt: new Date(r.created_at).toISOString(),
    sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
  };
}

/** One ticket's file requests, oldest first (inside the ticket academy's withTenant). */
export async function fileRequestsOf(
  em: EntityManager,
  ticketId: string,
): Promise<SupportFileRequestWire[]> {
  const rows = await em.execute<Row[]>(
    `SELECT id, message_id, status, file_id, created_at, sent_at FROM support_file_requests
      WHERE ticket_id = ?::uuid ORDER BY created_at ASC, id ASC`,
    [fromPublicId("supportTicket", ticketId)],
  );
  return rows.map(fileRequestWire);
}

/** One request of one ticket, locked for the send (inside withTenant), or null. */
export async function lockedFileRequest(
  em: EntityManager,
  ticketId: string,
  requestUuid: string,
): Promise<Row | null> {
  const [row] = await em.execute<Row[]>(
    `SELECT id, message_id, status, file_id, created_at, sent_at FROM support_file_requests
      WHERE id = ?::uuid AND ticket_id = ?::uuid FOR UPDATE`,
    [requestUuid, fromPublicId("supportTicket", ticketId)],
  );
  return row ?? null;
}

export async function openFileRequestCount(em: EntityManager, ticketId: string): Promise<number> {
  const [r] = await em.execute<{ n: string }[]>(
    `SELECT count(*) AS n FROM support_file_requests WHERE ticket_id = ?::uuid AND status = 'open'`,
    [fromPublicId("supportTicket", ticketId)],
  );
  return Number(r?.n ?? 0);
}
