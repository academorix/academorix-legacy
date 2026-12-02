import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { ErrorCode } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { InferEntity } from "@mikro-orm/core";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { ai, config, iam, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { systemAuditMessage } from "../../../../../../platform/service-kit/system-audit";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  grantChanged,
  type GrantChangedV1,
} from "../../../../../../platform/iam/src/modules/grants/events/events.event";
import { aiAllowedAthletes } from "./ai-consent.function";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { takeAiLimit } from "./limits";
import { pruneRoutes } from "./channels/link-routes";
import {
  CHANNEL_CONSENT_TEXT_VERSION,
  CHANNEL_FLAG,
  CHANNEL_REFUSAL_CODE,
  CHANNEL_REFUSAL_MESSAGE,
  CONSENT_CHANNELS,
  CONTROL_REPLY,
  channelControl,
  channelGate,
  childrenForChannel,
  currentConsent,
  isConsentChannel,
  isConsentSource,
  linkLive,
  linkedAndConsented,
  mayGrant,
  senderHash,
  type AcademyCeiling,
  type ChannelConsentRecord,
  type ChannelControl,
  type ChannelRefusal,
  type ConsentChannel,
  type ConsentSource,
  type StoredChannelLink,
} from "./consent-channels-rule";
import {
  AssistantChannelConsentRow,
  AssistantChannelLinkRow,
  AssistantConnectorGrantRow,
} from "../../../database/entities/entities";
import { callerIsMinorAthlete } from "./minors.function";
import { getOrm } from "../../../database/orm";
import type { AiLimitVerdict } from "./policy/limits-rule";
import { residencyFor } from "./policy/residency-api";
import {
  POLICY_CHANNEL_OFF,
  POLICY_ROLE_CANNOT_CONNECT,
  type ChatPolicyRefusal,
} from "./policy/rules";
import { policyChatGate } from "./policy/store";
import { isAssistantChannel } from "./residency";
import { retentionWindowDays } from "../../data_lifecycle/services/retention-window.service";
import { aiRoleExcluded } from "./role-rule.function";
import type { AssistantChannel } from "./security/channel-rules";

/*
 * Consent per assistant channel, STOP and unlink, and erasure of channel links (ACA-2755, threat
 * CN). The rules are consent-channels-rule.ts; this file reads their inputs and acts on them.
 *
 *   GET    /assistant/ai/channel-consents                 the caller's switches in this academy:
 *                                                         WhatsApp, Telegram, email, Apple and the
 *                                                         morning brief, each with whether the
 *                                                         academy allows it, the current answer and
 *                                                         when it was recorded, and the link hint
 *   PUT    /assistant/ai/channel-consents/:channel        switch one on (only under the academy's
 *                                                         ceiling, only for a member AI is for) or
 *                                                         off (always); a consent record each time
 *   DELETE /assistant/ai/channel-consents/:channel/link   unlink a chat channel: every live link of
 *                                                         the caller there is revoked and the
 *                                                         channel's consent withdrawn (always)
 *
 * For the channel adapters and the morning brief (same service):
 *   applyChannelControl   an exact STOP / UNLINK from a sender withdraws (and unlinks) in every
 *                         academy that sender is linked to; one reply whatever was found
 *   channelDelivery       THE gate before anything goes to (or is answered on) a channel: the
 *                         academy's ceiling, the person, the link, the consent, the brief, the
 *                         children (guardian AI consent, the rest counted), then residency
 *   recordOwnBriefConsent the morning brief's own switch and opt-out page (ACA-2736) record the
 *                         `morning_brief` consent here; `briefConsentOn` is the runner's read
 *   readyChannels         the chat channels the caller has a live, verified link on AND a
 *                         current yes for (what the morning brief may offer)
 *
 * The academy and the person are the session's (AGENTS.md rule 10): no endpoint takes a tenant or
 * a user id, and every read and write runs under RLS for the session's tenant. Consent records are
 * never edited (an UPDATE is refused by the database); a yes is only ever written by the person's
 * own press: this PUT, or the morning brief's own switch (brief/api.ts, `recordOwnBriefConsent`).
 * Every change is audited with the channel and on / off only.
 *
 * Erasure: links and consent records go with the member's account (member-erasure.ts), with the
 * academy (tenant erasure: both are tenant-owned tables) and with the member leaving the academy
 * (`onGrantRevoked`, with their connector grants). Revoked or expired links are purged after the
 * connector window (30 days). Channel transcripts: thread-retention.ts (90 days at most). A link's
 * route (ACA-2718, channels/link-routes.ts) goes whenever its link stops being live here: unlink,
 * STOP's UNLINK, the member leaving, the purge.
 */

const DAY = 86_400_000;

type Caller = AuthData & { tenantID: string };
type ConsentRow = InferEntity<typeof AssistantChannelConsentRow>;
type LinkRow = InferEntity<typeof AssistantChannelLinkRow>;

/**
 * A switch on the wire: the same five as `ConsentChannel` (consent-channels-rule.ts), spelled out
 * here so the generated client keeps it in `assistant`.
 */
export type AiConsentChannelWire = "whatsapp" | "telegram" | "email" | "apple" | "morning_brief";

export interface AiChannelConsentWire {
  channel: AiConsentChannelWire;
  /** The academy lets this be on now: its AI switch and the channel's ceiling. */
  available: boolean;
  /** The member's current answer (no record = off). */
  on: boolean;
  /** When the current answer was recorded; null = never answered. */
  recordedAt: string | null;
  /** How the current answer came about; null = never answered. */
  source: ConsentSource | null;
  /** A chat channel: a live verified link exists. Null for the morning brief. */
  linked: boolean | null;
  /** The linked sender's last four characters, for the member to recognise it; else null. */
  linkHint: string | null;
}

export interface AiChannelConsents {
  channels: AiChannelConsentWire[];
  /** The academy's AI switch. */
  academyAiOn: boolean;
  /** Academorix AI is for this member (not an athlete under 18, not a role without AI). */
  eligible: boolean;
}

export interface SetAiChannelConsentRequest {
  channel: string;
  idempotencyKey: string;
  on: boolean;
}

/**
 * The live reads, behind one object so the Encore tests can stand in for one of them with
 * `vi.spyOn(consentReads, "aiOn")`; production code never replaces them.
 */
export const consentReads = {
  /** The academy's AI switch for the caller's academy. */
  aiOn: async (a: AuthData): Promise<boolean> => (await ai.availability({ authData: a })).on,
  /** The platform kill switch `ai.engine` (ACA-2746): asked only once `aiOn` answered off. */
  platformOn: async (a: AuthData): Promise<boolean> =>
    (await ai.availability({ authData: a })).reason !== "platform_off",
  /** One flag for the caller's academy. */
  flagOn: async (a: AuthData, key: string): Promise<boolean> =>
    (await config.capabilityFlag({ key }, { authData: a })).on,
  /** Whether the person is still an active member of the academy (any role grant in it). */
  stillMember: async (tenantId: string, userId: string): Promise<boolean> => {
    const as = { authData: authAs({ tenantID: tenantId, name: "Assistant" }) };
    const root = await tenancy.rootScope(as);
    const holders = await iam.pathHolders({ scopePath: root.path }, as);
    return holders.holders.some((h) => h.userId === userId);
  },
};

/** The academy's ceiling for the caller: each read that fails counts as off (fail closed). */
export async function academyCeiling(a: AuthData): Promise<AcademyCeiling> {
  const flag = (c: ConsentChannel) => consentReads.flagOn(a, CHANNEL_FLAG[c]).catch(() => false);
  const [aiOn, whatsapp, telegram, email, apple, morningBrief] = await Promise.all([
    consentReads.aiOn(a).catch(() => false),
    flag("whatsapp"),
    flag("telegram"),
    flag("email"),
    flag("apple"),
    flag("morning_brief"),
  ]);
  // With AI on the platform's switch is on too; off, the platform's off answers first (ACA-2746).
  const platformOn = aiOn ? true : await consentReads.platformOn(a).catch(() => false);
  return {
    platformOn,
    aiOn,
    channels: { whatsapp, telegram, email, apple, morning_brief: morningBrief },
  };
}

/** Whether AI is for this member: no role without AI, no athlete under 18 (unreadable = under 18). */
export async function personEligible(a: AuthData): Promise<boolean> {
  if (aiRoleExcluded(a.grants)) return false;
  return !(await callerIsMinorAthlete(a).catch(() => true));
}

const recordOf = (r: ConsentRow): ChannelConsentRecord | null =>
  isConsentChannel(r.channel) && isConsentSource(r.source)
    ? {
        channel: r.channel,
        granted: r.granted,
        source: r.source,
        recordedAt: r.recordedAt.getTime(),
      }
    : null;

const linkOf = (r: LinkRow): StoredChannelLink | null =>
  isAssistantChannel(r.channel)
    ? {
        channel: r.channel,
        verifiedAt: r.verifiedAt ? r.verifiedAt.getTime() : null,
        expiresAt: r.expiresAt.getTime(),
        revokedAt: r.revokedAt ? r.revokedAt.getTime() : null,
      }
    : null;

const present = <T>(v: T | null): v is T => v !== null;

/**
 * The person's consent records in this academy. ACA-3108: the query names the academy and the
 * person, on top of RLS (the em's tenant), so another academy's or member's records are never read.
 */
async function recordsIn(
  em: EntityManager,
  tenantId: string,
  userId: string,
): Promise<ChannelConsentRecord[]> {
  const rows = await em.find(
    AssistantChannelConsentRow,
    { tenantId, userId },
    { orderBy: { recordedAt: "asc" } },
  );
  return rows.map(recordOf).filter(present);
}

/** Visit-list for erasure and for STOP: every academy this service holds rows for. */
export async function rememberTenant(em: EntityManager, tenantId: string): Promise<void> {
  await em.execute(
    "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
    [fromPublicId("tenant", tenantId)],
  );
}

/** Append one consent record (never an update: the table refuses one). */
function appendConsent(
  em: EntityManager,
  r: {
    tenantId: string;
    userId: string;
    channel: ConsentChannel;
    granted: boolean;
    source: ConsentSource;
    actorId: string | null;
    at: Date;
  },
): void {
  em.create(AssistantChannelConsentRow, {
    id: newPublicId("aiChannelConsent"),
    tenantId: r.tenantId,
    userId: r.userId,
    channel: r.channel,
    granted: r.granted,
    source: r.source,
    actorId: r.actorId,
    // A yes names the consent text it was given against; a no names none.
    textVersion: r.granted ? CHANNEL_CONSENT_TEXT_VERSION : null,
    recordedAt: r.at,
  });
}

const scopePath = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

const onOff = (v: boolean) => (v ? "on" : "off");

function consentChannelOf(raw: string | undefined): ConsentChannel {
  const c = (raw ?? "").trim().toLowerCase();
  if (!isConsentChannel(c))
    throw coded.invalidArgument(
      "invalid_input",
      "channel is whatsapp, telegram, email, apple or morning_brief",
    );
  return c;
}

function chatChannelOf(raw: string | undefined): AssistantChannel {
  const c = (raw ?? "").trim().toLowerCase();
  if (!isAssistantChannel(c))
    throw coded.invalidArgument("invalid_input", "channel is whatsapp, telegram, email or apple");
  return c;
}

/** The caller's switches in this academy. */
async function view(a: Caller, now = new Date()): Promise<AiChannelConsents> {
  const [ceiling, eligible, state] = await Promise.all([
    academyCeiling(a),
    personEligible(a),
    withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => ({
      records: await recordsIn(em, a.tenantID, a.userID),
      links: await em.find(AssistantChannelLinkRow, {
        tenantId: a.tenantID,
        userId: a.userID,
        revokedAt: null,
      }),
    })),
  ]);
  const channels = CONSENT_CHANNELS.map((channel): AiChannelConsentWire => {
    const current = currentConsent(state.records, channel);
    const live =
      channel === "morning_brief"
        ? []
        : state.links.filter((l) => {
            const s = linkOf(l);
            return s !== null && s.channel === channel && linkLive(s, now.getTime());
          });
    return {
      channel,
      available: mayGrant(ceiling, channel, eligible) === null,
      on: current?.granted === true,
      recordedAt: current ? new Date(current.recordedAt).toISOString() : null,
      source: current ? current.source : null,
      linked: channel === "morning_brief" ? null : live.length > 0,
      linkHint: live[0]?.senderHint ?? null,
    };
  });
  return { channels, academyAiOn: ceiling.aiOn, eligible };
}

export const aiChannelConsents = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/ai/channel-consents",
  },
  async (): Promise<AiChannelConsents> =>
    guard(async () => {
      const a = tenantCaller();
      return view(a);
    }),
);

export const setAiChannelConsent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/assistant/ai/channel-consents/:channel",
  },
  async (req: SetAiChannelConsentRequest): Promise<AiChannelConsents> =>
    guard(async () => {
      const a = tenantCaller();
      const channel = consentChannelOf(req.channel);
      if (typeof req.on !== "boolean")
        throw coded.invalidArgument("invalid_input", "on is true or false");
      // A yes only under the academy's ceiling and for a member AI is for; a no always.
      if (req.on) {
        const why = mayGrant(await academyCeiling(a), channel, await personEligible(a));
        if (why)
          throw coded.failedPrecondition(CHANNEL_REFUSAL_CODE[why], CHANNEL_REFUSAL_MESSAGE[why]);
      }
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `channelConsent:${channel}`,
          key: req.idempotencyKey,
        },
        async () => {
          const at = new Date();
          const before = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
            const was =
              currentConsent(await recordsIn(em, a.tenantID, a.userID), channel)?.granted === true;
            if (was === req.on) return null;
            appendConsent(em, {
              tenantId: a.tenantID,
              userId: a.userID,
              channel,
              granted: req.on,
              source: "settings",
              actorId: a.userID,
              at,
            });
            await rememberTenant(em, a.tenantID);
            await em.flush();
            return { was };
          });
          if (before)
            await recordAudit(a, a.tenantID, {
              action: "assistant.channel_consent_changed",
              scopePath: scopePath(a),
              target: { type: "ai_channel", id: channel, label: null },
              changes: [
                {
                  field: "consent",
                  before: onOff(before.was),
                  after: onOff(req.on),
                  class: "internal",
                },
                { field: "source", after: "settings", class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return { channel };
        },
      );
      return view(a);
    }),
);

/**
 * Revoke a person's live links in one channel and withdraw that channel's consent; the links'
 * routes go with them (ACA-2718, channels/link-routes.ts).
 */
export async function unlinkIn(
  em: EntityManager,
  x: {
    tenantId: string;
    userId: string;
    channel: AssistantChannel;
    source: ConsentSource;
    at: Date;
  },
): Promise<{ links: number; withdrew: boolean }> {
  const links = await em.find(AssistantChannelLinkRow, {
    tenantId: x.tenantId,
    userId: x.userId,
    channel: x.channel,
    revokedAt: null,
  });
  for (const l of links) {
    l.revokedAt = x.at;
    l.revokedReason = "unlink";
  }
  const withdrew =
    currentConsent(await recordsIn(em, x.tenantId, x.userId), x.channel)?.granted === true;
  if (withdrew)
    appendConsent(em, {
      tenantId: x.tenantId,
      userId: x.userId,
      channel: x.channel,
      granted: false,
      source: x.source,
      actorId: x.userId,
      at: x.at,
    });
  await em.flush();
  await pruneRoutes(em, x.tenantId);
  return { links: links.length, withdrew };
}

export const unlinkAiChannel = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/assistant/ai/channel-consents/:channel/link",
  },
  async (req: { channel: string }): Promise<AiChannelConsents> =>
    guard(async () => {
      const a = tenantCaller();
      const channel = chatChannelOf(req.channel);
      const at = new Date();
      // Never refused: not by a closed ceiling, a flag or a role. Unlinking is always the person's.
      const out = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
        unlinkIn(em, { tenantId: a.tenantID, userId: a.userID, channel, source: "unlink", at }),
      );
      if (out.links > 0 || out.withdrew)
        await recordAudit(a, a.tenantID, {
          action: "assistant.channel_unlinked",
          scopePath: scopePath(a),
          target: { type: "ai_channel", id: channel, label: null },
          changes: [
            { field: "links", after: out.links, class: "internal" },
            ...(out.withdrew
              ? [{ field: "consent", before: "on", after: "off", class: "internal" }]
              : []),
          ],
        });
      return view(a, at);
    }),
);

// --- STOP and UNLINK typed in a channel -------------------------------------------------------

export interface ChannelControlResult {
  control: ChannelControl;
  /** The one reply, the same whether or not the sender was linked anywhere. */
  reply: string;
  /** Academies in which something changed (for the adapter's log; never sent to the sender). */
  academies: number;
}

/** Every academy this service holds rows for (known_tenants), as public ids. */
export const knownTenantIds = async (): Promise<string[]> => {
  const rows = await (
    await getOrm()
  ).em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
};

/**
 * A message from a channel sender (after the adapter verified the provider's signature and the
 * replay window): when it is exactly STOP or UNLINK, withdraw the channel's consent of every
 * person linked to that sender, in every academy (and revoke the links for UNLINK). Returns null
 * for any other message (the adapter goes on). Fails closed toward stopping: a sender linked in
 * two academies is stopped in both. Throws when an academy could not be written, so the provider
 * retries and the withdrawal is never lost (a retry records nothing twice).
 */
export async function applyChannelControl(
  channel: AssistantChannel,
  senderId: string,
  text: string,
  at: Date = new Date(),
): Promise<ChannelControlResult | null> {
  const c = channelControl(text);
  if (!c) return null;
  const hash = senderHash(channel, senderId);
  let academies = 0;
  let failure: unknown = null;
  if (hash) {
    const orm = await getOrm();
    for (const tenantID of await knownTenantIds()) {
      try {
        const people = await withTenant(orm, { tenantID }, async (em) => {
          const links = await em.find(AssistantChannelLinkRow, {
            tenantId: tenantID,
            channel,
            senderHash: hash,
            revokedAt: null,
          });
          const changed: { userId: string; links: number; withdrew: boolean }[] = [];
          for (const userId of new Set(links.map((l) => l.userId))) {
            if (c.control === "unlink") {
              const r = await unlinkIn(em, {
                tenantId: tenantID,
                userId,
                channel,
                source: "unlink",
                at,
              });
              changed.push({ userId, ...r });
              continue;
            }
            const withdrew =
              currentConsent(await recordsIn(em, tenantID, userId), channel)?.granted === true;
            if (withdrew) {
              appendConsent(em, {
                tenantId: tenantID,
                userId,
                channel,
                granted: false,
                source: "stop_reply",
                actorId: userId,
                at,
              });
              await em.flush();
            }
            changed.push({ userId, links: 0, withdrew });
          }
          return changed.filter((p) => p.links > 0 || p.withdrew);
        });
        if (people.length) academies++;
        for (const p of people)
          await auditRecorded.publish(
            systemAuditMessage(tenantID, "Assistant chat channel", {
              action:
                c.control === "stop" ? "assistant.channel_stopped" : "assistant.channel_unlinked",
              scopePath: "academy",
              target: { type: "ai_channel", id: channel, label: null },
              changes: [
                { field: "member", after: p.userId, class: "internal" },
                { field: "links", after: p.links, class: "internal" },
                ...(p.withdrew
                  ? [{ field: "consent", before: "on", after: "off", class: "internal" }]
                  : []),
              ],
              reason:
                c.control === "stop" ? "STOP typed in the channel" : "UNLINK typed in the channel",
            }),
          );
      } catch (e) {
        logError("assistant channel control failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
        failure = e;
      }
    }
  }
  if (failure !== null) throw failure;
  return { control: c.control, reply: CONTROL_REPLY[c.control][c.locale], academies };
}

// --- the delivery gate ------------------------------------------------------------------------

export type ChannelResidencyCheck = (
  a: AuthData,
  channel: AssistantChannel,
  children: { sent: number; withoutConsent: number; academySwitchOn: boolean },
) => Promise<{ allowed: true } | { allowed: false; code: ErrorCode; message: string }>;

/** Stand-ins for the reads (tests); the live reads are used for anything left out. */
export interface ChannelDeliveryDeps {
  ceiling?: (a: AuthData) => Promise<AcademyCeiling>;
  eligible?: (a: AuthData) => Promise<boolean>;
  allowedAthletes?: (ids: readonly string[], a: AuthData) => Promise<Set<string>>;
  residency?: ChannelResidencyCheck;
  /** The call counters for the link and the academy (ACA-2746). */
  limit?: (a: AuthData & { tenantID: string }, linkId: string) => Promise<AiLimitVerdict>;
  /** The academy's AI policy for the channel (ACA-2744, `policyChatGate`). */
  policy?: (
    a: AuthData & { tenantID: string },
    channel: AssistantChannel,
    brief: boolean,
  ) => Promise<ChatPolicyRefusal | null>;
  now?: () => Date;
}

export interface ChannelDeliveryOptions {
  /** A morning brief: its ceiling and the person's brief switch apply too. */
  brief?: boolean;
  /** The athletes whose data the message would carry. */
  athleteIds?: readonly string[];
  /**
   * A reply to an inbound message that this gate already counted (ACA-2746): not counted again.
   * Everything else (an inbound message, the brief, a proactive note) counts against the link's
   * 60 a minute / 2,000 a day and the academy's allowance.
   */
  reply?: boolean;
  deps?: ChannelDeliveryDeps;
}

export type ChannelDelivery =
  | { allowed: true; athletes: { kept: string[]; withheld: number } }
  | {
      allowed: false;
      reason: ChannelRefusal | ChannelPolicyReason | "residency" | "rate_limited";
      code: ErrorCode;
      message: string;
      /** rate_limited: seconds before the next message is taken. */
      retryAfter?: number;
    };

/** The academy's AI policy closed the channel (ACA-2744): its words and codes are the policy's. */
export type ChannelPolicyReason = "policy_channel_off" | "policy_role_cannot_connect";

const POLICY_REFUSAL: Readonly<
  Record<ChatPolicyRefusal, { reason: ChannelPolicyReason; code: ErrorCode; message: string }>
> = {
  channel_off: {
    reason: "policy_channel_off",
    code: "assistant_policy_channel_off",
    message: POLICY_CHANNEL_OFF,
  },
  role_cannot_connect: {
    reason: "policy_role_cannot_connect",
    code: "assistant_policy_role_cannot_connect",
    message: POLICY_ROLE_CANNOT_CONNECT,
  },
};

const liveResidency: ChannelResidencyCheck = async (a, channel, children) => {
  const v = await residencyFor(a, "channel", { channel, children });
  return v.allowed ? { allowed: true } : { allowed: false, code: v.code, message: v.message };
};

/** The live counters: the link (`l:` + its id) and the link's academy, as the linked person. */
const liveLimit = (a: AuthData & { tenantID: string }, linkId: string) =>
  takeAiLimit(a, { subject: { kind: "link", id: `l:${linkId}` } });

/**
 * THE gate before a message goes to a person on a channel (a reply, the morning brief, a note),
 * or before an inbound message reaches the agent. `a` is the linked person's AuthData for the
 * link's academy. Children: kept only with the academy's AI switch on and their guardian's AI
 * consent, the rest counted (`athletes.withheld`); then the residency rule for the channel.
 * ACA-2744: the academy's AI policy is read on every call, after the channel gate and before
 * residency and the counters (`policyChatGate`: the channel on; a conversation also needs a role
 * that may connect; an unreadable policy refuses).
 */
export async function channelDelivery(
  a: AuthData,
  channel: AssistantChannel,
  opts: ChannelDeliveryOptions = {},
): Promise<ChannelDelivery> {
  const deps = opts.deps ?? {};
  const tenantID = a.tenantID;
  if (!tenantID) {
    const reason: ChannelRefusal = "not_linked";
    return {
      allowed: false,
      reason,
      code: CHANNEL_REFUSAL_CODE[reason],
      message: CHANNEL_REFUSAL_MESSAGE[reason],
    };
  }
  const now = (deps.now ?? (() => new Date()))();
  const [ceiling, eligible, state] = await Promise.all([
    (deps.ceiling ?? academyCeiling)(a),
    (deps.eligible ?? personEligible)(a),
    withTenant(await getOrm(), { tenantID }, async (em) => ({
      records: await recordsIn(em, tenantID, a.userID),
      links: await em.find(AssistantChannelLinkRow, {
        tenantId: tenantID,
        userId: a.userID,
        channel,
        revokedAt: null,
      }),
    })),
  ]);
  // The link is the grant of a chat channel: unlinked, revoked or expired, nothing passes.
  const liveLink = state.links.find((l) => {
    const s = linkOf(l);
    return s !== null && linkLive(s, now.getTime());
  });
  const verdict = channelGate({
    channel,
    brief: opts.brief === true,
    ceiling,
    personEligible: eligible,
    linked: liveLink !== undefined,
    records: state.records,
  });
  if (!verdict.allowed) return verdict;
  const policy = await (deps.policy ?? policyChatGate)(
    { ...a, tenantID },
    channel,
    opts.brief === true,
  );
  if (policy) return { allowed: false, ...POLICY_REFUSAL[policy] };
  const ids = [...new Set((opts.athleteIds ?? []).filter(Boolean))];
  const allowed = ids.length
    ? await (
        deps.allowedAthletes ?? ((x: readonly string[], who: AuthData) => aiAllowedAthletes(x, who))
      )(ids, a)
    : new Set<string>();
  const athletes = childrenForChannel(ids, (id) => id, allowed, ceiling.aiOn);
  const r = await (deps.residency ?? liveResidency)(a, channel, {
    sent: athletes.kept.length,
    withoutConsent: 0,
    academySwitchOn: ceiling.aiOn,
  });
  if (!r.allowed) return { allowed: false, reason: "residency", code: r.code, message: r.message };
  // ACA-2746: counted last, so a message refused by a rule above uses no allowance.
  if (opts.reply !== true && liveLink) {
    const limited = await (deps.limit ?? liveLimit)({ ...a, tenantID }, liveLink.id);
    if (!limited.ok)
      return {
        allowed: false,
        reason: "rate_limited",
        code: limited.code,
        message: limited.message,
        retryAfter: limited.retryAfter,
      };
  }
  return { allowed: true, athletes };
}

/** Refuse with the gate's code and sentence (failed_precondition). */
export async function assertChannelDelivery(
  a: AuthData,
  channel: AssistantChannel,
  opts: ChannelDeliveryOptions = {},
): Promise<{ kept: string[]; withheld: number }> {
  const v = await channelDelivery(a, channel, opts);
  if (!v.allowed)
    throw v.reason === "rate_limited"
      ? coded.resourceExhausted(v.code, v.message)
      : coded.failedPrecondition(v.code, v.message);
  return v.athletes;
}

// --- the morning brief's own switch (ACA-2736) ------------------------------------------------

/**
 * The morning brief's switch is the person's `morning_brief` consent. The brief's settings card
 * and its signed-in opt-out page (brief/api.ts) are the member's own presses in Academorix, so
 * they record here with source `settings`, in the caller's transaction, and only when the answer
 * changes. The caller asks `mayGrant` before a yes (the database refuses a yes from any other
 * source). True when a record was added.
 */
export async function recordOwnBriefConsent(
  em: EntityManager,
  a: { tenantID: string; userID: string },
  granted: boolean,
  at: Date,
): Promise<boolean> {
  const was =
    currentConsent(await recordsIn(em, a.tenantID, a.userID), "morning_brief")?.granted === true;
  if (was === granted) return false;
  appendConsent(em, {
    tenantId: a.tenantID,
    userId: a.userID,
    channel: "morning_brief",
    granted,
    source: "settings",
    actorId: a.userID,
    at,
  });
  return true;
}

/** Whether a member's latest `morning_brief` record in this academy says yes (none = no). */
export async function briefConsentOn(tenantId: string, userId: string): Promise<boolean> {
  return withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) =>
      currentConsent(await recordsIn(em, tenantId, userId), "morning_brief")?.granted === true,
  );
}

/**
 * The chat channels the caller has a live, verified link on (made by ACA-2718's linking flow) AND
 * a current yes for, in their academy (RLS): what the morning brief may offer
 * (`linkedAndConsented`). The academy's ceiling is read by the caller.
 */
export async function readyChannels(
  a: { tenantID: string; userID: string },
  now = new Date(),
): Promise<Set<AssistantChannel>> {
  const { rows, records } = await withTenant(
    await getOrm(),
    { tenantID: a.tenantID },
    async (em) => ({
      rows: await em.find(AssistantChannelLinkRow, {
        tenantId: a.tenantID,
        userId: a.userID,
        revokedAt: null,
      }),
      records: await recordsIn(em, a.tenantID, a.userID),
    }),
  );
  const live = new Set<AssistantChannel>();
  for (const r of rows) {
    const s = linkOf(r);
    if (s !== null && linkLive(s, now.getTime())) live.add(s.channel);
  }
  return linkedAndConsented(live, records);
}

// --- erasure: the member leaving the academy --------------------------------------------------

export interface MemberChannelsErased {
  links: number;
  consents: number;
  grants: number;
}

/** Delete one person's channel links, consent records and connector grants in one academy. */
export async function eraseMemberChannels(
  tenantId: string,
  userId: string,
): Promise<MemberChannelsErased> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const out = {
      links: await em.nativeDelete(AssistantChannelLinkRow, { tenantId, userId }),
      consents: await em.nativeDelete(AssistantChannelConsentRow, { tenantId, userId }),
      grants: await em.nativeDelete(AssistantConnectorGrantRow, { tenantId, userId }),
    };
    // Their links' routes (ACA-2718): no chat routes to someone who left.
    await pruneRoutes(em, tenantId);
    return out;
  });
}

/**
 * `iam.grant-changed` revoked: when that was the person's last role in the academy, their channel
 * links, consent records and outside-assistant grants there are erased (nothing keeps routing a
 * chat, or answering an app, for someone who left). A failed membership read throws: the message
 * is redelivered rather than guessed. Idempotent.
 */
export async function onGrantRevoked(msg: GrantChangedV1): Promise<MemberChannelsErased> {
  const none = { links: 0, consents: 0, grants: 0 };
  if (msg.version !== 1 || msg.kind !== "revoked") return none;
  if (await consentReads.stillMember(msg.tenantId, msg.userId)) return none;
  const out = await eraseMemberChannels(msg.tenantId, msg.userId);
  if (out.links + out.consents + out.grants > 0)
    await auditRecorded.publish(
      systemAuditMessage(msg.tenantId, "Assistant leavers", {
        action: "assistant.channels_erased",
        scopePath: msg.scopePath,
        target: { type: "user", id: msg.userId, label: null },
        changes: [
          { field: "links", after: out.links, class: "internal" },
          { field: "consents", after: out.consents, class: "internal" },
          { field: "grants", after: out.grants, class: "internal" },
        ],
        reason: "The member left the academy",
        dedupeKey: `assistant.channels-erased:${msg.dedupeKey}`,
      }),
    );
  return out;
}

export const _channelLeavers = new Subscription(grantChanged, "assistant-channel-leavers", {
  handler: async (m) => {
    await onGrantRevoked(m);
  },
});

// --- expiry -----------------------------------------------------------------------------------

/**
 * Internal: in every academy, delete channel links revoked or expired more than the connector
 * window ago (30 days). An expired link already stopped carrying messages at `expires_at`.
 */
export const purgeChannelLinks = api(
  { expose: false, method: "POST", path: "/internal/assistant/channel-links/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; links: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(
      now.getTime() - (await retentionWindowDays("retention.connectors.purgeDays")) * DAY,
    );
    const orm = await getOrm();
    const out = { tenants: 0, links: 0 };
    for (const tenantID of await knownTenantIds()) {
      try {
        out.links += await withTenant(orm, { tenantID }, async (em) => {
          const n = await em.nativeDelete(AssistantChannelLinkRow, {
            $or: [{ expiresAt: { $lt: cutoff } }, { revokedAt: { $lt: cutoff } }],
          });
          await pruneRoutes(em, tenantID);
          return n;
        });
        out.tenants++;
      } catch (e) {
        logError("assistant channel link purge failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const purgeChannelLinksDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/channel-links/purge-daily" },
  async (): Promise<{ tenants: number; links: number }> => purgeChannelLinks({}),
);
