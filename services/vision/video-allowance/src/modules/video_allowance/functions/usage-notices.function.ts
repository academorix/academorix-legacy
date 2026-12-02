import { withTenant } from "@academorix/db";
import { aiCreditMonth, aiCreditResetsAt, aiCreditThresholdReached } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { randomUUID } from "node:crypto";
import { iam } from "~encore/clients";

import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/synthetic-auth";
import { systemAuditMessage } from "#lib/system-audit";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { aiCreditAlert } from "../../../../../../platform/ai/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { actorNames } from "./caller-name";

/*
 * What the usage ledger tells people (ACA-2797), as ai told them before the carve:
 *
 *   audit   `video_allowance.reserved` / `video_allowance.released`, ids and counts only, deduped
 *           per (action, academy, job): the same keys ai used, so a job audited there before the
 *           copy is not audited twice.
 *   alerts  the 80% / 100% notices for the Video Analytics pool, once per (academy, month,
 *           threshold) (`video_usage_alerts`), on ai's `ai-credit-alert` topic with pool 'video'
 *           (notifications' subscriber is unchanged), to the owners / admins who can edit academy
 *           settings or billing. Numbers only. Best effort: a failure is logged, never thrown.
 */

type Tenant = AuthData & { tenantID: string };

export type VideoAuditAction = "video_allowance.reserved" | "video_allowance.released";

export interface VideoAuditRow {
  refId: string;
  minutes: number;
  videos: number;
  planVideos: number;
  topUpVideos: number;
}

export function videoAudit(
  tenantId: string,
  scopePath: string,
  action: VideoAuditAction,
  r: VideoAuditRow,
  reason?: string,
): AuditInput {
  return {
    action,
    scopePath,
    target: { type: "settings", id: `${tenantId}:video_allowance`, label: "Video Analytics" },
    changes: [
      { field: "refId", after: r.refId, class: "internal" },
      { field: "minutes", after: r.minutes, class: "internal" },
      { field: "videos", after: r.videos, class: "internal" },
      { field: "planVideos", after: r.planVideos, class: "internal" },
      { field: "topUpVideos", after: r.topUpVideos, class: "internal" },
      ...(reason ? [{ field: "reason", after: reason, class: "internal" as const }] : []),
    ],
    dedupeKey: `${action}:${tenantId}:${r.refId}`,
  };
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

/** Audit one of the caller's ledger changes. */
export async function auditVideo(
  a: Tenant,
  action: VideoAuditAction,
  r: VideoAuditRow,
  reason?: string,
): Promise<void> {
  await auditRecorded.publish(
    auditMessage(
      a,
      a.tenantID,
      videoAudit(a.tenantID, rootOf(a), action, r, reason),
      await actorNames(a),
    ),
  );
}

/** Audit a change no user made (the expiry cron): the actor is `system`. */
export async function auditVideoSystem(tenantID: string, r: VideoAuditRow, reason: string) {
  await auditRecorded.publish(
    systemAuditMessage(
      tenantID,
      "Video Analytics",
      videoAudit(tenantID, "academy", "video_allowance.released", r, reason),
    ),
  );
}

/** Owners / admins who can edit academy settings or billing (ids only), as the academy. */
async function alertRecipients(tenantId: string): Promise<string[]> {
  const as = { authData: authAs({ tenantID: tenantId, name: "AI credit alerts" }) };
  const out = new Set<string>();
  for (const permission of ["settings.tenant.edit", "settings.billing.manage"]) {
    const { holders } = await iam.permissionHolders({ permission }, as);
    for (const h of holders) out.add(h.userId);
  }
  return [...out];
}

/**
 * The 80% / 100% notices after a reservation: `usedNow` reads this month's videos inside the
 * tenant transaction. Every threshold reached and not yet sent this month is sent once, in order.
 */
export async function alertVideoPool(
  a: Tenant,
  limit: number | null,
  usedNow: (em: EntityManager, now: Date) => Promise<number>,
): Promise<void> {
  try {
    if (limit === null || limit <= 0) return;
    const now = new Date();
    const month = aiCreditMonth(now);
    const due = await withTenant(await getOrm(), a, async (em) => {
      const used = await usedNow(em, now);
      const reached = aiCreditThresholdReached(used, limit);
      if (reached === null) return null;
      const sent = new Set(
        (
          await em.execute<{ threshold: number | string }[]>(
            `SELECT threshold FROM video_usage_alerts WHERE month = ?`,
            [month],
          )
        ).map((r) => Number(r.threshold)),
      );
      const out: { threshold: 80 | 100; used: number }[] = [];
      for (const t of [80, 100] as const) {
        if (t > reached || sent.has(t)) continue;
        const ins = await em.execute<{ id: string }[]>(
          `INSERT INTO video_usage_alerts (id, tenant_id, month, threshold, sent_at)
           VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?)
           ON CONFLICT (tenant_id, month, threshold) DO NOTHING RETURNING id`,
          [randomUUID(), month, t, now],
        );
        if (ins.length) out.push({ threshold: t, used });
      }
      return out;
    });
    if (!due?.length) return;
    const recipients = await alertRecipients(a.tenantID);
    for (const d of due)
      await aiCreditAlert.publish({
        version: 1,
        tenantId: a.tenantID,
        month,
        threshold: d.threshold,
        used: d.used,
        limit,
        resetsAt: aiCreditResetsAt(now).toISOString(),
        recipientUserIds: recipients,
        occurredAt: now.toISOString(),
        pool: "video",
      });
  } catch (e) {
    warn("video allowance alert not sent", {
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}
