import {
  AUTOMATION_MAX_DELAY_DAYS,
  canTransitionAutomation,
  isMarketingChannel,
  validateContent,
  type AutomationStatus,
  type MarketingContent,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import { can, requirePermission } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { resultsFor } from "../services/campaigns.service";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { gate } from "../../marketing/functions/gate.function";
import { inTenant, me, namesOf, rootOf, type Caller } from "../services/shared.service";
import { tid } from "../services/tenant-sql.service";
import type { AutomationViewWire } from "../../marketing/functions/wire.function";

/*
 * Automations (TASKLIST S.2): when someone joins a saved audience, wait, then send a message
 * once. Rows and switches live here; the dispatcher (`campaigns.ts` runAutomations) enrols
 * joiners and queues their sends through the campaign pipeline (consent, blocker, quiet hours,
 * frequency cap, one send per person × channel). Reads: `marketing.view`; writes:
 * `marketing.manage`. Tenant and actor come from AuthData only.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const view = (a: Caller) => requirePermission(a, "marketing.view", null);
const manage = (a: Caller) => requirePermission(a, "marketing.manage", null);

interface AutomationSqlRow {
  id: string;
  name: string;
  status: AutomationStatus;
  audience_id: string;
  audience_name: string | null;
  audience_archived: boolean;
  channels: string[];
  content: MarketingContent;
  delay_days: number;
  updated_at: Date;
  updated_by: string;
}

const COLUMNS = `a.id::text AS id, a.name, a.status, a.audience_id::text AS audience_id,
    au.name AS audience_name, (au.archived_at IS NOT NULL) AS audience_archived, a.channels,
    a.content, a.delay_days, a.updated_at, a.updated_by::text AS updated_by`;

/** One automation (internal uuid), or every one that is not archived (`null`), A–Z. */
async function rowsOf(em: EntityManager, id: string | null): Promise<AutomationSqlRow[]> {
  return id
    ? em.execute<AutomationSqlRow[]>(
        `SELECT ${COLUMNS} FROM automations a
           LEFT JOIN audiences au ON au.id = a.audience_id AND au.tenant_id = a.tenant_id
          WHERE a.id = ? AND a.tenant_id = ?::uuid`,
        [id, tid(em)],
      )
    : em.execute<AutomationSqlRow[]>(
        `SELECT ${COLUMNS} FROM automations a
           LEFT JOIN audiences au ON au.id = a.audience_id AND au.tenant_id = a.tenant_id
          WHERE a.tenant_id = ?::uuid AND a.status != 'archived' ORDER BY a.name LIMIT 200`,
        [tid(em)],
      );
}

/** A row by public id inside the caller's tenant; another academy's id is `not_found`. */
async function current(em: EntityManager, automationId: string): Promise<AutomationSqlRow> {
  let rows: AutomationSqlRow[] = [];
  try {
    rows = await rowsOf(em, fromPublicId("marketingAutomation", automationId));
  } catch {
    rows = [];
  }
  if (!rows[0]) throw coded.notFound("marketing_automation_not_found", "automation not found");
  return rows[0];
}

async function views(
  em: EntityManager,
  a: Caller,
  rows: AutomationSqlRow[],
): Promise<AutomationViewWire[]> {
  const ids = rows.map((r) => toPublicId("marketingAutomation", r.id));
  const results = await resultsFor(em, ids, "marketingAutomation");
  const counts = new Map<string, { enrolled: number; waiting: number }>();
  if (rows.length)
    for (const c of await em.execute<
      { automation_id: string; enrolled: number; waiting: number }[]
    >(
      `SELECT automation_id::text AS automation_id,
              count(*) FILTER (WHERE state != 'existing')::int AS enrolled,
              count(*) FILTER (WHERE state = 'waiting')::int AS waiting
         FROM automation_enrolments
        WHERE tenant_id = ?::uuid AND automation_id = ANY(?::uuid[])
        GROUP BY automation_id`,
      [tid(em), `{${rows.map((r) => r.id).join(",")}}`],
    ))
      counts.set(c.automation_id, c);
  const names = await namesOf(rows.map((r) => toPublicId("user", r.updated_by)));
  const manager = can(a, "marketing.manage", null);
  return rows.map((r, i) => ({
    id: ids[i]!,
    name: r.name,
    status: r.status,
    audienceId: toPublicId("audience", r.audience_id),
    audienceName: r.audience_name ?? "",
    channels: r.channels,
    content: r.content,
    delayDays: r.delay_days,
    enrolled: counts.get(r.id)?.enrolled ?? 0,
    waiting: counts.get(r.id)?.waiting ?? 0,
    results: results.get(ids[i]!)!,
    updatedAt: new Date(r.updated_at).toISOString(),
    updatedByName: names.get(toPublicId("user", r.updated_by)) ?? "A member",
    can: {
      edit: manager && r.status !== "archived",
      activate: manager && canTransitionAutomation(r.status, "active") && !r.audience_archived,
      pause: manager && canTransitionAutomation(r.status, "paused"),
      archive: manager && canTransitionAutomation(r.status, "archived"),
    },
  }));
}

const one = async (em: EntityManager, a: Caller, uuid: string) =>
  (await views(em, a, await rowsOf(em, uuid)))[0]!;

interface AutomationFields {
  name: string;
  audienceId: string;
  channels: string[];
  content: MarketingContent;
  delayDays: number;
}

/** Field checks + the audience must be a live saved audience of this academy. */
async function check(em: EntityManager, f: AutomationFields): Promise<string> {
  if (f.name.length < 2 || f.name.length > 80)
    throw coded.invalidArgument("marketing_name_automation", "Name the automation");
  if (f.channels.length === 0)
    throw coded.invalidArgument("marketing_pick_at_least_one_channel", "Pick at least one channel");
  if (f.channels.some((c) => !isMarketingChannel(c)))
    throw coded.invalidArgument("marketing_unknown_channel", "unknown channel");
  if (!Number.isInteger(f.delayDays) || f.delayDays < 0 || f.delayDays > AUTOMATION_MAX_DELAY_DAYS)
    throw coded.invalidArgument(
      "marketing_wait_between_0",
      `Wait between 0 and ${AUTOMATION_MAX_DELAY_DAYS} days`,
    );
  if (!f.content?.default)
    throw coded.invalidArgument("marketing_write_message", "Write the message");
  const problems = validateContent(f.content);
  if (problems.length)
    throw coded.invalidArgument("marketing_api_automations_invalid_input", problems[0]!);
  let audienceUuid: string;
  try {
    audienceUuid = fromPublicId("audience", f.audienceId);
  } catch {
    throw coded.invalidArgument("marketing_choose_saved_audience", "Choose a saved audience");
  }
  const found = await em.execute<{ id: string }[]>(
    `SELECT id::text AS id FROM audiences WHERE id = ? AND tenant_id = ?::uuid AND archived_at IS NULL`,
    [audienceUuid, tid(em)],
  );
  if (!found[0])
    throw coded.invalidArgument("marketing_choose_saved_audience", "Choose a saved audience");
  return audienceUuid;
}

/** `GET /marketing/automations` — every automation that is not archived, A–Z. */
export const automations = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/automations" },
  async (): Promise<{ items: AutomationViewWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      return inTenant(a, async (em) => ({ items: await views(em, a, await rowsOf(em, null)) }));
    }),
);

interface AutomationInputWire extends Idem, AutomationFields {}

/** `POST /marketing/automations` — a draft; nothing is sent until it is switched on. */
export const createAutomation = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/automations" },
  async (req: AutomationInputWire): Promise<AutomationViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      const f = { ...req, name: req.name.trim(), channels: [...new Set(req.channels)] };
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createAutomation",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const audienceUuid = await check(em, f);
            const id = newPublicId("marketingAutomation");
            const user = fromPublicId("user", a.userID);
            await em.execute(
              `INSERT INTO automations (id, tenant_id, name, audience_id, channels, content, delay_days, status,
                                        created_by, updated_by, created_at, updated_at)
               VALUES (?, ?::uuid, ?, ?, ?::text[], ?::jsonb, ?, 'draft', ?, ?, now(), now())`,
              [
                fromPublicId("marketingAutomation", id),
                tid(em),
                f.name,
                audienceUuid,
                `{${f.channels.join(",")}}`,
                JSON.stringify(f.content),
                f.delayDays,
                user,
                user,
              ],
            );
            await recordAudit(a, a.tenantID, {
              action: "marketing_automation.saved",
              scopePath: rootOf(a),
              target: { type: "marketing_automation", id, label: f.name },
              changes: [
                { field: "channels", after: f.channels, class: "public" },
                { field: "delayDays", after: f.delayDays, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "automation", id, "create"),
              ),
            );
            return one(em, a, fromPublicId("marketingAutomation", id));
          }),
      );
    }),
);

interface AutomationPatchWire extends Idem, Partial<AutomationFields> {
  automationId: string;
}

/**
 * `PATCH /marketing/automations/:automationId` — edits apply to messages not yet handed over;
 * a new wait re-times people still waiting (from when they joined). A new audience is looked at afresh: the people already in it are recorded, not messaged.
 */
export const updateAutomation = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/marketing/automations/:automationId",
  },
  async (req: AutomationPatchWire): Promise<AutomationViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateAutomation",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const cur = await current(em, req.automationId);
            if (cur.status === "archived")
              throw coded.failedPrecondition(
                "marketing_this_automation_is_archived",
                "This automation is archived",
              );
            const f: AutomationFields = {
              name: req.name !== undefined ? req.name.trim() : cur.name,
              audienceId: req.audienceId ?? toPublicId("audience", cur.audience_id),
              channels: req.channels ? [...new Set(req.channels)] : cur.channels,
              content: req.content ?? cur.content,
              delayDays: req.delayDays ?? cur.delay_days,
            };
            const audienceUuid = await check(em, f);
            const newAudience = audienceUuid !== cur.audience_id;
            await em.execute(
              `UPDATE automations SET name = ?, audience_id = ?, channels = ?::text[], content = ?::jsonb,
                      delay_days = ?, updated_by = ?, updated_at = now(),
                      seeded_at = CASE WHEN ? THEN NULL ELSE seeded_at END,
                      evaluated_at = CASE WHEN ? THEN NULL ELSE evaluated_at END
                WHERE id = ? AND tenant_id = ?::uuid`,
              [
                f.name,
                audienceUuid,
                `{${f.channels.join(",")}}`,
                JSON.stringify(f.content),
                f.delayDays,
                fromPublicId("user", a.userID),
                newAudience,
                newAudience,
                cur.id,
                tid(em),
              ],
            );
            // A new wait re-times everyone still waiting, counted from when they joined.
            if (f.delayDays !== cur.delay_days)
              await em.execute(
                `UPDATE automation_enrolments
                    SET due_at = enrolled_at + ?::int * interval '1 day'
                  WHERE tenant_id = ?::uuid AND automation_id = ? AND state = 'waiting'`,
                [f.delayDays, tid(em), cur.id],
              );
            await recordAudit(a, a.tenantID, {
              action: "marketing_automation.saved",
              scopePath: rootOf(a),
              target: { type: "marketing_automation", id: req.automationId, label: f.name },
              changes: [
                ...(f.name !== cur.name
                  ? [{ field: "name", before: cur.name, after: f.name, class: "public" as const }]
                  : []),
                ...(newAudience
                  ? [{ field: "audience", after: f.audienceId, class: "public" as const }]
                  : []),
                ...(f.delayDays !== cur.delay_days
                  ? [
                      {
                        field: "delayDays",
                        before: cur.delay_days,
                        after: f.delayDays,
                        class: "public" as const,
                      },
                    ]
                  : []),
                ...(req.content
                  ? [{ field: "content", after: "edited", class: "public" as const }]
                  : []),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "automation", req.automationId, "update"),
              ),
            );
            return one(em, a, cur.id);
          }),
      );
    }),
);

interface AutomationStatusWire extends Idem {
  automationId: string;
  status: "active" | "paused" | "archived";
}

/**
 * `PUT /marketing/automations/:automationId/status` — switch on, pause, or archive. Setting the
 * status it already has is a no-op. Archiving drops its queued, not yet handed messages.
 */
export const setAutomationStatus = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/automations/:automationId/status",
  },
  async (req: AutomationStatusWire): Promise<AutomationViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      if (!["active", "paused", "archived"].includes(req.status))
        throw coded.invalidArgument("marketing_unknown_status", "unknown status");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "automationStatus",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const cur = await current(em, req.automationId);
            if (cur.status === req.status) return one(em, a, cur.id);
            if (!canTransitionAutomation(cur.status, req.status))
              throw coded.failedPrecondition(
                "marketing_api_automations_not_allowed_now",
                `A ${cur.status} automation can't be ${req.status}`,
              );
            if (req.status === "active")
              // Re-checks the audience is still live and the message still valid.
              await check(em, {
                name: cur.name,
                audienceId: toPublicId("audience", cur.audience_id),
                channels: cur.channels,
                content: cur.content,
                delayDays: cur.delay_days,
              });
            await em.execute(
              `UPDATE automations SET status = ?, updated_by = ?, updated_at = now()
                WHERE id = ? AND tenant_id = ?::uuid`,
              [req.status, fromPublicId("user", a.userID), cur.id, tid(em)],
            );
            if (req.status === "archived")
              await em.execute(
                `UPDATE sends SET status = 'skipped', reason = 'cancelled', updated_at = now()
                  WHERE tenant_id = ?::uuid AND campaign_id = ? AND occurrence = 'automation'
                    AND status = 'queued'`,
                [tid(em), cur.id],
              );
            await recordAudit(a, a.tenantID, {
              action: "marketing_automation.status_changed",
              scopePath: rootOf(a),
              target: { type: "marketing_automation", id: req.automationId, label: cur.name },
              changes: [
                { field: "status", before: cur.status, after: req.status, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, rootOf(a), "automation", req.automationId, "update"),
              ),
            );
            return one(em, a, cur.id);
          }),
      );
    }),
);
