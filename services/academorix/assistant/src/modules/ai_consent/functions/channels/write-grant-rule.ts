import { createHash, randomBytes } from "node:crypto";

import {
  confirmationApproved,
  type StoredConfirmation,
} from "../../../chat/functions/confirm-rule.function";
import type { AssistantChannel } from "../security/channel-rules";
import { channelAllowsWrites } from "../security/turn-sources";
import { stepUpNeed, type LinkActivity } from "./link-rule";

/*
 * ACA-2718 (verify D2) — the one-use grant behind a linked chat's write session, the pure part.
 *
 * identity.memberAuthData issues a write AuthData (`ai.channel.approved_write`) only for a grant it
 * redeems here, through the assistant's internal check (channels/write-grant.ts). The brain makes a
 * grant only after the linked person pressed the chat's Approve button and stepped up; the grant is
 * bound to the academy, the person, the link and the pressed confirmation, lasts one minute and is
 * taken atomically, so it opens exactly one write session once. Redeeming re-checks, at that moment,
 * that the link is still live and stepped up in the last ten minutes and that the confirmation is
 * still open, pressed from an accepted source on that link's channel. A job, a subscriber or a public
 * handler that asks identity without a live grant gets nothing.
 */

/** How long a grant waits for identity to redeem it (the brain asks at once). */
export const WRITE_GRANT_MS = 60_000;

/** A grant as kept in the cache (by its id's SHA-256; never the confirmation token itself). */
export interface WriteGrant {
  tenantId: string;
  userId: string;
  linkId: string;
  channel: AssistantChannel;
  /** The pressed confirmation's cache key part (its token): read, never consumed, here. */
  confirmationToken: string;
  /** Epoch ms. */
  expiresAt: number;
}

/** The link as the redeem reads it, under its academy's RLS (null: gone, revoked or expired). */
export interface GrantLink {
  id: string;
  userId: string;
  channel: AssistantChannel;
  activity: LinkActivity;
}

/** What identity is told about a redeemed grant: ids and the channel word, never the token. */
export interface RedeemedGrant {
  linkId: string;
  channel: AssistantChannel;
  /** A short reference to the confirmation (the SHA-256 of its token, 16 hex), for the audit. */
  confirmationRef: string;
}

/** A fresh grant id (192 bits, base64url): only its SHA-256 keys the cache. */
export const newGrantId = (): string => randomBytes(24).toString("base64url");

/** The cache key of a grant id. */
export const grantKey = (grantId: string): string =>
  createHash("sha256").update(grantId).digest("hex");

/** The audit reference of a confirmation token (never the token). */
export const confirmationRef = (token: string): string =>
  createHash("sha256").update(token).digest("hex").slice(0, 16);

/** Whether a presented grant id has the shape of one (anything else is refused unread). */
export const grantIdShaped = (grantId: unknown): grantId is string =>
  typeof grantId === "string" && /^[A-Za-z0-9_-]{32}$/.test(grantId);

/**
 * The redeemed grant, or null. Null when: no grant (unknown, used or never made), expired, asked for
 * another academy or person, the link is gone or is not the grant's (another person, another
 * channel), the link needs a step-up for a write now (idle 12 hours, or no step-up in the last ten
 * minutes), or the confirmation is gone, expired, on another channel or not pressed from an accepted
 * source. ACA-2738: never for a read-only channel (email), whatever else holds: identity never
 * issues a write session for a turn that came in by email.
 */
export function redeemVerdict(x: {
  grant: WriteGrant | null | undefined;
  ask: { tenantId: string; userId: string };
  link: GrantLink | null;
  confirmation: StoredConfirmation | null | undefined;
  now: number;
}): RedeemedGrant | null {
  const { grant, ask, link, confirmation, now } = x;
  if (!grant || grant.expiresAt < now) return null;
  if (!channelAllowsWrites(grant.channel)) return null;
  if (grant.tenantId !== ask.tenantId || grant.userId !== ask.userId) return null;
  if (!link || link.id !== grant.linkId || link.userId !== grant.userId) return null;
  if (link.channel !== grant.channel) return null;
  if (stepUpNeed(link.activity, "write", now) !== "none") return null;
  if (!confirmation || confirmation.expiresAt < now) return null;
  if (confirmation.channel !== grant.channel || !confirmation.pressedBy) return null;
  if (!confirmationApproved(confirmation)) return null;
  return {
    linkId: grant.linkId,
    channel: grant.channel,
    confirmationRef: confirmationRef(grant.confirmationToken),
  };
}
