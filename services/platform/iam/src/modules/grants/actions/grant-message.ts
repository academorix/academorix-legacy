/**
 * @file grant-message.ts
 * @description The `iam.grant-changed` v1 message for one grant (ACA-2929). Pure, so the outbox
 * (grant-outbox.ts) stages exactly what this builds and a plain unit test can pin it.
 *
 * Purpose: one place that turns a given or revoked grant into its event: ids, the role or the
 * permission, the path, and a dedupe key stable per grant and kind (redeliveries share it).
 * Boundary: pure; no I/O and no Encore import (the message type is a type-only import).
 * Runtime: any.
 * Governing contract: Linear ACA-2929; `GrantChangedV1` in events.ts.
 */
import type { GrantChangedV1 } from "../events/events.event";

/** The grant facts a `grant-changed` message is built from (a GrantRow, or a raw row's ids). */
export interface GrantChangeFacts {
  id: string;
  subjectUserId: string;
  role?: string | null;
  permission?: string | null;
  scopePath: string;
}

/**
 * The `grant-changed` message for one grant (pure). Never published directly: every write stages
 * it in its own transaction through iam's outbox (`stageGrantChange`, grant-outbox.ts).
 *
 * @param tenantId - the academy (public id).
 * @param kind - given or revoked.
 * @param g - the grant's ids, role or permission, and path.
 * @param at - when it happened (now by default).
 * @returns the v1 message; its dedupe key is `grant.<kind>:<grant id>`.
 */
export function grantChangedMessage(
  tenantId: string,
  kind: GrantChangedV1["kind"],
  g: GrantChangeFacts,
  at: Date = new Date(),
): GrantChangedV1 {
  return {
    version: 1,
    dedupeKey: `grant.${kind}:${g.id}`,
    tenantId,
    kind,
    grantId: g.id,
    userId: g.subjectUserId,
    role: g.role ?? null,
    permission: g.permission ?? null,
    scopePath: g.scopePath,
    occurredAt: at.toISOString(),
  };
}
