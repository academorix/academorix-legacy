import { tryFromPublicId, withGlobal } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";

import { coded, guard } from "../../../../../service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../service-kit/idempotency";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { OperatorTenantLogRow } from "../../../database/entities/entities";
import { logOperatorAction } from "./operator-console.action";
import { getOrm } from "../../../database/orm";
import { validReason } from "../functions/policy.function";
import {
  checkNotice,
  noticeKey,
  previewToken,
  renderNotice,
  severitySends,
  trailBody,
  trailKey,
  validApproval,
  type CheckedNotice,
  type RenderedNotice,
  type SendCounts,
  type StatusNoticeRequest,
} from "./status-notice-rule";

/*
 * Status email to academies (ACA-2938): for a SEV1 or SEV2 incident and for planned maintenance, an
 * Ops operator emails the owners and admins of the affected academies (or all) the owner-approved
 * status texts (status-notice-rule.ts). Never automatic, never to families, never marketing.
 *
 *   POST /support/operator/status-notice/preview  the filled texts (English, Arabic), how many
 *        academies, whether this text was already sent for this incident or maintenance, and the
 *        preview token. Roster `support`. Sends nothing.
 *   POST /support/operator/status-notice/send     roster `support`, a fresh second factor, a reason
 *        (10 to 500), the owner's approval reference (each send names one until an email template is
 *        approved, ACA-2938), and the preview token: what was previewed is what goes out. One send
 *        per text per incident or maintenance (refused after, from the operator trail); a retry of the
 *        same request answers the first one's result (Idempotency-Key).
 *
 * Delivery is the notifications service's (`sendStatusNotice`): the owners and admins of each
 * academy, one email per person, through the email provider's rate limit. The operator trail
 * (Ops > Change history) keeps the counts only: academies, people, sent, not sent, skipped; never
 * an address, a name or an academy.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface StatusNoticePreviewWire {
  subject: { en: string; ar: string };
  text: { en: string; ar: string };
  /** How many academies the send would reach (owners and admins of each; demo academies never). */
  academies: number;
  /** True when this text was already sent for this incident or maintenance (a send is refused). */
  alreadySent: boolean;
  previewToken: string;
}

export interface StatusNoticeSentWire {
  academies: number;
  recipients: number;
  sent: number;
  failed: number;
  skipped: number;
  sentAt: string;
}

/** The checked request, or the refusal as an API error. */
function checked(req: StatusNoticeRequest): CheckedNotice {
  const c = checkNotice(req, Date.now());
  if (!c.ok) throw coded.invalidArgument(c.code, c.message);
  return c.value;
}

/** An incident text is only for an Ops platform incident of severity critical (SEV1) or major (SEV2). */
async function requireEmailIncident(n: CheckedNotice): Promise<void> {
  if (n.kind !== "incident") return;
  const uuid = tryFromPublicId("incident", n.ref);
  if (!uuid) throw coded.notFound("support_incident_not_found", "incident not found");
  const [row] = await withGlobal(await getOrm(), (em) =>
    em.execute<{ severity: string }[]>(
      `SELECT severity FROM platform_incidents WHERE id = ?::uuid`,
      [uuid],
    ),
  );
  if (!row) throw coded.notFound("support_incident_not_found", "incident not found");
  if (!severitySends(row.severity))
    throw coded.failedPrecondition(
      "support_status_notice_severity",
      "Only a SEV1 (critical) or SEV2 (major) incident is emailed to academies",
    );
}

/** The academies of the audience: all live academies but demo ones, or the named ones (all found). */
async function audienceOf(n: CheckedNotice): Promise<string[]> {
  if (n.audience === "all") {
    const { subscriptions } = await tenancy.opsSubscriptions({ limit: 500 });
    return subscriptions.filter((s) => !s.isDemo).map((s) => s.tenantId);
  }
  const { tenants } = await tenancy.tenantSummaries({ ids: n.audience });
  if (tenants.length !== n.audience.length)
    throw coded.invalidArgument("support_status_notice_invalid", "An academy was not found");
  return tenants.map((t) => t.id);
}

/** Whether the trail already holds a send of this text for this incident or maintenance. */
async function alreadySent(n: CheckedNotice): Promise<boolean> {
  const count = await withGlobal(await getOrm(), (em) =>
    em.count(OperatorTenantLogRow, {
      action: "status_notice.sent",
      subjectKey: trailKey(n),
    } as never),
  );
  return count > 0;
}

function rendered(n: CheckedNotice): RenderedNotice {
  return renderNotice(n);
}

export const operatorStatusNoticePreview = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/operator/status-notice/preview",
    sensitive: true,
  },
  async (req: StatusNoticeRequest): Promise<StatusNoticePreviewWire> =>
    guard(async () => {
      await operatorWith("support");
      const n = checked(req);
      await requireEmailIncident(n);
      const r = rendered(n);
      const [academies, sent] = await Promise.all([audienceOf(n), alreadySent(n)]);
      return {
        subject: r.subject,
        text: r.text,
        academies: academies.length,
        alreadySent: sent,
        previewToken: previewToken(n, r),
      };
    }),
);

export const operatorStatusNoticeSend = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/operator/status-notice/send",
    sensitive: true,
  },
  async (
    req: Idem &
      StatusNoticeRequest & { previewToken: string; reason: string; ownerApproval: string },
  ): Promise<StatusNoticeSentWire> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      const reason = validReason(req.reason);
      const approval = validApproval(req.ownerApproval);
      if (!approval)
        throw coded.invalidArgument(
          "support_status_notice_approval_required",
          "Name where the owner approved this email (3 to 200 characters)",
        );
      const n = checked(req);
      await requireEmailIncident(n);
      const r = rendered(n);
      if (previewToken(n, r) !== req.previewToken)
        throw coded.failedPrecondition(
          "support_status_notice_preview_changed",
          "The email changed since the preview: preview it again",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `statusNotice:${noticeKey(n)}`,
          key: req.idempotencyKey,
        },
        async () => {
          if (await alreadySent(n))
            throw coded.alreadyExists(
              "support_status_notice_already_sent",
              "This text was already emailed for this incident or maintenance",
            );
          const tenantIds = await audienceOf(n);
          const counts = await notifications.sendStatusNotice({
            tenantIds,
            noticeKey: noticeKey(n),
            subject: r.subject,
            text: r.text,
          });
          const c: SendCounts = { ...counts, academies: tenantIds.length };
          await logOperatorAction(
            a,
            null,
            "status_notice.sent",
            trailBody(n, c, approval, reason),
            {
              key: trailKey(n),
              after: {
                kind: n.kind,
                ref: n.ref,
                text: n.text,
                affected: n.affected,
                audience: n.audience === "all" ? "all" : "named",
                ...c,
              },
            },
          );
          info("support: status email sent", {
            operator: a.userID,
            notice: noticeKey(n),
            academies: c.academies,
            sent: c.sent,
            failed: c.failed,
          });
          return { ...c, sentAt: new Date().toISOString() };
        },
      );
    }),
);
