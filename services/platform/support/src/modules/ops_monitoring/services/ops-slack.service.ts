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
  // ACA-867 (CTO 2 Dec): a child's reference photo past its retention still in the bucket after five
  // tries; the photo id and counts only.
  "media_day_reference_photo.removal_failed": "#acx-alerts-prod",
};

/**
 * Change fields safe to show: plan / status words, country code, money, and the consistency
 * checks' counts (ACA-2929: how many were added / removed / taken down; ACA-3088: how many root
 * safeguarding leads a branch's concern went to, and how many open concerns no lead covers;
 * ACA-3101 s6: a failed reminder run's attempt number, and the lead rota's size a notice fell back
 * to; ACA-867: a stuck reference photo removal's tries).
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
  "tries",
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

/*
 * Platform-level Ops alerts (ACA-3115): facts tied to no academy, so they can't travel on the audit
 * stream (every audit event is sealed onto one academy's chain). A service hands one to the internal
 * `opsPlatformAlert` endpoint (ops-platform-alert.action.ts); the action is still catalogued in
 * @academorix/audit. The check id, the error class and the time only: never an academy, a person
 * or an error message.
 */

/** A platform-level Ops alert's action (each one is in the audit catalogue). Written out for Encore. */
export type OpsPlatformAlertAction = "safeguarding_reminder.run_failed";

/** Platform-level action → Slack channel. */
export const OPS_PLATFORM_ROUTES: Readonly<Record<OpsPlatformAlertAction, OpsChannel>> = {
  // ACA-3115: the no-lead reminder run could not list academies (no academy was checked); the next
  // hourly run retries the whole run.
  "safeguarding_reminder.run_failed": "#acx-alerts-prod",
};

/** What a platform-level Ops alert carries. */
export interface OpsPlatformAlertInput {
  /** The catalogued action. */
  action: string;
  /** The job or check that failed (a fixed id such as `safety-no-lead-reminder`). */
  check: string;
  /** The error's class name (e.g. `DriverException`), never its message. */
  errorClass: string;
  /** When the run happened (ISO). */
  at: string;
}

const CHECK_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ERROR_CLASS = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

const isPlatformAction = (a: string): a is OpsPlatformAlertAction =>
  Object.prototype.hasOwnProperty.call(OPS_PLATFORM_ROUTES, a);

/**
 * The Slack payload for a platform-level alert, or null when the action isn't one we route. Fields
 * that don't look like a check id, a class name or a time are replaced, so free text never posts.
 *
 * @param a - the alert.
 * @param env - the environment name.
 */
export function opsPlatformMessage(
  a: OpsPlatformAlertInput,
  env: string,
): { channel: OpsChannel; text: string } | null {
  if (!isPlatformAction(a.action)) return null;
  const at = Date.parse(a.at);
  const text = [
    `[${env}] ${a.action}`,
    "platform (no academy)",
    `consistency_check ${CHECK_ID.test(a.check) ? a.check : "unknown"}`,
    `errorClass: ${ERROR_CLASS.test(a.errorClass) ? a.errorClass : "Error"}`,
    Number.isNaN(at) ? "–" : new Date(at).toISOString(),
  ].join(" · ");
  return { channel: OPS_PLATFORM_ROUTES[a.action], text };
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
