import { withTenant } from "@academorix/db";
import type { MediadayReferenceSource } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { assertModuleOn, auditScopePath, checkId, type Caller } from "../functions/authz.function";
import {
  decidesForAthlete,
  familyCaller,
  mayRunAthlete,
  runCaller,
} from "../functions/sets-authz.function";
import { checkReferencePhoto } from "../functions/sets-files.function";
import {
  aiPortraitAnswers,
  careOf,
  photoAnswers,
  type AthleteFacts,
} from "../functions/sets-reads.function";
import type { ReferencePhotoWire } from "../functions/sets-wire.function";
import { idempotencyStore } from "../../../infra/cache";
import { AiPortraitAskRow, ReferencePhotoRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  putReferencePhoto,
  removeReferencePhotos,
  sweepReferencePhotos,
} from "../services/reference-photos.service";

/*
 * An athlete's reference photo for Media day sets (ACA-867 slice 2). Behind the `mediaday` module
 * flag (OFF). The response never carries the file id or a URL: a child's photo is only ever a
 * private platform/files slot (`portrait_reference`, owner = the athlete).
 *
 *   PUT    /mediaday/athletes/:athleteId/reference-photo         staff (`mediaday.run` on the athlete,
 *                                                                only with photo AND AI portrait yes)
 *   PUT    /mediaday/family/athletes/:athleteId/reference-photo  the athlete's guardian, or the adult
 *                                                                athlete themself (the server's answer)
 *   DELETE /mediaday/family/athletes/:athleteId/reference-photo  same; the file is deleted at once
 *   POST   /internal/mediaday/reference-retention                the daily sweep (cron, not exposed)
 */

const athleteNotFound = () => coded.notFound("mediaday_athlete_not_found", "athlete not found");

async function athleteOf(athleteId: string): Promise<AthleteFacts> {
  const x = (await careOf({ athleteIds: [athleteId] })).athletes.get(athleteId);
  if (!x) throw athleteNotFound();
  return x;
}

const notActive = () =>
  coded.failedPrecondition(
    "mediaday_athlete_not_active",
    "Portraits are made for active athletes only",
  );

interface PutReferenceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  /** The caller's own clean `portrait_reference` upload. */
  fileId: string;
}

async function put(
  a: Caller,
  req: PutReferenceRequest,
  source: MediadayReferenceSource,
  op: string,
  scopePath: string,
): Promise<ReferencePhotoWire> {
  return idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey },
    async () => {
      await checkReferencePhoto(req.athleteId, req.fileId, a.userID);
      const out = await putReferencePhoto(a, req.athleteId, req.fileId, source);
      if (!out.unchanged)
        await recordAudit(a, a.tenantID, {
          action: "media_day_reference_photo.added",
          scopePath,
          target: { type: "media_day_reference_photo", id: out.id, athleteId: req.athleteId },
          changes: [
            { field: "source", after: source, class: "internal" },
            { field: "replaced", after: out.replaced, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
      return { source, addedAt: out.addedAt.toISOString() };
    },
  );
}

/** "Take Salma's photo at training": a coach adds it, only once both consents say yes. */
export const putVenueReferencePhoto = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/mediaday/athletes/:athleteId/reference-photo",
  },
  async (req: PutReferenceRequest): Promise<ReferencePhotoWire> =>
    guard(async () => {
      const a = runCaller();
      await assertModuleOn(a);
      checkId("athlete", req.athleteId);
      checkId("file", req.fileId);
      const athlete = await athleteOf(req.athleteId);
      // Another branch's or team's athlete is not found (no existence leak).
      if (!mayRunAthlete(a, athlete)) throw athleteNotFound();
      if (athlete.status !== "active") throw notActive();
      const asked = await withTenant(await getOrm(), a, (em) =>
        em.count(AiPortraitAskRow, { athleteId: req.athleteId as never }),
      );
      const [photos, ai] = await Promise.all([
        photoAnswers([req.athleteId]),
        aiPortraitAnswers([req.athleteId], new Set(asked > 0 ? [req.athleteId] : [])),
      ]);
      if (photos.get(req.athleteId) !== "yes" || ai.get(req.athleteId) !== "yes")
        throw coded.failedPrecondition(
          "mediaday_reference_consent_missing",
          "The family's photo and AI portrait yes come first",
        );
      return put(a, req, "venue", "putVenueReferencePhoto", athlete.scopePath);
    }),
);

/** The family adds their child's reference photo (or an adult athlete their own). */
export const putFamilyReferencePhoto = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/mediaday/family/athletes/:athleteId/reference-photo",
  },
  async (req: PutReferenceRequest): Promise<ReferencePhotoWire> =>
    guard(async () => {
      const a = familyCaller();
      await assertModuleOn(a);
      checkId("athlete", req.athleteId);
      checkId("file", req.fileId);
      const athlete = await athleteOf(req.athleteId);
      if (!decidesForAthlete(a, athlete)) throw athleteNotFound();
      if (athlete.status !== "active") throw notActive();
      return put(a, req, "family", "putFamilyReferencePhoto", auditScopePath(a));
    }),
);

/** The family removes the photo: the file is deleted at once, then the row. */
export const removeFamilyReferencePhoto = api(
  {
    expose: true,
    auth: true,
    method: "DELETE",
    path: "/mediaday/family/athletes/:athleteId/reference-photo",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
  }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = familyCaller();
      await assertModuleOn(a);
      checkId("athlete", req.athleteId);
      const athlete = await athleteOf(req.athleteId);
      if (!decidesForAthlete(a, athlete)) throw athleteNotFound();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeFamilyReferencePhoto",
          key: req.idempotencyKey,
        },
        async () => {
          const rows = await withTenant(await getOrm(), a, (em) =>
            em.find(ReferencePhotoRow, { athleteId: req.athleteId as never }),
          );
          const { ids } = await removeReferencePhotos(
            a.tenantID,
            req.athleteId,
            rows.map((r) => ({ id: r.id as string, fileId: r.fileId as string })),
          );
          if (ids.length)
            await recordAudit(a, a.tenantID, {
              action: "media_day_reference_photo.removed",
              scopePath: auditScopePath(a),
              target: {
                type: "media_day_reference_photo",
                id: ids[0]!,
                athleteId: req.athleteId,
              },
              changes: [{ field: "removed", after: ids.length, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
          return { removed: ids.length > 0 };
        },
      );
    }),
);

/**
 * Cron target (daily, CTO 2 Dec 2026): deletes every reference photo past its retention, in every
 * academy: 30 days after upload unless a scheduled or live set holds it (a scheduled one only while
 * its start day is at most 60 days away, or 60 days after it was created without one), 30 days
 * after the last set it was in ended, at once when the athlete left the academy. Storage object and row together,
 * one audit event per academy with counts only. Not exposed; counts only. Idempotent.
 */
export const sweepReferenceRetention = api(
  { expose: false, method: "POST", path: "/internal/mediaday/reference-retention" },
  async (): Promise<{ tenants: number; deleted: number; failed: number }> => sweepReferencePhotos(),
);
