/**
 * The audit event. Append-only; one per write (and per read of a sensitive
 * record). Tenant, scope and actor are taken from the session by the writer —
 * never from request input.
 *
 * Content that may be redacted (the field diff and the free-text reason) is
 * covered by `contentDigest`; the chain hash covers the header plus that digest,
 * so a redacted copy of the log still verifies link by link.
 */
import type { ActorKind, Id, Iso, Role } from "@academorix/domain";

import type { AuditAction, AuditTargetType } from "./actions";
import type { FieldChange } from "./diff";
import type { RetentionClass } from "./retention";

export interface AuditActor {
  /** `null` for the system (a scheduled job, a webhook). */
  userId: Id<"user"> | null;
  /** The cross-tenant person behind the user, when known. */
  personId: string | null;
  name: string;
  role: Role | "system";
  /** Support or a guardian acting for someone else: who they acted for. */
  onBehalfOf?: { userId: Id<"user">; name: string } | null;
  /**
   * How the actor acted (F24). Absent reads as `user`, so events sealed before it existed are
   * unchanged and still verify: the chain hashes the stored event as it is.
   */
  kind?: ActorKind;
  /** For `kind` `agent`: the assistant tool that made the call. */
  tool?: string | null;
}

export interface AuditTarget {
  type: AuditTargetType;
  id: string;
  /** Human label at the time of the event ("INV-1042", "Adam Haddad"). */
  label: string | null;
  /** The child the record belongs to, when there is one — drives History and the access log. */
  athleteId?: Id<"athlete"> | null;
  /** The session that opened an on-duty access window (medical card reads). */
  eventId?: Id<"event"> | null;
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
