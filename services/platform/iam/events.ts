import { Topic } from "encore.dev/pubsub";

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
}
