import { notificationIntent } from "@academorix/domain";
import { emailLocale, renderEmail } from "@academorix/emails";
import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import {
  awardIssued,
  coachNoteShared,
  type AwardIssuedV1,
  type CoachNoteSharedV1,
} from "../../../../../../academorix/coaching/player-development/src/infra/topics";
import { fileQuarantined, type FileQuarantinedV1 } from "../../../../../files/src/infra/topics";
import {
  reportDigestRequested,
  weeklyDigestRequested,
  type ReportDigestRequestedV1,
  type WeeklyDigestRequestedV1,
} from "../../../../../../academorix/insights/reports/src/infra/topics";
import {
  wearableConnectionChanged,
  type WearableConnectionChangedV1,
} from "../../../../../../academorix/coaching/wearables/src/modules/wearables/events/wearable-events.event";
import { sendEmail, type SendOutcome } from "../services/channels.service";
import {
  APP_URL,
  academyOf,
  deliverIntent,
  emailAcademy,
  emailRecipient,
  preferenceOf,
} from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { guardiansOf } from "./subscriptions.listener";

/*
 * More events → intents / e-mails (every handler redelivery-safe):
 *
 *   wearables.wearable-connection-changed  progress.wearable_reconnect → whoever connected it
 *                                          (needs_reconnect / revoked; `connected` is silent)
 *   development.award-issued               progress.award_issued → the athlete's guardians
 *   development.coach-note-shared          progress.note_shared → the athlete's guardians
 *                                          (≤ 90-char preview, no child name)
 *   reports.report-digest-requested        the `report-digest` e-mail to the recipient
 *                                          (permissions were re-checked by reports at send)
 *   files.file-quarantined                 account.file_quarantined → the uploader and the
 *                                          academy's `audit.view` holders (ids only, no file name);
 *                                          `reason: "no_scanner"` → one in-app notice per record
 *
 * `safety.safety-alert` is NOT subscribed: every kind (pickup blocked / released, concern,
 * incident, emergency, assignment blocked) already reaches people through safety's
 * `emitIntents` hand-off, so a subscriber would notify twice.
 */

export async function onWearableConnection(m: WearableConnectionChangedV1): Promise<void> {
  if (m.version !== 1 || m.kind === "connected") return;
  for (const userId of new Set(m.notifyUserIds))
    await deliverIntent(
      m.tenantId,
      notificationIntent("progress", "wearable_reconnect", {
        recipientUserId: userId,
        athleteId: m.athleteId,
        createdAt: m.occurredAt,
        dedupeKey: `wearable_reconnect:${m.dedupeKey}`,
        title: m.kind === "revoked" ? "Footbar was disconnected" : "Reconnect Footbar",
        body:
          m.kind === "revoked"
            ? "Footbar access was removed, so new sessions won't sync. Connect it again from the player page."
            : "Footbar needs you to sign in again so new sessions keep syncing.",
        data: { connectionId: m.connectionId, athleteId: m.athleteId, provider: m.provider },
      }),
    );
}

export async function onFileQuarantined(m: FileQuarantinedV1): Promise<void> {
  if (m.version !== 1) return;
  if (m.reason === "no_scanner") {
    // ACA-2222: a file stuck where no scanner exists was refused. One in-app notice per record;
    // no file name, no child name.
    for (const userId of new Set(m.recipientUserIds))
      await deliverIntent(
        m.tenantId,
        notificationIntent("account", "file_quarantined", {
          recipientUserId: userId,
          createdAt: m.occurredAt,
          dedupeKey: `file_quarantined:${m.fileId}`,
          channels: ["in_app"],
          title: "A file couldn't be checked",
          body: "A file couldn't be checked and was removed. Please add it again when uploads are available.",
          data: { fileId: m.fileId, purpose: m.purpose, verdict: m.verdict, reason: m.reason },
        }),
      );
    return;
  }
  const infected = m.verdict === "infected";
  for (const userId of new Set(m.recipientUserIds))
    await deliverIntent(
      m.tenantId,
      notificationIntent("account", "file_quarantined", {
        recipientUserId: userId,
        createdAt: m.occurredAt,
        dedupeKey: `file_quarantined:${m.fileId}`,
        title: infected ? "An upload was blocked" : "An upload couldn't be checked",
        body: infected
          ? "A file failed the virus scan and was removed. Nobody can open it. Upload a clean copy if it's still needed."
          : "A file couldn't be scanned for viruses (for example, it's password-protected), so it was removed. Upload a copy without a password.",
        data: { fileId: m.fileId, purpose: m.purpose, verdict: m.verdict },
      }),
    );
}

export async function onAward(m: AwardIssuedV1): Promise<void> {
  if (m.version !== 1 || m.kind !== "issued") return;
  const guardians = (await guardiansOf(m.tenantId, [m.athleteId])).get(m.athleteId) ?? [];
  for (const userId of guardians)
    await deliverIntent(
      m.tenantId,
      notificationIntent("progress", "award_issued", {
        recipientUserId: userId,
        athleteId: m.athleteId,
        createdAt: m.occurredAt,
        dedupeKey: `award_issued:${m.awardId}`,
        title: `New award: ${m.templateName}`,
        body: m.level
          ? `${m.templateName} (${m.level}) — see it on the player page.`
          : `${m.templateName} — see it on the player page.`,
        data: { awardId: m.awardId, athleteId: m.athleteId, level: m.level ?? "" },
      }),
    );
}

export async function onCoachNoteShared(m: CoachNoteSharedV1): Promise<void> {
  if (m.version !== 1) return;
  const guardians = (await guardiansOf(m.tenantId, [m.athleteId])).get(m.athleteId) ?? [];
  for (const userId of guardians)
    await deliverIntent(
      m.tenantId,
      notificationIntent("progress", "note_shared", {
        recipientUserId: userId,
        athleteId: m.athleteId,
        createdAt: m.occurredAt,
        dedupeKey: `note_shared:${m.dedupeKey}:${userId}`,
        title: `A note from ${m.authorName}`,
        body: m.preview.slice(0, 90),
        data: { noteId: m.noteId, athleteId: m.athleteId },
      }),
    );
}

export async function onReportDigest(m: ReportDigestRequestedV1): Promise<SendOutcome | null> {
  if (m.version !== 1) return null;
  return sendDigestMail(m);
}

/**
 * Spec 057 V.42: a member's weekly digest, in the same branded `report-digest` frame. A member
 * who turned announcement e-mails off in their notification preferences doesn't get it.
 */
export async function onWeeklyDigest(m: WeeklyDigestRequestedV1): Promise<SendOutcome | null> {
  if (m.version !== 1) return null;
  const pref = await withTenant(await getOrm(), { tenantID: m.tenantId }, (em) =>
    preferenceOf(em, m.recipient.userId),
  );
  if (pref.matrix.announcements?.email === false) return null;
  return sendDigestMail({
    dedupeKey: m.dedupeKey,
    tenantId: m.tenantId,
    recipient: m.recipient,
    reportTitle: m.title,
    scopeLabel: m.scopeLabel,
    periodLabel: m.periodLabel,
    highlights: m.highlights,
    preview: m.preview,
    totalRows: m.totalRows,
    reportUrl: m.url,
    csv: null,
  });
}

/** Render and send one digest e-mail, once per dedupe key (`digest_sends`). */
async function sendDigestMail(
  m: Pick<
    ReportDigestRequestedV1,
    | "dedupeKey"
    | "tenantId"
    | "recipient"
    | "reportTitle"
    | "scopeLabel"
    | "periodLabel"
    | "highlights"
    | "preview"
    | "totalRows"
    | "reportUrl"
    | "csv"
  >,
): Promise<SendOutcome | null> {
  const orm = await getOrm();
  const claimed = await withTenant(orm, { tenantID: m.tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `INSERT INTO digest_sends (tenant_id, dedupe_key, recipient_user_id, status, created_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 'pending', now())
       ON CONFLICT DO NOTHING RETURNING 1 AS n`,
      [m.dedupeKey, fromPublicId("user", m.recipient.userId)],
    ),
  );
  if (!claimed.length) return null; // already handled
  const academy = await academyOf(m.tenantId);
  const locale =
    (await emailRecipient(m.tenantId, m.recipient.userId, academy).catch(() => null))?.locale ??
    emailLocale(academy.defaultLocale);
  const mail = await renderEmail("report-digest", {
    academy: emailAcademy(academy),
    locale,
    recipientFirstName: m.recipient.name.split(/\s+/)[0] ?? m.recipient.name,
    reportTitle: m.reportTitle,
    scopeLabel: m.scopeLabel,
    scheduleLabel: m.periodLabel,
    highlights: m.highlights.map((h) => ({
      label: h.label,
      value: h.value,
      ...(h.tone === "danger" || h.tone === "warning" ? { tone: h.tone } : {}),
    })),
    preview: m.preview,
    totalRows: m.totalRows,
    reportUrl: m.reportUrl,
    attachmentName: m.csv?.filename ?? null,
    preferencesUrl: `${APP_URL}/notifications/preferences`,
  });
  const out = await sendEmail({
    to: m.recipient.email,
    ...mail,
    idempotencyKey: `report-digest:${m.dedupeKey}`,
    fromName: academy.fromName ?? null,
    sender: "academy",
    replyTo: academy.replyTo ?? null,
  });
  await withTenant(orm, { tenantID: m.tenantId }, (em) => {
    const tenantUuid = fromPublicId("tenant", m.tenantId);
    return em.execute(
      `UPDATE digest_sends SET status = ?, provider_ref = ?, error = ? WHERE tenant_id = ?::uuid AND dedupe_key = ?`,
      [
        out.status,
        out.status === "sent" ? out.providerRef : null,
        out.status === "sent" ? null : (out.error ?? null),
        tenantUuid,
        m.dedupeKey,
      ],
    );
  });
  return out;
}

export const _wearableConnections = new Subscription(
  wearableConnectionChanged,
  "notifications-wearables",
  {
    handler: onWearableConnection,
  },
);
export const _awards = new Subscription(awardIssued, "notifications-awards", { handler: onAward });
export const _coachNotes = new Subscription(coachNoteShared, "notifications-coach-notes", {
  handler: onCoachNoteShared,
});
export const _fileQuarantined = new Subscription(
  fileQuarantined,
  "notifications-file-quarantined",
  {
    handler: onFileQuarantined,
  },
);
export const _weeklyDigests = new Subscription(
  weeklyDigestRequested,
  "notifications-weekly-digests",
  {
    handler: async (m) => {
      await onWeeklyDigest(m);
    },
  },
);
export const _reportDigests = new Subscription(
  reportDigestRequested,
  "notifications-report-digests",
  {
    handler: async (m) => {
      await onReportDigest(m);
    },
  },
);
