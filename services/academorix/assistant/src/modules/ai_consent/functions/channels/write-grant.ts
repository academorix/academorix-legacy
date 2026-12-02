import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";

import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import { channelWriteGrants, confirmations } from "../../../../infra/cache";
import { AssistantChannelLinkRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { isAssistantChannel } from "../residency";
import type { AssistantChannel } from "../security/channel-rules";
import {
  WRITE_GRANT_MS,
  grantIdShaped,
  grantKey,
  newGrantId,
  redeemVerdict,
  type GrantLink,
  type RedeemedGrant,
} from "./write-grant-rule";

/*
 * ACA-2718 (verify D2) — a linked chat's one-use write grant, the Encore side (rules in
 * write-grant-rule.ts). The brain makes one only after the person's press and step-up
 * (channels/link.ts `forWrite`) and hands its id to identity.memberAuthData, which redeems it here
 * before it issues the write AuthData. Redeeming takes the grant atomically and re-checks the link
 * and the confirmation at that moment; it is internal, refused inside any request that carries
 * AuthData (a person's request can't redeem one), and answers ids and the channel word only.
 */

/** Make the grant for one approved, stepped-up press (the brain only). */
export async function issueWriteGrant(x: {
  tenantId: string;
  userId: string;
  linkId: string;
  channel: AssistantChannel;
  confirmationToken: string;
  now: number;
}): Promise<string> {
  const grantId = newGrantId();
  await channelWriteGrants.set(
    { grant: grantKey(grantId) },
    {
      tenantId: x.tenantId,
      userId: x.userId,
      linkId: x.linkId,
      channel: x.channel,
      confirmationToken: x.confirmationToken,
      expiresAt: x.now + WRITE_GRANT_MS,
    },
  );
  return grantId;
}

/**
 * The link a grant names, read under its academy's RLS: live, verified, unexpired, else null.
 * ACA-3108: the query also names the grant's academy and person, so a grant can only ever read
 * its own person's link in its own academy.
 */
async function grantLink(
  tenantId: string,
  userId: string,
  linkId: string,
  now: number,
): Promise<GrantLink | null> {
  if (!tryFromPublicId("aiChannelLink", linkId)) return null;
  const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(AssistantChannelLinkRow, { id: linkId, tenantId, userId, revokedAt: null }),
  );
  if (!row || !row.verifiedAt || row.expiresAt.getTime() <= now) return null;
  if (!isAssistantChannel(row.channel)) return null;
  return {
    id: row.id,
    userId: row.userId,
    channel: row.channel,
    activity: {
      verifiedAt: row.verifiedAt.getTime(),
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.getTime() : null,
      steppedUpAt: row.steppedUpAt ? row.steppedUpAt.getTime() : null,
    },
  };
}

export interface RedeemWriteGrantRequest {
  /** The grant id the brain handed identity (never from a client). */
  grantId: string;
  /** ten_… — the academy identity is asked to issue in. */
  tenantId: string;
  /** usr_… — the person identity is asked to issue for. */
  userId: string;
}

/** Take a grant once and say whether it stands (identity.memberAuthData only). */
export const redeemChannelWriteGrant = api(
  {
    expose: false,
    auth: false,
    method: "POST",
    path: "/internal/assistant/channel-write-grant/redeem",
  },
  async (req: RedeemWriteGrantRequest): Promise<{ grant: RedeemedGrant | null }> =>
    guard(async () => {
      if (getAuthData() !== null)
        throw coded.permissionDenied(
          "assistant_channel_write_grant_refused",
          "A write grant is redeemed by identity only",
        );
      if (!grantIdShaped(req.grantId)) return { grant: null };
      if (!tryFromPublicId("tenant", req.tenantId) || !tryFromPublicId("user", req.userId))
        return { grant: null };
      const now = Date.now();
      // Single use, atomically: of two redeems racing, only the one that takes it may pass.
      const grant = await channelWriteGrants
        .getAndDelete({ grant: grantKey(req.grantId) })
        .catch(() => undefined);
      if (!grant || grant.tenantId !== req.tenantId || grant.userId !== req.userId)
        return { grant: null };
      const link = await grantLink(grant.tenantId, grant.userId, grant.linkId, now).catch(
        () => null,
      );
      const confirmation = await confirmations
        .get({ tenant: grant.tenantId, user: grant.userId, token: grant.confirmationToken })
        .catch(() => undefined);
      return {
        grant: redeemVerdict({
          grant,
          ask: { tenantId: req.tenantId, userId: req.userId },
          link,
          confirmation,
          now,
        }),
      };
    }),
);
