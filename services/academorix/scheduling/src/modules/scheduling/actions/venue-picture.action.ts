import { fromPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { ResourceRow, type Event, type Resource } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { EventPictureWire, VenuePictureWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";

/*
 * A venue's picture (ACA-706, FA-12e): the photo of the ground the family app shows on a session
 * held there, when the session has no poster of its own. The picture is a manager's own
 * `venue_picture` image upload in platform/files (private bucket, virus-scanned); the venue (a
 * scheduling resource of kind `venue`) keeps its file id only. Attaching makes the venue the file's
 * owner, so a URL is signed per read through `ownedFileUrls` (only the EXIF / GPS-free 1024 px copy
 * files derives after a clean scan, never the original) for whoever may see a session there, and
 * never stored. Replacing or clearing the picture removes the old file. Places only: never a person.
 *
 *   PUT /schedule/resources/:id/picture   { fileId: string | null, expectedVersion? }
 *                                          facilities.manage or events.manage at the venue
 */

export const VENUE_PICTURE_PURPOSE = "venue_picture";
const SHOWN_VARIANT = "1024";
/** A space sits under its venue; a chain deeper than this is a loop, not a venue. */
const MAX_DEPTH = 8;

interface SetVenuePictureRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** res_… of a venue. */
  id: string;
  /** fil_… of the caller's own `venue_picture` image upload; null clears the picture. */
  fileId: string | null;
  /** Optimistic lock: the venue's `version` the screen showed. */
  expectedVersion?: number;
}

export interface VenuePictureResult {
  resourceId: string;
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
 * The caller's upload must be an image (never SVG) uploaded as a venue picture, and not already
 * another venue's: re-attaching it would take the picture away from that venue.
 */
async function requirePictureFile(fileId: string, resourceId: string): Promise<void> {
  const [{ files: found }, { owners }] = await Promise.all([
    files.fileInfo({ fileIds: [fileId] }),
    files.fileOwners({ fileIds: [fileId] }),
  ]);
  const owner = owners.find((o) => o.fileId === fileId)?.ownerId ?? null;
  if (owner && owner !== resourceId)
    throw coded.invalidArgument(
      "scheduling_picture_is_on_another_venue",
      "That picture is already on another venue. Upload it again here.",
    );
  const f = found[0];
  if (
    !f ||
    f.purpose !== VENUE_PICTURE_PURPOSE ||
    !f.mime.startsWith("image/") ||
    f.mime === "image/svg+xml"
  )
    throw coded.invalidArgument(
      "scheduling_venue_picture_must_be_image",
      "A venue picture must be an image uploaded as a venue picture",
    );
}

/**
 * `PUT /schedule/resources/:id/picture` — set, replace or clear a venue's picture.
 * `facilities.manage` or `events.manage` at the venue (anyone else: permission_denied); a space
 * or a coach lane takes none. Audited as `resource.picture_saved` with ids only.
 */
export const setVenuePicture = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/schedule/resources/:id/picture",
  },
  async (req: SetVenuePictureRequest): Promise<VenuePictureResult> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("resource", req.id);
      const fileId = pictureId(req.fileId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setVenuePicture",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          // Who may, before anything is attached.
          await withTenant(orm, a, async (em) => {
            mayEdit(await findVenue(em, req.id));
          });
          if (fileId) {
            await requirePictureFile(fileId, req.id);
            // Files refuses a file the caller didn't upload, one still uploading, one the scan
            // quarantined and one of another purpose.
            await files.attachFiles({
              fileIds: [fileId],
              ownerId: req.id,
              readers: [],
              purposes: [VENUE_PICTURE_PURPOSE],
            });
          }
          const out = await withTenant(orm, a, async (em) => {
            const r = mayEdit(await findVenue(em, req.id, true));
            if (req.expectedVersion != null && req.expectedVersion !== r.version)
              throw coded.aborted(
                "scheduling_someone_else_changed_this_resource_reload",
                "someone else changed this resource — reload and try again",
              );
            const before = r.pictureFileId ?? null;
            if (before === fileId) return { r, before, changed: false };
            r.pictureFileId = fileId;
            r.version += 1;
            r.updatedAt = new Date();
            await em.flush();
            return { r, before, changed: true };
          });
          if (out.changed) {
            if (out.before)
              await files
                .removeOwnedFiles({
                  ownerId: out.r.id,
                  purpose: VENUE_PICTURE_PURPOSE,
                  fileIds: [out.before],
                })
                .catch((e: unknown) =>
                  warn("old venue picture not removed", {
                    error: e instanceof Error ? e.message : "unknown",
                  }),
                );
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, out.r.scopePath, "resource", out.r.id, "update"),
              ),
            );
            await recordAudit(a, a.tenantID, {
              action: "resource.picture_saved",
              scopePath: out.r.scopePath,
              target: { type: "resource", id: out.r.id, label: out.r.name },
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
            resourceId: out.r.id,
            picture: await signVenueFile(out.r.id, out.r.pictureFileId ?? null),
            version: out.r.version,
          };
        },
      );

      function mayEdit(r: Resource | null): Resource {
        if (!r || r.archivedAt)
          throw coded.notFound("scheduling_resource_not_found", "resource not found");
        if (!can(a, "facilities.manage", r.scopePath) && !can(a, "events.manage", r.scopePath))
          throw coded.permissionDenied(
            "scheduling_only_managers_change_resources",
            "only managers change resources",
          );
        if (r.kind !== "venue")
          throw coded.failedPrecondition(
            "scheduling_only_a_venue_takes_a_picture",
            "only a venue takes a picture",
          );
        return r;
      }
    }),
);

/** The venue row, tenant-wide (the caller's grants are checked against its scope after). */
function findVenue(em: EntityManager, id: string, lock = false): Promise<Resource | null> {
  return em.findOne(
    ResourceRow,
    { id: id as never },
    {
      filters: { scope: false },
      ...(lock ? { lockMode: LockMode.PESSIMISTIC_WRITE } : {}),
    },
  );
}

/** One owned file, signed for this read: the derived copy only, never the original. */
async function signVenueFile(
  resourceId: string,
  fileId: string | null,
): Promise<EventPictureWire | null> {
  if (!fileId) return null;
  try {
    const { urls } = await files.ownedFileUrls({
      items: [{ fileId, ownerId: resourceId }],
      purpose: VENUE_PICTURE_PURPOSE,
      variant: SHOWN_VARIANT,
    });
    const signed = urls.find((u) => u.fileId === fileId);
    return { fileId, url: signed?.url ?? null, expiresAt: signed?.expiresAt ?? null };
  } catch (err) {
    warn("venue picture not signed", { error: err instanceof Error ? err.message : "unknown" });
    return { fileId, url: null, expiresAt: null };
  }
}

/**
 * The picture of the venue a session is held at: the first of its booked spaces whose venue (the
 * space itself or the nearest `venue` above it) has a picture. Null when none has. Call it only
 * for a caller who may see the session; it reads the venue tenant-wide, since a family's grants
 * don't reach the venue's scope.
 */
export async function signSessionVenuePicture(
  em: EntityManager,
  e: Pick<Event, "resourceIds">,
): Promise<VenuePictureWire | null> {
  const seen = new Set<string>();
  for (const start of e.resourceIds) {
    let id: string | null = start;
    for (let depth = 0; id && depth < MAX_DEPTH && !seen.has(id); depth++) {
      seen.add(id);
      const r: Resource | null = await em.findOne(
        ResourceRow,
        { id: id as never },
        { filters: { scope: false } },
      );
      if (!r) break;
      if (r.kind === "venue") {
        if (r.pictureFileId && !r.archivedAt) {
          const signed = await signVenueFile(r.id, r.pictureFileId);
          return signed ? { ...signed, resourceId: r.id, venueName: r.name } : null;
        }
        break;
      }
      id = r.parentId ?? null;
    }
  }
  return null;
}
