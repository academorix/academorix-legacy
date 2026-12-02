import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { identity } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../../platform/service-kit/authz";
import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import {
  consume,
  hit,
  takeAttempt,
  type RateLimitRule,
} from "../../../../../../../platform/service-kit/rate-limit";
import {
  hasFreshSecondFactor,
  requireFreshSecondFactor,
} from "../../../../../../../platform/service-kit/step-up";
import { systemAuditMessage } from "../../../../../../../platform/service-kit/system-audit";
import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import { recordAudit } from "../../../assistant/functions/audit-publish.function";
import { linkCounter, linkUse } from "../../../../infra/cache";
import {
  academyCeiling,
  consentReads,
  knownTenantIds,
  personEligible,
  rememberTenant,
  unlinkIn,
} from "../consent-channels";
import {
  CHANNEL_REFUSAL_CODE,
  CHANNEL_REFUSAL_MESSAGE,
  linkLive,
  mayGrant,
  senderHash,
  senderHint,
} from "../consent-channels-rule";
import { AssistantChannelLinkRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { assertPolicyConnect, policyConnectRefusal } from "../policy/store";
import { isAssistantChannel } from "../residency";
import { linkedSender, type AssistantChannel, type ChannelLink } from "../security/channel-rules";
import { AI_RATE_DEFAULTS, rateVerdict } from "../security/exfiltration-rules";
import { channelLocale } from "./adapter";
import type { ChannelPorts, GateVerdict, LinkedCaller, UnlinkedReply } from "./brain";
import {
  CHAT_START_CHANNELS,
  CHAT_START_CLAIMED,
  CHAT_START_MISSED,
  chatStartConfigured,
  chatStartOptions,
  chatStartUrl,
  claimStart,
  isChatStartChannel,
  issueStart,
  newStartToken,
  startState,
  startTokenIn,
  type AiChatStartOption,
  type ChatStartChannel,
  type ChatStartConfig,
  type ChatStartFacts,
  type ChatStartState,
} from "./chat-start-rule";
import {
  firstClaim,
  pendingByToken,
  pendingFor,
  saveClaim,
  saveStart,
  saveStepUp,
  savePending,
  startByToken,
  startFor,
  stepUpByToken,
  takePending,
  takeStart,
  takeStepUp,
  updatePending,
} from "./link-pending";
import { pruneRoutes, routeOf, setRoute } from "./link-routes";
import {
  LINK_BUSY,
  LINK_BUSY_CODE,
  LINK_CODE_TRIES_PER_HOUR,
  LINK_CONFIRMS_PER_QUARTER,
  LINK_REPLIES_PER_HOUR,
  LINK_WAIT,
  LINKED,
  STEP_UP_LINKS_PER_HOUR,
  STEP_UP_REQUEST_MINUTES,
  checkCode,
  confirmRequest,
  isPhoneChannel,
  issueRequest,
  linkExpiresAt,
  linkReplyText,
  linkUrl,
  newLinkCode,
  newLinkToken,
  phoneCheck,
  requestOpen,
  stepUpNeed,
  stepUpReplyText,
  stepUpUrl,
  tokenHash,
  tokenShaped,
  typedLinkCode,
  type LinkActivity,
  type LinkConfirm,
  type LinkRequest,
  type PhoneCheck,
  type ReplyLocale,
} from "./link-rule";
import { controlReply, linkedCaller } from "./ports";
import { logTurn } from "./turn-log";
import { issueWriteGrant } from "./write-grant";

/*
 * ACA-2718 — channel account linking, the Encore side (the rules are channels/link-rule.ts).
 *
 * For the brain (channels/brain.ts `runChannelMessage`; the WhatsApp, Telegram, email and Apple
 * adapters of ACA-2735, ACA-2737 to ACA-2739 call it with `channelLinkPorts()`):
 *   resolve    the sender's one live link (the route says which academy; the link row there, read
 *              under that academy's RLS, is the truth) → the linked person's AuthData from identity
 *              (`memberAuthData`, purpose `ai.channel.linked_member`: read-only, like a workflow's);
 *              plus the 12-idle-hours and write step-ups, the link's limits (ACA-2746 defaults) and,
 *              for an approved and stepped-up press only, the write AuthData
 *              (`ai.channel.approved_write`), which identity issues only for the one-use grant made
 *              for that press (channels/write-grant.ts) and marks with the channel and the link
 *   unlinked   the one reply to an unknown sender: a fresh sign-in link; the right code typed back
 *              links the chat ("linked"); anything else (a wrong, expired, burned or replayed code,
 *              too many tries) gets the same reply as an unknown sender, or the one "wait" line
 *
 * For the person, signed in (the academy is ALWAYS the session's, AGENTS.md rule 10; no endpoint
 * takes a tenant or a user id; a token, link or step-up that is not the caller's answers not_found):
 *   POST   /assistant/channel-links/requests/view      what the sign-in link would link: the chat
 *                                                      (channel and hint), the session's academy,
 *                                                      whether it may be linked here, the phone check
 *   POST   /assistant/channel-links/requests/confirm   the 6-digit code to type back in the chat
 *                                                      (phone channels: only for the VERIFIED phone)
 *   GET    /assistant/channel-links                    the caller's live links here (Connected apps)
 *   DELETE /assistant/channel-links/:id                revoke one (as unlinking its channel)
 *   POST   /assistant/channel-links/move-here/:channel move the caller's link from another of their
 *                                                      academies to the session's one
 *   POST   /assistant/channel-links/step-up/view       what a step-up link is for
 *   POST   /assistant/channel-links/step-up/confirm    step up (a fresh second factor on the session)
 *
 * ACA-2748, the WhatsApp and Telegram connect buttons (app → chat → app, chat-start-rule.ts):
 *   POST   /assistant/channel-links/starts                 the deeplink that opens the assistant's
 *                                                         chat with a start code (WhatsApp: only
 *                                                         for a member with a VERIFIED phone)
 *   GET    /assistant/channel-links/starts/:channel        where it stands: waiting for the chat,
 *                                                         or claimed by a chat (its •••hint)
 *   POST   /assistant/channel-links/starts/:channel/confirm  link the claiming chat (once)
 *   and, for the brain, `startReply` (through `channelLinkPorts().control`): a start code sent in
 *   a chat is caught before anything else reads the message, linked chat or not.
 *
 * The token travels in the body, never in a path: it is a secret for ten minutes. The channel
 * number or address is never logged, audited, sent to analytics or put in a notification: the
 * sender is its SHA-256 and a four-character hint; the audit records ids only (the link, the
 * member, the channel word). Linking needs no provider key (the adapters read theirs through
 * `readAppSecret()`).
 */

type Caller = AuthData & { tenantID: string; userID: string };
type LinkRow = InferEntity<typeof AssistantChannelLinkRow>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** New sign-in links per sender (then the one "wait" reply). */
export const LINK_REPLY_LIMIT = {
  bucket: "link-reply-sender",
  max: LINK_REPLIES_PER_HOUR,
  windowMs: HOUR,
} as const satisfies RateLimitRule;

/** Codes a sender may try (atomic, fails closed). */
export const LINK_CODE_LIMIT = {
  bucket: "link-code-sender",
  max: LINK_CODE_TRIES_PER_HOUR,
  windowMs: HOUR,
} as const satisfies RateLimitRule;

/** Page confirmations per member (each shows a new code). */
export const LINK_CONFIRM_LIMIT = {
  bucket: "link-confirm-user",
  max: LINK_CONFIRMS_PER_QUARTER,
  windowMs: 15 * MINUTE,
} as const satisfies RateLimitRule;

/** Step-up links per link. */
export const STEP_UP_LINK_LIMIT = {
  bucket: "link-step-up",
  max: STEP_UP_LINKS_PER_HOUR,
  windowMs: HOUR,
} as const satisfies RateLimitRule;

/** identity.memberAuthData purposes (identity member-auth-rule.ts). */
export const LINKED_MEMBER_PURPOSE = "ai.channel.linked_member";
export const APPROVED_WRITE_PURPOSE = "ai.channel.approved_write";
type ChannelAuthPurpose = typeof LINKED_MEMBER_PURPOSE | typeof APPROVED_WRITE_PURPOSE;

/**
 * The live reads, behind one object so the Encore tests can stand in for one of them with
 * `vi.spyOn(linkReads, "verifiedPhone")`; production code never replaces them.
 */
export const linkReads = {
  /** The member's phone when identity says it is verified, else null (never logged). */
  verifiedPhone: async (a: AuthData): Promise<string | null> =>
    (await identity.me({ authData: a })).user.phone ?? null,
  /**
   * The member's AuthData in an academy for a channel purpose, or null (not a member). The write
   * purpose carries the one-use grant made for the pressed confirmation (identity redeems it).
   */
  memberAuth: async (
    tenantId: string,
    userId: string,
    purpose: ChannelAuthPurpose,
    grantId?: string,
  ): Promise<AuthData | null> =>
    (await identity.memberAuthData({ tenantId, userId, purpose, ...(grantId ? { grantId } : {}) }))
      .authData,
  /** The sign-in host (auth.<apex>). */
  authUrl: (): string => envConfig().authUrl,
  /** ACA-2748: the assistant's Telegram bot and WhatsApp number here (public; "" = none). */
  chatStartConfig: (): ChatStartConfig => {
    const env = envConfig();
    return {
      telegramBot: env.telegram.assistantBotUsername,
      whatsappNumber: env.whatsapp.assistantNumber,
    };
  },
  now: (): number => Date.now(),
};

// --- wire types -----------------------------------------------------------------------------------

/** A chat channel on the wire (the same four as `AssistantChannel`). */
export type AiChatChannelWire = "whatsapp" | "telegram" | "email" | "apple";

/** Why a link can't be made in the session's academy now (consent-channels-rule.ts `mayGrant`). */
export type ChannelLinkClosedReason = "academy_ai_off" | "channel_off" | "person_ai_off";

export interface ChannelLinkTokenRequest {
  /** The sign-in or step-up link's token (from the URL fragment). */
  token: string;
}

export interface ChannelLinkRequestView {
  channel: AiChatChannelWire;
  /** The chat's last four characters (•••4567), for the person to recognise it. */
  senderHint: string;
  /** The academy the link would be made in: the session's (switch with the academy switcher). */
  academyId: string;
  /** This member may link this channel in this academy now. */
  available: boolean;
  closedReason: ChannelLinkClosedReason | null;
  /** Phone channels: whether the chat's number is the member's verified phone. */
  phone: PhoneCheck;
  /** The member's live link for this channel here (another chat) would be replaced. */
  replaces: boolean;
  /** When the sign-in link stops working. */
  expiresAt: string;
}

export interface ChannelLinkCode {
  /** The 6-digit code to type back in the chat (shown once, never stored or logged). */
  code: string;
  expiresAt: string;
  academyId: string;
}

/** One of the caller's live chat links (Connected apps). */
export interface ChannelLinkWire {
  id: string;
  channel: AiChatChannelWire;
  /** •••4567: never the full number or address. */
  hint: string;
  linkedAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  steppedUpAt: string | null;
}

export interface ChannelLinks {
  links: ChannelLinkWire[];
}

export interface ChannelStepUpView {
  channel: AiChatChannelWire;
  /** The academy the link is in (the caller's own). */
  academyId: string;
  /** The session is in that academy (otherwise switch to it first). */
  sameAcademy: boolean;
  /** The session proved a second factor in the last few minutes (otherwise confirm it first). */
  fresh: boolean;
  expiresAt: string;
}

export interface ChannelStepUpDone {
  steppedUpAt: string;
}

/** ACA-2748: a WhatsApp or Telegram connect button pressed (the session's academy and person). */
export interface ChatStartRequest {
  /** whatsapp or telegram. */
  channel: string;
  /** The app's language, for WhatsApp's prefilled sentence (en, ar or ru; English otherwise). */
  locale?: string;
}

/** The deeplink a connect button opens (shown once; only the start code's hash is kept). */
export interface ChatStartWire {
  channel: ChatStartChannel;
  /** `https://t.me/<bot>?start=lk_…` or `https://wa.me/<number>?text=…lk_…`. */
  url: string;
  /** Send it in the chat, then confirm here, before this. */
  expiresAt: string;
  /** The academy the link will be made in: the session's. */
  academyId: string;
}

/** Where the caller's start for a channel stands in the session's academy. */
export interface ChatStartStatus {
  channel: ChatStartChannel;
  state: ChatStartState;
  /** The claiming chat's last four characters (•••4567), once claimed; never more. */
  chatHint: string | null;
  /** The caller's live link for this channel here (another chat) would be replaced. */
  replaces: boolean;
  expiresAt: string | null;
}

// --- refusals -------------------------------------------------------------------------------------

const NOT_FOUND = () =>
  coded.notFound(
    "assistant_channel_link_not_found",
    "This link isn't valid any more. Send any message in the chat for a new one.",
  );

const refuseActing = (a: AuthData) => {
  // An operator inside an Impersonation Session never links, moves or steps up a member's chat.
  if (a.actingFor)
    throw coded.permissionDenied(
      "assistant_channel_link_not_while_acting",
      "A chat can be linked only by the member, signed in as themselves",
    );
};

function refuseClosed(why: ReturnType<typeof mayGrant>): void {
  if (why) throw coded.failedPrecondition(CHANNEL_REFUSAL_CODE[why], CHANNEL_REFUSAL_MESSAGE[why]);
}

const START_NOT_FOUND = () =>
  coded.notFound(
    "assistant_channel_start_not_found",
    "This link request has expired or was already used. Start again.",
  );

const START_UNAVAILABLE = () =>
  coded.failedPrecondition(
    "assistant_channel_start_unavailable",
    "This chat can't be linked from here yet",
  );

const PHONE_UNVERIFIED = () =>
  coded.failedPrecondition(
    "assistant_channel_link_phone_unverified",
    "Verify your phone number in your profile first: only your verified number can be linked",
  );

const PHONE_MISMATCH = () =>
  coded.failedPrecondition(
    "assistant_channel_link_phone_mismatch",
    "This chat's number isn't the verified phone on your account",
  );

function startChannelOf(raw: string | undefined): ChatStartChannel {
  const c = (raw ?? "").trim().toLowerCase();
  if (!isChatStartChannel(c))
    throw coded.invalidArgument("invalid_input", "channel is whatsapp or telegram");
  return c;
}

function chatChannelOf(raw: string | undefined): AssistantChannel {
  const c = (raw ?? "").trim().toLowerCase();
  if (!isAssistantChannel(c))
    throw coded.invalidArgument("invalid_input", "channel is whatsapp, telegram, email or apple");
  return c;
}

const closedReasonOf = (why: ReturnType<typeof mayGrant>): ChannelLinkClosedReason | null =>
  why === "academy_ai_off" || why === "channel_off" || why === "person_ai_off" ? why : null;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

// --- the brain's side -----------------------------------------------------------------------------

/** A sender's one live link, found through its route and checked in its academy. */
interface FoundLink {
  tenantId: string;
  id: string;
  userId: string;
  channel: AssistantChannel;
  activity: LinkActivity;
}

/**
 * The sender's one live link, or null: no route, or the route's academy holds no single live,
 * verified, unexpired link for exactly this channel and sender (`linkedSender`), or it is not the
 * route's link. Nothing in a message is read: only the provider's sender id.
 */
export async function resolveLink(
  channel: AssistantChannel,
  senderId: string,
  now = linkReads.now(),
): Promise<FoundLink | null> {
  const hash = senderHash(channel, senderId);
  if (!hash) return null;
  const orm = await getOrm();
  const route = await routeOf(orm.em.fork(), channel, hash);
  if (!route) return null;
  const rows = await withTenant(orm, { tenantID: route.tenantId }, (em) =>
    em.find(AssistantChannelLinkRow, {
      tenantId: route.tenantId,
      channel,
      senderHash: hash,
      revokedAt: null,
    }),
  );
  const links: ChannelLink[] = rows.map((r) => ({
    channel,
    senderId: r.senderHash,
    userId: r.userId,
    tenantId: route.tenantId,
    verified: r.verifiedAt !== null,
    expiresAt: r.expiresAt.getTime(),
    revokedAt: null,
  }));
  const one = linkedSender(links, channel, hash, now);
  const row = one ? rows[links.indexOf(one)] : undefined;
  if (!row || row.id !== route.linkId || !row.verifiedAt) return null;
  return {
    tenantId: route.tenantId,
    id: row.id,
    userId: row.userId,
    channel,
    activity: {
      verifiedAt: row.verifiedAt.getTime(),
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.getTime() : null,
      steppedUpAt: row.steppedUpAt ? row.steppedUpAt.getTime() : null,
    },
  };
}

/**
 * The linked person's AuthData for this link's academy, from identity, or null. A write session
 * must carry identity's mark for exactly this link and channel (verify D2).
 */
async function memberCaller(
  found: FoundLink,
  purpose: ChannelAuthPurpose,
  grantId?: string,
): Promise<Caller | null> {
  const a = await linkReads
    .memberAuth(found.tenantId, found.userId, purpose, grantId)
    .catch(() => null);
  if (!a || a.tenantID !== found.tenantId || a.userID !== found.userId) return null;
  if (
    purpose === APPROVED_WRITE_PURPOSE &&
    (a.aiChannelWrite?.linkId !== found.id || a.aiChannelWrite.channel !== found.channel)
  )
    return null;
  return { ...a, tenantID: found.tenantId };
}

/** The step-up reply this message must wait for, or null. */
async function stepUpFor(
  found: FoundLink,
  purpose: "read" | "write",
  locale: ReplyLocale,
  now: number,
): Promise<string | null> {
  const need = stepUpNeed(found.activity, purpose, now);
  if (need === "none") return null;
  const d = await consume(linkCounter, STEP_UP_LINK_LIMIT, found.id, now, true);
  if (!d.allowed) return LINK_BUSY[locale];
  try {
    const token = newLinkToken();
    await saveStepUp(token, {
      tenantId: found.tenantId,
      userId: found.userId,
      linkId: found.id,
      channel: found.channel,
      expiresAt: now + STEP_UP_REQUEST_MINUTES * MINUTE,
    });
    return stepUpReplyText(locale, need, stepUpUrl(linkReads.authUrl(), token));
  } catch {
    return LINK_BUSY[locale];
  }
}

/**
 * The link's message limits (ACA-2746 defaults through `rateVerdict`: 60 a minute, 2,000 a day),
 * counted per link; a counter that can't be read refuses (fail closed). An admitted message
 * records the link's last use (the 12 idle hours count from it).
 */
async function admitLink(found: FoundLink, locale: ReplyLocale, now: number): Promise<GateVerdict> {
  const busy: GateVerdict = { allowed: false, code: LINK_BUSY_CODE, message: LINK_BUSY[locale] };
  let minute: number;
  let day: number;
  try {
    minute = await linkUse.increment({ link: found.id, window: `m${Math.floor(now / MINUTE)}` }, 1);
    day = await linkUse.increment({ link: found.id, window: `d${Math.floor(now / DAY)}` }, 1);
  } catch {
    return busy;
  }
  if (!rateVerdict({ minute: minute - 1, day: day - 1 }, AI_RATE_DEFAULTS).ok) return busy;
  await withTenant(await getOrm(), { tenantID: found.tenantId }, (em) =>
    em.nativeUpdate(
      AssistantChannelLinkRow,
      { id: found.id, tenantId: found.tenantId, userId: found.userId, revokedAt: null },
      { lastUsedAt: new Date(now) },
    ),
  );
  return { allowed: true };
}

/** The brain's view of a linked person, with the link's step-ups, limits and write session. */
function linkedCallerFor(channel: AssistantChannel, a: Caller, found: FoundLink): LinkedCaller {
  return {
    ...linkedCaller(channel, a),
    stepUp: (purpose, locale) => stepUpFor(found, purpose, locale, linkReads.now()),
    admit: (locale) => admitLink(found, locale, linkReads.now()),
    // Verify D2: the write session is tied to this one press. A one-use grant (this academy, person,
    // link and pressed confirmation, one minute) goes to identity, which redeems it through the
    // assistant's internal check before it issues anything.
    forWrite: async (confirmationToken) => {
      if (!confirmationToken) return null;
      const grantId = await issueWriteGrant({
        tenantId: found.tenantId,
        userId: found.userId,
        linkId: found.id,
        channel: found.channel,
        confirmationToken,
        now: linkReads.now(),
      }).catch(() => null);
      if (!grantId) return null;
      const w = await memberCaller(found, APPROVED_WRITE_PURPOSE, grantId);
      return w ? linkedCaller(channel, w) : null;
    },
  };
}

/** A fresh sign-in link for a sender (or the one "wait" line once the hour's links are used). */
async function freshLinkText(
  channel: AssistantChannel,
  senderId: string,
  hash: string,
  locale: ReplyLocale,
  now: number,
): Promise<string> {
  const d = await consume(linkCounter, LINK_REPLY_LIMIT, `${channel}:${hash}`, now, true);
  if (!d.allowed) return LINK_WAIT[locale];
  try {
    const prev = await pendingFor(channel, hash);
    const token = newLinkToken();
    const next = issueRequest(prev, {
      channel,
      senderHash: hash,
      senderHint: senderHint(channel, senderId),
      tokenHash: tokenHash(token),
      now,
    });
    await savePending(next, prev);
    return linkReplyText(locale, linkUrl(linkReads.authUrl(), token));
  } catch {
    return LINK_WAIT[locale];
  }
}

/**
 * Revoke a sender's or a person's unrevoked links on a channel in one academy (the em's, and
 * ACA-3108: named in the query too).
 */
async function revokeFor(
  em: EntityManager,
  x: {
    tenantId: string;
    channel: AssistantChannel;
    hash: string;
    userId: string | null;
    at: Date;
    reason: string;
  },
): Promise<number> {
  const rows = await em.find(AssistantChannelLinkRow, {
    tenantId: x.tenantId,
    channel: x.channel,
    revokedAt: null,
    $or: x.userId ? [{ senderHash: x.hash }, { userId: x.userId }] : [{ senderHash: x.hash }],
  });
  for (const r of rows) {
    r.revokedAt = x.at;
    r.revokedReason = r.senderHash === x.hash ? x.reason : "replaced";
  }
  await em.flush();
  return rows.length;
}

/**
 * Make the link a right code completed: in the academy the page's session confirmed in (the person
 * must still be a member there), for 90 days. The sender's link in any other academy is revoked (a
 * sender is linked in one academy at a time), as is the person's other chat on this channel here.
 */
async function completeLink(
  r: LinkRequest,
  c: LinkConfirm,
  now: number,
  reason = "Linked after the member signed in and confirmed it from the chat",
): Promise<string | null> {
  if (!(await consentReads.stillMember(c.tenantId, c.userId).catch(() => false))) return null;
  const orm = await getOrm();
  const at = new Date(now);
  const previous = await routeOf(orm.em.fork(), r.channel, r.senderHash);
  if (previous && previous.tenantId !== c.tenantId) {
    const moved = await withTenant(orm, { tenantID: previous.tenantId }, async (em) => {
      const n = await revokeFor(em, {
        tenantId: previous.tenantId,
        channel: r.channel,
        hash: r.senderHash,
        userId: null,
        at,
        reason: "relinked",
      });
      await pruneRoutes(em, previous.tenantId);
      return n;
    });
    if (moved)
      await auditRecorded.publish(
        systemAuditMessage(previous.tenantId, "Assistant chat channel", {
          action: "assistant.channel_unlinked",
          scopePath: "academy",
          target: { type: "ai_channel", id: r.channel, label: null },
          changes: [
            { field: "link", after: previous.linkId, class: "internal" },
            { field: "links", after: moved, class: "internal" },
          ],
          reason: "The chat was linked in another academy",
        }),
      );
  }
  const linkId = newPublicId("aiChannelLink");
  const replaced = await withTenant(orm, { tenantID: c.tenantId }, async (em) => {
    // The partial unique indexes count every unrevoked row (an expired one too): revoke first.
    const n = await revokeFor(em, {
      tenantId: c.tenantId,
      channel: r.channel,
      hash: r.senderHash,
      userId: c.userId,
      at,
      reason: "relinked",
    });
    em.create(AssistantChannelLinkRow, {
      id: linkId,
      tenantId: c.tenantId,
      userId: c.userId,
      channel: r.channel,
      senderHash: r.senderHash,
      senderHint: r.senderHint,
      verifiedAt: at,
      createdAt: at,
      expiresAt: new Date(linkExpiresAt(now)),
      lastUsedAt: at,
      steppedUpAt: c.steppedUp ? at : null,
      revokedAt: null,
      revokedReason: null,
    });
    await em.flush();
    await pruneRoutes(em, c.tenantId);
    await setRoute(em, {
      channel: r.channel,
      hash: r.senderHash,
      tenantId: c.tenantId,
      linkId,
      at,
    });
    await rememberTenant(em, c.tenantId);
    return n;
  });
  await auditRecorded.publish(
    systemAuditMessage(c.tenantId, "Assistant chat channel", {
      action: "assistant.channel_linked",
      scopePath: "academy",
      target: { type: "ai_channel", id: r.channel, label: null },
      changes: [
        { field: "link", after: linkId, class: "internal" },
        { field: "member", after: c.userId, class: "internal" },
        { field: "replaced", after: replaced, class: "internal" },
      ],
      reason,
    }),
  );
  return linkId;
}

/**
 * A code typed by an unlinked sender: one try counted for the sender (atomic, fails closed), then
 * the request's own checks. Only the message that takes the request (atomically) links; every other
 * outcome is a miss, answered like an unknown sender.
 */
async function tryCode(
  channel: AssistantChannel,
  hash: string,
  code: string,
  now: number,
): Promise<boolean> {
  const attempt = await takeAttempt(linkCounter, LINK_CODE_LIMIT, `${channel}:${hash}`, now);
  if (!attempt.allowed) return false;
  const r = await pendingFor(channel, hash);
  const check = checkCode(r, code, now);
  if (!check.ok) {
    if (r) await updatePending(channel, hash, check.next);
    return false;
  }
  const taken = r ? await takePending(channel, hash, r.id) : null;
  if (!taken || taken.confirm?.codeHash !== check.confirm.codeHash) return false;
  await attempt.refund();
  return (await completeLink(taken, check.confirm, now)) !== null;
}

/**
 * The one reply to a sender with no live link. The right code typed back links the chat; anything
 * else (any text, a wrong, expired, burned or replayed code) gets a fresh sign-in link, or the one
 * "wait" line once the sender's links or code tries for the hour are used. Never a word about an
 * account, an academy or a person.
 */
export async function linkReply(
  channel: AssistantChannel,
  senderId: string,
  text: string | null,
  locale: ReplyLocale,
  now = linkReads.now(),
): Promise<UnlinkedReply> {
  const hash = senderHash(channel, senderId);
  if (!hash) return { text: LINK_WAIT[locale], outcome: "unlinked" };
  const code = typedLinkCode(text);
  if (code && (await tryCode(channel, hash, code, now)))
    return { text: LINKED[locale], outcome: "linked" };
  return { text: await freshLinkText(channel, senderId, hash, locale, now), outcome: "unlinked" };
}

/**
 * ACA-2748: a chat sends a start code (a WhatsApp or Telegram connect button's deeplink). Caught
 * before the brain reads the message, linked chat or not, so a code never reaches the model: the
 * first chat to send a live code claims it and is told to confirm in the app (WhatsApp: only the
 * member's verified phone); any other code gets the one fixed miss line, or the "wait" line once
 * the sender's tries for the hour are used. Null when the message carries no start code.
 */
export async function startReply(
  channel: AssistantChannel,
  senderId: string,
  text: string,
  locale: ReplyLocale,
  now = linkReads.now(),
): Promise<string | null> {
  const token = startTokenIn(text);
  if (token === null) return null;
  const hash = senderHash(channel, senderId);
  if (!hash) return CHAT_START_MISSED[locale];
  const attempt = await takeAttempt(linkCounter, LINK_CODE_LIMIT, `${channel}:${hash}`, now);
  if (!attempt.allowed) return LINK_WAIT[locale];
  const claimed = claimStart(await startByToken(token), {
    channel,
    senderHash: hash,
    senderHint: senderHint(channel, senderId),
    now,
  });
  if (!claimed || !(await firstClaim(token)) || !(await saveClaim(claimed)))
    return CHAT_START_MISSED[locale];
  await attempt.refund();
  return CHAT_START_CLAIMED[locale];
}

/** A sender's live link as the brain sees it, with the linked person's read AuthData. */
export interface LinkedSender {
  tenantId: string;
  userId: string;
  /** The linked person's read-only AuthData in the link's academy (never a write session). */
  auth: Caller;
  caller: LinkedCaller;
}

/**
 * The sender's live link, the linked person and the brain's view of them, or null (no live,
 * verified link, or identity has no member for it). ACA-2738: the email channel builds its own
 * approval controls and resumes a question decided on the signed-in page from this.
 */
export async function resolveLinkedSender(
  channel: AssistantChannel,
  senderId: string,
): Promise<LinkedSender | null> {
  const found = await resolveLink(channel, senderId);
  if (!found) return null;
  const reader = await memberCaller(found, LINKED_MEMBER_PURPOSE);
  if (!reader) return null;
  return {
    tenantId: found.tenantId,
    userId: found.userId,
    auth: reader,
    caller: linkedCallerFor(channel, reader, found),
  };
}

/** The brain's ports for chat channels with linking (STOP / UNLINK, the link, the turn record). */
export function channelLinkPorts(): ChannelPorts {
  return {
    // STOP / UNLINK first; then a start code (ACA-2748), before the link or the model sees it.
    control: async (channel, senderId, text, locale) =>
      (await controlReply(channel, senderId, text)) ??
      (await startReply(channel, senderId, text, locale ?? "en")),
    resolve: async (channel, senderId) =>
      (await resolveLinkedSender(channel, senderId))?.caller ?? null,
    unlinked: (channel, senderId, text, locale) => linkReply(channel, senderId, text, locale),
    record: logTurn,
  };
}

// --- the person's side (signed in) ----------------------------------------------------------------

/** The pending link a token opens (any member may open it; it shows nothing of anyone else). */
async function openRequest(token: unknown, now: number): Promise<LinkRequest> {
  if (!tokenShaped(token)) throw NOT_FOUND();
  const r = await pendingByToken(token);
  if (!r || !requestOpen(r, now)) throw NOT_FOUND();
  return r;
}

async function liveLinkHere(
  a: Caller,
  channel: AssistantChannel,
  now: number,
): Promise<LinkRow | null> {
  const rows = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.find(AssistantChannelLinkRow, {
      tenantId: a.tenantID,
      userId: a.userID,
      channel,
      revokedAt: null,
    }),
  );
  return (
    rows.find((r) =>
      linkLive(
        {
          channel,
          verifiedAt: r.verifiedAt ? r.verifiedAt.getTime() : null,
          expiresAt: r.expiresAt.getTime(),
          revokedAt: null,
        },
        now,
      ),
    ) ?? null
  );
}

export const viewChannelLinkRequest = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/channel-links/requests/view",
    sensitive: true,
  },
  async (req: ChannelLinkTokenRequest): Promise<ChannelLinkRequestView> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const now = linkReads.now();
      const r = await openRequest(req.token, now);
      const [ceiling, eligible, phone, live, policy] = await Promise.all([
        academyCeiling(a),
        personEligible(a),
        phoneCheckFor(a, r),
        liveLinkHere(a, r.channel, now),
        // ACA-2744: the academy's AI policy (the channel on, a role that may connect); a policy
        // that can't be read closes it. Shown as `channel_off`: no new word on the wire.
        policyConnectRefusal(a, r.channel).catch(() => "channel_off" as const),
      ]);
      const why = mayGrant(ceiling, r.channel, eligible);
      return {
        channel: r.channel,
        senderHint: r.senderHint,
        academyId: a.tenantID,
        available: why === null && policy === null,
        closedReason: closedReasonOf(why) ?? (policy ? "channel_off" : null),
        phone,
        replaces: live !== null && live.senderHash !== r.senderHash,
        expiresAt: new Date(r.expiresAt).toISOString(),
      };
    }),
);

/** The member's verified phone (phone channels only read identity; never logged or returned). */
async function verifiedPhoneOf(a: AuthData, channel: AssistantChannel): Promise<string | null> {
  if (!isPhoneChannel(channel)) return null;
  return linkReads.verifiedPhone(a).catch(() => null);
}

/**
 * ACA-2735: the number a proactive WhatsApp message (the brief) may go to for the caller in the
 * session's academy: their VERIFIED phone, and only while it is the number of their live WhatsApp
 * link here (hashes compared; a changed phone sends nothing). E.164, or null. Never logged.
 */
export async function linkedWhatsAppNumber(a: Caller): Promise<string | null> {
  const [phone, live] = await Promise.all([
    verifiedPhoneOf(a, "whatsapp"),
    liveLinkHere(a, "whatsapp", Date.now()),
  ]);
  if (!phone || !live) return null;
  const hash = senderHash("whatsapp", phone);
  if (!hash || hash !== live.senderHash) return null;
  const digits = phone.replace(/\D/g, "");
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

/** The phone check for a request (phone channels only read identity). */
async function phoneCheckFor(a: AuthData, r: LinkRequest): Promise<PhoneCheck> {
  if (phoneCheck(r.channel, r.senderHash, null) === "not_needed") return "not_needed";
  return phoneCheck(r.channel, r.senderHash, await verifiedPhoneOf(a, r.channel));
}

export const confirmChannelLinkRequest = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/channel-links/requests/confirm",
    sensitive: true,
  },
  async (req: ChannelLinkTokenRequest): Promise<ChannelLinkCode> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const now = linkReads.now();
      await hit(linkCounter, LINK_CONFIRM_LIMIT, a.userID, now, true);
      const r = await openRequest(req.token, now);
      refuseClosed(mayGrant(await academyCeiling(a), r.channel, await personEligible(a)));
      // ACA-2744: linking a chat is connecting it; the academy's AI policy is read now.
      await assertPolicyConnect(a, r.channel);
      const phone = await phoneCheckFor(a, r);
      if (phone === "unverified") throw PHONE_UNVERIFIED();
      if (phone === "mismatch") throw PHONE_MISMATCH();
      const code = newLinkCode();
      const next = confirmRequest(r, {
        tenantId: a.tenantID,
        userId: a.userID,
        code,
        steppedUp: hasFreshSecondFactor(a, now),
        now,
      });
      await savePending(next, r);
      const expiresAt = next.confirm ? next.confirm.codeExpiresAt : now;
      return { code, expiresAt: new Date(expiresAt).toISOString(), academyId: a.tenantID };
    }),
);

/**
 * The caller's own live links in the session's academy. ACA-3108: the query itself names the
 * owner (the session's user) and the academy (the session's tenant, from AuthData), on top of RLS:
 * another member's or another academy's link is never read, so it can't be listed.
 */
async function linksView(a: Caller, now: number): Promise<ChannelLinks> {
  const rows = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.find(
      AssistantChannelLinkRow,
      { tenantId: a.tenantID, userId: a.userID, revokedAt: null },
      { orderBy: { createdAt: "desc" } },
    ),
  );
  const links: ChannelLinkWire[] = [];
  for (const r of rows) {
    if (!isAssistantChannel(r.channel) || !r.verifiedAt || r.expiresAt.getTime() <= now) continue;
    links.push({
      id: r.id,
      channel: r.channel,
      hint: r.senderHint,
      linkedAt: r.verifiedAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      lastUsedAt: iso(r.lastUsedAt),
      steppedUpAt: iso(r.steppedUpAt),
    });
  }
  return { links };
}

export const channelLinks = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/channel-links" },
  async (): Promise<ChannelLinks> =>
    guard(async () => {
      const a = tenantCaller();
      return linksView(a, linkReads.now());
    }),
);

export const revokeChannelLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/assistant/channel-links/:id",
  },
  async (req: { id: string }): Promise<ChannelLinks> =>
    guard(async () => {
      const a = tenantCaller();
      if (!tryFromPublicId("aiChannelLink", req.id)) throw NOT_FOUND();
      const now = linkReads.now();
      const at = new Date(now);
      const out = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
        const link = await em.findOne(AssistantChannelLinkRow, {
          id: req.id,
          tenantId: a.tenantID,
          userId: a.userID,
          revokedAt: null,
        });
        if (!link || !isAssistantChannel(link.channel)) return null;
        // Revoking a link is unlinking its channel: the link and its route go, the consent too.
        return {
          channel: link.channel,
          ...(await unlinkIn(em, {
            tenantId: a.tenantID,
            userId: a.userID,
            channel: link.channel,
            source: "unlink",
            at,
          })),
        };
      });
      if (!out) throw NOT_FOUND();
      await recordAudit(a, a.tenantID, {
        action: "assistant.channel_unlinked",
        scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
        target: { type: "ai_channel", id: out.channel, label: null },
        changes: [
          { field: "link", after: req.id, class: "internal" },
          { field: "links", after: out.links, class: "internal" },
          ...(out.withdrew
            ? [{ field: "consent", before: "on", after: "off", class: "internal" }]
            : []),
        ],
      });
      return linksView(a, now);
    }),
);

export const moveChannelLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/channel-links/move-here/:channel",
  },
  async (req: { channel: string }): Promise<ChannelLinks> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const channel = chatChannelOf(req.channel);
      refuseClosed(mayGrant(await academyCeiling(a), channel, await personEligible(a)));
      // ACA-2744: the academy's AI policy for this academy (the one the link moves into).
      await assertPolicyConnect(a, channel);
      const now = linkReads.now();
      const at = new Date(now);
      const orm = await getOrm();
      // The caller's own live link for this channel in another of their academies; else not_found.
      let source: { tenantId: string; row: LinkRow } | null = null;
      for (const tenantID of await knownTenantIds()) {
        if (tenantID === a.tenantID) continue;
        const row = await withTenant(orm, { tenantID }, async (em) => {
          const rows = await em.find(AssistantChannelLinkRow, {
            tenantId: tenantID,
            userId: a.userID,
            channel,
            revokedAt: null,
          });
          return rows.find((r) => r.verifiedAt !== null && r.expiresAt.getTime() > now) ?? null;
        });
        if (row) {
          source = { tenantId: tenantID, row };
          break;
        }
      }
      if (!source) throw NOT_FOUND();
      const from = source;
      const verifiedAt = from.row.verifiedAt ?? at;
      await withTenant(orm, { tenantID: from.tenantId }, async (em) => {
        await revokeFor(em, {
          tenantId: from.tenantId,
          channel,
          hash: from.row.senderHash,
          userId: null,
          at,
          reason: "moved",
        });
        await pruneRoutes(em, from.tenantId);
      });
      const linkId = newPublicId("aiChannelLink");
      await withTenant(orm, { tenantID: a.tenantID }, async (em) => {
        await revokeFor(em, {
          tenantId: a.tenantID,
          channel,
          hash: from.row.senderHash,
          userId: a.userID,
          at,
          reason: "relinked",
        });
        // The same proof, the same 90 days: a move never extends a link.
        em.create(AssistantChannelLinkRow, {
          id: linkId,
          tenantId: a.tenantID,
          userId: a.userID,
          channel,
          senderHash: from.row.senderHash,
          senderHint: from.row.senderHint,
          verifiedAt,
          createdAt: at,
          expiresAt: from.row.expiresAt,
          lastUsedAt: at,
          steppedUpAt: null,
          revokedAt: null,
          revokedReason: null,
        });
        await em.flush();
        await pruneRoutes(em, a.tenantID);
        await setRoute(em, {
          channel,
          hash: from.row.senderHash,
          tenantId: a.tenantID,
          linkId,
          at,
        });
        await rememberTenant(em, a.tenantID);
      });
      await auditRecorded.publish(
        systemAuditMessage(from.tenantId, "Assistant chat channel", {
          action: "assistant.channel_link_moved",
          scopePath: "academy",
          target: { type: "ai_channel", id: channel, label: null },
          changes: [
            { field: "link", after: from.row.id, class: "internal" },
            { field: "member", after: a.userID, class: "internal" },
          ],
          reason: "The member moved the chat to another of their academies",
        }),
      );
      await recordAudit(a, a.tenantID, {
        action: "assistant.channel_link_moved",
        scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
        target: { type: "ai_channel", id: channel, label: null },
        changes: [{ field: "link", after: linkId, class: "internal" }],
      });
      return linksView(a, now);
    }),
);

/** The caller's own pending step-up for a token, or not_found (unknown, expired, someone else's). */
async function openStepUp(a: Caller, token: unknown, now: number) {
  if (!tokenShaped(token)) throw NOT_FOUND();
  const r = await stepUpByToken(token);
  if (!r || r.expiresAt <= now || r.userId !== a.userID) throw NOT_FOUND();
  return r;
}

export const viewChannelStepUp = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/channel-links/step-up/view",
    sensitive: true,
  },
  async (req: ChannelLinkTokenRequest): Promise<ChannelStepUpView> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const now = linkReads.now();
      const r = await openStepUp(a, req.token, now);
      return {
        channel: r.channel,
        academyId: r.tenantId,
        sameAcademy: r.tenantId === a.tenantID,
        fresh: hasFreshSecondFactor(a, now),
        expiresAt: new Date(r.expiresAt).toISOString(),
      };
    }),
);

export const confirmChannelStepUp = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/channel-links/step-up/confirm",
    sensitive: true,
  },
  async (req: ChannelLinkTokenRequest): Promise<ChannelStepUpDone> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const now = linkReads.now();
      const r = await openStepUp(a, req.token, now);
      if (r.tenantId !== a.tenantID)
        throw coded.failedPrecondition(
          "assistant_channel_link_other_academy",
          "Switch to the academy this chat is linked in first",
        );
      requireFreshSecondFactor(a);
      // Single use: only the request that takes the token steps up.
      const taken = await takeStepUp(req.token);
      if (!taken || taken.linkId !== r.linkId) throw NOT_FOUND();
      const at = new Date(now);
      const n = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
        em.nativeUpdate(
          AssistantChannelLinkRow,
          { id: r.linkId, tenantId: a.tenantID, userId: a.userID, revokedAt: null },
          { steppedUpAt: at, lastUsedAt: at },
        ),
      );
      if (!n) throw NOT_FOUND();
      await recordAudit(a, a.tenantID, {
        action: "assistant.channel_stepped_up",
        scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
        target: { type: "ai_channel", id: r.channel, label: null },
        changes: [{ field: "link", after: r.linkId, class: "internal" }],
      });
      return { steppedUpAt: at.toISOString() };
    }),
);

// --- app-started links: the WhatsApp and Telegram connect buttons (ACA-2748) ---------------------

/**
 * The WhatsApp and Telegram buttons for the caller in the session's academy (`aiConnectOptions`):
 * a channel shows only when this environment has its bot or number, the academy's AI and the
 * channel's flag are on, the person may use AI (`mayGrant`) and the academy's AI policy (ACA-2744)
 * lets the channel and a role of theirs through. Every read that fails hides that channel.
 */
export async function chatStartOptionsFor(
  a: Caller,
  now = linkReads.now(),
): Promise<AiChatStartOption[]> {
  const cfg = linkReads.chatStartConfig();
  if (!CHAT_START_CHANNELS.some((c) => chatStartConfigured(c, cfg))) return [];
  const [ceiling, eligible] = await Promise.all([
    academyCeiling(a),
    personEligible(a).catch(() => false),
  ]);
  const facts: ChatStartFacts[] = [];
  for (const channel of CHAT_START_CHANNELS) {
    const configured = chatStartConfigured(channel, cfg);
    const mayLink = configured && mayGrant(ceiling, channel, eligible) === null;
    const policyOpen =
      mayLink &&
      (await policyConnectRefusal(a, channel).catch(() => "channel_off" as const)) === null;
    const open = configured && mayLink && policyOpen;
    facts.push({
      channel,
      configured,
      mayLink,
      policyOpen,
      phoneVerified: open && (await verifiedPhoneOf(a, channel)) !== null,
      linked: open && (await liveLinkHere(a, channel, now).catch(() => null)) !== null,
    });
  }
  return chatStartOptions(facts);
}

/** The checks every start and confirm makes again (the academy, the channel, the person, the policy). */
async function refuseStartClosed(a: Caller, channel: ChatStartChannel): Promise<void> {
  refuseClosed(mayGrant(await academyCeiling(a), channel, await personEligible(a)));
  await assertPolicyConnect(a, channel);
}

export const startChannelLink = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/channel-links/starts",
    sensitive: true,
  },
  async (req: ChatStartRequest): Promise<ChatStartWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const channel = startChannelOf(req.channel);
      const now = linkReads.now();
      await hit(linkCounter, LINK_CONFIRM_LIMIT, a.userID, now, true);
      await refuseStartClosed(a, channel);
      const cfg = linkReads.chatStartConfig();
      if (!chatStartConfigured(channel, cfg)) throw START_UNAVAILABLE();
      // WhatsApp: bound to the member's verified phone now, so only that number can claim it.
      const phone = await verifiedPhoneOf(a, channel);
      const phoneHash = phone ? senderHash(channel, phone) : null;
      if (isPhoneChannel(channel) && !phoneHash) throw PHONE_UNVERIFIED();
      const token = newStartToken();
      const url = chatStartUrl(channel, cfg, token, channelLocale(req.locale));
      if (!url) throw START_UNAVAILABLE();
      const start = issueStart({
        channel,
        tenantId: a.tenantID,
        userId: a.userID,
        tokenHash: tokenHash(token),
        phoneHash,
        steppedUp: hasFreshSecondFactor(a, now),
        now,
      });
      await saveStart(start);
      return {
        channel,
        url,
        expiresAt: new Date(start.expiresAt).toISOString(),
        academyId: a.tenantID,
      };
    }),
);

export const channelLinkStart = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/channel-links/starts/:channel",
  },
  async (req: { channel: string }): Promise<ChatStartStatus> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const channel = startChannelOf(req.channel);
      const now = linkReads.now();
      const mine = await startFor(a.userID, channel);
      // A start made in another academy is not this session's (switching academies starts again).
      const s = mine && mine.tenantId === a.tenantID ? mine : null;
      const state = startState(s, now);
      const claim = state === "claimed" ? (s?.claim ?? null) : null;
      const live = claim ? await liveLinkHere(a, channel, now) : null;
      return {
        channel,
        state,
        chatHint: claim ? claim.senderHint : null,
        replaces: claim !== null && live !== null && live.senderHash !== claim.senderHash,
        expiresAt: s && state !== "none" ? new Date(s.expiresAt).toISOString() : null,
      };
    }),
);

export const confirmChannelLinkStart = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/channel-links/starts/:channel/confirm",
  },
  async (req: { channel: string }): Promise<ChannelLinks> =>
    guard(async () => {
      const a = tenantCaller();
      refuseActing(a);
      const channel = startChannelOf(req.channel);
      const now = linkReads.now();
      await hit(linkCounter, LINK_CONFIRM_LIMIT, a.userID, now, true);
      const seen = await startFor(a.userID, channel);
      if (!seen || seen.tenantId !== a.tenantID || startState(seen, now) !== "claimed")
        throw START_NOT_FOUND();
      await refuseStartClosed(a, channel);
      // Single use: only the request that takes the start links its chat.
      const taken = await takeStart(a.userID, channel);
      const claim = taken?.claim;
      if (!taken || !claim || taken.id !== seen.id || claim.senderHash !== seen.claim?.senderHash)
        throw START_NOT_FOUND();
      const r: LinkRequest = {
        id: taken.id,
        channel,
        senderHash: claim.senderHash,
        senderHint: claim.senderHint,
        tokenHash: taken.tokenHash,
        createdAt: taken.createdAt,
        expiresAt: taken.expiresAt,
        confirm: null,
      };
      // WhatsApp: the claiming number is still the member's verified phone, read again now.
      if (isPhoneChannel(channel) && (await phoneCheckFor(a, r)) !== "match")
        throw PHONE_MISMATCH();
      const linkId = await completeLink(
        r,
        {
          tenantId: a.tenantID,
          userId: a.userID,
          codeHash: "",
          codeExpiresAt: taken.expiresAt,
          attempts: 0,
          steppedUp: taken.steppedUp || hasFreshSecondFactor(a, now),
        },
        now,
        "Linked after the member started it in the app and confirmed the chat",
      );
      if (!linkId) throw START_NOT_FOUND();
      return linksView(a, now);
    }),
);
