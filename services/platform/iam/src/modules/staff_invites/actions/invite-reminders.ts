import { inviteExpiringIntent, type NotificationIntent } from "@academorix/domain";
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { renderEmail } from "@academorix/emails";
import { CronJob } from "encore.dev/cron";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import { sendIntents } from "../../../../../../lib/notify-intents";
import { academyFor } from "./invites";
import { getOrm } from "../../../database/orm";

/*
 * Staff invite expiry reminder (notification gap NS7). A pending invite lives 7 days; once it has
 * under REMIND_WITHIN_HOURS left and nobody accepted it:
 *   - the person who invited hears it in-app (`account.invite_expiring`, dedupe key per invite);
 *   - the invitee gets one plain email ("your invitation expires soon", the event notice), with
 *     no link: the token is only ever stored as a hash, so the email points back to the original.
 * Sent once: `reminded_at` is set after a successful hand-off, the in-app notice dedupes on the
 * invite id and the email carries an idempotency key, so a retried sweep never doubles it.
 * Staff mail is not held by the academy's setup mode (it is not family mail).
 */

export const REMIND_WITHIN_HOURS = 48;
const HOUR = 3_600_000;

export interface DueInvite {
  id: string;
  tenant_id: string;
  email: string;
  name: string;
  role: string;
  invited_by: string;
  expires_at: Date;
}

/** Pending, not yet reminded, expiring inside the window. Read across academies, ids and the address only. */
async function dueInvites(now: Date): Promise<DueInvite[]> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<DueInvite[]>(
      `SELECT id::text AS id, tenant_id::text AS tenant_id, email, name, role,
              invited_by::text AS invited_by, expires_at
         FROM staff_invites
        WHERE status = 'pending' AND reminded_at IS NULL
          AND expires_at > ? AND expires_at <= ?
        ORDER BY expires_at LIMIT 500`,
      [now, new Date(now.getTime() + REMIND_WITHIN_HOURS * HOUR)],
    );
  });
}

/** The in-app notice for the inviter (pure: tested without a database). */
export function reminderIntentFor(inv: DueInvite, at: Date): NotificationIntent {
  return inviteExpiringIntent({
    recipientUserId: toPublicId("user", inv.invited_by),
    inviteId: toPublicId("staffInvite", inv.id),
    inviteeName: inv.name,
    role: inv.role,
    expiresAt: new Date(inv.expires_at).toISOString(),
    at: at.toISOString(),
  });
}

export async function runInviteReminders(now = new Date()): Promise<{ reminded: number }> {
  let reminded = 0;
  const frames = new Map<string, Awaited<ReturnType<typeof academyFor>>>();
  for (const inv of await dueInvites(now)) {
    const tenantId = toPublicId("tenant", inv.tenant_id);
    const inviteId = toPublicId("staffInvite", inv.id);
    try {
      let academy = frames.get(tenantId);
      if (!academy) {
        academy = await academyFor(tenantId);
        frames.set(tenantId, academy);
      }
      const given = inv.name.trim().split(/\s+/)[0] ?? "";
      const mail = await renderEmail("event-notice", {
        academy: academy.frame,
        kind: "invite_expiring",
        recipientFirstName: given,
        detail: new Date(inv.expires_at).toISOString().slice(0, 10),
        url: null,
        preferencesUrl: null,
        locale: academy.locale,
      });
      const r = await notifications
        .sendTransactionalEmail({
          to: inv.email,
          ...mail,
          idempotencyKey: `staff-invite-expiring-${inv.id}`,
        })
        .catch(() => ({ status: "failed" as const }));
      await sendIntents(
        (req, o) => notifications.emitIntents(req, o),
        [reminderIntentFor(inv, now)],
        "iam",
        { tenantId },
      );
      // A failed email is tried again at the next sweep (the in-app notice dedupes).
      if (r.status === "failed") {
        warn("staff invite reminder email not sent", { invite: inviteId });
        continue;
      }
      await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.execute(
          `UPDATE staff_invites SET reminded_at = now()
            WHERE id = ? AND tenant_id = ?::uuid AND reminded_at IS NULL`,
          [inv.id, inv.tenant_id],
        ),
      );
      reminded += 1;
    } catch (e) {
      error("staff invite reminder failed", {
        invite: inviteId,
        error: e instanceof Error ? e.constructor.name : "error",
      });
    }
  }
  return { reminded };
}

export const inviteReminderSweep = api(
  { expose: false, method: "POST", path: "/internal/iam/invite-reminders/sweep" },
  async (): Promise<{ reminded: number }> => runInviteReminders(),
);

export const _inviteReminderSweep = new CronJob("iam-invite-reminder-sweep", {
  title: "Remind inviters and invitees once before a staff invite expires",
  every: "1h",
  endpoint: inviteReminderSweep,
});
