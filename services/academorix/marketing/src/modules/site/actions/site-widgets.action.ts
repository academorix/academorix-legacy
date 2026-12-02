import { randomBytes } from "node:crypto";

import {
  isSavedWidgetKind,
  savedWidgetSettings,
  SAVED_WIDGET_LIMIT,
  SAVED_WIDGET_NAME_MAX,
  type SavedWidgetKind,
  type SavedWidgetSettings,
  type SavedWidgetsWire,
  type SavedWidgetWire,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { config } from "~encore/clients";

import { can, requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * Saved widgets (canvas EmbedSetup step 6 "Save widget" and the Widgets tab's rows, study
 * 03-embed-widgets): what the academy set up for a widget, kept so the Widgets tab can list it and
 * the code step can rebuild its snippet. Settings only (look, mode, theme, language, the key it
 * carries, a branch), never a person. Tenant from the session; `site.content.edit` behind
 * `sites.widgets` + `sites.builder`; at most 50 per academy; writes idempotent and audited with ids
 * only.
 *
 *   GET    /marketing/site/widgets          the list, newest change first
 *   POST   /marketing/site/widgets          save a new one
 *   PUT    /marketing/site/widgets/:id      change one
 *   DELETE /marketing/site/widgets/:id      delete one (the code already pasted keeps working:
 *                                           the key, not this row, opens the frame)
 */

interface Row {
  id: string;
  name: string;
  widget: SavedWidgetKind;
  settings: unknown;
  updated_at: Date;
  updated_by: string;
}

const COLUMNS = `id, name, widget, settings, updated_at, updated_by::text AS updated_by`;
const ID = /^wdg_[A-Za-z0-9_-]{12}$/;

const notFound = () => coded.notFound("marketing_site_not_found", "widget not found");

function editor(): Caller {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
}

async function requireWidgets(): Promise<void> {
  const [widgets, builder] = await Promise.all([
    config.capabilityFlag({ key: "sites.widgets" }),
    config.capabilityFlag({ key: "sites.builder" }),
  ]);
  if (!widgets.on || !builder.on)
    throw coded.failedPrecondition(
      "marketing_website_widgets_are_not_available",
      "Website widgets aren't available for this academy",
    );
}

function nameOrThrow(raw: unknown): string {
  const name = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || name.length > SAVED_WIDGET_NAME_MAX)
    throw coded.invalidArgument(
      "marketing_site_invalid_input",
      `Give the widget a name of up to ${SAVED_WIDGET_NAME_MAX} characters`,
    );
  return name;
}

function kindOrThrow(raw: unknown): SavedWidgetKind {
  if (!isSavedWidgetKind(raw))
    throw coded.invalidArgument("marketing_site_invalid_input", "Choose a widget");
  return raw;
}

async function wires(rows: readonly Row[]): Promise<SavedWidgetWire[]> {
  const users = rows.map((r) => toPublicId("user", r.updated_by));
  const names = await namesOf(users);
  return rows.map((r, i) => ({
    id: r.id,
    name: r.name,
    widget: r.widget,
    settings: savedWidgetSettings(r.settings),
    updatedAt: new Date(r.updated_at).toISOString(),
    updatedBy: names.get(users[i]!) ?? null,
  }));
}

async function list(em: EntityManager): Promise<Row[]> {
  return em.execute<Row[]>(
    `SELECT ${COLUMNS} FROM site_widgets WHERE tenant_id = ?::uuid ORDER BY updated_at DESC LIMIT ?`,
    [tid(em), SAVED_WIDGET_LIMIT],
  );
}

async function audit(a: Caller, action: string, r: Pick<Row, "id" | "widget">, key: string) {
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "site", id: r.id, label: "Website widget" },
    changes: [{ field: "widget", after: r.widget, class: "public" }],
    idempotencyKey: `${key}:${action}`,
  });
}

/** `GET /marketing/site/widgets` — the academy's saved widgets, newest change first. */
export const listSavedWidgets = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/widgets" },
  async (): Promise<SavedWidgetsWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      const rows = await inTenant(a, list);
      return {
        widgets: await wires(rows),
        limit: SAVED_WIDGET_LIMIT,
        canManage: can(a, "site.content.edit", null),
      };
    }),
);

interface SavedWidgetRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  widget: string;
  settings: SavedWidgetSettings;
}

/** `POST /marketing/site/widgets` — save a widget the set-up made (50 per academy at most). */
export const createSavedWidget = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/site/widgets" },
  async (req: SavedWidgetRequest): Promise<SavedWidgetWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      const name = nameOrThrow(req.name);
      const widget = kindOrThrow(req.widget);
      const settings = savedWidgetSettings(req.settings);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createSavedWidget",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            // One writer at a time per academy, so two saves can't both pass the limit.
            await em.execute(`SELECT pg_advisory_xact_lock(hashtext(?))`, [
              `site-widgets:${tid(em)}`,
            ]);
            const [n] = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM site_widgets WHERE tenant_id = ?::uuid`,
              [tid(em)],
            );
            if ((n?.n ?? 0) >= SAVED_WIDGET_LIMIT)
              throw coded.failedPrecondition(
                "marketing_site_not_allowed_now",
                `An academy keeps up to ${SAVED_WIDGET_LIMIT} widgets. Delete one first.`,
              );
            const user = fromPublicId("user", a.userID);
            const [r] = await em.execute<Row[]>(
              `INSERT INTO site_widgets (tenant_id, id, name, widget, settings, created_by, updated_by)
               VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?::uuid, ?::uuid)
               RETURNING ${COLUMNS}`,
              [
                tid(em),
                `wdg_${randomBytes(9).toString("base64url")}`,
                name,
                widget,
                JSON.stringify(settings),
                user,
                user,
              ],
            );
            return r!;
          });
          await audit(a, "site.widget_saved", row, req.idempotencyKey);
          return (await wires([row]))[0]!;
        },
      );
    }),
);

/** `PUT /marketing/site/widgets/:id` — change a saved widget's name or settings. */
export const saveSavedWidget = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/widgets/:id" },
  async (req: SavedWidgetRequest & { id: string }): Promise<SavedWidgetWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      if (!ID.test(req.id)) throw notFound();
      const name = nameOrThrow(req.name);
      const widget = kindOrThrow(req.widget);
      const settings = savedWidgetSettings(req.settings);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveSavedWidget",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            const [r] = await em.execute<Row[]>(
              `UPDATE site_widgets SET name = ?, widget = ?, settings = ?::jsonb, updated_by = ?::uuid,
                 updated_at = now()
               WHERE tenant_id = ?::uuid AND id = ?
               RETURNING ${COLUMNS}`,
              [
                name,
                widget,
                JSON.stringify(settings),
                fromPublicId("user", a.userID),
                tid(em),
                req.id,
              ],
            );
            if (!r) throw notFound();
            return r;
          });
          await audit(a, "site.widget_saved", row, req.idempotencyKey);
          return (await wires([row]))[0]!;
        },
      );
    }),
);

/** `DELETE /marketing/site/widgets/:id` — delete a saved widget (pasted code keeps working). */
export const deleteSavedWidget = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/marketing/site/widgets/:id",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{
    deleted: boolean;
  }> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      if (!ID.test(req.id)) throw notFound();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "deleteSavedWidget",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            const [r] = await em.execute<Row[]>(
              `DELETE FROM site_widgets WHERE tenant_id = ?::uuid AND id = ? RETURNING ${COLUMNS}`,
              [tid(em), req.id],
            );
            return r ?? null;
          });
          if (!row) throw notFound();
          await audit(a, "site.widget_deleted", row, req.idempotencyKey);
          return { deleted: true };
        },
      );
    }),
);
