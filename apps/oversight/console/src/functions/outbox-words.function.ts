import type { OutboxItem, OutboxKind, OutboxState } from "./outbox.function.ts";

/*
 * What the Outbox says about an item, as words' keys (no React, no catalogue: the node test runs this file as
 * it is). The screen turns each into the catalogue's sentence. An item that is not sent says why, in one
 * stable word, and never leaves the list until the person has dealt with it.
 */

/** The reasons an item is not sent, as the suffix of `oversight.outbox.reason.<word>`. */
export type ReasonWord =
  | "visit_closed"
  | "visit_gone"
  | "permission_denied"
  | "not_today"
  | "items_unanswered"
  | "person_in_text"
  | "text_not_accepted"
  | "photo_refused"
  | "photo_unsafe"
  | "too_large"
  | "unsupported_type"
  | "photo_missing"
  | "evidence_required"
  | "pack_version_mismatch"
  | "older_than_stored"
  | "severity_below_pack"
  | "visit_paused"
  | "not_started"
  | "challenge_used"
  | "challenge_expired"
  | "device_not_bound"
  | "assertion_invalid"
  | "device_proof_unavailable"
  | "integrity_missing"
  | "finding_missing"
  | "visit_reassigned"
  | "place_not_confirmed"
  | "gave_up"
  | "earlier_failed"
  | "photo_failed"
  | "waiting"
  | "unknown";

const DIRECT: readonly string[] = [
  "visit_closed",
  "visit_gone",
  "permission_denied",
  "not_today",
  "items_unanswered",
  "person_in_text",
  "text_not_accepted",
  "photo_refused",
  "too_large",
  "unsupported_type",
  "photo_missing",
  "evidence_required",
  "pack_version_mismatch",
  "older_than_stored",
  "severity_below_pack",
  "visit_paused",
  "not_started",
  "challenge_used",
  "challenge_expired",
  "device_not_bound",
  "assertion_invalid",
  "device_proof_unavailable",
  "integrity_missing",
  "finding_missing",
  "visit_reassigned",
  "place_not_confirmed",
  "gave_up",
];
const UNSAFE: readonly string[] = [
  "unsafe_content",
  "malware_found",
  "rejected_by_scan",
  "rejected",
];

/** The word for an item that failed or is on hold; `null` for one that is simply waiting or sent. */
export function reasonWordOf(item: OutboxItem): ReasonWord | null {
  if (item.state === "failed") {
    const reason = item.reason ?? "";
    if (DIRECT.includes(reason)) return reason as ReasonWord;
    if (UNSAFE.includes(reason)) return "photo_unsafe";
    return "unknown";
  }
  if (item.state === "blocked") {
    switch (item.blockedBy) {
      case "visit_closed":
        return "visit_closed";
      case "visit_gone":
        return "visit_gone";
      case "photo_failed":
        return "photo_failed";
      default:
        return "earlier_failed";
    }
  }
  // A try that did not get through: it will try again by itself.
  if (item.state === "queued" && item.reason) return "waiting";
  return null;
}

export type StateTone = "warning" | "danger" | "success" | "default";

export function stateTone(state: OutboxState): StateTone {
  switch (state) {
    case "queued":
      return "warning";
    case "sending":
      return "default";
    case "sent":
      return "success";
    case "failed":
      return "danger";
    case "blocked":
      return "default";
  }
}

/** Items the person must look at come first, then what waits, then what was sent. */
export const GROUPS = ["attention", "waiting", "sent"] as const;
export type Group = (typeof GROUPS)[number];

export function groupOf(item: OutboxItem): Group {
  if (item.state === "failed" || item.state === "blocked") return "attention";
  return item.state === "sent" ? "sent" : "waiting";
}

/** The top-level items of one group, oldest first, with a failed photo of a sent parent listed too. */
export function listGroup(items: readonly OutboxItem[], group: Group): OutboxItem[] {
  const parents = new Set(items.filter((i) => !i.parentId).map((i) => i.id));
  return items
    .filter((i) => (!i.parentId || !parents.has(i.parentId)) && groupOf(i) === group)
    .sort((a, b) => a.seq - b.seq);
}

export const KIND_ORDER: readonly OutboxKind[] = [
  "stamp",
  "start",
  "answer",
  "typed",
  "evidence",
  "finding",
  "addition",
  "event",
  "pause",
  "resume",
  "incident",
  "close",
  "note",
  "photo",
];
