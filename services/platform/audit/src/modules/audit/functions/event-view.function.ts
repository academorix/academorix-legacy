import { redactEvent, toWireView, type AuditEvent, type RevealGrant } from "@academorix/audit";

import { redactSafeguardingView, withholdReporter } from "./safeguarding.function";
import type { AuditEventViewWire } from "./wire.function";

/*
 * One audit event as it leaves the server, for every read path (the log, a record's history, a
 * search, a reveal). Pure: no database, no Encore runtime.
 *
 *   - ACA-4003: a medical or incident record's label arrives masked (`target.label` is the mask)
 *     unless the grant reveals special category; `labelMasked` stays server-side (the wire carries
 *     `redacted`).
 *   - ACA-4009: no view carries `hash`, `prevHash` or `contentDigest`. Each is a SHA-256 over what a
 *     redacted view withholds, so a reader could test a guess ("Grade 2 ACL tear"?) against it; an
 *     unredacted neighbour's would do the same (its `prevHash` is the redacted event's `hash`). The
 *     chain is verified here, over the stored events (`chainStatus`, `verifyAuditChain`); that
 *     check is unchanged.
 */
export function eventView(e: AuditEvent, grant: RevealGrant): AuditEventViewWire {
  return withholdReporter(redactSafeguardingView(toWireView(redactEvent(e, grant))));
}

/**
 * ACA-3192: lists (the log and a record's history) stay masked for EVERY reader, a holder of
 * `audit.reveal_pii` / `audit.reveal_special` too. Their grant only says who may reveal
 * (`canReveal`); the values come one event at a time through `revealAuditEvent`, with a stated
 * reason, and that reveal is itself logged (`record.viewed`).
 */
export const LIST_GRANT: RevealGrant = Object.freeze({ pii: false, special: false });

/**
 * One row of a list page (the log and a record's history): the event as `eventView` shapes it
 * under `LIST_GRANT`. ACA-4003: an old medical row whose label IS its diagnosis leaves with the
 * mask as its label (never null), its special changes and reason masked, and the diagnosis in no
 * field at all. The ids (`target.id`, `athleteId`, `parent`) are kept: they are what the reader
 * filters and links by.
 */
export function listView(e: AuditEvent): AuditEventViewWire {
  return eventView(e, LIST_GRANT);
}
