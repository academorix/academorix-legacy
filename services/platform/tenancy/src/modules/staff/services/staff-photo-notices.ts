import { createHash } from "node:crypto";

import { staffIntents, type NotificationPayloads } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { iam, notifications } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";

/*
 * Who is told about a staff official photo (ACA-1470), through notifications.emitIntents (the
 * pattern of people/crm/registration-notices.ts). Every send is best effort: a failure is logged
 * with the error's class only and never fails the submit or the review it follows.
 *
 *   waiting    every holder of `staff.photos.review` (resolved by iam, custom roles included)
 *              except the person who added the photo → in-app + push, kind only.
 *   approved   the staff member whose photo it is, unless they decided it themselves.
 *   rejected   the same; the reason is read on their own profile, never in the notice.
 *
 * A notice never carries the image, a file id, a link or another person's name: its payload is
 * the staff record id. Each is sent once: the dedupe key is the photo's notice id (a one-way hash
 * of the file, so the key holds no file id either) and the event, per recipient.
 */

const PERMISSION = "staff.photos.review";

type PhotoKind = "staff_photo_waiting" | "staff_photo_approved" | "staff_photo_rejected";

const system = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, name: "Staff photos" }),
});

/** The photo's notice id: a one-way hash of its file, so no file id reaches a notice. */
export const photoNoticeId = (fileId: string) =>
  `sph_${createHash("sha256").update(`staff-photo:${fileId}`).digest("hex").slice(0, 32)}`;

async function emit(
  tenantId: string,
  kind: PhotoKind,
  fileId: string,
  data: NotificationPayloads["staff"][PhotoKind],
  recipientUserIds: readonly string[],
): Promise<number> {
  const intents = staffIntents({
    kind,
    recordId: photoNoticeId(fileId),
    data,
    recipientUserIds: [...new Set(recipientUserIds)],
    at: new Date().toISOString(),
  });
  if (!intents.length) return 0;
  await notifications.emitIntents(
    {
      intents: intents.map((i) => ({
        category: i.category,
        kind: i.kind,
        dedupeKey: i.dedupeKey,
        recipientUserId: i.recipientUserId,
        athleteId: null,
        title: i.title,
        body: i.body,
        createdAt: i.createdAt,
        channels: ["in_app", "push"],
        data: i.data as unknown as Record<string, string | number | boolean | null>,
      })),
    },
    system(tenantId),
  );
  return intents.length;
}

const failed = (what: string, e: unknown) =>
  warn(`staff photo: ${what} not notified`, {
    error: e instanceof Error ? e.constructor.name : "error",
  });

/**
 * A photo now waits for review: every reviewer whose grant covers the academy is told, except the
 * person who added it (a reviewer never gets a review notice about their own photo).
 */
export async function noticePhotoWaiting(
  tenantId: string,
  p: { staffId: string; fileId: string; addedBy: string; rootPath: string },
): Promise<number> {
  try {
    const { holders } = await iam.permissionHolders(
      { permission: PERMISSION, coversPath: p.rootPath },
      system(tenantId),
    );
    const to = holders.map((h) => h.userId).filter((u) => u !== p.addedBy);
    return await emit(tenantId, "staff_photo_waiting", p.fileId, { staffId: p.staffId }, to);
  } catch (e) {
    failed("reviewers", e);
    return 0;
  }
}

/**
 * The staff member hears the outcome of their photo: approved (also when a reviewer added it for
 * them) or not approved. Nobody is told about a decision they made on their own photo.
 */
export async function noticePhotoDecided(
  tenantId: string,
  p: {
    staffId: string;
    fileId: string;
    ownerUserId: string | null;
    decidedBy: string;
    outcome: "approved" | "rejected";
  },
): Promise<number> {
  if (!p.ownerUserId || p.ownerUserId === p.decidedBy) return 0;
  try {
    return await emit(
      tenantId,
      p.outcome === "approved" ? "staff_photo_approved" : "staff_photo_rejected",
      p.fileId,
      { staffId: p.staffId },
      [p.ownerUserId],
    );
  } catch (e) {
    failed("staff member", e);
    return 0;
  }
}
