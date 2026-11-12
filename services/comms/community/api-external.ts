import { randomUUID } from "node:crypto";

import {
  COMMUNITY_EXTERNAL_MODES,
  communityExternalRefusals,
  communityMarketingConsent,
  communityReadinessReason,
  type CommunityExternalConsent,
  type CommunityExternalMode,
  type CommunityPostKind,
  type CommunityState,
  type CommunityAuthorKind,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { can } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { requireReady } from "./api-posts";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { run, tagFacts, type Caller, type Ctx, type Em } from "./context";
import { ExternalPublicationRow, PostRow, type ExternalPublication, type Post } from "./entities";
import {
  EXTERNAL_FAILURE_TEXT,
  ExternalPublishError,
  type ExternalChannel,
  type ExternalPublishFailure,
} from "./external/provider";
import {
  externalChannels,
  externalPublisher,
  externalToken,
  externalTokenStatus,
} from "./external/registry";
import { gatedCaller } from "./gate";
import { getOrm } from "./orm";
import { countWrite } from "./rate";
import { reviewOf, underReview } from "./review";
import { visiblePost } from "./views";

/*
 * Sharing one published post to the academy's own public social channels through Buffer
 * (decisions.md CD-22). Off unless the academy switches `community.externalPublishing` on and
 * stores its Buffer token; only a holder of the restricted `community.publish_external` (owners
 * and admins) sends one, a post at a time, never automatically.
 *
 * What leaves the academy is the post's text and nothing else: no photo, no clip, no name the
 * text doesn't already carry, no tagged athlete. The consent gate is the domain's
 * (`communityExternalRefusals`): every tagged child needs photo consent and an explicit
 * Marketing yes. Each send is recorded (`external_publications`) so a later consent withdrawal
 * finds it and the academy is told to take it down on the social channel.
 */

const PERMISSION = "community.publish_external";
const MAX_CHANNELS = 5;

export interface ExternalChannelWire {
  id: string;
  name: string;
  service: string;
  /** False when Buffer says it can't post there now (disconnected or locked). */
  usable: boolean;
}

export interface ExternalPublicationWire {
  id: string;
  postId: string;
  provider: string;
  channelId: string;
  channelName: string;
  channelService: string;
  /** draft | queue */
  mode: string;
  /** sending | sent | failed | consent_withdrawn */
  state: string;
  /** The post had photos or a clip: they were not sent. */
  mediaOmitted: boolean;
  publishedByName: string;
  createdAt: string;
  withdrawnAt: string | null;
}

export interface ExternalStatusWire {
  /** The academy's `community.externalPublishing` setting. */
  enabled: boolean;
  /** The caller holds `community.publish_external`. */
  canPublish: boolean;
  /** A Buffer token is stored (never its value). */
  connected: boolean;
  connectedAt: string | null;
  provider: string;
  /** The account's channels: only for a caller who can publish, while on and connected. */
  channels: ExternalChannelWire[];
  /** Why the channels couldn't be read (a fixed sentence), or null. */
  problem: string | null;
}

const toWire = (r: ExternalPublication): ExternalPublicationWire => ({
  id: r.id,
  postId: r.postId as string,
  provider: r.provider,
  channelId: r.channelId,
  channelName: r.channelName,
  channelService: r.channelService,
  mode: r.mode,
  state: r.state,
  mediaOmitted: r.hadMedia,
  publishedByName: r.publishedByName,
  createdAt: r.createdAt.toISOString(),
  withdrawnAt: r.withdrawnAt ? r.withdrawnAt.toISOString() : null,
});

const failureOf = (e: unknown): ExternalPublishFailure =>
  e instanceof ExternalPublishError ? e.code : "unavailable";

/** A provider failure as an API error with its fixed sentence. */
function refusal(code: ExternalPublishFailure): APIError {
  const text = EXTERNAL_FAILURE_TEXT[code];
  if (code === "rate_limited") return APIError.resourceExhausted(text);
  if (code === "unavailable") return APIError.unavailable(text);
  return APIError.failedPrecondition(text);
}

/** Only owners, admins and whoever looks after the academy's settings learn the connection. */
function requireInsight(a: Caller): boolean {
  const canPublish = can(a, PERMISSION, null);
  if (!canPublish && !can(a, "settings.tenant.view", null))
    throw APIError.permissionDenied(`missing permission ${PERMISSION}`);
  return canPublish;
}

/** The post as the caller may see it; anything else is `not_found` (no existence leak). */
async function postFor(em: Em, c: Ctx, postId: string): Promise<Post> {
  fromPublicId("communityPost", postId);
  const p = await em.findOne(PostRow, { id: postId as never });
  if (!p || !visiblePost(c, p)) throw APIError.notFound("post not found");
  if (!can(c.a, PERMISSION, p.scopePath))
    throw APIError.permissionDenied(`missing permission ${PERMISSION}`);
  return p;
}

/** Every reason the post can't go out now (the domain's rule on this service's facts). */
async function refusalsFor(em: Em, c: Ctx, p: Post, connected: boolean) {
  const tags = await tagFacts(em, p.taggedAthleteIds);
  const consent: Record<string, CommunityExternalConsent> = {};
  for (const id of p.taggedAthleteIds)
    consent[id] = {
      photo: tags.consent[id] === true,
      video: tags.video[id] === true,
      marketing: communityMarketingConsent(tags.facts.get(id)),
    };
  const review = await reviewOf(em, "post", fromPublicId("communityPost", p.id));
  return communityExternalRefusals({
    enabled: c.settings.externalPublishing,
    connected,
    post: {
      kind: p.kind as CommunityPostKind,
      state: p.state as CommunityState,
      isShare: !!p.sharedPostId,
      authorKind: p.authorKind as CommunityAuthorKind,
      authorMinor: p.authorMinor,
      body: p.body,
      media: p.media,
      taggedAthleteIds: p.taggedAthleteIds,
      noAthletesConfirmed: p.noAthletesConfirmed,
    },
    underReview: underReview(review, p.holdReason ?? null),
    consent,
  });
}

const publicationsOf = (em: Em, postId: string) =>
  em.find(ExternalPublicationRow, { postId: postId as never }, { orderBy: { createdAt: "desc" } });

// --- endpoints ----------------------------------------------------------------------------------------

/** Is sharing to social channels on, is Buffer connected, and which channels does it reach? */
export const communityExternalStatus = api(
  { expose: true, auth: true, method: "GET", path: "/community/external" },
  async (): Promise<ExternalStatusWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const canPublish = requireInsight(a);
      const enabled = await run(a, async (_em, c) => c.settings.externalPublishing);
      const status = await externalTokenStatus(a.tenantID);
      const out: ExternalStatusWire = {
        enabled,
        canPublish,
        connected: status.set,
        connectedAt: status.setAt,
        provider: externalPublisher().key,
        channels: [],
        problem: null,
      };
      // Channels (one provider read) only for someone who can send: a settings viewer sees the
      // connection state, never the account's channels.
      if (!enabled || !status.set || !canPublish) return out;
      const token = await externalToken();
      if (!token) return { ...out, connected: false, connectedAt: null };
      try {
        out.channels = await externalChannels(a.tenantID, status.setAt ?? "", token);
      } catch (e) {
        out.problem = EXTERNAL_FAILURE_TEXT[failureOf(e)];
      }
      return out;
    }),
);

/** Whether one post can go out, every reason it can't, and where it already went. */
export const communityExternalCheck = api(
  { expose: true, auth: true, method: "GET", path: "/community/posts/:postId/external" },
  async (req: {
    postId: string;
  }): Promise<{
    allowed: boolean;
    reasons: { code: string; message: string }[];
    /** The post has photos or a clip: only its text is sent. */
    mediaOmitted: boolean;
    publications: ExternalPublicationWire[];
  }> =>
    guard(async () => {
      const a = await gatedCaller();
      const status = await externalTokenStatus(a.tenantID);
      return run(a, async (em, c) => {
        const p = await postFor(em, c, req.postId);
        const reasons = await refusalsFor(em, c, p, status.set);
        if (!c.readiness.ready)
          reasons.unshift({
            code: "read_only",
            message: communityReadinessReason(c.readiness.missing),
          });
        return {
          allowed: reasons.length === 0,
          reasons,
          mediaOmitted: p.media.length > 0,
          publications: (await publicationsOf(em, p.id)).map(toWire),
        };
      });
    }),
);

/**
 * Send one published post's text to the chosen channels: as a draft in Buffer (the default) or
 * into each channel's queue. Refused with every reason while any rule says no.
 */
export const publishPostExternal = api(
  { expose: true, auth: true, method: "POST", path: "/community/posts/:postId/external" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    postId: string;
    channelIds: string[];
    mode?: string;
  }): Promise<{ publications: ExternalPublicationWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      const mode = (req.mode ?? "draft") as CommunityExternalMode;
      if (!COMMUNITY_EXTERNAL_MODES.includes(mode))
        throw APIError.invalidArgument("Choose draft or queue");
      const channelIds = [...new Set(req.channelIds ?? [])];
      if (channelIds.length === 0) throw APIError.invalidArgument("Choose at least one channel");
      if (channelIds.length > MAX_CHANNELS)
        throw APIError.invalidArgument(`Choose at most ${MAX_CHANNELS} channels`);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "publishPostExternal", key: req.idempotencyKey },
        async () => {
          await countWrite("external", a.tenantID, a.userID);
          const status = await externalTokenStatus(a.tenantID);
          const token = status.set ? await externalToken() : null;
          // 1. Every rule, then one `sending` row per channel — committed before anything leaves,
          //    so a send is never unrecorded.
          const plan = await run(a, async (em, c) => {
            requireReady(c);
            const p = await postFor(em, c, req.postId);
            const reasons = await refusalsFor(em, c, p, !!token);
            if (reasons.length || !token)
              throw APIError.failedPrecondition(
                reasons.map((r) => r.message).join(". ") || "Connect Buffer first",
              );
            let channels: ExternalChannel[];
            try {
              channels = await externalChannels(a.tenantID, status.setAt ?? "", token);
            } catch (e) {
              throw refusal(failureOf(e));
            }
            const chosen = channelIds.map((id) => channels.find((ch) => ch.id === id));
            // A channel the account doesn't have is indistinguishable from one that doesn't exist.
            if (chosen.some((ch) => !ch)) throw APIError.notFound("channel not found");
            if (chosen.some((ch) => !ch!.usable))
              throw APIError.failedPrecondition("Reconnect that channel in Buffer first");
            const before = await publicationsOf(em, p.id);
            if (
              before.some(
                (r) =>
                  channelIds.includes(r.channelId) && (r.state === "sent" || r.state === "sending"),
              )
            )
              throw APIError.alreadyExists("This post was already shared to that channel");
            const rows = chosen.map((ch) =>
              em.create(ExternalPublicationRow, {
                id: randomUUID(),
                tenantId: a.tenantID as never,
                postId: p.id as never,
                provider: externalPublisher().key,
                channelId: ch!.id,
                channelName: ch!.name,
                channelService: ch!.service,
                mode,
                externalRef: null,
                state: "sending",
                hadMedia: p.media.length > 0,
                hadClip: p.media.some((m) => m.kind === "video"),
                taggedAthleteIds: [...p.taggedAthleteIds],
                publishedBy: a.userID as never,
                publishedByName: a.displayName,
                createdAt: new Date(),
                withdrawnAt: null,
                withdrawnKind: null,
              }),
            );
            await em.flush();
            return {
              text: p.body.trim(),
              scopePath: p.scopePath,
              tagged: p.taggedAthleteIds.length,
              hadMedia: p.media.length > 0,
              rows: rows.map((r) => ({ id: r.id, channelId: r.channelId })),
            };
          });
          // 2. Hand the text over, a channel at a time; the token is used and dropped.
          const results: {
            id: string;
            ref: string | null;
            failure: ExternalPublishFailure | null;
          }[] = [];
          for (const r of plan.rows) {
            try {
              const made = await externalPublisher().publish(token!, {
                channelId: r.channelId,
                text: plan.text,
                mode,
              });
              results.push({ id: r.id, ref: made.externalRef, failure: null });
            } catch (e) {
              const failure = failureOf(e);
              // The code only: a provider's message can echo the post.
              warn("community: external publish failed", { failure });
              results.push({ id: r.id, ref: null, failure });
            }
          }
          // 3. What happened, per channel.
          const saved = await withTenant(await getOrm(), a, async (em) => {
            const rows = await em.find(ExternalPublicationRow, {
              id: { $in: results.map((r) => r.id) },
            });
            for (const row of rows) {
              const r = results.find((x) => x.id === row.id)!;
              // A consent withdrawal that landed meanwhile stays: it is the stronger fact.
              if (row.state === "sending") row.state = r.failure ? "failed" : "sent";
              row.externalRef = r.ref;
            }
            await em.flush();
            return rows.sort(
              (x, y) => channelIds.indexOf(x.channelId) - channelIds.indexOf(y.channelId),
            );
          });
          const sent = results.filter((r) => !r.failure).length;
          await recordAudit(a, a.tenantID, {
            action: "community_post.shared_external",
            scopePath: plan.scopePath,
            target: { type: "community_post", id: req.postId, label: null },
            changes: [
              { field: "provider", after: externalPublisher().key, class: "internal" },
              { field: "mode", after: mode, class: "internal" },
              { field: "channels", after: results.length, class: "internal" },
              { field: "sent", after: sent, class: "internal" },
              { field: "taggedAthletes", after: plan.tagged, class: "internal" },
              { field: "mediaOmitted", after: plan.hadMedia, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          // Nothing went out: say why (the rows stay, as `failed`).
          if (sent === 0) throw refusal(results[0]!.failure!);
          return { publications: saved.map(toWire) };
        },
      );
    }),
);

/** What was shared to social channels, newest first (ids, channels, who and when; no text). */
export const communityExternalPublications = api(
  { expose: true, auth: true, method: "GET", path: "/community/external/publications" },
  async (): Promise<{ items: ExternalPublicationWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      requireInsight(a);
      return run(a, async (em) => ({
        items: (
          await em.find(ExternalPublicationRow, {}, { orderBy: { createdAt: "desc" }, limit: 100 })
        ).map(toWire),
      }));
    }),
);
