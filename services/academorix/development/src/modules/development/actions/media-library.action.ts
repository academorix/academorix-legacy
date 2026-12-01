import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { files } from "~encore/clients";

import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { DevAthleteRow, GoalCheckInRow } from "../../../database/entities/entities";
import { checkInPhotosAllowed, GOAL_PHOTO_PURPOSE } from "../services/goal-photos.service";
import type { Em } from "../functions/model.function";
import { getOrm } from "../../../database/orm";

/*
 * Goal check-in photos and the academy's media library (ACA-893).
 *
 * `goalPhotosShown`: platform/files lists a `goal_photo` in its media library only while the
 * photo is still on its check-in and the check-in's athlete passes the minors photo-consent rule
 * (`checkInPhotosAllowed`, the rule that gates the photo everywhere else). Internal, the tenant is
 * named by files; ids only go back.
 *
 * `takeDownGoalPhotos`: a minor's photo consent withdrawn takes every check-in photo of theirs
 * down through files' take-down path (hidden at once everywhere, audited, deleted after the
 * retention window). `madeBefore`: only an owed take-down after a re-grant, for the check-ins made
 * before the withdrawal.
 */

const MAX_ITEMS = 500;
const TAKEDOWN_BATCH = 1000;

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const goalPhotosShown = api(
  { expose: false, method: "POST", path: "/internal/development/goal-photos-shown" },
  async (req: {
    tenantId: string;
    items: { fileId: string; ownerId: string }[];
  }): Promise<{ fileIds: string[] }> =>
    guard(async () => {
      const items = req.items.slice(0, MAX_ITEMS);
      const checkInIds = [...new Set(items.map((i) => i.ownerId))].filter(
        (id) => tryFromPublicId("goalCheckIn", id) !== null,
      );
      if (checkInIds.length === 0) return { fileIds: [] };
      return inTenant(req.tenantId, async (em) => {
        const checkIns = await em.find(GoalCheckInRow, { id: { $in: checkInIds as never[] } });
        const athleteIds = [...new Set(checkIns.map((c) => c.athleteId as string))];
        const athletes = athleteIds.length
          ? await em.find(DevAthleteRow, { id: { $in: athleteIds as never[] } })
          : [];
        const byId = new Map(athletes.map((a) => [a.id as string, a]));
        const photos = new Map<string, Set<string>>();
        for (const c of checkIns)
          if (checkInPhotosAllowed(byId.get(c.athleteId as string)))
            photos.set(c.id as string, new Set(c.photoFileIds));
        return {
          fileIds: items.filter((i) => photos.get(i.ownerId)?.has(i.fileId)).map((i) => i.fileId),
        };
      });
    }),
);

export async function takeDownGoalPhotos(
  tenantId: string,
  athleteId: string,
  madeBefore?: Date,
): Promise<number> {
  const checkInIds = await inTenant(tenantId, async (em) => {
    const athlete = await em.findOne(DevAthleteRow, { id: athleteId as never });
    // Adults decide for themselves: only a child's photos depend on the guardians' consent.
    if (!athlete || checkInPhotosAllowed({ dateOfBirth: athlete.dateOfBirth, photoConsent: false }))
      return [];
    const rows = await em.find(GoalCheckInRow, {
      athleteId: athleteId as never,
      ...(madeBefore ? { createdAt: { $lt: madeBefore } } : {}),
    });
    return rows.filter((r) => r.photoFileIds.length > 0).map((r) => r.id as string);
  });
  let hidden = 0;
  const as = { authData: authAs({ tenantID: tenantId, name: "Goal photos" }) };
  for (let i = 0; i < checkInIds.length; i += TAKEDOWN_BATCH) {
    const r = await files.takeDownOwnedMedia(
      {
        ownerIds: checkInIds.slice(i, i + TAKEDOWN_BATCH),
        purpose: GOAL_PHOTO_PURPOSE,
        reason: "consent_withdrawn",
      },
      as,
    );
    hidden += r.hidden;
  }
  return hidden;
}

/**
 * Showcase (spec 059, requirement 2.2): the athlete each goal check-in photo belongs to, so a
 * Showcase piece using it carries that athlete. Internal, the tenant from the caller's AuthData;
 * a photo no longer on its check-in answers nothing. Ids only.
 */
export const goalPhotoAthletes = api(
  { expose: false, auth: true, method: "POST", path: "/internal/development/goal-photo-athletes" },
  async (req: {
    items: { fileId: string; ownerId: string }[];
  }): Promise<{ items: { fileId: string; athleteId: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const items = req.items.slice(0, MAX_ITEMS);
      const checkInIds = [...new Set(items.map((i) => i.ownerId))]
        .filter((id) => tryFromPublicId("goalCheckIn", id) !== null)
        .map((id) => toPublicId("goalCheckIn", fromPublicId("goalCheckIn", id)));
      if (checkInIds.length === 0) return { items: [] };
      return inTenant(a.tenantID, async (em) => {
        const checkIns = await em.find(GoalCheckInRow, { id: { $in: checkInIds } });
        const byId = new Map(checkIns.map((c) => [String(c.id), c]));
        const out: { fileId: string; athleteId: string }[] = [];
        for (const i of items) {
          const c = byId.get(i.ownerId);
          if (c && c.photoFileIds.includes(i.fileId))
            out.push({ fileId: i.fileId, athleteId: String(c.athleteId) });
        }
        return { items: out };
      });
    }),
);
