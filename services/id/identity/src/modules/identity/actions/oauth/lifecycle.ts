import { tryFromPublicId } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { iam } from "~encore/clients";

import {
  grantChanged,
  type GrantChangedV1,
} from "../../../../../../../platform/iam/src/modules/grants/events/events.event";
import { membershipOf } from "../../services/membership-store.service";
import { auditGrant } from "./standing";
import { liveGrantIds, revokeGrant } from "./store";

/*
 * A leaver loses every outside-assistant grant at once (ACA-2715, threat T4 in realm-rules.ts).
 * Every use already asks whether the person is still a member (standing.ts, never cached); these
 * revoke the rows too, with their tokens, so nothing waits for a use:
 *
 *   removed from the academy   iam's `grant-changed` revoked, and that was the person's last role
 *                              there (or the membership is gone): every grant in that academy, as
 *                              `member_removed`. A failed read throws so the message is delivered
 *                              again rather than guessed; a redelivery revokes nothing more.
 *   disabled by SCIM           the realm's directory set `active: false` or deleted the person
 *                              (scim.ts): every grant in every academy, as `scim_disabled`. The
 *                              directory has switched the identity off, so no academy keeps an
 *                              assistant acting for it.
 *
 * Each revocation is audited in the grant's academy as the system ("Academorix OAuth"), ids only.
 */

/** What the leaver check reads, behind one object so tests can stand in for it. */
export const lifecycleDeps = {
  /** Whether the person (`usr_…`) still holds an active membership and a role in the academy. */
  stillMember: async (userId: string, tenantId: string): Promise<boolean> => {
    if (!(await membershipOf(userId, tenantId))) return false;
    return (await iam.resolve({ userID: userId, tenantID: tenantId })).grants.length > 0;
  },
};

/**
 * Revokes every live grant of a person (`usr_…`), in one academy or (null) in all, each with its
 * tokens and one audit line. The count revoked by this call (0 on a redelivery).
 */
export async function revokeGrantsOf(
  userId: string,
  tenantId: string | null,
  reason: string,
  now = new Date(),
): Promise<number> {
  const uuid = tryFromPublicId("user", userId);
  if (!uuid) return 0;
  let revoked = 0;
  for (const id of await liveGrantIds(uuid, tenantId)) {
    const g = await revokeGrant(id, null, reason, now);
    if (!g) continue;
    revoked++;
    await auditGrant(null, g, "oauth.grant_revoked", [
      { field: "reason", after: reason, class: "internal" },
    ]);
  }
  return revoked;
}

/** `iam.grant-changed`: a revoked role that was the person's last in the academy ends their grants. */
export async function onRoleRevoked(msg: GrantChangedV1): Promise<number> {
  if (msg.version !== 1 || msg.kind !== "revoked") return 0;
  if (!tryFromPublicId("user", msg.userId) || !tryFromPublicId("tenant", msg.tenantId)) return 0;
  if (await lifecycleDeps.stillMember(msg.userId, msg.tenantId)) return 0;
  return revokeGrantsOf(msg.userId, msg.tenantId, "member_removed");
}

export const _oauthLeavers = new Subscription(grantChanged, "identity-oauth-leavers", {
  handler: async (m) => {
    await onRoleRevoked(m);
  },
});

/** The realm's directory switched the person off (SCIM `active: false` or a delete). */
export async function onDirectoryDisabled(userId: string): Promise<number> {
  return revokeGrantsOf(userId, null, "scim_disabled");
}
