/**
 * The audit event. Append-only; one per write (and per read of a sensitive
 * record). Tenant, scope and actor are taken from the session by the writer —
 * never from request input.
 *
 * Content that may be redacted (the field diff and the free-text reason) is
 * covered by `contentDigest`; the chain hash covers the header plus that digest,
 * so a redacted copy of the log still verifies link by link.
 */
import type { AuditAction, AuditTargetType } from "./actions";
import type { FieldChange } from "./diff";
import type { Iso, RetentionClass } from "./retention";

/**
 * A prefixed public id of kind `K` (`usr_…`). Structurally the same as a product's own branded
 * id type, so the two are interchangeable; this package names no product's id table.
 */
export type AuditId<K extends string> = string & { readonly __kind?: K; readonly __brand?: K };

export interface AuditActor {
  /** `null` for the system (a scheduled job, a webhook). */
  userId: AuditId<"user"> | null;
  /** The cross-tenant person behind the user, when known. */
  personId: string | null;
  name: string;
  /** The actor's role key in the product's role set, or `"system"`. */
  role: string;
  /** Support or a guardian acting for someone else: who they acted for. */
  onBehalfOf?: { userId: AuditId<"user">; name: string } | null;
}

export interface AuditTarget {
  type: AuditTargetType;
  id: string;
  /** Human label at the time of the event ("INV-1042", "Adam Haddad"). */
  label: string | null;
  /** The child the record belongs to, when there is one — drives History and the access log. */
  athleteId?: AuditId<"athlete"> | null;
  /** The session that opened an on-duty access window (medical card reads). */
  eventId?: AuditId<"event"> | null;
  /** The record this one hangs off (a refund's order or invoice) — it shows in that record's History too. */
  parent?: { type: AuditTargetType; id: string } | null;
}

/** What a writer supplies; the store fills ids, sequence, hashes and retention. */
export interface AuditDraft {
  tenantId: string;
  scopePath: string;
  actor: AuditActor;
  action: AuditAction;
  target: AuditTarget;
  changes: readonly FieldChange[];
  reason: string | null;
  requestId: string;
  idempotencyKey: string | null;
  ipHash: string | null;
  uaHash: string | null;
  occurredAt: Iso;
}

export interface AuditEvent extends AuditDraft {
  /** `aud_…` */
  id: string;
  /** Position in the tenant's chain, from 1. */
  seq: number;
  retention: RetentionClass;
  retainUntil: Iso;
  /** SHA-256 of the canonical `{ changes, reason }`. */
  contentDigest: string;
  prevHash: string;
  hash: string;
}

export const AUDIT_ID_PREFIX = "aud";
