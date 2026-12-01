import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import { authAs } from "../../../../../service-kit/synthetic-auth";
import { ownersAndAdmins } from "../listeners/account-notices.listener";
import { sendEmail } from "../services/channels.service";
import { emailProviderKey, limited } from "../services/core.service";
import {
  onePerPerson,
  statusNoticeIdempotencyKey,
  statusNoticeMail,
  wordsOk,
} from "./status-notice-mail";

/*
 * Status email to academies (ACA-2938): the delivery half. The support service decides (an Ops
 * operator, step-up, the owner-approved texts, one send per text per incident or maintenance) and
 * calls this with the academies and the filled words. Here: the owners and admins of each academy
 * (the same rule as the closure notices: whoever can transfer ownership or manage grants; never a
 * family), each person once, one email each through the email provider's rate limit (`limited`, the
 * notification pipeline's pacing). The provider idempotency key is the notice plus the person, so a
 * retry never sends a person a second copy.
 *
 * Internal only. Answers counts; never logs an address, a name or the words. A failure for one
 * academy or one person never stops the others.
 */

export interface SendStatusNoticeRequest {
  subject: { en: string; ar: string };
  text: { en: string; ar: string };
  tenantIds: string[];
  /** `<kind>:<ref>:<text>` (support's `noticeKey`). */
  noticeKey: string;
}

export interface SendStatusNoticeResult {
  recipients: number;
  sent: number;
  failed: number;
  skipped: number;
}

const MAX_ACADEMIES = 500;

export const sendStatusNotice = api(
  { expose: false, method: "POST", path: "/internal/notifications/status-notice", sensitive: true },
  async (req: SendStatusNoticeRequest): Promise<SendStatusNoticeResult> => {
    const out: SendStatusNoticeResult = { recipients: 0, sent: 0, failed: 0, skipped: 0 };
    if (!wordsOk(req) || !req.noticeKey) return out;
    const byAcademy: { tenantId: string; userIds: string[] }[] = [];
    for (const tenantId of [...new Set(req.tenantIds)].slice(0, MAX_ACADEMIES)) {
      try {
        byAcademy.push({ tenantId, userIds: await ownersAndAdmins(tenantId) });
      } catch (e) {
        warn("status notice: owners and admins not read", {
          error: e instanceof Error ? e.constructor.name : "error",
        });
      }
    }
    for (const [tenantId, userIds] of onePerPerson(byAcademy)) {
      const as = { authData: authAs({ tenantID: tenantId, name: "Status notices" }) };
      for (let i = 0; i < userIds.length; i += 100) {
        const chunk = userIds.slice(i, i + 100);
        out.recipients += chunk.length;
        let contacts: { userId: string; email: string; locale: string | null }[] = [];
        try {
          contacts = (await identity.contacts({ userIds: chunk }, as)).contacts.map((c) => ({
            userId: c.userId,
            email: c.email,
            locale: c.locale ?? null,
          }));
        } catch (e) {
          warn("status notice: contacts not read", {
            error: e instanceof Error ? e.constructor.name : "error",
          });
          out.failed += chunk.length;
          continue;
        }
        out.skipped += chunk.length - contacts.length;
        for (const c of contacts) {
          if (!c.email) {
            out.skipped += 1;
            continue;
          }
          const mail = statusNoticeMail(req, c.locale);
          const r = await limited(emailProviderKey(), () =>
            sendEmail({
              to: c.email,
              ...mail,
              sender: "account",
              idempotencyKey: statusNoticeIdempotencyKey(req.noticeKey, c.userId),
            }),
          ).catch((e: unknown) => ({
            status: "failed" as const,
            error: e instanceof Error ? e.constructor.name : "error",
          }));
          if (r.status === "sent") out.sent += 1;
          else if (r.status === "skipped") out.skipped += 1;
          else out.failed += 1;
        }
      }
    }
    if (out.failed > 0) warn("status notice: some emails not sent", { ...out });
    return out;
  },
);
