import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  boostMaySpend,
  boostPictureCheck,
  isBoostAudience,
  sendTimes,
  type AudienceFilters,
  type BoostMetaPart,
  type BoostMetaReview,
  type BoostPauseReason,
  type BoostPictureCheck,
  type BoostState,
  type MarketingChannel,
  type MarketingContent,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import {
  audienceNames,
  cleanFilters,
  describeFilters,
  evaluate,
} from "../../campaigns/services/audiences.service";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { dispatchTenant } from "../../campaigns/services/campaigns.service";
import { boostOn, hasAdsApp, metaAdsOn } from "./meta-ads-gates";
import {
  flagMetaReconnect,
  MetaReconnectRequired,
  metaTokenFor,
  type MetaUse,
} from "./meta-ads-core";
import {
  createMetaBoost,
  metaAdReview,
  metaCampaignResults,
  MetaLaunchStopped,
  MetaTargetingRefused,
  MetaTokenInvalid,
  setMetaCampaignStatus,
  type MetaBoostIds,
} from "./meta-ads-graph";
import { getOrm } from "../../../database/orm";
import { readSettings } from "../../campaigns/services/settings.service";
import { boostPictureLink, boostPictureRow, consentsFor, picturesOf } from "./site-images.action";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * Boost's engine (ACA-1521): rows, the launch on Meta and on the academy's own channels, results,
 * stopping and the hourly check. The API (api-boost.ts) decides who may do what; this file does it.
 *
 *   launch      approval claims the row (submitted → launching, compare-and-set on the version, so a
 *               replay or a second approver can't launch twice), then makes the advert in the
 *               academy's ad account (meta-ads-graph.ts `createMetaBoost`: built paused, switched on
 *               last, deleted if any step fails) and the own-channel campaign, then → active
 *   own         a bulk marketing campaign, `scheduled` now, requested by the member who sent the
 *               boost and approved by the approver (the same member only when they approved their own
 *               boost after a step-up, boost-approval.ts): the campaign dispatcher
 *               re-checks every consent rule at send (guardians and adult athletes, opt-in in both
 *               layers, allow-listed fields only)
 *   stop        `stopSpending` pauses every advert that may be spending (disconnect, a switch off,
 *               the add-on ended); the hourly check also ends boosts past their end date
 *   picture     an advert's picture is a picture of the academy's media; every athlete tagged in it
 *               needs photo consent that covers advertising (`pictureConsent`), checked at send, at
 *               approval, again just before Meta is asked, and every hour while it runs; a family
 *               taking the consent back pauses the advert at once (`stopBoostsShowing`)
 *   race        a launch switches its advert on only inside `goLiveIfStillLaunching`: a lock on the
 *               boost row (and a share lock on the connection row) while it checks the boost is
 *               still launching on the same connected ad account and asks Meta. A stop moves a
 *               launching row first (`failLaunching`, which waits for that lock) and pauses after,
 *               so a switch-on either never happens or lands before the pause
 */

export const RESULTS_FRESH_MS = 15 * 60_000;
/** A launch that has not finished in an hour was interrupted: the hourly check stops it. */
export const LAUNCH_STUCK_MS = 60 * 60_000;

export interface BoostRecord {
  id: string;
  name: string;
  state: BoostState;
  startsAt: string;
  endsAt: string;
  meta: BoostMetaPart | null;
  ownChannels: MarketingChannel[];
  ownContent: MarketingContent | null;
  ownAudience: AudienceFilters | null;
  campaignId: string | null;
  /** The ad account the advert was made in (backend only, never on a wire). */
  metaAdAccountId: string | null;
  metaCampaignId: string | null;
  /** Meta's id of the ad (backend only): its review is read from it. */
  metaAdId: string | null;
  spendMinor: number;
  impressions: number;
  clicks: number;
  /** The people Meta says saw the advert. */
  reach: number;
  /** The leads Meta reports; null while Meta reports none. */
  signUps: number | null;
  /** Meta's review of the advert; null until Meta says. */
  metaReview: BoostMetaReview | null;
  resultsAt: string | null;
  failureReason: string | null;
  pauseReason: BoostPauseReason | null;
  createdBy: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  launchedAt: string | null;
  pausedBy: string | null;
  pausedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

interface BoostSql {
  id: string;
  name: string;
  state: BoostState;
  starts_at: Date | string;
  ends_at: Date | string;
  meta: BoostMetaPart | null;
  own_channels: MarketingChannel[] | null;
  own_content: MarketingContent | null;
  own_audience: AudienceFilters | null;
  campaign_id: string | null;
  meta_ad_account_id: string | null;
  meta_campaign_id: string | null;
  meta_ad_id: string | null;
  spend_minor: string | number;
  impressions: string | number;
  clicks: string | number;
  reach: string | number;
  sign_ups: string | number | null;
  meta_review: BoostMetaReview | null;
  results_at: Date | string | null;
  failure_reason: string | null;
  pause_reason: BoostPauseReason | null;
  created_by: string;
  submitted_by: string | null;
  submitted_at: Date | string | null;
  approved_by: string | null;
  approved_at: Date | string | null;
  launched_at: Date | string | null;
  paused_by: string | null;
  paused_at: Date | string | null;
  ended_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  version: number;
}

export const BOOST_COLUMNS = `id::text AS id, name, state, starts_at, ends_at, meta, own_channels, own_content,
  own_audience, campaign_id::text AS campaign_id, meta_ad_account_id, meta_campaign_id, meta_ad_id,
  spend_minor, impressions, clicks, reach, sign_ups, meta_review, results_at, failure_reason, pause_reason, created_by::text AS created_by,
  submitted_by::text AS submitted_by, submitted_at, approved_by::text AS approved_by, approved_at,
  launched_at, paused_by::text AS paused_by, paused_at, ended_at, created_at, updated_at, version`;

const iso = (v: Date | string): string => new Date(v).toISOString();
const isoOrNull = (v: Date | string | null): string | null => (v ? iso(v) : null);
const user = (v: string | null): string | null => (v ? toPublicId("user", v) : null);
const num = (v: string | number): number => (typeof v === "number" ? v : Number(v));

export function toBoost(r: BoostSql): BoostRecord {
  return {
    id: toPublicId("boost", r.id),
    name: r.name,
    state: r.state,
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    meta: r.meta,
    ownChannels: r.own_channels ?? [],
    ownContent: r.own_content,
    ownAudience: r.own_audience,
    campaignId: r.campaign_id ? toPublicId("campaign", r.campaign_id) : null,
    metaAdAccountId: r.meta_ad_account_id,
    metaCampaignId: r.meta_campaign_id,
    metaAdId: r.meta_ad_id,
    spendMinor: num(r.spend_minor),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    reach: num(r.reach),
    signUps: r.sign_ups === null ? null : num(r.sign_ups),
    metaReview: r.meta_review,
    resultsAt: isoOrNull(r.results_at),
    failureReason: r.failure_reason,
    pauseReason: r.pause_reason,
    createdBy: toPublicId("user", r.created_by),
    submittedBy: user(r.submitted_by),
    submittedAt: isoOrNull(r.submitted_at),
    approvedBy: user(r.approved_by),
    approvedAt: isoOrNull(r.approved_at),
    launchedAt: isoOrNull(r.launched_at),
    pausedBy: user(r.paused_by),
    pausedAt: isoOrNull(r.paused_at),
    endedAt: isoOrNull(r.ended_at),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    version: r.version,
  };
}

/** One boost of the academy (inside `withTenant`), or null. A malformed id is just "not found". */
export async function loadBoost(em: EntityManager, id: string): Promise<BoostRecord | null> {
  let uuid: string;
  try {
    uuid = fromPublicId("boost", id);
  } catch {
    return null;
  }
  const rows = await em.execute<BoostSql[]>(
    `SELECT ${BOOST_COLUMNS} FROM boosts WHERE tenant_id = ?::uuid AND id = ?::uuid`,
    [tid(em), uuid],
  );
  const r = rows[0];
  return r ? toBoost(r) : null;
}

/** The academy's boosts, newest first (inside `withTenant`). */
export async function listBoosts(em: EntityManager, limit: number): Promise<BoostRecord[]> {
  const rows = await em.execute<BoostSql[]>(
    `SELECT ${BOOST_COLUMNS} FROM boosts WHERE tenant_id = ?::uuid
      ORDER BY created_at DESC, id DESC LIMIT ?`,
    [tid(em), limit],
  );
  return rows.map(toBoost);
}

/** The boosts that may be spending or are running (inside `withTenant`). */
async function liveBoosts(em: EntityManager): Promise<BoostRecord[]> {
  const rows = await em.execute<BoostSql[]>(
    `SELECT ${BOOST_COLUMNS} FROM boosts
      WHERE tenant_id = ?::uuid AND state IN ('launching', 'active', 'paused')`,
    [tid(em)],
  );
  return rows.map(toBoost);
}

export interface BoostWrite {
  name: string;
  startsAt: string;
  endsAt: string;
  meta: BoostMetaPart | null;
  ownChannels: MarketingChannel[];
  ownContent: MarketingContent | null;
  ownAudience: AudienceFilters | null;
}

/** Insert a draft (inside `withTenant`); returns its public id. */
export async function insertBoost(em: EntityManager, w: BoostWrite, by: string): Promise<string> {
  const id = newPublicId("boost");
  await em.execute(
    `INSERT INTO boosts (tenant_id, id, name, state, starts_at, ends_at, meta, own_channels, own_content,
                         own_audience, created_by, created_at, updated_at, version)
     VALUES (?::uuid, ?::uuid, ?, 'draft', ?, ?, ?::jsonb, ?::text[], ?::jsonb, ?::jsonb, ?::uuid, now(), now(), 1)`,
    [
      tid(em),
      fromPublicId("boost", id),
      w.name,
      w.startsAt,
      w.endsAt,
      w.meta ? JSON.stringify(w.meta) : null,
      `{${w.ownChannels.join(",")}}`,
      w.ownContent ? JSON.stringify(w.ownContent) : null,
      w.ownAudience ? JSON.stringify(w.ownAudience) : null,
      fromPublicId("user", by),
    ],
  );
  return id;
}

/** Replace a draft's words (inside `withTenant`). False when the version or state moved on. */
export async function updateBoostDraft(
  em: EntityManager,
  id: string,
  version: number,
  w: BoostWrite,
): Promise<boolean> {
  const rows = await em.execute<{ version: number }[]>(
    `UPDATE boosts SET name = ?, starts_at = ?, ends_at = ?, meta = ?::jsonb, own_channels = ?::text[],
            own_content = ?::jsonb, own_audience = ?::jsonb, updated_at = now(), version = version + 1
      WHERE tenant_id = ?::uuid AND id = ?::uuid AND version = ? AND state = 'draft'
      RETURNING version`,
    [
      w.name,
      w.startsAt,
      w.endsAt,
      w.meta ? JSON.stringify(w.meta) : null,
      `{${w.ownChannels.join(",")}}`,
      w.ownContent ? JSON.stringify(w.ownContent) : null,
      w.ownAudience ? JSON.stringify(w.ownAudience) : null,
      tid(em),
      fromPublicId("boost", id),
      version,
    ],
  );
  return rows.length > 0;
}

/**
 * Move a boost from one state to another with a compare-and-set on its version (inside
 * `withTenant`). `set` adds columns to write (named here, never from a request). False when the
 * row moved on: the caller answers "reload".
 */
export async function moveBoost(
  em: EntityManager,
  id: string,
  from: readonly BoostState[],
  to: BoostState,
  version: number | null,
  set: Partial<Record<BoostColumn, string | number | null>> = {},
): Promise<boolean> {
  const cols = Object.entries(set).filter(([k]) => BOOST_SETTABLE.includes(k));
  const assignments = cols.map(([k]) => `${k} = ${CAST[k] ?? "?"}`);
  // The optional columns are joined before the statement, never in a template nested inside it:
  // isolation.test.ts reads each SQL literal whole to check that it binds `tenant_id = ?`.
  const optional = assignments.map((s) => s + ", ").join("");
  const rows = await em.execute<{ version: number }[]>(
    `UPDATE boosts SET state = ?, ${optional}
            updated_at = now(), version = version + 1
      WHERE tenant_id = ?::uuid AND id = ?::uuid AND state = ANY(?::text[])
        ${version === null ? "" : "AND version = ?"}
      RETURNING version`,
    [
      to,
      ...cols.map(([, v]) => v ?? null),
      tid(em),
      fromPublicId("boost", id),
      `{${from.join(",")}}`,
      ...(version === null ? [] : [version]),
    ],
  );
  return rows.length > 0;
}

/** The columns a state move may write (a closed list: no column name ever comes from a request). */
export type BoostColumn =
  | "submitted_by"
  | "submitted_at"
  | "approved_by"
  | "approved_at"
  | "approval_step_up"
  | "launched_at"
  | "paused_by"
  | "paused_at"
  | "pause_reason"
  | "ended_at"
  | "failure_reason"
  | "campaign_id"
  | "meta_ad_account_id"
  | "meta_campaign_id"
  | "meta_adset_id"
  | "meta_creative_id"
  | "meta_ad_id";

const BOOST_SETTABLE: readonly string[] = [
  "submitted_by",
  "submitted_at",
  "approved_by",
  "approved_at",
  "approval_step_up",
  "launched_at",
  "paused_by",
  "paused_at",
  "pause_reason",
  "ended_at",
  "failure_reason",
  "campaign_id",
  "meta_ad_account_id",
  "meta_campaign_id",
  "meta_adset_id",
  "meta_creative_id",
  "meta_ad_id",
];

const CAST: Readonly<Record<string, string>> = {
  submitted_by: "?::uuid",
  approved_by: "?::uuid",
  paused_by: "?::uuid",
  campaign_id: "?::uuid",
  submitted_at: "?::timestamptz",
  approved_at: "?::timestamptz",
  launched_at: "?::timestamptz",
  paused_at: "?::timestamptz",
  ended_at: "?::timestamptz",
};

/** What a results read stores: Meta's figures and its review, nothing worked out here. */
interface StoredResults {
  spendMinor: number;
  impressions: number;
  clicks: number;
  reach: number;
  signUps: number | null;
  metaReview: BoostMetaReview | null;
}

/** Store Meta's counts and review for a boost (inside `withTenant`). */
async function storeResults(em: EntityManager, id: string, r: StoredResults): Promise<void> {
  await em.execute(
    `UPDATE boosts SET spend_minor = ?, impressions = ?, clicks = ?, reach = ?, sign_ups = ?,
            meta_review = ?, results_at = now()
      WHERE tenant_id = ?::uuid AND id = ?::uuid`,
    [
      r.spendMinor,
      r.impressions,
      r.clicks,
      r.reach,
      r.signUps,
      r.metaReview,
      tid(em),
      fromPublicId("boost", id),
    ],
  );
}

// --- the picture's consent ---------------------------------------------------------------------------

/**
 * The photo-consent check of an advert's picture now: who is tagged (the strictest declaration of
 * the media) and whether each one's consent covers advertising (`consentsFor`: people's photo
 * answer, the Consent Centre's Photo yes and its Marketing yes; a failed read is a no). A picture
 * that is gone answers `{ ok: false, gone: true }`; no picture is fine.
 */
export async function pictureConsent(
  tenantId: string,
  imageKey: string | null | undefined,
): Promise<BoostPictureCheck & { gone: boolean }> {
  if (!imageKey) return { ok: true, athletes: [], gone: false };
  const orm = await getOrm();
  const row = await withTenant(orm, { tenantID: tenantId }, (em) => boostPictureRow(em, imageKey));
  if (!row) return { ok: false, athletes: [], gone: true };
  const covered = await consentsFor(tenantId, row.declaration.athletes).catch(
    () => new Map<string, boolean>(),
  );
  return { ...boostPictureCheck(row.declaration, (id) => covered.get(id) === true), gone: false };
}

/** The own-channel campaign made at approval (or why it could not be), on the boost (inside `withTenant`). */
export async function attachOwnCampaign(
  em: EntityManager,
  id: string,
  campaignId: string | null,
  problem: string | null,
): Promise<void> {
  await em.execute(
    `UPDATE boosts SET campaign_id = ?::uuid, failure_reason = ?, updated_at = now(), version = version + 1
      WHERE tenant_id = ?::uuid AND id = ?::uuid`,
    [
      campaignId ? fromPublicId("campaign", campaignId) : null,
      problem,
      tid(em),
      fromPublicId("boost", id),
    ],
  );
}

/**
 * Remember the campaign id and its ad account as soon as Meta made it, so an interrupted launch can
 * still be stopped.
 */
async function storeMetaCampaign(
  tenantId: string,
  id: string,
  accountId: string,
  campaignId: string,
): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE boosts SET meta_ad_account_id = ?, meta_campaign_id = ?
        WHERE tenant_id = ?::uuid AND id = ?::uuid AND state = 'launching'`,
      [accountId, campaignId, tid(em), fromPublicId("boost", id)],
    ),
  );
}

/**
 * Move a launching boost to failed (inside `withTenant`) and answer the row as it now is, with the
 * campaign id the launch stored meanwhile; null when it was no longer launching. The UPDATE waits
 * for a launch's `goLiveIfStillLaunching` lock, so once it returns no launch can switch it on.
 */
async function failLaunching(
  em: EntityManager,
  id: string,
  reason: string,
): Promise<BoostRecord | null> {
  const rows = await em.execute<BoostSql[]>(
    `UPDATE boosts SET state = 'failed', failure_reason = ?, updated_at = now(), version = version + 1
      WHERE tenant_id = ?::uuid AND id = ?::uuid AND state = 'launching'
      RETURNING ${BOOST_COLUMNS}`,
    [reason, tid(em), fromPublicId("boost", id)],
  );
  const r = rows[0];
  return r ? toBoost(r) : null;
}

const LAUNCH_STOPPED = "The launch stopped before it finished";

/**
 * The launch's last step: switch the advert on only while the boost is still launching and the
 * academy is still connected to the ad account it was made in. The boost row is locked (FOR
 * UPDATE) and the connection row share-locked for the one Meta call, so a stop's `failLaunching`,
 * a disconnect's purge and a change of ad account wait for it, and a switch-on never lands after
 * them.
 */
async function goLiveIfStillLaunching(
  tenantId: string,
  id: string,
  accountId: string,
  switchOn: () => Promise<void>,
): Promise<boolean> {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const boost = await em.execute<{ state: string }[]>(
      `SELECT state FROM boosts WHERE tenant_id = ?::uuid AND id = ?::uuid FOR UPDATE`,
      [tid(em), fromPublicId("boost", id)],
    );
    if (boost[0]?.state !== "launching") return false;
    const conn = await em.execute<{ status: string; ad_account_id: string | null }[]>(
      `SELECT status, ad_account_id FROM meta_ad_connections WHERE tenant_id = ?::uuid FOR SHARE`,
      [tid(em)],
    );
    const c = conn[0];
    if (!c || c.status !== "connected" || c.ad_account_id !== accountId) return false;
    await switchOn();
    return true;
  });
}

// --- launch ------------------------------------------------------------------------------------------

export type LaunchOutcome =
  | {
      ok: true;
      meta: (MetaBoostIds & { accountId: string }) | null;
      /**
       * Pause the advert just made with the token the launch already holds (a disconnect may have
       * purged the stored one meanwhile). Nothing to do without a Meta part.
       */
      stop: () => Promise<void>;
    }
  | { ok: false; reason: "reconnect" | "meta_refused" | "stopped" | "picture" | "audience" };

/**
 * Make the boost's advert in the academy's ad account (the boost is `launching`). The start is
 * now when the chosen start has passed while it waited for approval.
 */
export async function launchOnMeta(tenantId: string, b: BoostRecord): Promise<LaunchOutcome> {
  if (!b.meta) return { ok: true, meta: null, stop: async () => undefined };
  // Who sees the advert: one of the server's two audiences (checked at send and approval too). A
  // boost without one, or with a value that is not one of them, never reaches Meta.
  const audience = b.meta.audience;
  if (!isBoostAudience(audience)) return { ok: false, reason: "audience" };
  const use = await metaTokenFor(tenantId).catch((e: unknown) => {
    if (e instanceof MetaReconnectRequired) return null;
    throw e;
  });
  if (!use) return { ok: false, reason: "reconnect" };
  const accountId = use.connection.adAccountId;
  const pageId = use.connection.pageId;
  if (!accountId || !pageId) return { ok: false, reason: "reconnect" };
  // The picture's consent once more, just before Meta is asked (a family may have taken it back
  // since the approval's check), and a fresh signed link Meta copies the picture from.
  let pictureUrl: string | null = null;
  if (b.meta.imageKey) {
    const check = await pictureConsent(tenantId, b.meta.imageKey);
    if (!check.ok) return { ok: false, reason: "picture" };
    const link = await boostPictureLink(tenantId, b.meta.imageKey, 1600).catch((e: unknown) => {
      warn("boost picture link failed", { error: e instanceof Error ? e.name : "unknown" });
      return null;
    });
    pictureUrl = link?.url ?? null;
    if (!pictureUrl) return { ok: false, reason: "picture" };
  }
  const now = Date.now();
  const startsAt = Date.parse(b.startsAt) > now ? b.startsAt : new Date(now).toISOString();
  try {
    const ids = await createMetaBoost(
      use.token,
      accountId,
      pageId,
      {
        name: b.name,
        headline: b.meta.headline,
        primaryText: b.meta.primaryText,
        link: b.meta.link,
        area: b.meta.area,
        audience,
        dailyBudgetMinor: b.meta.dailyBudgetMinor,
        startsAt,
        endsAt: b.endsAt,
        pictureUrl,
      },
      (campaignId) => storeMetaCampaign(tenantId, b.id, accountId, campaignId),
      (switchOn) => goLiveIfStillLaunching(tenantId, b.id, accountId, switchOn),
    );
    const held = use.token;
    return {
      ok: true,
      meta: { ...ids, accountId },
      stop: () => setMetaCampaignStatus(held, ids.campaignId, "PAUSED"),
    };
  } catch (e) {
    if (e instanceof MetaLaunchStopped) return { ok: false, reason: "stopped" };
    if (e instanceof MetaTargetingRefused) return { ok: false, reason: "audience" };
    if (e instanceof MetaTokenInvalid) {
      await flagMetaReconnect(tenantId, "Meta refused the access: connect the ad account again");
      return { ok: false, reason: "reconnect" };
    }
    warn("boost launch on meta failed", { error: e instanceof Error ? e.name : "unknown" });
    return { ok: false, reason: "meta_refused" };
  }
}

/**
 * The own-channel campaign of an approved boost (inside `withTenant` as the approver): a bulk
 * campaign, scheduled now, requested by the member who sent the boost, approved by `approver`.
 * Returns its public id, or null when nobody in the audience has opted in on those channels now.
 */
export async function createOwnCampaign(
  em: EntityManager,
  approver: AuthData & { tenantID: string },
  b: BoostRecord,
): Promise<{ campaignId: string | null; recipients: number }> {
  if (b.ownChannels.length === 0 || !b.ownContent || !b.ownAudience)
    return { campaignId: null, recipients: 0 };
  const filters = cleanFilters({ ...b.ownAudience, userIds: [] });
  const ev = await evaluate(em, filters, b.ownChannels, approver);
  const reachable = new Set(ev.pairs.map((p) => p.recipient.userId)).size;
  if (reachable === 0) return { campaignId: null, recipients: 0 };
  const settings = await readSettings(em);
  const now = new Date();
  const at = sendTimes({ kind: "now" }, settings, now, 1)[0] ?? now;
  const label = describeFilters(filters, await audienceNames(approver));
  const id = newPublicId("campaign");
  const name = `Boost · ${b.name}`.slice(0, 120);
  await em.execute(
    `INSERT INTO campaigns (id, tenant_id, name, kind, state, audience_id, audience, audience_label,
                            channels, template_id, content, schedule, recipients, created_by,
                            created_at, updated_at, version, ab_test, in_app, next_send_at,
                            requested_by, approved_by, approved_at)
     VALUES (?, ?::uuid, ?, 'bulk', 'scheduled', NULL, ?::jsonb, ?, ?::text[], NULL, ?::jsonb,
             ?::jsonb, ?, ?, now(), now(), 1, NULL, NULL, ?, ?, ?, now())`,
    [
      fromPublicId("campaign", id),
      tid(em),
      name,
      JSON.stringify(filters),
      label,
      `{${b.ownChannels.join(",")}}`,
      JSON.stringify(b.ownContent),
      JSON.stringify({ kind: "now" }),
      reachable,
      fromPublicId("user", b.createdBy),
      at.toISOString(),
      fromPublicId("user", b.submittedBy ?? b.createdBy),
      fromPublicId("user", approver.userID),
    ],
  );
  await recordAudit(approver, approver.tenantID, {
    action: "campaign.created",
    scopePath: "root",
    target: { type: "campaign", id, label: name },
    changes: [
      { field: "kind", after: "bulk", class: "public" },
      { field: "channels", after: b.ownChannels, class: "public" },
      { field: "audience", after: label, class: "public" },
      { field: "boost", after: b.id, class: "public" },
    ],
  });
  await recordAudit(approver, approver.tenantID, {
    action: "campaign.approved",
    scopePath: "root",
    target: { type: "campaign", id, label: name },
    changes: [
      { field: "state", before: "draft", after: "scheduled", class: "public" },
      { field: "recipients", after: reachable, class: "public" },
    ],
  });
  return { campaignId: id, recipients: reachable };
}

/** Run the campaign dispatcher now (the boost's campaign is due). A failure waits for the cron. */
export async function kickDispatch(tenantId: string): Promise<void> {
  try {
    await dispatchTenant(tenantId);
  } catch (e) {
    warn("boost campaign dispatch deferred", { error: e instanceof Error ? e.name : "unknown" });
  }
}

// --- results and stopping ------------------------------------------------------------------------------

/**
 * Read Meta's counts and its review of the ad for a boost and store them. Errors leave the stored
 * figures as they were.
 */
export async function refreshResults(tenantId: string, b: BoostRecord): Promise<BoostRecord> {
  if (!b.meta || !b.metaCampaignId) return b;
  try {
    const { token, connection } = await metaTokenFor(tenantId, false);
    if (b.metaAdAccountId && connection.adAccountId !== b.metaAdAccountId) return b;
    const counts = await metaCampaignResults(token, b.metaCampaignId, b.meta.currency);
    const review = b.metaAdId ? await metaAdReview(token, b.metaAdId) : null;
    const r: StoredResults = { ...counts, metaReview: review ?? b.metaReview };
    const orm = await getOrm();
    await withTenant(orm, { tenantID: tenantId }, (em) => storeResults(em, b.id, r));
    return { ...b, ...r, resultsAt: new Date().toISOString() };
  } catch (e) {
    if (e instanceof MetaTokenInvalid)
      await flagMetaReconnect(tenantId, "Meta refused the access: connect the ad account again");
    return b;
  }
}

/**
 * The academy's connection now uses another ad account than the one the boost's advert was made in
 * (a new connect picked another account): Academorix can't reach that advert any more.
 */
export class BoostAccountChanged extends Error {
  constructor() {
    super("the boost's advert is in another ad account");
    this.name = "BoostAccountChanged";
  }
}

/**
 * Switch a boost's Meta campaign. Throws `MetaReconnectRequired`, `BoostAccountChanged` or a
 * `MetaGraphError`. `held` is a token and connection the caller read before purging them (a
 * disconnect); otherwise the stored ones are used.
 */
export async function setBoostOnMeta(
  tenantId: string,
  b: BoostRecord,
  status: "ACTIVE" | "PAUSED" | "ARCHIVED",
  held: MetaUse | null = null,
): Promise<void> {
  if (!b.metaCampaignId) return;
  const { token, connection } = held ?? (await metaTokenFor(tenantId, status === "ACTIVE"));
  if (b.metaAdAccountId && connection.adAccountId !== b.metaAdAccountId)
    throw new BoostAccountChanged();
  try {
    await setMetaCampaignStatus(token, b.metaCampaignId, status);
  } catch (e) {
    if (e instanceof MetaTokenInvalid) {
      await flagMetaReconnect(tenantId, "Meta refused the access: connect the ad account again");
      throw new MetaReconnectRequired();
    }
    throw e;
  }
}

const SYSTEM = (tenantId: string) => authAs({ tenantID: tenantId, name: "Boost" });

/** Pause a boost's advert on Meta, best effort (a refused token can't pause anything). */
async function pauseOnMeta(
  tenantId: string,
  b: BoostRecord,
  reason: string,
  held: MetaUse | null,
): Promise<void> {
  try {
    await setBoostOnMeta(tenantId, b, "PAUSED", held);
  } catch (e) {
    warn("boost pause on meta failed", { reason, error: e instanceof Error ? e.name : "unknown" });
  }
}

/**
 * Stop one boost that may be spending. A launching one is moved to failed first (waiting for a
 * switch-on in flight) and then paused with the campaign id the move answers; one that went active
 * meanwhile is stopped as a running one: paused on Meta, then moved to paused. False when another
 * stop or a member got there first.
 */
async function stopOne(
  tenantId: string,
  b: BoostRecord,
  reason: Exclude<BoostPauseReason, "member">,
  by: string | null,
  held: MetaUse | null,
): Promise<boolean> {
  const orm = await getOrm();
  let current: BoostRecord | null = b;
  if (b.state === "launching") {
    const failed = await withTenant(orm, { tenantID: tenantId }, (em) =>
      failLaunching(em, b.id, LAUNCH_STOPPED),
    );
    if (failed) {
      await pauseOnMeta(tenantId, failed, reason, held);
      await recordAudit(SYSTEM(tenantId), tenantId, {
        action: "boost.failed",
        scopePath: "root",
        target: { type: "boost", id: b.id, label: b.name },
        changes: [{ field: "state", before: "launching", after: "failed", class: "public" }],
        reason,
      });
      return true;
    }
    current = await withTenant(orm, { tenantID: tenantId }, (em) => loadBoost(em, b.id));
  }
  if (!current || current.state !== "active") return false;
  const running = current;
  await pauseOnMeta(tenantId, running, reason, held);
  const moved = await withTenant(orm, { tenantID: tenantId }, (em) =>
    moveBoost(em, running.id, ["active"], "paused", null, {
      pause_reason: reason,
      paused_at: new Date().toISOString(),
      paused_by: by ? fromPublicId("user", by) : null,
    }),
  );
  if (!moved) return false;
  await recordAudit(SYSTEM(tenantId), tenantId, {
    action: "boost.paused",
    scopePath: "root",
    target: { type: "boost", id: running.id, label: running.name },
    changes: [{ field: "state", before: "active", after: "paused", class: "public" }],
    reason,
  });
  return true;
}

/**
 * Stop every boost of the academy that may be spending on Meta (a disconnect, a switch turned off,
 * the add-on ended): a launch is failed, a running advert paused (Meta is asked best effort; the row
 * still records why it stopped). `held` is the token a disconnect read before purging it. Returns
 * how many boosts were stopped here.
 */
export async function stopSpending(
  tenantId: string,
  reason: Exclude<BoostPauseReason, "member">,
  by: string | null,
  held: MetaUse | null = null,
): Promise<number> {
  const orm = await getOrm();
  const live = await withTenant(orm, { tenantID: tenantId }, (em) => liveBoosts(em));
  let stopped = 0;
  for (const b of live) {
    if (!b.meta || !boostMaySpend(b.state)) continue;
    if (await stopOne(tenantId, b, reason, by, held)) stopped++;
  }
  return stopped;
}

/**
 * Pause every advert whose picture shows this athlete (a family took back the photo consent the
 * picture needs, or the athlete is no longer shown): a launch is failed, a running advert paused on
 * Meta, best effort, and the row records why (`consent_withdrawn`). Returns how many were stopped.
 */
export async function stopBoostsShowing(tenantId: string, athleteId: string): Promise<number> {
  const orm = await getOrm();
  const live = await withTenant(orm, { tenantID: tenantId }, (em) => liveBoosts(em));
  const showing = live.filter((b) => b.meta?.imageKey && boostMaySpend(b.state));
  if (!showing.length) return 0;
  const pictures = new Set(await picturesOf(tenantId, athleteId));
  let stopped = 0;
  for (const b of showing)
    if (b.meta?.imageKey && pictures.has(b.meta.imageKey))
      if (await stopOne(tenantId, b, "consent_withdrawn", null, null)) stopped++;
  return stopped;
}

/**
 * The hourly check for one academy: a boost past its end date ends; a running advert pauses when
 * Boost or the connector is switched off or the add-on ended; one whose picture's consent no longer
 * covers advertising pauses; an interrupted launch is stopped; every running advert's counts and
 * Meta's review are refreshed.
 */
export async function syncTenantBoosts(tenantId: string, now = new Date()): Promise<void> {
  const orm = await getOrm();
  const live = await withTenant(orm, { tenantID: tenantId }, (em) => liveBoosts(em));
  if (live.length === 0) return;
  const switchedOn = (await boostOn(tenantId)) && (await metaAdsOn(tenantId));
  const app = await hasAdsApp(tenantId);
  if (live.some((b) => b.meta && boostMaySpend(b.state)) && (!switchedOn || !app))
    await stopSpending(tenantId, switchedOn ? "add_on_ended" : "switched_off", null);
  // An advert's picture whose consent no longer covers advertising stops at once (a lost event is
  // caught here); it runs again only once every tagged athlete is covered again (resume re-checks).
  const pictured = await withTenant(orm, { tenantID: tenantId }, (em) => liveBoosts(em));
  for (const b of pictured)
    if (b.meta?.imageKey && boostMaySpend(b.state)) {
      const check = await pictureConsent(tenantId, b.meta.imageKey);
      if (!check.ok) await stopOne(tenantId, b, "consent_withdrawn", null, null);
    }
  const again = await withTenant(orm, { tenantID: tenantId }, (em) => liveBoosts(em));
  for (const b of again) {
    if (b.state === "launching" && now.getTime() - Date.parse(b.updatedAt) > LAUNCH_STUCK_MS) {
      // Fail first (waits for a switch-on in flight), then pause the campaign the move answers.
      const failed = await withTenant(orm, { tenantID: tenantId }, (em) =>
        failLaunching(em, b.id, LAUNCH_STOPPED),
      );
      if (failed) await pauseOnMeta(tenantId, failed, "launch_stuck", null);
      continue;
    }
    if (b.state === "launching") continue;
    if (Date.parse(b.endsAt) <= now.getTime()) {
      try {
        await setBoostOnMeta(tenantId, b, "ARCHIVED");
      } catch {
        // Meta stops delivery at the ad set's end time anyway
      }
      const fresh = await refreshResults(tenantId, b);
      const ended = await withTenant(orm, { tenantID: tenantId }, (em) =>
        moveBoost(em, b.id, ["active", "paused"], "ended", null, { ended_at: now.toISOString() }),
      );
      if (ended)
        await recordAudit(SYSTEM(tenantId), tenantId, {
          action: "boost.ended",
          scopePath: "root",
          target: { type: "boost", id: b.id, label: b.name },
          changes: [
            { field: "state", before: b.state, after: "ended", class: "public" },
            { field: "spendMinor", after: fresh.spendMinor, class: "public" },
          ],
        });
      continue;
    }
    if (b.state === "active") await refreshResults(tenantId, b);
  }
}
