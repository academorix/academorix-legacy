import {
  OFFICIAL_PHOTO_REASON_MAX,
  OFFICIAL_PHOTO_REASON_MIN,
  OFFICIAL_PHOTO_URL_SECONDS,
  type OfficialPhotoApi,
  type OfficialPhotoReview,
  type OfficialPhotoStatus,
} from "../contracts/official-photo";
import { ApiError } from "../core/errors";
import { isAdministrator } from "./access";
import { LOCAL_TODAY } from "./base";
import { fieldVisit } from "./field-data";
import { attachFiles, claimFile, officialUploader } from "./files";
import { objectStoreOf } from "./files-data";
import { allInspections, hiddenUntilArrival } from "./inspections-data";
import { addDays } from "./reach";
import type { FixtureRuntime } from "./runtime";

/*
 * The official photo of an authority member on sample data (ACA-1479; contract in ../contracts/official-photo.ts).
 * The member uploads and sends it; an administrator decides; the visited academy reads the approved one, signed
 * per read, only inside its visit's window. The demo keeps the photos beside its state (a new state, as after a
 * reset, starts with none).
 */

interface StoredPhoto {
  fileId: string;
  submittedAt: string;
}

interface MemberPhotos {
  waiting?: StoredPhoto;
  approved?: StoredPhoto & { decidedAt: string; by: string };
  refused?: { at: string; reason: string; by: string };
  last: "pending" | "approved" | "refused";
}

const photosByState = new WeakMap<object, Record<string, MemberPhotos>>();

function photosOf(rt: FixtureRuntime): Record<string, MemberPhotos> {
  let photos = photosByState.get(rt.state);
  if (!photos) {
    photos = {};
    photosByState.set(rt.state, photos);
  }
  return photos;
}

const notFound = () => new ApiError("not_found", "Not found.");

function statusOf(rt: FixtureRuntime, officialId: string): OfficialPhotoStatus {
  const p = photosOf(rt)[officialId];
  if (!p)
    return {
      officialId,
      state: "none",
      approvedInUse: false,
      submittedAt: null,
      decidedAt: null,
    };
  const state = p.waiting ? "pending" : p.last;
  return {
    officialId,
    state,
    approvedInUse: Boolean(p.approved),
    submittedAt: p.waiting?.submittedAt ?? p.approved?.submittedAt ?? null,
    decidedAt: state === "refused" ? p.refused!.at : (p.approved?.decidedAt ?? null),
    ...(state === "refused" ? { refusedReason: p.refused!.reason } : {}),
  };
}

export function officialPhotoFixture(rt: FixtureRuntime): OfficialPhotoApi {
  const administrator = () => {
    const caller = rt.caller("settings");
    if (!caller.official.can.manageAccess || !isAdministrator(rt, caller.official))
      throw new ApiError("permission_denied", "Only an administrator decides official photos.");
    return caller;
  };
  const at = () => new Date(rt.now()).toISOString();

  return {
    getMyOfficialPhoto: () =>
      rt.read("getMyOfficialPhoto", () => statusOf(rt, rt.caller().official.id)),

    submitOfficialPhoto: ({ fileId, idempotencyKey }) =>
      rt.write("submitOfficialPhoto", idempotencyKey, () => {
        const caller = rt.caller();
        const file = claimFile(rt, fileId, officialUploader(caller), ["official_photo"], "fileId");
        const id = caller.official.id;
        const photos = photosOf(rt);
        const mine = (photos[id] ??= { last: "pending" });
        mine.waiting = { fileId: file.id, submittedAt: at() };
        attachFiles(
          rt,
          `official-photo:${id}`,
          [mine.waiting.fileId, mine.approved?.fileId].filter((x): x is string => Boolean(x)),
        );
        return statusOf(rt, id);
      }),

    listOfficialPhotoReviews: () =>
      rt.read("listOfficialPhotoReviews", () => {
        const { world } = administrator();
        const items: OfficialPhotoReview[] = [];
        for (const [officialId, p] of Object.entries(photosOf(rt))) {
          if (!p.waiting) continue;
          const official = world.officials.find((o) => o.id === officialId);
          if (!official) continue;
          items.push({
            official: world.officialRef(official.key),
            submittedAt: p.waiting.submittedAt,
            fileId: p.waiting.fileId,
          });
        }
        return { items: items.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)) };
      }),

    decideOfficialPhoto: ({ officialId, decision, reason, idempotencyKey }) =>
      rt.write("decideOfficialPhoto", idempotencyKey, () => {
        const caller = administrator();
        if (officialId === caller.official.id)
          throw new ApiError(
            "permission_denied",
            "Another administrator decides your own photo.",
            [],
            "own_photo",
          );
        if (decision !== "approve" && decision !== "refuse") {
          const message = "Approve or refuse.";
          throw new ApiError("invalid_argument", message, [{ field: "decision", message }]);
        }
        const p = photosOf(rt)[officialId];
        if (!p?.waiting)
          throw new ApiError(
            "failed_precondition",
            "No photo is waiting for a decision.",
            [],
            "nothing_waiting",
          );
        if (decision === "approve") {
          p.approved = { ...p.waiting, decidedAt: at(), by: caller.official.id };
          p.last = "approved";
        } else {
          const why = typeof reason === "string" ? reason.trim() : "";
          if (why.length < OFFICIAL_PHOTO_REASON_MIN || why.length > OFFICIAL_PHOTO_REASON_MAX) {
            const message = `Say why, in ${OFFICIAL_PHOTO_REASON_MIN} to ${OFFICIAL_PHOTO_REASON_MAX} characters.`;
            throw new ApiError("invalid_argument", message, [{ field: "reason", message }]);
          }
          p.refused = { at: at(), reason: why, by: caller.official.id };
          p.last = "refused";
        }
        delete p.waiting;
        attachFiles(rt, `official-photo:${officialId}`, p.approved ? [p.approved.fileId] : []);
        return statusOf(rt, officialId);
      }),

    getVisitInspectorPhoto: ({ visitId }) =>
      rt.read("getVisitInspectorPhoto", () => {
        const world = rt.world();
        const { academy } = rt.state.academySide.viewer;
        const visit = allInspections(rt.state).find((i) => i.id === visitId);
        // The window: a visit of this academy the academy has been told of (an unannounced one once the
        // inspector is on site), not over and not closed. Anything else is the same `not_found`.
        if (
          !visit ||
          visit.academy !== academy ||
          !["planned", "next", "on_site"].includes(visit.status) ||
          visit.date < LOCAL_TODAY ||
          hiddenUntilArrival(visit) ||
          (visit.kind === "unannounced" && visit.status !== "on_site") ||
          fieldVisit(rt.state, visit).closed
        )
          throw notFound();
        const toldOn = visit.noticeToAcademy
          ? (visit.plannedAt?.slice(0, 10) ?? addDays(visit.date, -7))
          : null;
        if (toldOn !== null && toldOn > LOCAL_TODAY && visit.status !== "on_site") throw notFound();
        const official = world.official(visit.inspector);
        const approved = photosOf(rt)[official.id]?.approved;
        const signed = approved
          ? objectStoreOf(rt).sign("file", approved.fileId, OFFICIAL_PHOTO_URL_SECONDS)
          : null;
        return {
          visitId: visit.id,
          inspector: { name: official.name, initials: official.initials },
          authority: { name: world.authority.name, shortName: world.authority.shortName },
          photo: signed
            ? {
                url: signed.url,
                expiresAt: new Date(signed.expiresAt).toISOString(),
                lastsSeconds: OFFICIAL_PHOTO_URL_SECONDS,
              }
            : null,
        };
      }),
  };
}
