import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";
import type { EntityManager } from "@mikro-orm/postgresql";

import { envConfig } from "../../../../../../lib/env-config";
import { getOrm } from "../../../database/orm";
import { listTemplates, type RemoteTemplate } from "../../providers/functions/whatsapp";
import { whatsappCredentials } from "../services/whatsapp-send";

/*
 * WhatsApp template catalogue (backlog 13.5): Meta is the source of truth for which templates exist
 * and whether each is approved; we mirror name x language x status into `whatsapp_templates` (global,
 * one WhatsApp Business Account) so sending and the console (13.8) can tell what is usable.
 * Needs `envConfig().whatsapp.templateSync` (off until `academy_update` is approved in WhatsApp
 * Manager), `envConfig().whatsapp.businessAccountId` and the access token; otherwise the sync is a no-op.
 */

/**
 * The template each notification kind sends. Today every kind uses the one generic utility template
 * ({{1}} academy, {{2}} text); a per-module template is added here once submitted in WhatsApp Manager.
 */
export const whatsappTemplateFor = (_kind: string): string => envConfig().whatsapp.templateName;

export interface TemplateReadiness {
  language: string;
  status: "APPROVED" | "PENDING" | "REJECTED" | "PAUSED" | "DISABLED" | "MISSING";
}

/** Per configured language: is the template usable? (pure; `rows` = the catalogue). */
export function readiness(
  name: string,
  languages: readonly string[],
  rows: readonly Pick<RemoteTemplate, "name" | "language" | "status">[],
): TemplateReadiness[] {
  return languages.map((language) => ({
    language,
    status: (rows.find((r) => r.name === name && r.language === language)?.status ??
      "MISSING") as TemplateReadiness["status"],
  }));
}

/** The console's template status (13.8): the template notifications send, per configured language. */
export async function templateStatus(
  em: EntityManager,
): Promise<{ name: string; languages: TemplateReadiness[] }> {
  const name = whatsappTemplateFor("");
  const rows = await em.execute<{ name: string; language: string; status: string }[]>(
    `SELECT name, language, status FROM whatsapp_templates WHERE name = ?`,
    [name],
  );
  return { name, languages: readiness(name, envConfig().whatsapp.templateLanguages, rows) };
}

/** Mirror Meta's current list into the catalogue; returns how many templates were stored. */
export async function syncWhatsAppTemplates(now = new Date()): Promise<number> {
  const { templateSync, businessAccountId: waba } = envConfig().whatsapp;
  if (!templateSync) return 0; // explicit switch, checked before credentials or any network call
  const creds = whatsappCredentials();
  if (!creds || !waba) return 0;
  const rows = await listTemplates(waba, creds);
  const conn = (await getOrm()).em.fork().getConnection();
  for (const t of rows)
    await conn.execute(
      `INSERT INTO whatsapp_templates (name, language, status, category, rejected_reason, synced_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (name, language) DO UPDATE SET status = EXCLUDED.status,
         category = EXCLUDED.category, rejected_reason = EXCLUDED.rejected_reason, synced_at = EXCLUDED.synced_at`,
      [t.name, t.language, t.status, t.category, t.rejectedReason, now.toISOString()],
    );
  // Deleted in Meta means gone here: rows this sync did not touch.
  await conn.execute(`DELETE FROM whatsapp_templates WHERE synced_at < ?`, [now.toISOString()]);
  return rows.length;
}

/** Internal: the cron's target. */
export const runWhatsAppTemplateSync = api(
  { expose: false, method: "POST", path: "/internal/notifications/whatsapp-templates/sync" },
  async (): Promise<{ templates: number }> => {
    try {
      return { templates: await syncWhatsAppTemplates() };
    } catch (e) {
      error("whatsapp template sync failed", { error: e instanceof Error ? e.message : "unknown" });
      return { templates: 0 };
    }
  },
);

export const _whatsappTemplateSync = new CronJob("notifications-whatsapp-templates", {
  title: "Sync WhatsApp template approval status from Meta",
  every: "1h",
  endpoint: runWhatsAppTemplateSync,
});
