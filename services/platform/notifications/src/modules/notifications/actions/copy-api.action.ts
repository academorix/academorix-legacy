import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  BODY_MAX,
  COPY_CHANNELS,
  COPY_LOCALES,
  fill,
  isCatalogueKey,
  SUBJECT_MAX,
  unknownVariables,
  variablesOf,
  type CopyChannel,
} from "../services/copy.service";
import { NO_EMAIL_OVERRIDE, rememberTenant } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { fixedTextWording } from "../services/quota.service";
import { gate } from "./gate";

/*
 * Backlog 2.47: the academy's own copy for one catalogue notification in one language (console
 * Settings → Notifications → a template). Read with console.access; saved with
 * notifications.settings.edit. A save is a draft or a publish; `removed` returns the channel to
 * the standard text. Every save is idempotent and audited (ids and channel only, never the copy).
 */

type Caller = AuthData & { tenantID: string };

export interface CopyVersionWire {
  subject: string | null;
  body: string;
  version: number;
  updatedAt: string;
  /** The copy filled with the sample values (what a recipient would read). */
  preview: { subject: string | null; body: string };
}

export interface TemplateCopyWire {
  key: string;
  locale: string;
  canEdit: boolean;
  /** The `{{variables}}` this key allows, with the sample the preview uses. */
  variables: { name: string; sample: string }[];
  channels: {
    channel: CopyChannel;
    /** sms / whatsapp send the body only. */
    hasSubject: boolean;
    draft: CopyVersionWire | null;
    published: CopyVersionWire | null;
  }[];
}

export interface SaveTemplateCopyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  key: string;
  locale: string;
  channel: string;
  status: "draft" | "published" | "removed";
  subject?: string | null;
  body?: string;
}

const hasSubject = (c: string) => c === "push" || c === "email";
const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "unknown";

function checkTarget(key: string, locale: string) {
  if (!isCatalogueKey(key))
    throw coded.notFound("notifications_template_not_found", "template not found");
  if (!(COPY_LOCALES as readonly string[]).includes(locale))
    throw coded.invalidArgument("notifications_unsupported_language", "unsupported language");
}

/** Validate a save; returns the subject to store (null where the channel has none). */
export function checkSave(req: Omit<SaveTemplateCopyRequest, "idempotencyKey">): {
  subject: string | null;
  body: string;
} {
  if (!(COPY_CHANNELS as readonly string[]).includes(req.channel))
    throw coded.invalidArgument("notifications_unsupported_channel", "unsupported channel");
  if (req.status === "removed") return { subject: null, body: "" };
  if (req.channel === "email" && NO_EMAIL_OVERRIDE.has(req.key))
    throw coded.invalidArgument(
      "notifications_email_for_this_notice_is_fixed",
      "The email for this notice is fixed: it never carries message text or incident detail. You can still change its push wording.",
    );
  // Safety, check-in and account security texts are never metered (quota.ts), so their SMS /
  // WhatsApp words are Academorix's own: academy copy riding on them would go out free of the
  // allowance.
  if (fixedTextWording(req.key, req.channel))
    throw coded.invalidArgument(
      "notifications_safety_text_wording_is_fixed",
      "Safety and account security messages by text use fixed wording, so this notice's SMS and WhatsApp text can't be changed. You can still change its email and push wording.",
    );
  if (req.status !== "draft" && req.status !== "published")
    throw coded.invalidArgument(
      "notifications_status_must_be_draft_published",
      "status must be draft, published or removed",
    );
  const body = (req.body ?? "").trim();
  const subject = hasSubject(req.channel) ? (req.subject ?? "").trim() || null : null;
  if (!body) throw coded.invalidArgument("notifications_message_is_empty", "the message is empty");
  if (body.length > BODY_MAX)
    throw coded.invalidArgument("notifications_message_is_too_long", "the message is too long");
  if (subject && subject.length > SUBJECT_MAX)
    throw coded.invalidArgument("notifications_title_is_too_long", "the title is too long");
  const bad = unknownVariables(req.key, subject, body);
  if (bad.length)
    throw coded.invalidArgument(
      "notifications_unknown_variable",
      `unknown variable: ${bad.join(", ")}`,
    );
  return { subject, body };
}

interface Row {
  channel: string;
  status: string;
  subject: string | null;
  body: string;
  version: number;
  updated_at: Date | string;
}

async function view(
  em: EntityManager,
  key: string,
  locale: string,
  canEdit: boolean,
): Promise<TemplateCopyWire> {
  const rows = await em.execute<Row[]>(
    `SELECT channel, status, subject, body, version, updated_at FROM notification_template_overrides
      WHERE key = ? AND locale = ?`,
    [key, locale],
  );
  const samples = variablesOf(key);
  const version = (r: Row | undefined): CopyVersionWire | null =>
    r
      ? {
          subject: r.subject,
          body: r.body,
          version: r.version,
          updatedAt: new Date(r.updated_at).toISOString(),
          preview: {
            subject: r.subject ? fill(r.subject, samples) : null,
            body: fill(r.body, samples),
          },
        }
      : null;
  return {
    key,
    locale,
    canEdit,
    variables: Object.entries(samples).map(([name, sample]) => ({ name, sample })),
    channels: COPY_CHANNELS.map((channel) => ({
      channel,
      hasSubject: hasSubject(channel),
      draft: version(rows.find((r) => r.channel === channel && r.status === "draft")),
      published: version(rows.find((r) => r.channel === channel && r.status === "published")),
    })),
  };
}

/** `GET /notifications/admin/templates/:key/:locale` */
export const templateCopy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/templates/:key/:locale",
  },
  async ({ key, locale }: { key: string; locale: string }): Promise<TemplateCopyWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "console.access", null);
      checkTarget(key, locale);
      return withTenant(await getOrm(), a, (em) =>
        view(em, key, locale, can(a, "notifications.settings.edit", null)),
      );
    }),
);

/** `PUT /notifications/admin/templates/:key/:locale` — save a draft, publish, or remove. */
export const saveTemplateCopy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/notifications/admin/templates/:key/:locale",
  },
  async (req: SaveTemplateCopyRequest): Promise<TemplateCopyWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "notifications.settings.edit", null);
      checkTarget(req.key, req.locale);
      const { subject, body } = checkSave(req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveTemplateCopy",
          key: req.idempotencyKey,
        },
        async () => {
          const { out, version } = await withTenant(await getOrm(), a, async (em) => {
            await rememberTenant(em, a.tenantID);
            const where = [req.key, req.channel, req.locale];
            const cur = await em.execute<{ v: number }[]>(
              `SELECT COALESCE(MAX(version), 0)::int AS v FROM notification_template_overrides
                WHERE key = ? AND channel = ? AND locale = ?`,
              where,
            );
            const next = (cur[0]?.v ?? 0) + 1;
            // A publish replaces the draft; a removal clears both.
            const clear = req.status === "draft" ? ["draft"] : ["draft", "published"];
            await em.execute(
              `DELETE FROM notification_template_overrides
                WHERE key = ? AND channel = ? AND locale = ? AND status = ANY(?::text[])`,
              [...where, `{${clear.join(",")}}`],
            );
            if (req.status !== "removed")
              await em.execute(
                `INSERT INTO notification_template_overrides
                   (tenant_id, key, channel, locale, status, subject, body, version, updated_by, updated_at)
                 VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?, ?, now())`,
                [...where, req.status, subject, body, next, fromPublicId("user", a.userID)],
              );
            return {
              out: await view(em, req.key, req.locale, true),
              version: next,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: rootOf(a),
            target: {
              type: "settings",
              id: `notification_template:${req.key}:${req.channel}:${req.locale}`,
              label: "Notification wording",
            },
            changes: [
              { field: "status", after: req.status, class: "public" },
              { field: "version", after: version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);
