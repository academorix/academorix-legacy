import {
  linkOwners,
  linkRequests,
  linkTokens,
  stepUpRequests,
  type LinkRequestKey,
} from "../cache";
import type { AssistantChannel } from "../security/channel-rules";
import { tokenHash, type LinkRequest, type StepUpRequest } from "./link-rule";

/*
 * ACA-2718 — the pending links and step-ups in the cache (cache.ts). Nothing here holds a number,
 * an address, a token or a code: the sender's SHA-256 and hint, the token's SHA-256 and the code's
 * SHA-256 over the request id only. A cache read that fails is a miss (the person asks again); a
 * consumption is atomic (`getAndDelete`), so a code or a step-up link works once.
 */

const senderKey = (channel: AssistantChannel, hash: string): LinkRequestKey => ({
  channel,
  sender: hash,
});

/** A sender's pending link, or null. */
export async function pendingFor(
  channel: AssistantChannel,
  hash: string,
): Promise<LinkRequest | null> {
  return (await linkRequests.get(senderKey(channel, hash)).catch(() => undefined)) ?? null;
}

/** The pending link a sign-in link's token opens, or null (unknown, replaced or expired). */
export async function pendingByToken(token: string): Promise<LinkRequest | null> {
  const t = tokenHash(token);
  const key = await linkTokens.get({ token: t }).catch(() => undefined);
  if (!key) return null;
  const r = await linkRequests.get(key).catch(() => undefined);
  // The token must still be the request's live one (a newer reply replaced it).
  return r && r.tokenHash === t ? r : null;
}

/** Store a sender's pending link with its live token (the previous token stops working). */
export async function savePending(r: LinkRequest, previous: LinkRequest | null): Promise<void> {
  const key = senderKey(r.channel, r.senderHash);
  if (previous && previous.tokenHash !== r.tokenHash)
    await linkTokens.delete({ token: previous.tokenHash }).catch(() => 0);
  await linkRequests.set(key, r);
  await linkTokens.set({ token: r.tokenHash }, key);
  if (r.confirm) await linkOwners.set({ user: r.confirm.userId }, key);
}

/** Store a request's new state (after a miss), or drop it (null). */
export async function updatePending(
  channel: AssistantChannel,
  hash: string,
  next: LinkRequest | null,
): Promise<void> {
  if (next) await linkRequests.replace(senderKey(channel, hash), next).catch(() => undefined);
  else await linkRequests.delete(senderKey(channel, hash)).catch(() => 0);
}

/**
 * Take a sender's pending link, atomically: the caller that gets it back is the only one that may
 * use its code. Null when another message took it first, or it is gone.
 */
export async function takePending(
  channel: AssistantChannel,
  hash: string,
  expectedId: string,
): Promise<LinkRequest | null> {
  const r = await linkRequests.getAndDelete(senderKey(channel, hash)).catch(() => undefined);
  if (!r) return null;
  await linkTokens.delete({ token: r.tokenHash }).catch(() => 0);
  if (r.confirm) await linkOwners.delete({ user: r.confirm.userId }).catch(() => 0);
  return r.id === expectedId ? r : null;
}

/** Drop the pending link a person confirmed (their account was erased). */
export async function forgetPendingLink(userId: string): Promise<void> {
  const key = await linkOwners.getAndDelete({ user: userId }).catch(() => undefined);
  if (!key) return;
  const r = await linkRequests.get(key).catch(() => undefined);
  if (r && r.confirm?.userId === userId) {
    await linkRequests.delete(key).catch(() => 0);
    await linkTokens.delete({ token: r.tokenHash }).catch(() => 0);
  }
}

/** Store a step-up link (by its token's hash). */
export async function saveStepUp(token: string, r: StepUpRequest): Promise<void> {
  await stepUpRequests.set({ token: tokenHash(token) }, r);
}

/** The step-up a token opens, or null. */
export async function stepUpByToken(token: string): Promise<StepUpRequest | null> {
  return (await stepUpRequests.get({ token: tokenHash(token) }).catch(() => undefined)) ?? null;
}

/** Take a step-up, atomically (single use). */
export async function takeStepUp(token: string): Promise<StepUpRequest | null> {
  return (
    (await stepUpRequests.getAndDelete({ token: tokenHash(token) }).catch(() => undefined)) ?? null
  );
}
