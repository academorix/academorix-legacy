import {
  abRate,
  campaignEditable,
  canTransitionCampaign,
  emptyAudience,
  isMarketingChannel,
  needsApproval,
  sendTimes,
  validateContent,
  validateAbTest,
  validateInApp,
  validateSchedule,
  type AbTest,
  type AudienceFilters,
  type CampaignSchedule,
  type CampaignState,
  type InAppSpec,
  type MarketingChannel,
  type MarketingContent,
  type MarketingLocale,
} from "@academorix/domain";
import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  toPublicId,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";

import { can, requirePermission } from "#lib/authz";
import { withoutDemoTenants } from "#lib/demo-tenants";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit } from "#lib/rate-limit";
import { announce, recordChange } from "#lib/realtime/changes";
import {
  audienceNames,
  cleanFilters,
  describeFilters,
  evaluate,
} from "../services/audiences.service";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import {
  abStatsFor,
  abVariantMessageOf,
  academyName,
  allChannels,
  CAMPAIGN_COLUMNS,
  dispatchTenant,
  knownTenants,
  loadCampaign,
  renderFor,
  resultsFor,
  toCampaign,
  type CampaignRecord,
} from "../services/campaigns.service";
import { gate } from "../../marketing/functions/gate.function";
import { sendConfirmations } from "../../consent/actions/imports.action";
import { campaignReadiness, type ReadinessWire } from "../functions/readiness.function";
import { campaignStateChanged } from "../../../infra/topics";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { readSettings, type MarketingSettings } from "../services/settings.service";
import { inTenant, me, namesOf, rootOf, type Caller } from "../services/shared.service";
import { tid } from "../services/tenant-sql.service";
import type {
  CampaignDetailWire,
  CampaignResultsViewWire,
  CampaignSummaryWire,
  OverviewWire,
} from "../../marketing/functions/wire.function";
import { callerName } from "../../site/actions/caller-name";

/*
 * Campaigns and single sends (Requirement 2). Reads need `marketing.view`; writes
 * `marketing.manage`; approval `marketing.approve` by a member other than the one who asked to
 * send (2.6). Every write carries an Idempotency-Key and leaves an audit event.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const view = (a: Caller) => requirePermission(a, "marketing.view", null);
const manage = (a: Caller) => requirePermission(a, "marketing.manage", null);

/** Per-tenant limits: 30 schedules / hour, 20 test sends / hour per member. */
const SCHEDULE_LIMIT = { bucket: "campaign-schedule", max: 30, windowMs: 3_600_000 };
const TEST_LIMIT = { bucket: "campaign-test", max: 20, windowMs: 3_600_000 };

function checkChannels(channels: readonly string[]): MarketingChannel[] {
  const out = [...new Set(channels)].filter(isMarketingChannel);
  if (out.length === 0 || out.length !== new Set(channels).size)
    throw coded.invalidArgument(
      "marketing_pick_at_least_one_channel_email_push",
      "Pick at least one channel: email, push, in-app or SMS",
    );
  if (out.length !== channels.length)
    throw coded.invalidArgument("marketing_list_each_channel_once", "List each channel once");
  return out;
}

function checkContent(content: MarketingContent | null | undefined): MarketingContent {
  if (!content || typeof content !== "object" || !content.default)
    throw coded.invalidArgument("marketing_write_message", "Write the message");
  const problems = validateContent(content);
  if (problems.length)
    throw coded.invalidArgument("marketing_api_campaigns_invalid_input", problems[0]!);
  return content;
}

/**
 * A/B setup from a client (row 2.74): bulk campaigns only; each variant's content and channels
 * are checked like the campaign's own. The dispatcher's fields (winner, decideAt) are dropped.
 */
function checkAbTest(ab: AbTest | null | undefined, kind: string): AbTest | null {
  if (!ab) return null;
  if (kind !== "bulk")
    throw coded.invalidArgument(
      "marketing_single_send_cannot_be_ab_test",
      "A single send can't be an A/B test",
    );
  const problems = validateAbTest(ab);
  if (problems.length)
    throw coded.invalidArgument("marketing_api_campaigns_invalid_input", problems[0]!);
  return {
    variants: ab.variants.map((v) => ({
      key: v.key,
      content: v.content ? checkContent(v.content) : null,
      channels: v.channels?.length ? checkChannels(v.channels) : null,
    })),
    testPercent: ab.testPercent,
    metric: ab.metric,
    waitHours: ab.waitHours,
  };
}

/**
 * An in-app campaign (row R1-100) is a bulk send on the in-app channel only, never an A/B test;
 * its window, button and copy are checked per format (`validateInApp`). Fields a client may
 * not set are dropped; times are normalised to ISO.
 */
function checkInApp(
  inApp: InAppSpec | null | undefined,
  input: {
    kind: string;
    channels: readonly string[];
    content: MarketingContent;
    abTest: AbTest | null;
  },
): InAppSpec | null {
  if (!inApp) return null;
  if (input.kind !== "bulk")
    throw coded.invalidArgument(
      "marketing_in_app_bulk_only",
      "An in-app message goes to an audience, not a single household",
    );
  if (input.channels.length !== 1 || input.channels[0] !== "in_app")
    throw coded.invalidArgument(
      "marketing_in_app_channel_only",
      "An in-app message uses the in-app channel only",
    );
  if (input.abTest)
    throw coded.invalidArgument(
      "marketing_in_app_no_ab_test",
      "An in-app message can't be an A/B test",
    );
  const problems = validateInApp(inApp, input.content);
  if (problems.length) throw coded.invalidArgument("marketing_in_app_invalid", problems[0]!);
  const label: Partial<Record<MarketingLocale, string>> = {};
  for (const l of ["en", "ar", "ru"] as const) {
    const v = inApp.cta?.label?.[l]?.trim();
    if (v) label[l] = v;
  }
  return {
    format: inApp.format,
    startsAt: inApp.startsAt ? new Date(inApp.startsAt).toISOString() : null,
    endsAt: inApp.endsAt ? new Date(inApp.endsAt).toISOString() : null,
    cta: inApp.cta ? { label, url: inApp.cta.url.trim() } : null,
    // A pop-up and the website bar can always be closed (validateInApp refuses otherwise).
    dismissible: inApp.dismissible === true,
  };
}

/** The website bar's audience: visitors of the public site, nobody in particular. */
const websiteVisitors = () => ({
  audienceId: null,
  filters: emptyAudience(),
  label: "Website visitors",
});

async function summaries(
  em: EntityManager,
  rows: CampaignRecord[],
): Promise<CampaignSummaryWire[]> {
  const results = await resultsFor(
    em,
    rows.map((r) => r.id),
  );
  const names = await namesOf(rows.map((r) => r.createdBy));
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
    state: c.state,
    channels: c.channels,
    audienceLabel: c.audienceLabel,
    recipients: c.recipients,
    sendAt: c.nextSendAt?.toISOString() ?? null,
    sentAt: c.sentAt?.toISOString() ?? null,
    createdByName: names.get(c.createdBy) ?? "A member",
    createdAt: c.createdAt.toISOString(),
    results: results.get(c.id)!,
  }));
}

async function detail(
  em: EntityManager,
  a: Caller,
  c: CampaignRecord,
): Promise<CampaignDetailWire> {
  const [summary] = await summaries(em, [c]);
  const settings = await readSettings(em);
  const names = await namesOf([c.approvedBy, c.requestedBy]);
  const manager = can(a, "marketing.manage", null);
  const approver = can(a, "marketing.approve", null);
  return {
    ...summary!,
    audienceId: c.audienceId,
    audience: c.audience,
    templateId: c.templateId,
    content: c.content,
    schedule: c.schedule,
    nextSendTimes:
      c.schedule &&
      (c.state === "scheduled" || c.state === "draft" || c.state === "awaiting_approval")
        ? sendTimes(c.schedule, settings, c.nextSendAt ?? new Date()).map((t) => t.toISOString())
        : [],
    approvalRequired: needsApproval(c.recipients, settings.approvalThreshold),
    approvedByName: c.approvedBy ? (names.get(c.approvedBy) ?? "A member") : null,
    approvedAt: c.approvedAt?.toISOString() ?? null,
    requestedByName: c.requestedBy ? (names.get(c.requestedBy) ?? "A member") : null,
    cancelledAt: c.cancelledAt?.toISOString() ?? null,
    version: c.version,
    abTest: c.abTest,
    inApp: c.inApp,
    can: {
      edit: manager && campaignEditable(c.state),
      send: manager && c.state === "draft",
      approve: approver && c.state === "awaiting_approval" && c.requestedBy !== a.userID,
      cancel:
        manager &&
        (c.state === "draft" || c.state === "awaiting_approval" || c.state === "scheduled"),
      testSend: manager,
    },
  };
}

async function mustLoad(em: EntityManager, id: string): Promise<CampaignRecord> {
  let c: CampaignRecord | null = null;
  try {
    c = await loadCampaign(em, id);
  } catch {
    c = null; // a malformed / foreign id is simply not found
  }
  if (!c) throw coded.notFound("marketing_campaign_not_found", "campaign not found");
  return c;
}

async function publishState(
  a: Caller,
  c: CampaignRecord,
  state: CampaignState,
  recipients: number,
) {
  await campaignStateChanged
    .publish({
      version: 1,
      tenantId: a.tenantID,
      campaignId: c.id,
      state,
      channels: c.channels,
      recipients,
      occurredAt: new Date().toISOString(),
    })
    .catch(() => undefined);
}

/** Run the dispatcher right away when something became due (a "now" send, an approval). */
async function kick(tenantId: string) {
  try {
    await dispatchTenant(tenantId);
  } catch (e) {
    warn("marketing dispatch after schedule failed", {
      error: e instanceof Error ? e.message : "error",
    });
  }
}

// --- reads ---------------------------------------------------------------------------------------

/** `GET /marketing/overview` — counts, the latest three campaigns, consented people, channels. */
export const marketingOverview = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/overview" },
  async (): Promise<OverviewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const out = await inTenant(a, async (em) => {
        const counts = await em.execute<{ scheduled: number; awaiting: number; sent: number }[]>(
          `SELECT count(*) FILTER (WHERE state = 'scheduled')::int AS scheduled,
                  count(*) FILTER (WHERE state = 'awaiting_approval')::int AS awaiting,
                  count(*) FILTER (WHERE state = 'sent' AND sent_at >= date_trunc('month', now()))::int AS sent
             FROM campaigns WHERE tenant_id = ?::uuid`,
          [tid(em)],
        );
        const latest = await em.execute<Parameters<typeof toCampaign>[0][]>(
          `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns WHERE tenant_id = ?::uuid
            ORDER BY created_at DESC, id DESC LIMIT 3`,
          [tid(em)],
        );
        const consented = await em.execute<{ channel: string; n: number }[]>(
          `SELECT channel, count(*)::int AS n FROM (
             SELECT DISTINCT ON (user_id, channel) user_id, channel, value FROM consent_records
              WHERE tenant_id = ?::uuid
              ORDER BY user_id, channel, at DESC, (value = 'opt_out') DESC
           ) latest WHERE value = 'opt_in' GROUP BY channel`,
          [tid(em)],
        );
        return {
          campaigns: {
            scheduled: counts[0]?.scheduled ?? 0,
            awaitingApproval: counts[0]?.awaiting ?? 0,
            sentThisMonth: counts[0]?.sent ?? 0,
          },
          latest: await summaries(em, latest.map(toCampaign)),
          consentedRecipients: Object.fromEntries(consented.map((r) => [r.channel, r.n])),
        };
      });
      let sms: { available: boolean; note: string | null } = {
        available: false,
        note: "SMS isn't set up",
      };
      try {
        const cfg = await notifications.smsProviderConfig();
        sms =
          cfg.status === "verified"
            ? { available: true, note: null }
            : {
                available: false,
                note: cfg.status === "paused" ? "SMS is paused" : "SMS isn't verified yet",
              };
      } catch {
        // keep "not set up"
      }
      return {
        ...out,
        channels: [
          { channel: "email", available: true, note: null },
          { channel: "push", available: true, note: null },
          { channel: "in_app", available: true, note: null },
          { channel: "sms", ...sms },
        ],
      };
    }),
);

interface CampaignQueryWire {
  state?: Query<"state">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

/** `GET /marketing/campaigns` — newest first, cursor-paginated (≤ 100). */
export const campaigns = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/campaigns" },
  async (
    req: CampaignQueryWire,
  ): Promise<{ items: CampaignSummaryWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const limit = pageLimit(req.limit, 30);
      let cursor: ReturnType<typeof decodeCursor>;
      try {
        cursor = decodeCursor(req.cursor);
      } catch {
        throw coded.invalidArgument("marketing_invalid_cursor", "invalid cursor");
      }
      return inTenant(a, async (em) => {
        const where: string[] = [];
        const params: unknown[] = [tid(em)];
        if (req.state) {
          where.push(`state = ?`);
          params.push(req.state);
        }
        if (cursor) {
          where.push(`(created_at, id) < (?::timestamptz, ?::uuid)`);
          params.push(String(cursor.k), fromPublicId("campaign", cursor.id));
        }
        const rows = (
          await em.execute<Parameters<typeof toCampaign>[0][]>(
            `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns
              WHERE tenant_id = ?::uuid ${where.map((w) => "AND " + w).join(" ")}
              ORDER BY created_at DESC, id DESC LIMIT ${limit + 1}`,
            params,
          )
        ).map(toCampaign);
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: await summaries(em, page),
          nextCursor:
            rows.length > limit && last
              ? encodeCursor({ k: last.createdAt.toISOString(), id: last.id })
              : null,
        };
      });
    }),
);

/** `GET /marketing/campaigns/:campaignId` */
export const campaign = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/campaigns/:campaignId",
  },
  async ({ campaignId }: { campaignId: string }): Promise<CampaignDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      return inTenant(a, async (em) => detail(em, a, await mustLoad(em, campaignId)));
    }),
);

/** `GET /marketing/campaigns/:campaignId/results` — measures + the latest 50 rows (names only). */
export const campaignResults = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/campaigns/:campaignId/results",
  },
  async ({ campaignId }: { campaignId: string }): Promise<CampaignResultsViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      return inTenant(a, async (em) => {
        const c = await mustLoad(em, campaignId);
        const results = (await resultsFor(em, [c.id])).get(c.id)!;
        const rows = await em.execute<
          {
            id: string;
            user_id: string;
            channel: string;
            status: string;
            reason: string | null;
            at: Date;
          }[]
        >(
          `SELECT id::text AS id, user_id::text AS user_id, channel, status, reason, updated_at AS at
             FROM sends WHERE campaign_id = ? AND tenant_id = ?::uuid
            ORDER BY updated_at DESC, id DESC LIMIT 50`,
          [fromPublicId("campaign", c.id), tid(em)],
        );
        const userIds = rows.map((r) => toPublicId("user", r.user_id));
        const names = await namesOf(userIds);
        return {
          campaignId: c.id,
          state: c.state,
          results,
          recent: rows.map((r, i) => ({
            id: toPublicId("marketingSend", r.id),
            recipientName: names.get(userIds[i]!) ?? "A family member",
            channel: r.channel,
            status: r.status,
            reason: r.reason,
            at: new Date(r.at).toISOString(),
          })),
          updatedAt: new Date().toISOString(),
          ab: c.abTest
            ? {
                metric: c.abTest.metric,
                winner: c.abTest.winner ?? null,
                decideAt: c.abTest.decideAt ?? null,
                variants: (await abStatsFor(em, c.id)).map((v) => ({
                  ...v,
                  rate: abRate(v, c.abTest!.metric),
                })),
              }
            : null,
        };
      });
    }),
);

// --- writes --------------------------------------------------------------------------------------

interface CampaignInputWire extends Idem {
  name: string;
  kind: string;
  audienceId?: string | null;
  audience?: AudienceFilters | null;
  channels: string[];
  templateId?: string | null;
  content: MarketingContent;
  /** Test variants first (bulk only); null / absent = no A/B test. */
  abTest?: AbTest | null;
  /** An in-app format (row R1-100): the in-app channel only; null / absent = an ordinary campaign. */
  inApp?: InAppSpec | null;
}

async function audienceFrom(
  em: EntityManager,
  a: Caller,
  input: { audienceId?: string | null; audience?: AudienceFilters | null },
): Promise<{ audienceId: string | null; filters: AudienceFilters; label: string }> {
  if (input.audienceId) {
    let rows: { filters: AudienceFilters; name: string }[] = [];
    try {
      rows = await em.execute<{ filters: AudienceFilters; name: string }[]>(
        `SELECT filters, name FROM audiences
          WHERE id = ? AND tenant_id = ?::uuid AND archived_at IS NULL`,
        [fromPublicId("audience", input.audienceId), tid(em)],
      );
    } catch {
      rows = [];
    }
    if (!rows[0]) throw coded.notFound("marketing_audience_not_found", "audience not found");
    return {
      audienceId: input.audienceId,
      filters: cleanFilters(rows[0].filters),
      label: rows[0].name,
    };
  }
  const filters = cleanFilters(input.audience);
  return { audienceId: null, filters, label: describeFilters(filters, await audienceNames(a)) };
}

async function templateExists(em: EntityManager, id: string | null | undefined) {
  if (!id) return null;
  try {
    const rows = await em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM templates
        WHERE id = ? AND tenant_id = ?::uuid AND archived_at IS NULL`,
      [fromPublicId("marketingTemplate", id), tid(em)],
    );
    if (rows[0]) return id;
  } catch {
    // fall through
  }
  throw coded.notFound("marketing_template_not_found", "template not found");
}

/** `POST /marketing/campaigns` — a draft (bulk, or single for a household). */
export const createCampaign = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/campaigns" },
  async (req: CampaignInputWire): Promise<CampaignDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      const name = req.name.trim();
      if (name.length < 2 || name.length > 120)
        throw coded.invalidArgument("marketing_name_campaign", "Name the campaign");
      if (req.kind !== "bulk" && req.kind !== "single")
        throw coded.invalidArgument("marketing_kind_is_bulk_or_single", "kind is bulk or single");
      if (req.kind === "single" && !req.audience?.userIds?.length)
        throw coded.invalidArgument(
          "marketing_single_send_names_household_s",
          "A single send names the household's people",
        );
      const channels = checkChannels(req.channels);
      const content = checkContent(req.content);
      const abTest = checkAbTest(req.abTest, req.kind);
      const inApp = checkInApp(req.inApp, { kind: req.kind, channels, content, abTest });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createCampaign",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const aud =
              inApp?.format === "website_bar" ? websiteVisitors() : await audienceFrom(em, a, req);
            const templateId = await templateExists(em, req.templateId);
            const id = newPublicId("campaign");
            await em.execute(
              `INSERT INTO campaigns (id, tenant_id, name, kind, state, audience_id, audience, audience_label,
                                      channels, template_id, content, schedule, recipients, created_by,
                                      created_at, updated_at, version, ab_test, in_app)
               VALUES (?, ?::uuid, ?, ?, 'draft', ?, ?::jsonb, ?,
                       ?::text[], ?, ?::jsonb, NULL, 0, ?, now(), now(), 1, ?::jsonb, ?::jsonb)`,
              [
                fromPublicId("campaign", id),
                tid(em),
                name,
                req.kind,
                aud.audienceId ? fromPublicId("audience", aud.audienceId) : null,
                JSON.stringify(aud.filters),
                aud.label,
                `{${channels.join(",")}}`,
                templateId ? fromPublicId("marketingTemplate", templateId) : null,
                JSON.stringify(content),
                fromPublicId("user", a.userID),
                abTest ? JSON.stringify(abTest) : null,
                inApp ? JSON.stringify(inApp) : null,
              ],
            );
            const c = await mustLoad(em, id);
            await recordAudit(a, a.tenantID, {
              action: "campaign.created",
              scopePath: rootOf(a),
              target: { type: "campaign", id, label: name },
              changes: [
                { field: "kind", after: req.kind, class: "public" },
                { field: "channels", after: channels, class: "public" },
                { field: "audience", after: aud.label, class: "public" },
                ...(inApp
                  ? [{ field: "inAppFormat", after: inApp.format, class: "public" as const }]
                  : []),
                ...(abTest
                  ? [
                      {
                        field: "abVariants",
                        after: abTest.variants.length,
                        class: "public" as const,
                      },
                    ]
                  : []),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "campaign", c.id, "create"),
              ),
            );
            return detail(em, a, c);
          }),
      );
    }),
);

interface CampaignPatchWire extends Idem {
  campaignId: string;
  version: number;
  name?: string;
  audienceId?: string | null;
  audience?: AudienceFilters | null;
  channels?: string[];
  templateId?: string | null;
  content?: MarketingContent;
  /** null removes the A/B test; absent leaves it as it is. */
  abTest?: AbTest | null;
  /** null makes it an ordinary campaign; absent leaves it as it is. */
  inApp?: InAppSpec | null;
}

/** `PATCH /marketing/campaigns/:campaignId` — draft / awaiting approval only (back to draft). */
export const updateCampaign = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/marketing/campaigns/:campaignId",
  },
  async (req: CampaignPatchWire): Promise<CampaignDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateCampaign",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const c = await mustLoad(em, req.campaignId);
            if (c.version !== req.version)
              throw coded.aborted(
                "marketing_campaign_changed_reload_and_try_again",
                "The campaign changed — reload and try again",
              );
            if (!campaignEditable(c.state))
              throw coded.failedPrecondition(
                "marketing_scheduled_or_sent_campaign_cannot",
                "A scheduled or sent campaign can't be edited",
              );
            const name = req.name !== undefined ? req.name.trim() : c.name;
            if (name.length < 2 || name.length > 120)
              throw coded.invalidArgument("marketing_name_campaign", "Name the campaign");
            const channels = req.channels ? checkChannels(req.channels) : c.channels;
            const content = req.content ? checkContent(req.content) : c.content;
            const abTest = req.abTest !== undefined ? checkAbTest(req.abTest, c.kind) : c.abTest;
            // The format is checked again against the edited channels and copy.
            const inApp = checkInApp(req.inApp !== undefined ? req.inApp : c.inApp, {
              kind: c.kind,
              channels,
              content,
              abTest,
            });
            const aud =
              inApp?.format === "website_bar"
                ? websiteVisitors()
                : req.audienceId !== undefined || req.audience !== undefined
                  ? await audienceFrom(em, a, req)
                  : { audienceId: c.audienceId, filters: c.audience, label: c.audienceLabel };
            if (c.kind === "single" && !aud.filters.userIds?.length)
              throw coded.invalidArgument(
                "marketing_single_send_names_household_s",
                "A single send names the household's people",
              );
            const templateId =
              req.templateId !== undefined
                ? await templateExists(em, req.templateId)
                : c.templateId;
            // Editing invalidates an approval request: back to draft (2.6).
            await em.execute(
              `UPDATE campaigns SET name = ?, audience_id = ?, audience = ?::jsonb, audience_label = ?,
                      channels = ?::text[], template_id = ?, content = ?::jsonb, ab_test = ?::jsonb, in_app = ?::jsonb, state = 'draft',
                      requested_by = NULL, approved_by = NULL, approved_at = NULL,
                      updated_at = now(), version = version + 1
                WHERE id = ? AND tenant_id = ?::uuid AND version = ?`,
              [
                name,
                aud.audienceId ? fromPublicId("audience", aud.audienceId) : null,
                JSON.stringify(aud.filters),
                aud.label,
                `{${channels.join(",")}}`,
                templateId ? fromPublicId("marketingTemplate", templateId) : null,
                JSON.stringify(content),
                abTest ? JSON.stringify(abTest) : null,
                inApp ? JSON.stringify(inApp) : null,
                fromPublicId("campaign", c.id),
                tid(em),
                c.version,
              ],
            );
            const after = await mustLoad(em, c.id);
            await recordAudit(a, a.tenantID, {
              action: "campaign.updated",
              scopePath: rootOf(a),
              target: { type: "campaign", id: c.id, label: name },
              changes: [
                ...(name !== c.name
                  ? [{ field: "name", before: c.name, after: name, class: "public" as const }]
                  : []),
                ...(req.channels
                  ? [
                      {
                        field: "channels",
                        before: c.channels,
                        after: channels,
                        class: "public" as const,
                      },
                    ]
                  : []),
                ...(aud.label !== c.audienceLabel
                  ? [
                      {
                        field: "audience",
                        before: c.audienceLabel,
                        after: aud.label,
                        class: "public" as const,
                      },
                    ]
                  : []),
                ...(req.content
                  ? [{ field: "content", after: "edited", class: "public" as const }]
                  : []),
                ...(req.abTest !== undefined
                  ? [
                      {
                        field: "abVariants",
                        before: c.abTest?.variants.length ?? 0,
                        after: abTest?.variants.length ?? 0,
                        class: "public" as const,
                      },
                    ]
                  : []),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "campaign", c.id, "update"),
              ),
            );
            return detail(em, a, after);
          }),
      );
    }),
);

/** `GET /marketing/campaigns/:campaignId/validation` — the explicit validation stage: a dry run of what scheduling checks. */
export const validateCampaignReadiness = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/campaigns/:campaignId/validation",
  },
  async ({ campaignId }: { campaignId: string }): Promise<ReadinessWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return inTenant(a, async (em) => {
        const c = await mustLoad(em, campaignId);
        const settings = await readSettings(em);
        const ev = await evaluate(em, c.audience, allChannels(c), a);
        return campaignReadiness({
          content: c.content,
          reachable: new Set(ev.pairs.map((p) => p.recipient.userId)).size,
          approvalThreshold: settings.approvalThreshold,
        });
      });
    }),
);

interface ScheduleWire extends Idem {
  campaignId: string;
  version: number;
  schedule: CampaignSchedule;
}

function firstSend(schedule: CampaignSchedule, settings: MarketingSettings, now: Date): Date {
  const t = sendTimes(schedule, settings, now, 1)[0];
  if (!t)
    throw coded.invalidArgument(
      "marketing_schedule_has_no_send_time_left",
      "The schedule has no send time left",
    );
  return t;
}

/**
 * `PUT /marketing/campaigns/:campaignId/schedule` — now, later or weekly. Over the approval
 * threshold the campaign waits in `awaiting_approval` for another member (2.6); otherwise it is
 * `scheduled` at the first send time outside quiet hours (2.5). "Now" dispatches at once.
 */
export const scheduleCampaign = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/campaigns/:campaignId/schedule",
  },
  async (req: ScheduleWire): Promise<CampaignDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      const now = new Date();
      const problems = validateSchedule(req.schedule, now);
      if (problems.length)
        throw coded.invalidArgument("marketing_api_campaigns_invalid_input", problems[0]!);
      await hit(sendLimits, SCHEDULE_LIMIT, a.tenantID);
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "scheduleCampaign",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const c = await mustLoad(em, req.campaignId);
            if (c.version !== req.version)
              throw coded.aborted(
                "marketing_campaign_changed_reload_and_try_again",
                "The campaign changed — reload and try again",
              );
            if (c.state !== "draft")
              throw coded.failedPrecondition(
                "marketing_only_draft_can_be_scheduled",
                "Only a draft can be scheduled",
              );
            checkContent(c.content);
            if (c.inApp && req.schedule.kind === "weekly")
              throw coded.invalidArgument(
                "marketing_in_app_sent_once",
                "An in-app message is sent once — pick now or a date",
              );
            if (c.inApp?.endsAt && Date.parse(c.inApp.endsAt) <= now.getTime())
              throw coded.failedPrecondition(
                "marketing_in_app_window_over",
                "This message's showing time is over — pick new dates",
              );
            if (c.abTest && req.schedule.kind === "weekly")
              throw coded.invalidArgument(
                "marketing_ab_test_is_sent_once",
                "An A/B test is sent once — pick now or a date",
              );
            const settings = await readSettings(em);
            // A website bar (R1-100) is public content: no recipients, no consent, no approval.
            const publicBar = c.inApp?.format === "website_bar";
            const ev = publicBar ? null : await evaluate(em, c.audience, allChannels(c), a);
            const reachable = ev ? new Set(ev.pairs.map((p) => p.recipient.userId)).size : 0;
            if (!publicBar && reachable === 0)
              throw coded.failedPrecondition(
                "marketing_no_one_in_this_audience_has_opted",
                "No one in this audience has opted in on the chosen channels",
              );
            const approval = needsApproval(reachable, settings.approvalThreshold);
            const state: CampaignState = approval ? "awaiting_approval" : "scheduled";
            if (!canTransitionCampaign(c.state, state))
              throw coded.failedPrecondition(
                "marketing_campaign_cannot_be_scheduled_now",
                "The campaign can't be scheduled now",
              );
            const at = firstSend(req.schedule, settings, now);
            await em.execute(
              `UPDATE campaigns SET state = ?, schedule = ?::jsonb, recipients = ?, next_send_at = ?,
                      requested_by = ?, approved_by = NULL, approved_at = NULL,
                      updated_at = now(), version = version + 1
                WHERE id = ? AND tenant_id = ?::uuid AND version = ?`,
              [
                state,
                JSON.stringify(req.schedule),
                reachable,
                at.toISOString(),
                fromPublicId("user", a.userID),
                fromPublicId("campaign", c.id),
                tid(em),
                c.version,
              ],
            );
            const after = await mustLoad(em, c.id);
            await recordAudit(a, a.tenantID, {
              action: "campaign.scheduled",
              scopePath: rootOf(a),
              target: { type: "campaign", id: c.id, label: c.name },
              changes: [
                { field: "state", before: c.state, after: state, class: "public" },
                { field: "schedule", after: req.schedule.kind, class: "public" },
                { field: "sendAt", after: at.toISOString(), class: "public" },
                { field: "recipients", after: reachable, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "campaign", c.id, "update"),
              ),
            );
            await publishState(a, after, state, reachable);
            return { due: state === "scheduled" && at.getTime() <= now.getTime() + 1000, id: c.id };
          }),
      );
      if (out.due) await kick(a.tenantID);
      return inTenant(a, async (em) => detail(em, a, await mustLoad(em, out.id)));
    }),
);

interface TransitionWire extends Idem {
  campaignId: string;
  version: number;
}

/** `PUT /marketing/campaigns/:campaignId/approve` — `marketing.approve`, not the requester. */
export const approveCampaign = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/campaigns/:campaignId/approve",
  },
  async (req: TransitionWire): Promise<CampaignDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.approve", null);
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "approveCampaign",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const c = await mustLoad(em, req.campaignId);
            if (c.version !== req.version)
              throw coded.aborted(
                "marketing_campaign_changed_reload_and_try_again",
                "The campaign changed — reload and try again",
              );
            if (c.state !== "awaiting_approval")
              throw coded.failedPrecondition(
                "marketing_this_campaign_is_not_waiting_for_approval",
                "This campaign isn't waiting for approval",
              );
            if (c.requestedBy === a.userID || (!c.requestedBy && c.createdBy === a.userID))
              throw coded.permissionDenied(
                "marketing_another_member_must_approve_campaign_you",
                "Another member must approve a campaign you sent",
              );
            const settings = await readSettings(em);
            const now = new Date();
            const at = c.schedule ? firstSend(c.schedule, settings, now) : now;
            await em.execute(
              `UPDATE campaigns SET state = 'scheduled', approved_by = ?, approved_at = now(),
                      next_send_at = ?, updated_at = now(), version = version + 1
                WHERE id = ? AND tenant_id = ?::uuid AND version = ?`,
              [
                fromPublicId("user", a.userID),
                at.toISOString(),
                fromPublicId("campaign", c.id),
                tid(em),
                c.version,
              ],
            );
            const after = await mustLoad(em, c.id);
            await recordAudit(a, a.tenantID, {
              action: "campaign.approved",
              scopePath: rootOf(a),
              target: { type: "campaign", id: c.id, label: c.name },
              changes: [{ field: "state", before: c.state, after: "scheduled", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "campaign", c.id, "update"),
              ),
            );
            await publishState(a, after, "scheduled", c.recipients);
            return { due: at.getTime() <= now.getTime() + 1000, id: c.id };
          }),
      );
      if (out.due) await kick(a.tenantID);
      return inTenant(a, async (em) => detail(em, a, await mustLoad(em, out.id)));
    }),
);

/** `PUT /marketing/campaigns/:campaignId/cancel` — before sending only; nothing is sent (2.8). */
export const cancelCampaign = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/campaigns/:campaignId/cancel",
  },
  async (req: TransitionWire): Promise<CampaignDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelCampaign",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const c = await mustLoad(em, req.campaignId);
            if (c.version !== req.version)
              throw coded.aborted(
                "marketing_campaign_changed_reload_and_try_again",
                "The campaign changed — reload and try again",
              );
            if (!canTransitionCampaign(c.state, "cancelled"))
              throw coded.failedPrecondition(
                "marketing_api_campaigns_not_allowed_now",
                c.state === "sending"
                  ? "The campaign is already sending"
                  : "This campaign is closed",
              );
            const res = await em.execute<{ id: string }[]>(
              `UPDATE campaigns SET state = 'cancelled', cancelled_at = now(), next_send_at = NULL,
                      updated_at = now(), version = version + 1
                WHERE id = ? AND tenant_id = ?::uuid AND version = ?
                  AND state IN ('draft','awaiting_approval','scheduled')
                RETURNING id::text AS id`,
              [fromPublicId("campaign", c.id), tid(em), c.version],
            );
            if (res.length === 0)
              throw coded.aborted(
                "marketing_campaign_changed_reload_and_try_again",
                "The campaign changed — reload and try again",
              );
            const after = await mustLoad(em, c.id);
            await recordAudit(a, a.tenantID, {
              action: "campaign.cancelled",
              scopePath: rootOf(a),
              target: { type: "campaign", id: c.id, label: c.name },
              changes: [{ field: "state", before: c.state, after: "cancelled", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "campaign", c.id, "archive"),
              ),
            );
            await publishState(a, after, "cancelled", c.recipients);
            return detail(em, a, after);
          }),
      );
    }),
);

interface TestSendWire extends Idem {
  campaignId: string;
  channels: string[];
  locale: string;
  /** A/B campaigns: the variant to preview (a | b | c); default the campaign's own copy. */
  variant?: string | null;
}

/** `POST /marketing/campaigns/:campaignId/test-send` — to the requester's own address only (2.4). */
export const testSendCampaign = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/campaigns/:campaignId/test-send",
  },
  async (
    req: TestSendWire,
  ): Promise<{
    results: { channel: string; status: "sent" | "skipped" | "failed"; note: string | null }[];
  }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      const channels = checkChannels(req.channels);
      const locale: MarketingLocale =
        req.locale === "ar" ? "ar" : req.locale === "ru" ? "ru" : "en";
      await hit(sendLimits, TEST_LIMIT, `${a.tenantID}:${a.userID}`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "testSendCampaign",
          key: req.idempotencyKey,
        },
        async () => {
          const { c, settings } = await inTenant(a, async (em) => ({
            c: await mustLoad(em, req.campaignId),
            settings: await readSettings(em),
          }));
          const academy = await academyName(a.tenantID);
          const first = (await callerName(a)).trim().split(/\s+/)[0] ?? "";
          const bodies: Record<string, string> = {};
          let title = c.name;
          let subject = c.name;
          for (const ch of channels) {
            const r = renderFor(abVariantMessageOf(c, req.variant), ch, locale, {
              first_name: first,
              academy_name: academy,
              team_name: null,
            });
            bodies[ch] = r.body;
            if (ch === "email") subject = r.title;
            else title = r.title;
          }
          // notifications sends to the caller of this request only (its AuthData), never to an
          // address in the request.
          const out = await notifications.sendMarketingTest({
            channels,
            locale,
            subject,
            title,
            bodies,
            fromName: settings.emailFromName || null,
          });
          await recordAudit(a, a.tenantID, {
            action: "campaign.test_sent",
            scopePath: rootOf(a),
            target: { type: "campaign", id: c.id, label: c.name },
            changes: [{ field: "channels", after: channels, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return {
            results: out.results.map((r) => ({
              channel: r.channel,
              status: r.status,
              note: r.note,
            })),
          };
        },
      );
    }),
);

// --- dispatcher cron -----------------------------------------------------------------------------

/** Internal: one dispatcher pass over every tenant this service knows. */
export const runDispatch = api(
  { expose: false, method: "POST", path: "/internal/marketing/dispatch/run" },
  async (): Promise<{ handed: number }> => {
    let handed = 0;
    // The App Store review academy (tenants.is_demo) never sends a campaign.
    for (const t of await withoutDemoTenants(await knownTenants(), () =>
      tenancy.demoTenantRegistry(),
    ))
      try {
        handed += await dispatchTenant(t);
        await sendConfirmations(t);
      } catch (e) {
        error("marketing dispatch failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { handed };
  },
);
