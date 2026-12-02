import {
  isMarketingChannel,
  MARKETING_CHANNELS,
  PERSONALISATION_FIELDS,
  personaliseBlocks,
  sport,
  validateContent,
  type AudienceFilters,
  type MarketingContent,
  type QueuedJob,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { identity, marketing } from "~encore/clients";

import { can, requirePermission } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  contentKey,
  queueJob,
  resumeQueuedJob,
  runQueuedJob,
  storeExportFile,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { backgroundJobResume } from "../../../../../../platform/notifications/src/infra/topics";
import { gate } from "../../marketing/functions/gate.function";
import { exportFiles, jobs } from "../functions/job-ports.function";
import { announce, recordChange } from "#lib/realtime/changes";
import { requireEnrolledSecondFactor } from "#lib/step-up";
import { readStoredAuthData } from "#lib/stored-auth-data";
import {
  audienceNames,
  cleanFilters,
  describeFilters,
  evaluate,
  previewOf,
} from "../services/audiences.service";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { jobInputs } from "./job-inputs.action";
import { marketingJobRequested } from "../../../infra/topics";
import {
  readSettings,
  validatePatch,
  writeSettings,
  type MarketingSettings,
} from "../services/settings.service";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { inTenant, me, namesOf, rootOf, type Caller } from "../services/shared.service";
import { tid } from "../services/tenant-sql.service";
import type {
  AudienceOptionsWire,
  AudiencePreviewWire,
  AudienceViewWire,
  ReportRowWire,
  ReportWire,
  SettingsViewWire,
  TemplatePreviewResultWire,
  TemplateVersionViewWire,
  TemplateViewWire,
} from "../../marketing/functions/wire.function";

/*
 * Audiences (3.1, 3.2), templates (3.3, 3.4), reports (5.3, 8.5 basic) and Marketing Settings
 * (7.1). Reads: `marketing.view`; audiences / templates: `marketing.manage`; settings:
 * `settings.tenant.edit` (the Academy Admin).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const view = (a: Caller) => requirePermission(a, "marketing.view", null);
const manage = (a: Caller) => requirePermission(a, "marketing.manage", null);

// --- audiences -----------------------------------------------------------------------------------

interface AudienceSqlRow {
  id: string;
  name: string;
  filters: AudienceFilters;
  last_count: number | null;
  updated_at: Date;
}

async function audienceViews(
  em: EntityManager,
  a: Caller,
  rows: AudienceSqlRow[],
): Promise<AudienceViewWire[]> {
  const names = rows.length ? await audienceNames(a) : null;
  return rows.map((r) => ({
    id: toPublicId("audience", r.id),
    name: r.name,
    filters: r.filters,
    description: names ? describeFilters(r.filters, names) : "",
    updatedAt: new Date(r.updated_at).toISOString(),
    lastCount: r.last_count,
  }));
}

const AUDIENCE_COLUMNS = `id::text AS id, name, filters, last_count, updated_at`;

/** `GET /marketing/audiences` — saved audiences (not archived), A–Z. */
export const audiences = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/audiences" },
  async (): Promise<{ items: AudienceViewWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      return inTenant(a, async (em) => ({
        items: await audienceViews(
          em,
          a,
          await em.execute<AudienceSqlRow[]>(
            `SELECT ${AUDIENCE_COLUMNS} FROM audiences
              WHERE tenant_id = ?::uuid AND archived_at IS NULL ORDER BY name LIMIT 200`,
            [tid(em)],
          ),
        ),
      }));
    }),
);

/** `GET /marketing/audience-options` — branches, teams and sports to filter on. */
export const audienceOptions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/audience-options" },
  async (): Promise<AudienceOptionsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const { raw } = await audienceNames(a);
      return {
        branches: raw.branches,
        teams: raw.teams,
        sports: raw.sportKeys.map((k) => ({ key: k, name: sport(k).name })),
      };
    }),
);

interface PreviewWire {
  filters: AudienceFilters;
  channels: string[];
}

/** `POST /marketing/audiences/preview` — live counts per channel (2.2); no write. */
export const previewMarketingAudience = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/audiences/preview",
  },
  async (req: PreviewWire): Promise<AudiencePreviewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const filters = cleanFilters(req.filters);
      const channels = [...new Set(req.channels)].filter(isMarketingChannel);
      return inTenant(a, async (em) => {
        const settings = await readSettings(em);
        const ev = await evaluate(
          em,
          filters,
          channels.length ? channels : [...MARKETING_CHANNELS],
          a,
        );
        return previewOf(
          ev,
          describeFilters(filters, await audienceNames(a)),
          settings.approvalThreshold,
        ) as AudiencePreviewWire;
      });
    }),
);

interface AudienceInputWire extends Idem {
  name: string;
  filters: AudienceFilters;
}

/** `POST /marketing/audiences` — save named filters (3.1). */
export const createAudience = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/audiences" },
  async (req: AudienceInputWire): Promise<AudienceViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      const name = req.name.trim();
      if (name.length < 2 || name.length > 80)
        throw coded.invalidArgument("marketing_name_audience", "Name the audience");
      const filters = cleanFilters(req.filters);
      if (filters.userIds?.length)
        throw coded.invalidArgument(
          "marketing_saved_audience_uses_filters_not_named",
          "A saved audience uses filters, not named people",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createAudience",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const ev = await evaluate(em, filters, [], a);
            const id = newPublicId("audience");
            await em.execute(
              `INSERT INTO audiences (id, tenant_id, name, filters, last_count, created_by, created_at, updated_at)
               VALUES (?, ?::uuid, ?, ?::jsonb, ?, ?, now(), now())`,
              [
                fromPublicId("audience", id),
                tid(em),
                name,
                JSON.stringify(filters),
                ev.recipients.length,
                fromPublicId("user", a.userID),
              ],
            );
            await recordAudit(a, a.tenantID, {
              action: "audience.saved",
              scopePath: rootOf(a),
              target: { type: "audience", id, label: name },
              changes: [{ field: "filters", after: filters as never, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(recordChange(a.tenantID, rootOf(a), "audience", id, "create")),
            );
            const rows = await em.execute<AudienceSqlRow[]>(
              `SELECT ${AUDIENCE_COLUMNS} FROM audiences WHERE id = ? AND tenant_id = ?::uuid`,
              [fromPublicId("audience", id), tid(em)],
            );
            return (await audienceViews(em, a, rows))[0]!;
          }),
      );
    }),
);

interface AudiencePatchWire extends Idem {
  audienceId: string;
  name?: string;
  filters?: AudienceFilters;
  archived?: boolean;
}

/** `PATCH /marketing/audiences/:audienceId` — rename, refilter or archive. */
export const updateAudience = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/marketing/audiences/:audienceId",
  },
  async (req: AudiencePatchWire): Promise<AudienceViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateAudience",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            let rows: AudienceSqlRow[] = [];
            try {
              rows = await em.execute<AudienceSqlRow[]>(
                `SELECT ${AUDIENCE_COLUMNS} FROM audiences WHERE id = ? AND tenant_id = ?::uuid`,
                [fromPublicId("audience", req.audienceId), tid(em)],
              );
            } catch {
              rows = [];
            }
            const cur = rows[0];
            if (!cur) throw coded.notFound("marketing_audience_not_found", "audience not found");
            const name = req.name !== undefined ? req.name.trim() : cur.name;
            if (name.length < 2 || name.length > 80)
              throw coded.invalidArgument("marketing_name_audience", "Name the audience");
            const filters = req.filters ? cleanFilters(req.filters) : cur.filters;
            if (filters.userIds?.length)
              throw coded.invalidArgument(
                "marketing_saved_audience_uses_filters_not_named",
                "A saved audience uses filters, not named people",
              );
            const count = req.filters
              ? (await evaluate(em, filters, [], a)).recipients.length
              : cur.last_count;
            await em.execute(
              `UPDATE audiences SET name = ?, filters = ?::jsonb, last_count = ?, updated_at = now(),
                      archived_at = CASE WHEN ? THEN COALESCE(archived_at, now()) WHEN ? THEN NULL ELSE archived_at END
                WHERE id = ? AND tenant_id = ?::uuid`,
              [
                name,
                JSON.stringify(filters),
                count,
                req.archived === true,
                req.archived === false,
                cur.id,
                tid(em),
              ],
            );
            await recordAudit(a, a.tenantID, {
              action: "audience.saved",
              scopePath: rootOf(a),
              target: { type: "audience", id: req.audienceId, label: name },
              changes: [
                ...(name !== cur.name
                  ? [{ field: "name", before: cur.name, after: name, class: "public" as const }]
                  : []),
                ...(req.filters
                  ? [{ field: "filters", after: filters as never, class: "public" as const }]
                  : []),
                ...(req.archived !== undefined
                  ? [{ field: "archived", after: req.archived, class: "public" as const }]
                  : []),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "audience", req.audienceId, "update"),
              ),
            );
            const after = await em.execute<AudienceSqlRow[]>(
              `SELECT ${AUDIENCE_COLUMNS} FROM audiences WHERE id = ? AND tenant_id = ?::uuid`,
              [cur.id, tid(em)],
            );
            return (await audienceViews(em, a, after))[0]!;
          }),
      );
    }),
);

// --- templates -----------------------------------------------------------------------------------

interface TemplateSqlRow {
  id: string;
  name: string;
  channels: string[];
  content: MarketingContent;
  version: number;
  updated_at: Date;
  updated_by: string;
}

const TEMPLATE_COLUMNS = `id::text AS id, name, channels, content, version, updated_at, updated_by::text AS updated_by`;

async function templateViews(rows: TemplateSqlRow[]): Promise<TemplateViewWire[]> {
  const names = await namesOf(rows.map((r) => toPublicId("user", r.updated_by)));
  return rows.map((r) => ({
    id: toPublicId("marketingTemplate", r.id),
    name: r.name,
    channels: r.channels,
    content: r.content,
    version: r.version,
    updatedAt: new Date(r.updated_at).toISOString(),
    updatedByName: names.get(toPublicId("user", r.updated_by)) ?? "A member",
  }));
}

const FIELD_INFO: Record<
  (typeof PERSONALISATION_FIELDS)[number],
  { label: string; example: string }
> = {
  first_name: { label: "Recipient's first name", example: "Huda" },
  academy_name: { label: "Academy name", example: "Elite Sports Academy" },
  team_name: { label: "Team name", example: "U12 Lions" },
};

/** `GET /marketing/templates` — templates + the personalisation fields they may use. */
export const marketingTemplates = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/templates" },
  async (): Promise<{
    items: TemplateViewWire[];
    fields: { field: string; label: string; example: string }[];
  }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      return inTenant(a, async (em) => ({
        items: await templateViews(
          await em.execute<TemplateSqlRow[]>(
            `SELECT ${TEMPLATE_COLUMNS} FROM templates
              WHERE tenant_id = ?::uuid AND archived_at IS NULL ORDER BY name LIMIT 200`,
            [tid(em)],
          ),
        ),
        fields: PERSONALISATION_FIELDS.map((f) => ({ field: f, ...FIELD_INFO[f] })),
      }));
    }),
);

function checkTemplate(name: string, channels: string[], content: MarketingContent) {
  if (name.length < 2 || name.length > 80)
    throw coded.invalidArgument("marketing_name_template", "Name the template");
  if (channels.some((c) => !isMarketingChannel(c)))
    throw coded.invalidArgument("marketing_unknown_channel", "unknown channel");
  if (!content?.default)
    throw coded.invalidArgument("marketing_write_message", "Write the message");
  const problems = validateContent(content);
  if (problems.length)
    throw coded.invalidArgument("marketing_api_library_invalid_input", problems[0]!);
}

interface TemplateInputWire extends Idem {
  name: string;
  channels: string[];
  content: MarketingContent;
}

/** `POST /marketing/templates` — EN / AR content; unknown placeholders are refused (3.4). */
export const createMarketingTemplate = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/templates" },
  async (req: TemplateInputWire): Promise<TemplateViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      const name = req.name.trim();
      const channels = [...new Set(req.channels)];
      checkTemplate(name, channels, req.content);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createTemplate",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const id = newPublicId("marketingTemplate");
            const internalId = fromPublicId("marketingTemplate", id);
            await em.execute(
              `INSERT INTO templates (id, tenant_id, name, channels, content, version, updated_by, created_at, updated_at)
               VALUES (?, ?::uuid, ?, ?::text[], ?::jsonb, 1, ?, now(), now())`,
              [
                internalId,
                tid(em),
                name,
                `{${channels.join(",")}}`,
                JSON.stringify(req.content),
                fromPublicId("user", a.userID),
              ],
            );
            // Insert version 1 row
            await em.execute(
              `INSERT INTO template_versions (template_id, version, name, channels, content, updated_by, updated_at)
               VALUES (?, 1, ?, ?::text[], ?::jsonb, ?, now())`,
              [
                internalId,
                name,
                `{${channels.join(",")}}`,
                JSON.stringify(req.content),
                fromPublicId("user", a.userID),
              ],
            );
            await recordAudit(a, a.tenantID, {
              action: "marketing_template.saved",
              scopePath: rootOf(a),
              target: { type: "marketing_template", id, label: name },
              changes: [{ field: "channels", after: channels, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "marketing_template", id, "create"),
              ),
            );
            return (
              await templateViews(
                await em.execute<TemplateSqlRow[]>(
                  `SELECT ${TEMPLATE_COLUMNS} FROM templates WHERE id = ? AND tenant_id = ?::uuid`,
                  [internalId, tid(em)],
                ),
              )
            )[0]!;
          }),
      );
    }),
);

interface TemplatePatchWire extends Idem {
  templateId: string;
  name?: string;
  channels?: string[];
  content?: MarketingContent;
  archived?: boolean;
}

/** `PATCH /marketing/templates/:templateId` */
export const updateMarketingTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/marketing/templates/:templateId",
  },
  async (req: TemplatePatchWire): Promise<TemplateViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateTemplate",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            let rows: TemplateSqlRow[] = [];
            try {
              rows = await em.execute<TemplateSqlRow[]>(
                `SELECT ${TEMPLATE_COLUMNS} FROM templates WHERE id = ? AND tenant_id = ?::uuid`,
                [fromPublicId("marketingTemplate", req.templateId), tid(em)],
              );
            } catch {
              rows = [];
            }
            const cur = rows[0];
            if (!cur) throw coded.notFound("marketing_template_not_found", "template not found");
            const name = req.name !== undefined ? req.name.trim() : cur.name;
            const channels = req.channels ? [...new Set(req.channels)] : cur.channels;
            const content = req.content ?? cur.content;
            const contentChanged =
              req.content && JSON.stringify(req.content) !== JSON.stringify(cur.content);
            const nameChanged = req.name !== undefined && name !== cur.name;
            checkTemplate(name, channels, content);

            // Increment version only on content or name changes (not archive/unarchive)
            const newVersion = contentChanged || nameChanged ? cur.version + 1 : cur.version;

            await em.execute(
              `UPDATE templates SET name = ?, channels = ?::text[], content = ?::jsonb, version = ?, updated_by = ?, updated_at = now(),
                      archived_at = CASE WHEN ? THEN COALESCE(archived_at, now()) WHEN ? THEN NULL ELSE archived_at END
                WHERE id = ? AND tenant_id = ?::uuid`,
              [
                name,
                `{${channels.join(",")}}`,
                JSON.stringify(content),
                newVersion,
                fromPublicId("user", a.userID),
                req.archived === true,
                req.archived === false,
                cur.id,
                tid(em),
              ],
            );

            // Insert new version row only when content or name changes
            if (contentChanged || nameChanged) {
              await em.execute(
                `INSERT INTO template_versions (template_id, version, name, channels, content, updated_by, updated_at)
                 VALUES (?, ?, ?, ?::text[], ?::jsonb, ?, now())`,
                [
                  cur.id,
                  newVersion,
                  name,
                  `{${channels.join(",")}}`,
                  JSON.stringify(content),
                  fromPublicId("user", a.userID),
                ],
              );
            }

            await recordAudit(a, a.tenantID, {
              action: "marketing_template.saved",
              scopePath: rootOf(a),
              target: { type: "marketing_template", id: req.templateId, label: name },
              changes: [
                ...(name !== cur.name
                  ? [{ field: "name", before: cur.name, after: name, class: "public" as const }]
                  : []),
                ...(req.content
                  ? [{ field: "content", after: "edited", class: "public" as const }]
                  : []),
                ...(req.archived !== undefined
                  ? [{ field: "archived", after: req.archived, class: "public" as const }]
                  : []),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "marketing_template", req.templateId, "update"),
              ),
            );
            return (
              await templateViews(
                await em.execute<TemplateSqlRow[]>(
                  `SELECT ${TEMPLATE_COLUMNS} FROM templates WHERE id = ? AND tenant_id = ?::uuid`,
                  [cur.id, tid(em)],
                ),
              )
            )[0]!;
          }),
      );
    }),
);

// --- reports -------------------------------------------------------------------------------------

interface ReportQueryWire {
  from?: Query<"from">;
  to?: Query<"to">;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function range(q: ReportQueryWire): { from: string; to: string } {
  const now = new Date();
  const to = q.to ?? now.toISOString().slice(0, 7);
  const f = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const from = q.from ?? f.toISOString().slice(0, 7);
  if (!MONTH.test(from) || !MONTH.test(to) || from > to)
    throw coded.invalidArgument("marketing_are_yyyy_mm", "from / to are YYYY-MM, from ≤ to");
  return { from, to };
}

async function reportRows(
  em: EntityManager,
  r: { from: string; to: string },
): Promise<ReportRowWire[]> {
  const rows = await em.execute<ReportRowWire[]>(
    `SELECT to_char(scheduled_at, 'YYYY-MM') AS month, channel,
            count(DISTINCT campaign_id)::int AS campaigns,
            count(*) FILTER (WHERE status IN ('sent','delivered'))::int AS sent,
            count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
            count(*) FILTER (WHERE status IN ('failed','bounced'))::int AS failed,
            count(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened,
            count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked,
            count(*) FILTER (WHERE unsubscribed_at IS NOT NULL)::int AS unsubscribed,
            COALESCE(sum(units), 0)::int AS units
       FROM sends
      WHERE tenant_id = ?::uuid AND to_char(scheduled_at, 'YYYY-MM') BETWEEN ? AND ?
      GROUP BY 1, 2 ORDER BY 1 DESC, 2`,
    [tid(em), r.from, r.to],
  );
  return rows;
}

/** `GET /marketing/reports` — by month × channel (5.3; SMS units = 8.5 basic). */
export const marketingReport = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/reports" },
  async (q: ReportQueryWire): Promise<ReportWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const r = range(q);
      return inTenant(a, async (em) => ({ ...r, rows: await reportRows(em, r) }));
    }),
);

const csvCell = (v: string | number) => {
  const s = String(v);
  // Neutralise spreadsheet formulas and quote separators.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * `GET /marketing/reports/export` — the same rows as CSV (no personal data). Row 20.14: a
 * background job — the request answers the job at once; the worker below builds the file as the
 * same member, stores it (platform/files, theirs alone, one day) and finishes the job with it.
 */
export const marketingReportCsv = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/reports/export" },
  async (q: ReportQueryWire): Promise<QueuedJob> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      // Row 20.7: an export needs a passkey or two-step verification on the account.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      const r = range(q);
      return {
        jobId: await queueJob({
          jobs,
          store: jobInputs,
          actor: a,
          kind: "export",
          label: "Marketing report export",
          total: null,
          link: null,
          service: "marketing",
          // V3: the same period for the same member is one job at a time.
          dedupeKey: `marketingReportCsv:${contentKey(a.userID, r)}`,
          op: "marketingReportCsv",
          input: r,
          publish: (m) => marketingJobRequested.publish(m),
        }),
      };
    }),
);

/** The background run of a queued marketing report export, as the member who started it. */
async function runMarketingReportExport(
  a: Caller,
  jobId: string,
  input: { from?: string; to?: string },
  progress: JobProgress,
): Promise<JobOutcome> {
  view(a);
  const r = range(input);
  const rows = await inTenant(a, (em) => reportRows(em, r));
  const head = [
    "month",
    "channel",
    "campaigns",
    "sent",
    "delivered",
    "failed",
    "opened",
    "clicked",
    "unsubscribed",
    "units",
  ];
  const lines = [
    head.join(","),
    ...rows.map((x) =>
      [
        x.month,
        x.channel,
        x.campaigns,
        x.sent,
        x.delivered,
        x.failed,
        x.opened,
        x.clicked,
        x.unsubscribed,
        x.units,
      ]
        .map(csvCell)
        .join(","),
    ),
  ];
  // V2: a resumed export finishes with the file an earlier attempt already stored.
  const fileId = await storeExportFile(
    exportFiles,
    jobId,
    {
      filename: `marketing-${r.from}-to-${r.to}.csv`,
      contentType: "text/csv",
      content: `${lines.join("\n")}\n`,
    },
    progress,
  );
  return { fileId };
}

/** Run one queued marketing job as its starter. Internal: only marketing's own worker calls it. */
export const runMarketingJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/marketing/jobs/run" },
  async (req: { jobId: string; attempt?: number }): Promise<void> =>
    guard(async () => {
      const a = me();
      await runQueuedJob({
        jobs,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        attempt: req.attempt,
        handlers: {
          marketingReportCsv: (body, progress) =>
            runMarketingReportExport(a, req.jobId, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(marketingJobRequested, "marketing-jobs", {
  handler: async (msg) => {
    await marketing.runMarketingJob(
      { jobId: msg.jobId },
      { authData: readStoredAuthData(msg.actor) },
    );
  },
  // Never retried blindly: a redelivery finds the attempt already leased and returns; a lost
  // worker is resumed below (V2).
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/** V2: the next attempt of one of marketing's jobs (a resume or a member's retry). */
export const _jobResume = new Subscription(backgroundJobResume, "marketing-job-resume", {
  handler: (msg) =>
    resumeQueuedJob({
      service: "marketing",
      store: jobInputs,
      msg,
      run: (actor, req) => marketing.runMarketingJob(req, { authData: actor }),
    }),
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

// --- settings ------------------------------------------------------------------------------------

const settingsView = (s: MarketingSettings, a: Caller): SettingsViewWire => ({
  emailFromName: s.emailFromName,
  emailReplyTo: s.emailReplyTo,
  consentTextVersion: s.consentTextVersion,
  consentText: s.consentText,
  quietHours: s.quietHours,
  frequencyCap: s.frequencyCap,
  approvalThreshold: s.approvalThreshold,
  timezone: s.timezone,
  canEdit: can(a, "settings.tenant.edit", null),
  version: s.version,
});

/** `GET /marketing/settings` */
export const marketingSettings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/settings" },
  async (): Promise<SettingsViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      if (!can(a, "marketing.view", null) && !can(a, "settings.tenant.edit", null))
        throw coded.permissionDenied(
          "marketing_missing_permission_marketing_view",
          "missing permission marketing.view",
        );
      return inTenant(a, async (em) => settingsView(await readSettings(em), a));
    }),
);

interface SettingsPatchWire extends Idem {
  version: number;
  emailFromName?: string;
  emailReplyTo?: string | null;
  consentText?: { en: string; ar: string };
  quietHours?: { start: string; end: string };
  frequencyCap?: number;
  approvalThreshold?: number;
}

/** `PATCH /marketing/settings` — within legal bounds (quiet hours ⊇ 21:00–07:00, cap 1–7). */
export const updateMarketingSettings = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/marketing/settings" },
  async (req: SettingsPatchWire): Promise<SettingsViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "settings.tenant.edit", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateMarketingSettings",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const cur = await readSettings(em);
            if (cur.version !== req.version)
              throw coded.aborted(
                "marketing_settings_changed_reload_and_try_again",
                "The settings changed — reload and try again",
              );
            const patch = {
              ...(req.emailFromName !== undefined
                ? { emailFromName: req.emailFromName.trim() }
                : {}),
              ...(req.emailReplyTo !== undefined
                ? { emailReplyTo: req.emailReplyTo?.trim() || null }
                : {}),
              ...(req.consentText
                ? { consentText: { en: req.consentText.en.trim(), ar: req.consentText.ar.trim() } }
                : {}),
              ...(req.quietHours ? { quietHours: req.quietHours } : {}),
              ...(req.frequencyCap !== undefined ? { frequencyCap: req.frequencyCap } : {}),
              ...(req.approvalThreshold !== undefined
                ? { approvalThreshold: req.approvalThreshold }
                : {}),
            };
            const problems = validatePatch(cur, patch);
            if (problems.length)
              throw coded.invalidArgument("marketing_api_library_invalid_input", problems[0]!);
            const next = await writeSettings(em, cur, patch, req.version, a.userID);
            if (!next)
              throw coded.aborted(
                "marketing_settings_changed_reload_and_try_again",
                "The settings changed — reload and try again",
              );
            await recordAudit(a, a.tenantID, {
              action: "marketing_settings.changed",
              scopePath: rootOf(a),
              target: { type: "settings", id: "marketing", label: "Marketing settings" },
              changes: Object.keys(patch).map((k) => ({
                field: k,
                before: fieldOf(cur, k) as never,
                after: fieldOf(next, k) as never,
                class: "public" as const,
              })),
              idempotencyKey: req.idempotencyKey,
            });
            return settingsView(next, a);
          }),
      );
    }),
);

// --- template versions ---------------------------------------------------------------------------

interface TemplateVersionSqlRow {
  version: number;
  name: string;
  channels: string[];
  content: MarketingContent;
  updated_at: Date;
  updated_by: string;
}

const VERSION_COLUMNS = `version, name, channels, content, updated_at, updated_by::text AS updated_by`;

/** One field of a settings object by name (for the audit's before / after pairs). */
const fieldOf = (source: object, key: string): unknown => (source as Record<string, unknown>)[key];

async function versionViews(rows: TemplateVersionSqlRow[]): Promise<TemplateVersionViewWire[]> {
  const names = await namesOf(rows.map((r) => toPublicId("user", r.updated_by)));
  return rows.map((r) => ({
    version: r.version,
    name: r.name,
    channels: r.channels,
    content: r.content,
    updatedAt: new Date(r.updated_at).toISOString(),
    updatedByName: names.get(toPublicId("user", r.updated_by)) ?? "A member",
  }));
}

/** `GET /marketing/templates/:templateId/versions` — append-only history. */
export const templateVersions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/templates/:templateId/versions",
  },
  async (req: { templateId: string }): Promise<{ items: TemplateVersionViewWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      return inTenant(a, async (em) => {
        // Check template exists and belongs to tenant
        const templateId = fromPublicId("marketingTemplate", req.templateId);
        const exists = await em.execute<{ id: string }[]>(
          `SELECT id FROM templates WHERE id = ? AND tenant_id = ?::uuid`,
          [templateId, tid(em)],
        );
        if (!exists.length)
          throw coded.notFound("marketing_template_not_found", "template not found");

        const rows = await em.execute<TemplateVersionSqlRow[]>(
          `SELECT ${VERSION_COLUMNS} FROM template_versions WHERE template_id = ? ORDER BY version DESC`,
          [templateId],
        );
        return { items: await versionViews(rows) };
      });
    }),
);

interface RestoreVersionWire extends Idem {
  templateId: string;
  version: number;
}

/** `POST /marketing/templates/:templateId/restore` — point current to a past version. */
export const restoreTemplateVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/templates/:templateId/restore",
  },
  async (req: RestoreVersionWire): Promise<TemplateViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "restoreTemplateVersion",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const templateId = fromPublicId("marketingTemplate", req.templateId);
            // Check template exists and belongs to tenant
            const current = await em.execute<TemplateSqlRow[]>(
              `SELECT ${TEMPLATE_COLUMNS} FROM templates WHERE id = ? AND tenant_id = ?::uuid`,
              [templateId, tid(em)],
            );
            const cur = current[0];
            if (!cur) throw coded.notFound("marketing_template_not_found", "template not found");

            // Fetch the target version
            const targetRows = await em.execute<TemplateVersionSqlRow[]>(
              `SELECT ${VERSION_COLUMNS} FROM template_versions WHERE template_id = ? AND version = ?`,
              [templateId, req.version],
            );
            const target = targetRows[0];
            if (!target) throw coded.notFound("marketing_version_not_found", "version not found");

            // Don't restore if already at this version
            if (cur.version === target.version) return (await templateViews(current))[0]!;

            // Insert new version row
            const newVersion = cur.version + 1;
            await em.execute(
              `INSERT INTO template_versions (template_id, version, name, channels, content, updated_by, updated_at)
               VALUES (?, ?, ?, ?::text[], ?::jsonb, ?, now())`,
              [
                templateId,
                newVersion,
                target.name,
                `{${target.channels.join(",")}}`,
                JSON.stringify(target.content),
                fromPublicId("user", a.userID),
              ],
            );

            // Update current version pointer
            await em.execute(
              `UPDATE templates SET name = ?, channels = ?::text[], content = ?::jsonb, version = ?, updated_by = ?, updated_at = now()
               WHERE id = ? AND tenant_id = ?::uuid`,
              [
                target.name,
                `{${target.channels.join(",")}}`,
                JSON.stringify(target.content),
                newVersion,
                fromPublicId("user", a.userID),
                templateId,
                tid(em),
              ],
            );

            await recordAudit(a, a.tenantID, {
              action: "marketing_template.saved",
              scopePath: rootOf(a),
              target: { type: "marketing_template", id: req.templateId, label: target.name },
              changes: [
                { field: "content", after: "restored", class: "public" as const },
                {
                  field: "version",
                  before: cur.version,
                  after: newVersion,
                  class: "public" as const,
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "marketing_template", req.templateId, "update"),
              ),
            );

            const rows = await em.execute<TemplateSqlRow[]>(
              `SELECT ${TEMPLATE_COLUMNS} FROM templates WHERE id = ? AND tenant_id = ?::uuid`,
              [templateId, tid(em)],
            );
            return (await templateViews(rows))[0]!;
          }),
      );
    }),
);

import { renderEmail } from "@academorix/emails";

interface TemplatePreviewRequestWire {
  templateId: string;
  channel: string;
}

/** `POST /marketing/templates/:templateId/preview` — render exact HTML for email channel. */
export const previewTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/templates/:templateId/preview",
  },
  async (req: TemplatePreviewRequestWire): Promise<TemplatePreviewResultWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      return inTenant(a, async (em) => {
        const templateId = fromPublicId("marketingTemplate", req.templateId);
        // Check template exists and belongs to tenant
        const rows = await em.execute<TemplateSqlRow[]>(
          `SELECT ${TEMPLATE_COLUMNS} FROM templates WHERE id = ? AND tenant_id = ?::uuid`,
          [templateId, tid(em)],
        );
        const template = rows[0];
        if (!template) throw coded.notFound("marketing_template_not_found", "template not found");

        // Validate channel
        if (!isMarketingChannel(req.channel))
          throw coded.invalidArgument("marketing_unknown_channel", "unknown channel");
        if (req.channel !== "email")
          throw coded.invalidArgument(
            "marketing_preview_only_supports_email_channel",
            "preview only supports email channel",
          );

        // Get content for channel
        const copy = { en: template.content.default.en, ar: template.content.default.ar };
        if (!copy.en && !copy.ar)
          throw coded.invalidArgument(
            "marketing_template_has_no_content",
            "template has no content",
          );

        // Validate content
        const problems = validateContent(template.content);
        if (problems.length)
          throw coded.invalidArgument("marketing_api_library_invalid_input", problems[0]!);

        // Sample values for preview (from personalisation fields)
        const sampleValues = {
          first_name: "Sample",
          academy_name: "Elite Sports Academy",
          team_name: "U12 Lions",
        };

        // Interpolate sample values into body
        const interpolate = (body: string) =>
          body.replace(
            /\{\{(\w+)\}\}/g,
            (_, field) => sampleValues[field as keyof typeof sampleValues] || `{{${field}}}`,
          );

        // Render email
        const mail = await renderEmail("marketing-campaign", {
          academy: { name: sampleValues.academy_name },
          subject: copy.en?.subject ? interpolate(copy.en.subject) : "Preview",
          body: copy.en?.body ? interpolate(copy.en.body) : "Preview body",
          blocks: copy.en?.blocks?.length ? personaliseBlocks(copy.en.blocks, sampleValues) : null,
          locale: "en",
          unsubscribeUrl: "https://preview.academorix.com/unsubscribe",
          preferencesUrl: "https://preview.academorix.com/preferences",
        });

        return { html: mail.html, text: mail.text };
      });
    }),
);
