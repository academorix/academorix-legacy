// Academorix file contract:
// Purpose: Turns tenant lifecycle audit events into non-personal Slack messages and posts them to the ops webhook.
// Boundary: what ops-slack.service declares and nothing the rest of the ops_monitoring module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";

import type { AuditRecordedV1 } from "../../../../../audit/src/infra/topics";
import { slackOpsWebhook } from "../../support_chat/services/secrets.service";

/*
 * Ops console → Slack (row 20.41): tenant lifecycle events, read off the audit stream every
 * service already publishes. IDs and a few non-personal fields only — never a name, email,
 * label, actor, reason or free text. One incoming webhook (`SlackOpsWebhook`); the channel
 * travels in the payload so the webhook / Slack workflow can route growth vs alerts.
 */

export type OpsChannel = "#acx-growth" | "#acx-alerts-prod";

/** Audit action → Slack channel. */
export const OPS_SLACK_ROUTES: Readonly<Record<string, OpsChannel>> = {
  "academy.created": "#acx-growth",
  "plan.changed": "#acx-growth",
  "tenant.suspended": "#acx-alerts-prod",
  "dispute.opened": "#acx-alerts-prod",
  "connect.payout_failed": "#acx-alerts-prod",
  // ACA-2929: a consistency check repaired drift a lost or late event left (counts only).
  "consistency.dsl_rota_repaired": "#acx-alerts-prod",
  "consistency.staff_photo_leavers_repaired": "#acx-alerts-prod",
  // ACA-3088: a concern was raised in a branch with no safeguarding lead of its own (it went to the
  // academy root's leads). The case id and the root-lead count only.
  "safeguarding_case.routed_to_root": "#acx-alerts-prod",
  // ACA-3088 s4: the daily no-lead reminder found open concerns no safeguarding lead covers. The
  // count only (`uncovered`), never a case.
  "safeguarding_case.left_without_lead": "#acx-alerts-prod",
  // ACA-3101 s6: the no-lead reminder run failed for an academy (retried hourly). The attempt number
  // and the uncovered count when known.
  "safeguarding_reminder.check_failed": "#acx-alerts-prod",
  // ACA-3101 s6: a late-pickup or incident notice fell back to the whole lead rota (iam or tenancy
  // did not answer). The rota count only.
  "safeguarding_notice.sent_to_whole_rota": "#acx-alerts-prod",
};

/**
 * Change fields safe to show: plan / status words, country code, money, and the consistency
 * checks' counts (ACA-2929: how many were added / removed / taken down; ACA-3088: how many root
 * safeguarding leads a branch's concern went to, and how many open concerns no lead covers;
 * ACA-3101 s6: a failed reminder run's attempt number, and the lead rota's size a notice fell back
 * to).
 * Nothing personal.
 */
const SAFE_FIELDS = new Set([
  "plan",
  "status",
  "country",
  "amountMinor",
  "currency",
  "added",
  "removed",
  "left",
  "rootLeads",
  "uncovered",
  "attempt",
  "rota",
]);

const scalar = (v: unknown): string | null =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : null;

type OpsAuditFields = Pick<
  AuditRecordedV1,
  "action" | "tenantId" | "target" | "changes" | "occurredAt"
>;

/** The Slack payload for an audit event, or null when it isn't an ops lifecycle event. */
export function opsSlackMessage(
  m: OpsAuditFields,
  env: string,
): { channel: OpsChannel; text: string } | null {
  const channel = OPS_SLACK_ROUTES[m.action];
  if (!channel) return null;
  const changes = m.changes
    .filter((c) => SAFE_FIELDS.has(c.field))
    .map((c) => {
      const before = scalar(c.before);
      const after = scalar(c.after) ?? "–";
      return before !== null ? `${c.field}: ${before} → ${after}` : `${c.field}: ${after}`;
    });
  const text = [
    `[${env}] ${m.action}`,
    `tenant ${m.tenantId}`,
    `${m.target.type} ${m.target.id}`,
    ...changes,
    m.occurredAt,
  ].join(" · ");
  return { channel, text };
}

/** Posts the event when it is one we route and the webhook is set. Never throws. */
export async function postOpsEvent(m: AuditRecordedV1): Promise<void> {
  const msg = opsSlackMessage(m, appMeta().environment.name);
  if (!msg) return;
  await postOpsSlack(msg, m.action);
}

/**
 * Posts one line to an Ops channel when the webhook is set (also the revoked-before check's pause,
 * ACA-2919: ops-revocation-check.ts). `what` names it in the log only. Never throws.
 */
export async function postOpsSlack(
  msg: { channel: OpsChannel; text: string },
  what: string,
): Promise<void> {
  const url = slackOpsWebhook();
  if (!url) return;
  // shortcut: a failed post is logged, not retried (redelivery could double-post an alert);
  // upgrade to a cache-deduped retry if ops starts missing alerts.
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify(msg),
    });
    if (!r.ok) warn("ops slack post failed", { action: what, status: r.status });
  } catch (e) {
    warn("ops slack post failed", { action: what, error: String(e) });
  }
}
