import { fromPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { manages } from "../services/booking-shared.service";
import { idempotencyStore } from "../../../infra/cache";
import { EventRow, type Event } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { EventPictureWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";

/*
 * A session's picture (ACA-706, FA-12e): the poster the family app shows on an event (an open
 * day, a gala, a match). The picture is a staff member's own `event_picture` image upload in
 * platform/files (private bucket, virus-scanned); the session keeps its file id only. Attaching
 * makes the session the file's owner, so a URL is signed per read through `ownedFileUrls` (only the
 * EXIF / GPS-free 1024 px copy files derives after a clean scan, never the original) for whoever may see the session,
 * and never stored. Replacing or clearing the picture removes the old file.
 *
 *   PUT /events/:id/picture   { fileId: string | null, expectedVersion? }   events.manage
 */

export const EVENT_PICTURE_PURPOSE = "event_picture";
const SHOWN_VARIANT = "1024";

interface SetEventPictureRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** fil_… of the caller's own `event_picture` image upload; null clears the picture. */
  fileId: string | null;
  /** Optimistic lock: the session's `version` the screen showed. */
  expectedVersion?: number;
}

export interface EventPictureResult {
  eventId: string;
  picture: EventPictureWire | null;
  version: number;
}

/** The request's file id, checked for shape (null clears). */
function pictureId(input: string | null | undefined): string | null {
  if (input == null || input === "") return null;
  if (!tryFromPublicId("file", input))
    throw coded.invalidArgument("scheduling_picture_not_found", "That picture wasn't found");
  return input;
}

/**
 * The caller's upload must be an image (never SVG) uploaded as a session picture, and not already
 * another session's: re-attaching it would take the picture away from that session.
 */
async function requirePictureFile(fileId: string, eventId: string): Promise<void> {
  const [{ files: found }, { owners }] = await Promise.all([
    files.fileInfo({ fileIds: [fileId] }),
    files.fileOwners({ fileIds: [fileId] }),
  ]);
  const owner = owners.find((o) => o.fileId === fileId)?.ownerId ?? null;
  if (owner && owner !== eventId)
    throw coded.invalidArgument(
      "scheduling_picture_is_on_another_session",
      "That picture is already on another session. Upload it again here.",
    );
  const f = found[0];
  if (
    !f ||
    f.purpose !== EVENT_PICTURE_PURPOSE ||
    !f.mime.startsWith("image/") ||
    f.mime === "image/svg+xml"
  )
    throw coded.invalidArgument(
      "scheduling_picture_must_be_image",
      "A session picture must be an image uploaded as a session picture",
    );
}

/**
 * `PUT /events/:id/picture` — set, replace or clear a session's picture. `events.manage` on the
 * session (staff who only see it: permission_denied; anyone else: not_found). Not on a cancelled
 * or completed session. Audited as `session.picture_saved` with ids only.
 */
export const setEventPicture = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/events/:id/picture" },
  async (req: SetEventPictureRequest): Promise<EventPictureResult> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("event", req.id);
      const fileId = pictureId(req.fileId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setEventPicture",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          // Who may, before anything is attached.
          await withTenant(orm, a, async (em) => {
            const e = await em.findOne(EventRow, { id: req.id as never });
            mayEdit(e);
          });
          if (fileId) {
            await requirePictureFile(fileId, req.id);
            // Files refuses a file the caller didn't upload, one still uploading, one the scan
            // quarantined and one of another purpose.
            await files.attachFiles({
              fileIds: [fileId],
              ownerId: req.id,
              readers: [],
              purposes: [EVENT_PICTURE_PURPOSE],
            });
          }
          const out = await withTenant(orm, a, async (em) => {
            const e = await em.findOne(
              EventRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            const ev = mayEdit(e);
            if (req.expectedVersion != null && req.expectedVersion !== ev.version)
              throw coded.aborted(
                "scheduling_someone_else_changed_this_session_reload",
                "someone else changed this session — reload and try again",
              );
            const before = ev.pictureFileId ?? null;
            if (before === fileId) return { e: ev, before, changed: false };
            ev.pictureFileId = fileId;
            ev.version += 1;
            ev.updatedAt = new Date();
            await em.flush();
            return { e: ev, before, changed: true };
          });
          if (out.changed) {
            if (out.before)
              await files
                .removeOwnedFiles({
                  ownerId: out.e.id,
                  purpose: EVENT_PICTURE_PURPOSE,
                  fileIds: [out.before],
                })
                .catch((e: unknown) =>
                  warn("old session picture not removed", {
                    error: e instanceof Error ? e.message : "unknown",
                  }),
                );
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, out.e.scopePath, "event", out.e.id, "update"),
              ),
            );
            await recordAudit(a, a.tenantID, {
              action: "session.picture_saved",
              scopePath: out.e.scopePath,
              target: { type: "session", id: out.e.id, label: out.e.title, eventId: out.e.id },
              changes: [
                {
                  field: "pictureFileId",
                  before: out.before,
                  after: fileId,
                  class: "internal",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          }
          return {
            eventId: out.e.id,
            picture: await signEventPicture(out.e),
            version: out.e.version,
          };
        },
      );

      function mayEdit(e: Event | null): Event {
        if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
        if (!manages(a, e))
          throw coded.permissionDenied(
            "scheduling_only_managers_set_the_picture",
            "only managers set the session picture",
          );
        if (e.status !== "scheduled")
          throw coded.failedPrecondition(
            "scheduling_this_session_is_already",
            `this session is already ${e.status}`,
          );
        return e;
      }
    }),
);

/**
 * The session's picture, signed for this read: only ever the derived copy (no EXIF / GPS), never
 * the original. `url` is null while the scan runs or the copy isn't made yet. Call it only for a
 * caller who may see the session.
 */
export async function signEventPicture(
  e: Pick<Event, "id" | "pictureFileId">,
): Promise<EventPictureWire | null> {
  const fileId = e.pictureFileId ?? null;
  if (!fileId) return null;
  try {
    const { urls } = await files.ownedFileUrls({
      items: [{ fileId, ownerId: e.id }],
      purpose: EVENT_PICTURE_PURPOSE,
      variant: SHOWN_VARIANT,
    });
    const signed = urls.find((u) => u.fileId === fileId);
    return { fileId, url: signed?.url ?? null, expiresAt: signed?.expiresAt ?? null };
  } catch (err) {
    warn("session picture not signed", { error: err instanceof Error ? err.message : "unknown" });
    return { fileId, url: null, expiresAt: null };
  }
}
