// Academorix file contract:
// Purpose: props, part of this unit.
// Boundary: what props declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  checkPropRequest,
  fakePropProvider,
  isPropModel,
  type PropProvider,
  type StudioPropKind,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { files } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { StudioPropRow, type StudioPropEntity } from "./src/modules/boards/models/entities.model";
import { getOrm } from "./orm";
import { isAcademyEditor, requireStaff } from "./src/modules/boards/services/shared.service";
import type { StudioPropWire } from "./wire";

/*
 * Studio props (row 12.25): a kit, ball, cones or trophy for the board, made by an image→3D
 * provider from a reference image of the object — never a person's photo.
 *
 *   reference image (the caller's own clean upload, purpose `studio_prop_image`)
 *     → prop provider (GLB) → platform/files (`studio_prop_model`, private bucket, signed URLs)
 *     → one `studio_props` row; the image is attached to the same prop.
 *
 *   read     any Studio user (`studio.use`)
 *   create   any Studio user
 *   archive  its creator, or an academy editor (`studio.academy.edit`)
 *
 * Nothing is deleted: an archived prop leaves the list; a board that placed it keeps the prop's
 * name on its own element and draws the equipment glyph once the image can't be signed.
 */

// shortcut: only the local fake exists until the owner picks an image→3D provider; wire the real
// one here behind its own secret() (read through readAppSecret, services/lib/secrets.ts).
let provider: PropProvider | null = null;
export const propProvider = (): PropProvider => (provider ??= fakePropProvider());
/** Tests swap the provider (a failing one, one that returns something that is not a GLB). */
export const _setPropProvider = (p: PropProvider | null): void => {
  provider = p;
};

const MAX_PROPS = 200;

const canEditProp = (a: AuthData, p: StudioPropEntity) =>
  p.createdBy === a.userID || isAcademyEditor(a);

const propWire = (a: AuthData, p: StudioPropEntity): StudioPropWire => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  imageFileId: p.imageFileId,
  modelFileId: p.modelFileId,
  createdBy: p.createdBy,
  createdAt: p.createdAt.toISOString(),
  canEdit: canEditProp(a, p),
});

const PROBLEM: Record<string, string> = {
  unknown_kind: "kind is kit | ball | cones | trophy",
  no_name: "Give the prop a name",
  name_too_long: "The prop's name is too long",
  not_an_image: "The reference image must be a JPEG, PNG or WebP picture",
};

/** The academy's props, by name. Archived props are left out. */
export const studioProps = api(
  { expose: true, auth: true, method: "GET", path: "/studio/props" },
  async (): Promise<{ props: StudioPropWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = await em.find(
          StudioPropRow,
          { archivedAt: null },
          { orderBy: { name: "asc", createdAt: "asc" }, limit: MAX_PROPS },
        );
        return { props: rows.map((p) => propWire(a, p)) };
      });
    }),
);

interface CreateStudioPropRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  kind: string;
  name: string;
  /** The reference image, uploaded by the caller to platform/files (`studio_prop_image`). */
  imageFileId: string;
}

/** Make a prop from a reference image of the object. */
export const createStudioProp = api(
  { expose: true, auth: true, method: "POST", path: "/studio/props" },
  async (req: CreateStudioPropRequest): Promise<StudioPropWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      try {
        fromPublicId("file", req.imageFileId);
      } catch {
        throw coded.invalidArgument(
          "studio_prop_image_id_invalid",
          "imageFileId must be a file id",
        );
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createStudioProp",
          key: req.idempotencyKey,
        },
        async () => {
          // Only a prop reference image, never a file uploaded for another purpose (a card
          // photo, a document): a prop is not made from a person's photo.
          const { files: found } = await files.fileInfo({ fileIds: [req.imageFileId] });
          const image = found[0];
          if (!image || image.purpose !== "studio_prop_image" || image.uploadedBy !== a.userID)
            throw coded.invalidArgument(
              "studio_prop_image_not_yours",
              "imageFileId must be a prop image you uploaded",
            );
          const check = checkPropRequest({ kind: req.kind, name: req.name, mime: image.mime });
          if (!check.ok)
            throw coded.invalidArgument("studio_prop_image_unusable", PROBLEM[check.reason]!);
          const kind = req.kind as StudioPropKind;
          const name = req.name.trim();

          const orm = await getOrm();
          await withTenant(orm, a, async (em) => {
            // One image, one prop: the image is attached to the prop that was made from it.
            if (await em.findOne(StudioPropRow, { imageFileId: req.imageFileId as never }))
              throw coded.alreadyExists(
                "studio_prop_image_already_used",
                "This image already made a prop",
              );
            if ((await em.count(StudioPropRow, { archivedAt: null })) >= MAX_PROPS)
              throw coded.failedPrecondition(
                "studio_prop_limit_reached",
                "Archive a prop before adding another",
              );
          });

          // Only the caller's own clean upload (files checks the uploader), never a URL.
          const source = await files
            .fileContent({ fileId: req.imageFileId, uploadedBy: a.userID })
            .catch(() => {
              throw coded.failedPrecondition(
                "studio_prop_image_not_ready",
                "The image isn't ready yet",
              );
            });

          const p = propProvider();
          const result = await p.create({
            kind,
            image: { mime: source.mime, bytes: Buffer.from(source.base64, "base64") },
          });
          if (!isPropModel(result.model))
            throw coded.failedPrecondition(
              "studio_prop_provider_result_unusable",
              "The prop provider returned an unusable result",
            );

          const id = newPublicId("studioProp");
          const model = await files.storeGenerated({
            purpose: "studio_prop_model",
            ownerId: id,
            name: "prop.glb",
            mime: result.model.mime,
            base64: Buffer.from(result.model.bytes).toString("base64"),
          });
          // A failure from here on leaves no orphan model behind (the image stays the caller's).
          const row = await (async () => {
            await files.attachFiles({ fileIds: [req.imageFileId], ownerId: id, readers: [] });
            return withTenant(orm, a, async (em) => {
              const created = em.create(StudioPropRow, {
                id,
                tenantId: a.tenantID as never,
                kind,
                name,
                provider: p.key,
                providerRef: result.providerRef,
                imageFileId: req.imageFileId as never,
                modelFileId: model.file.id as never,
                createdBy: a.userID as never,
                createdAt: new Date(),
                archivedAt: null,
              });
              await em.flush();
              return created;
            });
          })().catch(async (e: unknown) => {
            await files
              .removeOwnedFiles({ ownerId: id, purpose: "studio_prop_model" })
              .catch(() => undefined);
            throw e;
          });
          await recordAudit(a, a.tenantID, {
            action: "studio_prop.created",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "studio_prop", id: row.id, label: row.name },
            changes: [
              { field: "kind", after: row.kind, class: "public" },
              { field: "provider", after: row.provider, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return propWire(a, row);
        },
      );
    }),
);

/** Archive a prop: it leaves the list. A second call is not_found. */
export const archiveStudioProp = api(
  { expose: true, auth: true, method: "PUT", path: "/studio/props/:id/archive" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ archived: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      try {
        fromPublicId("studioProp", req.id);
      } catch {
        throw coded.notFound("studio_prop_not_found", "prop not found");
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveStudioProp",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const row = await withTenant(orm, a, async (em) => {
            const p = await em.findOne(StudioPropRow, { id: req.id as never, archivedAt: null });
            if (!p) throw coded.notFound("studio_prop_not_found", "prop not found");
            if (!canEditProp(a, p))
              throw coded.permissionDenied(
                "studio_prop_archive_not_allowed",
                "only its creator or an academy admin archives it",
              );
            p.archivedAt = new Date();
            await em.flush();
            return p;
          });
          await recordAudit(a, a.tenantID, {
            action: "studio_prop.archived",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "studio_prop", id: row.id, label: row.name },
            changes: [{ field: "archived", before: false, after: true, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { archived: true };
        },
      );
    }),
);
