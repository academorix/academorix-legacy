import {
  chatStartClaims,
  chatStarts,
  chatStartTokens,
  linkOwners,
  linkRequests,
  linkTokens,
  stepUpRequests,
  type ChatStartKey,
  type LinkRequestKey,
} from "../../../../infra/cache";
import type { AssistantChannel } from "../security/channel-rules";
import { CHAT_START_CHANNELS, type ChatStart, type ChatStartChannel } from "./chat-start-rule";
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

/** Drop the pending link a person confirmed and their app-started links (their account was erased). */
export async function forgetPendingLink(userId: string): Promise<void> {
  for (const channel of CHAT_START_CHANNELS) await takeStart(userId, channel);
  const key = await linkOwners.getAndDelete({ user: userId }).catch(() => undefined);
  if (!key) return;
  const r = await linkRequests.get(key).catch(() => undefined);
  if (r && r.confirm?.userId === userId) {
    await linkRequests.delete(key).catch(() => 0);
    await linkTokens.delete({ token: r.tokenHash }).catch(() => 0);
  }
}

// --- app-started links (ACA-2748, chat-start-rule.ts) ----------------------------------------------

const startKey = (userId: string, channel: ChatStartChannel): ChatStartKey => ({
  user: userId,
  channel,
});

/** A person's start for a channel, or null. */
export async function startFor(
  userId: string,
  channel: ChatStartChannel,
): Promise<ChatStart | null> {
  return (await chatStarts.get(startKey(userId, channel)).catch(() => undefined)) ?? null;
}

/** Store a person's new start (their previous start's code for the channel stops working). */
export async function saveStart(s: ChatStart): Promise<void> {
  const key = startKey(s.userId, s.channel);
  const previous = await chatStarts.get(key).catch(() => undefined);
  if (previous && previous.tokenHash !== s.tokenHash)
    await chatStartTokens.delete({ token: previous.tokenHash }).catch(() => 0);
  await chatStarts.set(key, s);
  await chatStartTokens.set({ token: s.tokenHash }, key);
}

/** The start a chat's code opens, or null (unknown, replaced or expired). */
export async function startByToken(token: string): Promise<ChatStart | null> {
  const t = tokenHash(token);
  const key = await chatStartTokens.get({ token: t }).catch(() => undefined);
  if (!key) return null;
  const s = await chatStarts.get(key).catch(() => undefined);
  // The code must still be the person's live one (a newer start replaced it).
  return s && s.tokenHash === t ? s : null;
}

/** Whether this is a code's first claim (atomic); every later one, or a cache error, is not. */
export async function firstClaim(token: string): Promise<boolean> {
  try {
    return (await chatStartClaims.increment({ token: tokenHash(token) }, 1)) === 1;
  } catch {
    return false;
  }
}

/** Record a claim on the person's start, only while it is still that code's start. */
export async function saveClaim(s: ChatStart): Promise<boolean> {
  const key = startKey(s.userId, s.channel);
  const current = await chatStarts.get(key).catch(() => undefined);
  if (!current || current.id !== s.id || current.tokenHash !== s.tokenHash) return false;
  return chatStarts
    .replace(key, s)
    .then(() => true)
    .catch(() => false);
}

/** Take a person's start, atomically (single use): null when another request took it, or gone. */
export async function takeStart(
  userId: string,
  channel: ChatStartChannel,
): Promise<ChatStart | null> {
  const s = await chatStarts.getAndDelete(startKey(userId, channel)).catch(() => undefined);
  if (!s) return null;
  await chatStartTokens.delete({ token: s.tokenHash }).catch(() => 0);
  return s;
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
