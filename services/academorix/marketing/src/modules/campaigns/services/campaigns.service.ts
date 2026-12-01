import {
  abVariantFor,
  abVariantMessage,
  AB_VARIANT_KEYS,
  copyFor,
  emptyResults,
  inAppDrawnByApp,
  pickAbWinner,
  nextAllowedSendAt,
  personalise,
  personaliseBlocks,
  preferenceLine,
  sendTimes,
  smsOptOutLine,
  underFrequencyCap,
  type AbTest,
  type AbVariantKey,
  type AbVariantStats,
  type AudienceFilters,
  type CampaignResults,
  type CampaignSchedule,
  type CampaignState,
  type EmailBlock,
  type InAppSpec,
  type MarketingChannel,
  type MarketingContent,
  type MarketingLocale,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { envConfig } from "#lib/env-config";
import { authAs } from "#lib/synthetic-auth";
import { fragmentLinkUrl } from "../../../../../../platform/service-kit/fragment-link";
import { randomToken, sha256Hex } from "@academorix/backend-kit/token-crypto";
import { evaluate, resolveRecipients, type Recipient } from "./audiences.service";
import { recordSystemAudit, rootPathOf } from "../../marketing/functions/audit-publish.function";
import { campaignStateChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { readSettings, type MarketingSettings } from "./settings.service";
import { tid } from "./tenant-sql.service";

/*
 * Campaigns: rows, results and the dispatcher.
 *
 * Send = evaluate (consent, CRM blocker, minors excluded by people) → one `sends` row per
 * occurrence × recipient × channel (UNIQUE — the idempotency unit, 2.7) at a time outside
 * quiet hours, skipping pairs over the frequency cap → hand due rows to notifications in
 * per-tenant batches with `dedupeKey = mkt:<sendId>` (a re-run creates no second delivery) →
 * delivery events update each row → `sent` once nothing is queued (weekly: back to `scheduled`
 * for the next occurrence).
 */

export const HAND_PER_TICK = 300; // per tenant per dispatcher run (per-tenant rate limit)

export interface CampaignRecord {
  id: string;
  name: string;
  kind: "bulk" | "single";
  state: CampaignState;
  audienceId: string | null;
  audience: AudienceFilters;
  audienceLabel: string;
  channels: MarketingChannel[];
  templateId: string | null;
  content: MarketingContent;
  schedule: CampaignSchedule | null;
  recipients: number;
  nextSendAt: Date | null;
  occurrence: string | null;
  createdBy: string;
  requestedBy: string | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  sentAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  /** A/B test (row 2.74), or null. */
  abTest: AbTest | null;
  /** In-app format and window (row R1-100), or null for an ordinary campaign. */
  inApp: InAppSpec | null;
}

interface CampaignSqlRow {
  id: string;
  name: string;
  kind: string;
  state: string;
  audience_id: string | null;
  audience: AudienceFilters;
  audience_label: string;
  channels: string[];
  template_id: string | null;
  content: MarketingContent;
  schedule: CampaignSchedule | null;
  recipients: number;
  next_send_at: Date | null;
  occurrence: string | null;
  created_by: string;
  requested_by: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  sent_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  version: number;
  ab_test: AbTest | null;
  in_app: InAppSpec | null;
}

export const CAMPAIGN_COLUMNS = `id::text AS id, name, kind, state, audience_id::text AS audience_id, audience,
  audience_label, channels, template_id::text AS template_id, content, schedule, recipients, next_send_at,
  occurrence, created_by::text AS created_by, requested_by::text AS requested_by,
  approved_by::text AS approved_by, approved_at, sent_at, cancelled_at, created_at, updated_at, version, ab_test, in_app`;

const d = (v: Date | null) => (v ? new Date(v) : null);
const user = (v: string | null) => (v ? toPublicId("user", v) : null);

export function toCampaign(r: CampaignSqlRow): CampaignRecord {
  return {
    id: toPublicId("campaign", r.id),
    name: r.name,
    kind: r.kind === "single" ? "single" : "bulk",
    state: r.state as CampaignState,
    audienceId: r.audience_id ? toPublicId("audience", r.audience_id) : null,
    audience: r.audience,
    audienceLabel: r.audience_label,
    channels: r.channels as MarketingChannel[],
    templateId: r.template_id ? toPublicId("marketingTemplate", r.template_id) : null,
    content: r.content,
    schedule: r.schedule,
    recipients: r.recipients,
    nextSendAt: d(r.next_send_at),
    occurrence: r.occurrence,
    createdBy: toPublicId("user", r.created_by),
    requestedBy: user(r.requested_by),
    approvedBy: user(r.approved_by),
    approvedAt: d(r.approved_at),
    sentAt: d(r.sent_at),
    cancelledAt: d(r.cancelled_at),
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
    version: r.version,
    abTest: r.ab_test ?? null,
    inApp: r.in_app ?? null,
  };
}

/** Channels any variant of the campaign may use (its own when there is no A/B test). */
export function allChannels(c: Pick<CampaignRecord, "channels" | "abTest">): MarketingChannel[] {
  const out = new Set<MarketingChannel>(c.channels);
  for (const v of c.abTest?.variants ?? []) for (const ch of v.channels ?? []) out.add(ch);
  return [...out];
}

/** The campaign as one variant renders it (test sends); an unknown key is the campaign itself. */
export function abVariantMessageOf(
  c: Pick<CampaignRecord, "name" | "content" | "channels" | "abTest">,
  variant: string | null | undefined,
): Pick<CampaignRecord, "name" | "content"> {
  const key = (AB_VARIANT_KEYS as readonly string[]).includes(variant ?? "")
    ? (variant as AbVariantKey)
    : null;
  return { name: c.name, content: abVariantMessage(c, c.abTest, key).content };
}

/** An A/B test still waiting for its winner (the rest of the audience gets nothing yet). */
export const abUndecided = (c: Pick<CampaignRecord, "abTest">) => !!c.abTest && !c.abTest.winner;

export async function loadCampaign(em: EntityManager, id: string): Promise<CampaignRecord | null> {
  const rows = await em.execute<CampaignSqlRow[]>(
    `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns WHERE id = ? AND tenant_id = ?::uuid`,
    [fromPublicId("campaign", id), tid(em)],
  );
  return rows[0] ? toCampaign(rows[0]) : null;
}

// --- results -------------------------------------------------------------------------------------

interface ResultSqlRow {
  campaign_id: string;
  channel: string;
  recipients: number;
  sent: number;
  delivered: number;
  failed: number;
  skipped: number;
  opened: number;
  clicked: number;
  unsubscribed: number;
}

/** Results per campaign from its sends (5.1). Opens / clicks come from provider events only. */
export async function resultsFor(
  em: EntityManager,
  campaignIds: readonly string[],
  kind: "campaign" | "marketingAutomation" = "campaign",
): Promise<Map<string, CampaignResults>> {
  const out = new Map<string, CampaignResults>();
  for (const id of campaignIds) out.set(id, emptyResults());
  if (campaignIds.length === 0) return out;
  const rows = await em.execute<ResultSqlRow[]>(
    `SELECT campaign_id::text AS campaign_id, channel,
            count(DISTINCT user_id)::int AS recipients,
            count(*) FILTER (WHERE status IN ('sent','delivered'))::int AS sent,
            count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
            count(*) FILTER (WHERE status IN ('failed','bounced'))::int AS failed,
            count(*) FILTER (WHERE status = 'skipped')::int AS skipped,
            count(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened,
            count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked,
            count(*) FILTER (WHERE unsubscribed_at IS NOT NULL)::int AS unsubscribed
       FROM sends WHERE campaign_id = ANY(?::uuid[]) AND tenant_id = ?::uuid
      GROUP BY campaign_id, channel`,
    [`{${campaignIds.map((c) => fromPublicId(kind, c)).join(",")}}`, tid(em)],
  );
  const users = await em.execute<{ campaign_id: string; n: number }[]>(
    `SELECT campaign_id::text AS campaign_id, count(DISTINCT user_id)::int AS n
       FROM sends WHERE campaign_id = ANY(?::uuid[]) AND tenant_id = ?::uuid GROUP BY campaign_id`,
    [`{${campaignIds.map((c) => fromPublicId(kind, c)).join(",")}}`, tid(em)],
  );
  for (const r of rows) {
    const id = toPublicId(kind, r.campaign_id);
    const res = out.get(id)!;
    const ch = {
      sent: r.sent,
      delivered: r.delivered,
      failed: r.failed,
      skipped: r.skipped,
      opened: r.opened,
      clicked: r.clicked,
      unsubscribed: r.unsubscribed,
      conversions: 0,
    };
    res.byChannel[r.channel as MarketingChannel] = ch;
    res.sent += ch.sent;
    res.delivered += ch.delivered;
    res.failed += ch.failed;
    res.skipped += ch.skipped;
    res.opened += ch.opened;
    res.clicked += ch.clicked;
    res.unsubscribed += ch.unsubscribed;
  }
  for (const u of users) out.get(toPublicId(kind, u.campaign_id))!.recipients = u.n;
  const conversions = await em.execute<{ campaign_id: string; channel: string; n: number }[]>(
    `SELECT campaign_id::text AS campaign_id, channel, count(*)::int AS n
       FROM campaign_conversions WHERE campaign_id = ANY(?::uuid[]) AND tenant_id = ?::uuid
      GROUP BY campaign_id, channel`,
    [`{${campaignIds.map((c) => fromPublicId(kind, c)).join(",")}}`, tid(em)],
  );
  for (const c of conversions) {
    const res = out.get(toPublicId(kind, c.campaign_id))!;
    res.conversions += c.n;
    const ch = res.byChannel[c.channel as MarketingChannel];
    if (ch) ch.conversions += c.n;
  }
  return out;
}

/** Measures per A/B variant (sends carry their variant; conversions join on the send). */
export async function abStatsFor(em: EntityManager, campaignId: string): Promise<AbVariantStats[]> {
  const rows = await em.execute<
    {
      variant: string;
      recipients: number;
      sent: number;
      delivered: number;
      opened: number;
      clicked: number;
      conversions: number;
    }[]
  >(
    `SELECT s.variant, count(DISTINCT s.user_id)::int AS recipients,
            count(*) FILTER (WHERE s.status IN ('handed','sent','delivered'))::int AS sent,
            count(*) FILTER (WHERE s.status = 'delivered')::int AS delivered,
            count(*) FILTER (WHERE s.opened_at IS NOT NULL)::int AS opened,
            count(*) FILTER (WHERE s.clicked_at IS NOT NULL)::int AS clicked,
            (SELECT count(*) FROM campaign_conversions v
              WHERE v.tenant_id = ?::uuid AND v.campaign_id = ?
                AND v.send_id IN (SELECT id FROM sends x WHERE x.tenant_id = ?::uuid AND x.campaign_id = ? AND x.variant = s.variant))::int AS conversions
       FROM sends s WHERE s.tenant_id = ?::uuid AND s.campaign_id = ? AND s.variant IS NOT NULL
      GROUP BY s.variant ORDER BY s.variant`,
    [
      tid(em),
      fromPublicId("campaign", campaignId),
      tid(em),
      fromPublicId("campaign", campaignId),
      tid(em),
      fromPublicId("campaign", campaignId),
    ],
  );
  return rows
    .filter((r) => (AB_VARIANT_KEYS as readonly string[]).includes(r.variant))
    .map((r) => ({ ...r, key: r.variant as AbVariantKey }));
}

// --- rendering -----------------------------------------------------------------------------------

export interface Rendered {
  title: string;
  body: string;
  /** Email only: the copy's structured blocks, personalised (null = plain body). */
  blocks: EmailBlock[] | null;
}

/**
 * One recipient's copy for one channel: their language, allow-listed fields only (3.4), and the
 * channel's unsubscribe mechanism (6.2): STOP line in SMS, preference line in in-app (push
 * carries the preference deep link), unsubscribe link in email (the template).
 */
export function renderFor(
  c: Pick<CampaignRecord, "name" | "content">,
  channel: MarketingChannel,
  locale: MarketingLocale,
  values: { first_name: string; academy_name: string; team_name: string | null },
): Rendered {
  const copy = copyFor(c.content, channel, locale) ?? { body: "" };
  const v = { ...values, team_name: values.team_name ?? "" };
  const title = personalise(
    (channel === "email" ? copy.subject : copy.title) || copy.title || copy.subject || c.name,
    v,
  ).slice(0, 150);
  let body = personalise(copy.body, v).trim();
  if (channel === "sms") body = `${body}\n${smsOptOutLine(locale)}`;
  if (channel === "in_app") body = `${body}\n\n${preferenceLine(locale)}`;
  const blocks =
    channel === "email" && copy.blocks?.length ? personaliseBlocks(copy.blocks, v) : null;
  return { title, body, blocks };
}

// --- dispatcher ----------------------------------------------------------------------------------

const system = (tenantId: string) => authAs({ tenantID: tenantId, name: "Marketing" });

export async function academyName(tenantId: string): Promise<string> {
  try {
    return (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0]?.name ?? "Your academy";
  } catch {
    return "Your academy";
  }
}

export async function rememberTenant(em: EntityManager, rootPath: string | null) {
  await em.execute(
    `INSERT INTO known_tenants (tenant_id, root_path, first_seen_at)
     VALUES (?::uuid, ?, now())
     ON CONFLICT (tenant_id) DO UPDATE
       SET root_path = COALESCE(known_tenants.root_path, EXCLUDED.root_path)`,
    [tid(em), rootPath],
  );
}

const occurrenceKey = (c: CampaignRecord) =>
  c.schedule?.kind === "weekly" && c.nextSendAt ? c.nextSendAt.toISOString().slice(0, 16) : "once";

/** Publish + audit a state change made by the dispatcher (actor: the service). */
async function systemTransition(
  tenantId: string,
  c: CampaignRecord,
  state: string,
  recipients: number,
  rootPath: string,
) {
  await campaignStateChanged
    .publish({
      version: 1,
      tenantId,
      campaignId: c.id,
      state,
      channels: c.channels,
      recipients,
      occurredAt: new Date().toISOString(),
    })
    .catch(() => undefined);
  if (state === "sent" || state === "sending")
    await recordSystemAudit(
      tenantId,
      {
        action: state === "sent" ? "campaign.sent" : "campaign.scheduled",
        target: { type: "campaign", id: c.id, label: c.name },
        changes: [
          { field: "state", after: state, class: "public" },
          { field: "recipients", after: recipients, class: "public" },
        ],
        dedupeKey: `campaign-${state}:${c.id}:${c.occurrence ?? "once"}`,
      },
      rootPath,
    );
}

/**
 * Claim due campaigns (scheduled, `next_send_at <= now`) and create their sends. A claim is a
 * guarded state flip, so two dispatcher runs never evaluate the same occurrence twice — and if
 * they did, the UNIQUE sends key would absorb it.
 */
async function claimDue(tenantId: string, now: Date): Promise<number> {
  const orm = await getOrm();
  const auth = system(tenantId);
  const { due, rootPath } = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<CampaignSqlRow[]>(
      `UPDATE campaigns SET state = 'sending', updated_at = now(), version = version + 1
        WHERE state = 'scheduled' AND next_send_at <= ? AND tenant_id = ?::uuid
        RETURNING ${CAMPAIGN_COLUMNS}`,
      [now.toISOString(), tid(em)],
    );
    return { due: rows.map(toCampaign), rootPath: await rootPathOf(em) };
  });
  for (const c of due) {
    const occurrence = occurrenceKey(c);
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const settings = await readSettings(em);
      // A website bar (R1-100) is public: it reaches visitors, never a send per person.
      const ev =
        c.inApp?.format === "website_bar"
          ? { pairs: [] as Awaited<ReturnType<typeof evaluate>>["pairs"] }
          : await evaluate(em, c.audience, allChannels(c), auth);
      // A/B test phase: only the test share gets a send now, each with its variant's channels.
      const ab = abUndecided(c) ? c.abTest! : null;
      const pairs = ab
        ? ev.pairs.flatMap((p) => {
            const variant = abVariantFor(c.id, p.recipient.userId, ab);
            if (!variant) return [];
            return abVariantMessage(c, ab, variant).channels.includes(p.channel)
              ? [{ ...p, variant }]
              : [];
          })
        : ev.pairs
            .filter((p) => c.channels.includes(p.channel))
            .map((p) => ({ ...p, variant: null as AbVariantKey | null }));
      await insertSends(em, c.id, occurrence, pairs, now, settings);
      await em.execute(
        `UPDATE campaigns SET recipients = ?, occurrence = ?, updated_at = now(),
                ab_test = CASE WHEN ab_test IS NULL THEN NULL
                               ELSE jsonb_set(ab_test, '{decideAt}', to_jsonb(COALESCE(?::text, ab_test->>'decideAt'))) END
          WHERE id = ? AND tenant_id = ?::uuid`,
        [
          new Set(ev.pairs.map((p) => p.recipient.userId)).size,
          occurrence,
          ab ? new Date(now.getTime() + ab.waitHours * 3_600_000).toISOString() : null,
          fromPublicId("campaign", c.id),
          tid(em),
        ],
      );
    });
    await systemTransition(tenantId, c, "sending", c.recipients, rootPath);
    await openSendJob(tenantId, c);
  }
  return due.length;
}

/** Queue one send per pair (skipped over the frequency cap); the UNIQUE key absorbs a re-run. */
async function insertSends(
  em: EntityManager,
  campaignId: string,
  occurrence: string,
  pairs: readonly {
    recipient: Recipient;
    channel: MarketingChannel;
    variant: AbVariantKey | null;
  }[],
  now: Date,
  settings: MarketingSettings,
): Promise<void> {
  const at = nextAllowedSendAt(now, settings);
  const recent = await recentSends(
    em,
    pairs.map((p) => p.recipient.userId),
    now,
  );
  for (const p of pairs) {
    const past = recent.get(`${p.recipient.userId}:${p.channel}`) ?? [];
    const capped = !underFrequencyCap(past, now, settings.frequencyCap);
    await em.execute(
      `INSERT INTO sends (id, tenant_id, campaign_id, occurrence, user_id, channel, status, reason,
                          scheduled_at, variant, created_at, updated_at)
       VALUES (?, ?::uuid, ?, ?, ?, ?, ?, ?, ?, ?, now(), now())
       ON CONFLICT (campaign_id, occurrence, user_id, channel) DO NOTHING`,
      [
        fromPublicId("marketingSend", newPublicId("marketingSend")),
        tid(em),
        fromPublicId("campaign", campaignId),
        occurrence,
        fromPublicId("user", p.recipient.userId),
        p.channel,
        capped ? "skipped" : "queued",
        capped ? "frequency_cap" : null,
        at.toISOString(),
        p.variant,
      ],
    );
  }
}

/**
 * A/B tests whose wait is over and whose test sends are all handed: pick the winner on the set
 * metric, then queue the winner for everyone in the audience who has no send yet (consent, the
 * CRM blocker, quiet hours and the frequency cap apply as at any send). Audited
 * `campaign.ab_winner`.
 */
async function decideAbTests(tenantId: string, now: Date): Promise<void> {
  const orm = await getOrm();
  const auth = system(tenantId);
  const decided = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<CampaignSqlRow[]>(
      `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns c
        WHERE c.tenant_id = ?::uuid AND c.state = 'sending' AND c.ab_test IS NOT NULL
          AND c.ab_test->>'winner' IS NULL AND (c.ab_test->>'decideAt')::timestamptz <= ?
          AND NOT EXISTS (SELECT 1 FROM sends s
                           WHERE s.tenant_id = c.tenant_id AND s.campaign_id = c.id AND s.status = 'queued')`,
      [tid(em), now.toISOString()],
    );
    const out: { c: CampaignRecord; winner: AbVariantKey; stats: AbVariantStats[] }[] = [];
    if (rows.length === 0) return { out, rootPath: "" };
    const settings = await readSettings(em);
    for (const c of rows.map(toCampaign)) {
      const stats = await abStatsFor(em, c.id);
      const winner = pickAbWinner(stats, c.abTest!.metric);
      // Guarded flip: a concurrent run that already decided changes nothing.
      const flipped = await em.execute<{ id: string }[]>(
        `UPDATE campaigns SET ab_test = ab_test || jsonb_build_object('winner', ?::text, 'decidedAt', ?::text),
                updated_at = now(), version = version + 1
          WHERE id = ? AND tenant_id = ?::uuid AND ab_test->>'winner' IS NULL
          RETURNING id::text AS id`,
        [winner, now.toISOString(), fromPublicId("campaign", c.id), tid(em)],
      );
      if (!flipped[0]) continue;
      const msg = abVariantMessage(c, c.abTest, winner);
      const ev = await evaluate(em, c.audience, msg.channels, auth);
      const reached = await em.execute<{ user_id: string }[]>(
        `SELECT DISTINCT user_id::text AS user_id FROM sends WHERE tenant_id = ?::uuid AND campaign_id = ?`,
        [tid(em), fromPublicId("campaign", c.id)],
      );
      const tested = new Set(reached.map((r) => toPublicId("user", r.user_id)));
      const rest = ev.pairs
        .filter((p) => !tested.has(p.recipient.userId))
        .map((p) => ({ ...p, variant: winner }));
      await insertSends(em, c.id, c.occurrence ?? "once", rest, now, settings);
      out.push({ c, winner, stats });
    }
    return { out, rootPath: await rootPathOf(em) };
  });
  for (const done of decided.out)
    await recordSystemAudit(
      tenantId,
      {
        action: "campaign.ab_winner",
        target: { type: "campaign", id: done.c.id, label: done.c.name },
        changes: [
          { field: "winner", after: done.winner, class: "public" },
          { field: "metric", after: done.c.abTest!.metric, class: "public" },
          ...done.stats.map((s) => ({
            field: `variant_${s.key}`,
            after: `${s[done.c.abTest!.metric]}/${s.sent}`,
            class: "public" as const,
          })),
        ],
        dedupeKey: `campaign-ab-winner:${done.c.id}`,
      },
      decided.rootPath,
    );
}

/** The member who sent the campaign: owner of its background job. */
const starterAuth = (tenantId: string, c: CampaignRecord) =>
  authAs({ tenantID: tenantId, userID: c.requestedBy ?? c.createdBy, name: "Marketing" });

/** Open the sender's background job for this occurrence; a failure never blocks the send. */
async function openSendJob(tenantId: string, c: CampaignRecord): Promise<void> {
  try {
    const { jobId } = await notifications.startBackgroundJob(
      { kind: "bulk_send", label: c.name, total: null, link: "/marketing" },
      { authData: starterAuth(tenantId, c) },
    );
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute(`UPDATE campaigns SET job_id = ? WHERE id = ? AND tenant_id = ?::uuid`, [
        jobId,
        fromPublicId("campaign", c.id),
        tid(em),
      ]),
    );
  } catch (e) {
    warn("marketing: no background job for the send", {
      error: e instanceof Error ? e.message : "error",
    });
  }
}

/** Detach the occurrence's job id, once; the caller closes it after the transaction commits. */
async function takeSendJob(em: EntityManager, c: CampaignRecord): Promise<string | null> {
  const [row] = await em.execute<{ job_id: string | null }[]>(
    `UPDATE campaigns n SET job_id = NULL FROM campaigns o
      WHERE n.id = o.id AND n.id = ? AND n.tenant_id = ?::uuid AND o.job_id IS NOT NULL
      RETURNING o.job_id`,
    [fromPublicId("campaign", c.id), tid(em)],
  );
  return row?.job_id ?? null;
}

/** Close the job as done (notifications posts the completion notice); a failure only warns. */
async function closeSendJob(tenantId: string, c: CampaignRecord, jobId: string): Promise<void> {
  await notifications
    .updateBackgroundJob({ jobId, status: "done" }, { authData: starterAuth(tenantId, c) })
    .catch((e: unknown) =>
      warn("marketing: send job not closed", { error: e instanceof Error ? e.message : "error" }),
    );
}

/** Past handed / sent sends per user:channel within 7 days (frequency cap, 6.5). */
async function recentSends(
  em: EntityManager,
  userIds: readonly string[],
  now: Date,
): Promise<Map<string, Date[]>> {
  const out = new Map<string, Date[]>();
  if (userIds.length === 0) return out;
  const rows = await em.execute<{ user_id: string; channel: string; at: Date }[]>(
    `SELECT user_id::text AS user_id, channel, COALESCE(sent_at, scheduled_at) AS at FROM sends
      WHERE tenant_id = ?::uuid AND user_id = ANY(?::uuid[]) AND status IN ('handed','sent','delivered')
        AND COALESCE(sent_at, scheduled_at) > ?`,
    [
      tid(em),
      `{${[...new Set(userIds)].map((u) => fromPublicId("user", u)).join(",")}}`,
      new Date(now.getTime() - 7 * 86_400_000).toISOString(),
    ],
  );
  for (const r of rows) {
    const k = `${toPublicId("user", r.user_id)}:${r.channel}`;
    out.set(k, [...(out.get(k) ?? []), new Date(r.at)]);
  }
  return out;
}

/** What notifications' `deliverMarketing` takes and answers (its wire, restated). */
interface HandOffIntent {
  dedupeKey: string;
  recipientUserId: string;
  channel: MarketingChannel;
  title: string;
  body: string;
  sendAt: string | null;
  data: Record<string, string | number | boolean | null>;
}

interface HandOffResult {
  dedupeKey: string;
  notificationId: string | null;
  duplicate: boolean;
  action: string;
  reason: string;
}

interface DueSendRow {
  id: string;
  campaign_id: string;
  user_id: string;
  channel: string;
  variant: AbVariantKey | null;
}

/** What the hand-off needs from a campaign or an automation. */
type Sendable = Pick<CampaignRecord, "id" | "name" | "content" | "audience" | "channels"> & {
  abTest?: AbTest | null;
  inApp?: InAppSpec | null;
};

/** An automation's message + its saved audience's filters (`automationUuid` is internal). */
async function loadAutomationSendable(
  em: EntityManager,
  automationUuid: string,
): Promise<Sendable | null> {
  const rows = await em.execute<
    {
      id: string;
      name: string;
      content: MarketingContent;
      channels: string[];
      filters: AudienceFilters;
    }[]
  >(
    `SELECT a.id::text AS id, a.name, a.content, a.channels, au.filters
       FROM automations a JOIN audiences au ON au.id = a.audience_id AND au.tenant_id = a.tenant_id
      WHERE a.id = ? AND a.tenant_id = ?::uuid`,
    [automationUuid, tid(em)],
  );
  const r = rows[0];
  return r
    ? {
        id: toPublicId("marketingAutomation", r.id),
        name: r.name,
        content: r.content,
        audience: r.filters,
        channels: r.channels as MarketingChannel[],
      }
    : null;
}

/** Hand due queued sends to notifications (≤ HAND_PER_TICK per tenant per run). */
async function handDue(tenantId: string, now: Date): Promise<number> {
  const orm = await getOrm();
  const auth = system(tenantId);
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const due = await em.execute<DueSendRow[]>(
      `SELECT s.id::text AS id, s.campaign_id::text AS campaign_id, s.user_id::text AS user_id, s.channel,
              s.variant
         FROM sends s
         LEFT JOIN campaigns c ON c.id = s.campaign_id AND c.tenant_id = s.tenant_id
         LEFT JOIN automations a ON a.id = s.campaign_id AND a.tenant_id = s.tenant_id
        WHERE s.tenant_id = ?::uuid AND s.status = 'queued' AND s.scheduled_at <= ?
          AND (c.state = 'sending' OR a.status = 'active')
        ORDER BY s.scheduled_at, s.id LIMIT ${HAND_PER_TICK}`,
      [tid(em), now.toISOString()],
    );
    if (due.length === 0) return 0;
    const settings = await readSettings(em);
    const campaigns = new Map<string, Sendable>();
    for (const id of new Set(due.map((x) => x.campaign_id))) {
      const c =
        (await loadCampaign(em, toPublicId("campaign", id))) ??
        (await loadAutomationSendable(em, id));
      if (c) campaigns.set(id, c);
    }
    // Recipient details (first name, language, team) — re-resolved now, never stored.
    const byCampaign = new Map<string, Map<string, Recipient>>();
    for (const [id, c] of campaigns) {
      const ev = await evaluate(
        em,
        c.audience,
        allChannels({ channels: c.channels, abTest: c.abTest ?? null }),
        auth,
      );
      byCampaign.set(id, new Map(ev.recipients.map((r) => [r.userId, r])));
    }
    const name = await academyName(tenantId);
    const intents: {
      row: DueSendRow;
      token: string | null;
      intent: HandOffIntent;
    }[] = [];
    let drawn = 0;
    for (const row of due) {
      const c = campaigns.get(row.campaign_id);
      const userId = toPublicId("user", row.user_id);
      const r = byCampaign.get(row.campaign_id)?.get(userId);
      const sendId = toPublicId("marketingSend", row.id);
      if (!c || !r || r.blocker) {
        // No longer a recipient (consent withdrawn, blocker, left the academy): skip (6.3).
        await em.execute(
          `UPDATE sends SET status = 'skipped', reason = ?, updated_at = now()
            WHERE id = ? AND tenant_id = ?::uuid`,
          [r?.blocker ? "blocked" : "no_consent", row.id, tid(em)],
        );
        continue;
      }
      const channel = row.channel as MarketingChannel;
      // A banner or pop-up (R1-100) is drawn by the member's app from `GET /me/marketing/in-app`,
      // which re-checks consent in both layers at every read: it never becomes an inbox notice.
      if (channel === "in_app" && c.inApp && inAppDrawnByApp(c.inApp.format)) {
        await em.execute(
          `UPDATE sends SET status = 'delivered', reason = NULL, sent_at = COALESCE(sent_at, now()),
                  delivered_at = COALESCE(delivered_at, now()), updated_at = now()
            WHERE id = ? AND tenant_id = ?::uuid AND status = 'queued'`,
          [row.id, tid(em)],
        );
        drawn++;
        continue;
      }
      const text = renderFor(
        { name: c.name, content: abVariantMessage(c, c.abTest, row.variant).content },
        channel,
        r.locale,
        {
          first_name: r.firstName,
          academy_name: name,
          team_name: r.teamName,
        },
      );
      const token = channel === "email" ? `${tenantId}.${randomToken(24)}` : null;
      intents.push({
        row,
        token,
        intent: {
          dedupeKey: `mkt:${sendId}`,
          recipientUserId: userId,
          channel,
          title: text.title,
          body: text.body,
          sendAt: null,
          data: {
            campaignId: c.id,
            sendId,
            unsubscribeUrl: token
              ? fragmentLinkUrl(envConfig().apiBaseUrl, "/marketing/unsubscribe", token)
              : null,
            fromName: settings.emailFromName || null,
            replyTo: settings.emailReplyTo,
            // Intent data is scalar-only: the email's blocks travel as JSON.
            blocks: text.blocks ? JSON.stringify(text.blocks) : null,
          },
        },
      });
    }
    if (intents.length === 0) return drawn;
    // The unsubscribe handle exists before the email can (6.2): delivery events may arrive
    // before this hand-off returns.
    for (const i of intents)
      if (i.token)
        await em.execute(
          `UPDATE sends SET unsubscribe_hash = ? WHERE id = ? AND tenant_id = ?::uuid`,
          [sha256Hex(i.token), i.row.id, tid(em)],
        );
    let results: HandOffResult[] = [];
    try {
      results = (
        await notifications.deliverMarketing(
          { intents: intents.map((i) => i.intent) },
          { authData: auth },
        )
      ).results;
    } catch (e) {
      // Nothing marked: the next run retries; notifications' dedupe keys absorb a replay.
      warn("marketing hand-off failed", { error: e instanceof Error ? e.message : "error" });
      return drawn;
    }
    const byKey = new Map(results.map((r) => [r.dedupeKey, r]));
    for (const i of intents) {
      const r = byKey.get(i.intent.dedupeKey);
      if (!r) continue;
      const skipped = r.action === "skip";
      // In-app is delivered the moment it is recorded (no provider round trip).
      const status = skipped ? "skipped" : i.intent.channel === "in_app" ? "delivered" : "handed";
      // A delivery event may already have moved the row past `queued`: keep its status.
      await em.execute(
        `UPDATE sends SET status = CASE WHEN status = 'queued' THEN ? ELSE status END,
                reason = CASE WHEN status = 'queued' THEN ? ELSE reason END,
                notification_id = ?,
                sent_at = CASE WHEN ? THEN COALESCE(sent_at, now()) ELSE sent_at END,
                delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, now()) ELSE delivered_at END,
                updated_at = now()
          WHERE id = ? AND tenant_id = ?::uuid`,
        [
          status,
          skipped ? r.reason : null,
          r.notificationId ? fromPublicId("notification", r.notificationId) : null,
          !skipped,
          status,
          i.row.id,
          tid(em),
        ],
      );
    }
    return intents.length + drawn;
  });
}

/** Finish campaigns with nothing left to hand: `sent`, or back to `scheduled` (weekly). */
async function finish(tenantId: string, now: Date): Promise<void> {
  const orm = await getOrm();
  const done = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<CampaignSqlRow[]>(
      `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns c
        WHERE c.tenant_id = ?::uuid AND state = 'sending'
          AND (c.ab_test IS NULL OR c.ab_test->>'winner' IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM sends s
                           WHERE s.tenant_id = c.tenant_id AND s.campaign_id = c.id AND s.status = 'queued')`,
      [tid(em)],
    );
    const settings: MarketingSettings = await readSettings(em);
    const rootPath = await rootPathOf(em);
    const out: { c: CampaignRecord; state: string; rootPath: string; jobId: string | null }[] = [];
    for (const c of rows.map(toCampaign)) {
      const next =
        c.schedule?.kind === "weekly"
          ? (sendTimes(
              c.schedule,
              settings,
              new Date(Math.max(now.getTime(), (c.nextSendAt?.getTime() ?? 0) + 60_000)),
              1,
            )[0] ?? null)
          : null;
      if (next) {
        await em.execute(
          `UPDATE campaigns SET state = 'scheduled', next_send_at = ?, sent_at = now(),
                  updated_at = now(), version = version + 1
            WHERE id = ? AND tenant_id = ?::uuid AND state = 'sending'`,
          [next.toISOString(), fromPublicId("campaign", c.id), tid(em)],
        );
        out.push({ c, state: "scheduled", rootPath, jobId: await takeSendJob(em, c) });
      } else {
        await em.execute(
          `UPDATE campaigns SET state = 'sent', sent_at = now(), next_send_at = NULL,
                  updated_at = now(), version = version + 1
            WHERE id = ? AND tenant_id = ?::uuid AND state = 'sending'`,
          [fromPublicId("campaign", c.id), tid(em)],
        );
        out.push({ c, state: "sent", rootPath, jobId: await takeSendJob(em, c) });
      }
    }
    return out;
  });
  for (const x of done) {
    await systemTransition(tenantId, x.c, x.state, x.c.recipients, x.rootPath);
    if (x.jobId) await closeSendJob(tenantId, x.c, x.jobId);
  }
}

// --- automations ---------------------------------------------------------------------------------

// shortcut: an active automation re-reads its audience at most every 5 minutes (one people call
// each); move to people's membership events if an academy runs many automations.
export const AUTOMATION_EVALUATE_MS = 5 * 60_000;

interface ActiveAutomationRow {
  id: string;
  channels: string[];
  delay_days: number;
  seeded_at: Date | null;
  evaluated_at: Date | null;
  filters: AudienceFilters;
}

/**
 * Active automations: enrol people who joined the audience since the last look (the first look
 * only records who was already there — they are never messaged), then turn enrolments that are
 * due into queued sends. Consent, the CRM blocker, quiet hours and the frequency cap apply as
 * for a campaign; the UNIQUE sends key (occurrence `automation`) makes one message per person ×
 * channel, however often this runs. A person who left the audience by the due time is skipped.
 */
async function runAutomations(tenantId: string, now: Date): Promise<void> {
  const orm = await getOrm();
  const auth = system(tenantId);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const autos = await em.execute<ActiveAutomationRow[]>(
      `SELECT a.id::text AS id, a.channels, a.delay_days, a.seeded_at, a.evaluated_at, au.filters
         FROM automations a JOIN audiences au ON au.id = a.audience_id AND au.tenant_id = a.tenant_id
        WHERE a.tenant_id = ?::uuid AND a.status = 'active'`,
      [tid(em)],
    );
    if (autos.length === 0) return;
    const settings = await readSettings(em);
    for (const a of autos) {
      const seeding = !a.seeded_at;
      if (
        seeding ||
        !a.evaluated_at ||
        now.getTime() - new Date(a.evaluated_at).getTime() >= AUTOMATION_EVALUATE_MS
      ) {
        const members = await resolveRecipients(a.filters, auth);
        const due = new Date(now.getTime() + a.delay_days * 86_400_000);
        for (const r of members)
          await em.execute(
            `INSERT INTO automation_enrolments (tenant_id, automation_id, user_id, state, enrolled_at, due_at)
             VALUES (?::uuid, ?, ?, ?, ?, ?)
             ON CONFLICT (automation_id, user_id) DO NOTHING`,
            [
              tid(em),
              a.id,
              fromPublicId("user", r.userId),
              seeding ? "existing" : "waiting",
              now.toISOString(),
              due.toISOString(),
            ],
          );
        await em.execute(
          `UPDATE automations SET evaluated_at = ?, seeded_at = COALESCE(seeded_at, ?)
            WHERE id = ? AND tenant_id = ?::uuid`,
          [now.toISOString(), now.toISOString(), a.id, tid(em)],
        );
      }
      const dueRows = await em.execute<{ user_id: string }[]>(
        `SELECT user_id::text AS user_id FROM automation_enrolments
          WHERE tenant_id = ?::uuid AND automation_id = ? AND state = 'waiting' AND due_at <= ?
          ORDER BY due_at LIMIT ${HAND_PER_TICK}`,
        [tid(em), a.id, now.toISOString()],
      );
      if (dueRows.length === 0) continue;
      const dueUsers = new Set(dueRows.map((r) => toPublicId("user", r.user_id)));
      const ev = await evaluate(em, a.filters, a.channels as MarketingChannel[], auth);
      const pairs = ev.pairs.filter((p) => dueUsers.has(p.recipient.userId));
      const recent = await recentSends(
        em,
        pairs.map((p) => p.recipient.userId),
        now,
      );
      const at = nextAllowedSendAt(now, settings);
      const reached = new Set<string>();
      for (const p of pairs) {
        const capped = !underFrequencyCap(
          recent.get(`${p.recipient.userId}:${p.channel}`) ?? [],
          now,
          settings.frequencyCap,
        );
        await em.execute(
          `INSERT INTO sends (id, tenant_id, campaign_id, occurrence, user_id, channel, status, reason,
                              scheduled_at, created_at, updated_at)
           VALUES (?, ?::uuid, ?, 'automation', ?, ?, ?, ?, ?, now(), now())
           ON CONFLICT (campaign_id, occurrence, user_id, channel) DO NOTHING`,
          [
            fromPublicId("marketingSend", newPublicId("marketingSend")),
            tid(em),
            a.id,
            fromPublicId("user", p.recipient.userId),
            p.channel,
            capped ? "skipped" : "queued",
            capped ? "frequency_cap" : null,
            at.toISOString(),
          ],
        );
        // Only a send that will go out counts: someone capped on every channel is 'skipped'.
        if (!capped) reached.add(fromPublicId("user", p.recipient.userId));
      }
      await em.execute(
        `UPDATE automation_enrolments
            SET state = CASE WHEN user_id = ANY(?::uuid[]) THEN 'sent' ELSE 'skipped' END
          WHERE tenant_id = ?::uuid AND automation_id = ? AND user_id = ANY(?::uuid[])`,
        [
          `{${[...reached].join(",")}}`,
          tid(em),
          a.id,
          `{${dueRows.map((r) => r.user_id).join(",")}}`,
        ],
      );
    }
  });
}

/** One dispatcher pass for a tenant: claim due campaigns + automations, hand due sends, finish. */
export async function dispatchTenant(tenantId: string, now = new Date()): Promise<number> {
  await claimDue(tenantId, now);
  await runAutomations(tenantId, now);
  await decideAbTests(tenantId, now);
  const handed = await handDue(tenantId, now);
  await finish(tenantId, now);
  return handed;
}

export async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>(`SELECT tenant_id::text AS tenant_id FROM known_tenants`);
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export type { AuthData };
