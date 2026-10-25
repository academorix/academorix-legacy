import { Topic } from "encore.dev/pubsub";

import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../live/events";

/*
 * `iam.grant-changed` v1 — a grant was given or revoked. Role holders other services list
 * follow it: safety keeps the DSL rota (holders of `dsl`) from it, replacing the interim
 * `safety.syncDslRota` feed. Ids + the role only; names come from the subscriber's directory.
 */
export interface GrantChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "given" | "revoked";
  grantId: string;
  userId: string;
  role: string | null;
  permission: string | null;
  scopePath: string;
  occurredAt: string;
}

export const grantChanged = new Topic<GrantChangedV1>("grant-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * Live (CXF-005): open consoles under the grant's node re-read `me` and the tenancy snapshot,
 * so a role given or taken shows in the nav and buttons without a reload. Ids only.
 */
export function announceGrant(
  tenantId: string,
  g: { id: string; scopePath: string },
  op: "create" | "update" | "delete",
): Promise<void> {
  return announce(recordChanged.publish(recordChange(tenantId, g.scopePath, "grant", g.id, op)));
}

export async function publishGrant(
  tenantId: string,
  kind: GrantChangedV1["kind"],
  g: {
    id: string;
    subjectUserId: string;
    role?: string | null;
    permission?: string | null;
    scopePath: string;
  },
): Promise<void> {
  await grantChanged.publish({
    version: 1,
    dedupeKey: `grant.${kind}:${g.id}`,
    tenantId,
    kind,
    grantId: g.id,
    userId: g.subjectUserId,
    role: g.role ?? null,
    permission: g.permission ?? null,
    scopePath: g.scopePath,
    occurredAt: new Date().toISOString(),
  });
  await announceGrant(tenantId, g, kind === "given" ? "create" : "delete");
}
