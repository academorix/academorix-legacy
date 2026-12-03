import {
  avatarWithdrawal,
  checkAvatarRequest,
  checkAvatarResult,
  fakeAvatarProvider,
  type AvatarProvider,
  type Id,
  type StoredAvatar,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { authAs } from "#lib/synthetic-auth";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { access, attachCardPhotos } from "./api-player-card.action";
import { rootOf } from "./api-pathways.action";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CardAvatarRow,
  CardPhotoRow,
  DevAthleteRow,
  type CardAvatarRec,
} from "../../../database/entities/entities";
import {
  familyConsented,
  familyConsentRefusal,
  requireFamilyConsent,
} from "../services/family-consent.service";
import { getOrm } from "../../../database/orm";

/*
 * Stylised player avatars (row 12.25): the athlete's consented card photo → the avatar provider
 * → a rigged GLB + a PNG render stored as two private platform/files slots (owner = the athlete)
 * → one `card_avatars` row. A child's photo leaves for the provider only with the photo consent AND
 * the first-use family consent (owner decision of 27 Nov 2026; asked again before the avatar is
 * kept). A photo-consent withdrawal (people.athlete-updated) deletes both
 * files, the provider copy and the row (`withdrawCardAvatar`). A photoreal result is refused for
 * everyone (`checkAvatarResult`), so no age check can go stale.
 *
 * The source photo is kept no longer than the provider needs it (ACA-3979, minimisation): it is
 * attached to the athlete before the provider call (so it is sealed in files and nobody, its
 * uploader included, reads it back there) and deleted right after the call, whether the call
 * worked or not (`dropSourcePhoto`). If that delete fails, the photo consent withdrawal sweep
 * (`withdrawCardPhoto`) still finds it among the athlete's `card_photo` files.
 */

// shortcut: only the local fake exists until the owner picks a provider (DPIA,
// apps/academorix/docs/src/internal/policies/dpia-stylised-avatars.md); wire the real one here behind its own secret().
let provider: AvatarProvider | null = null;
export const avatarProvider = (): AvatarProvider => (provider ??= fakeAvatarProvider());
/** Tests swap the provider (a photoreal fake, a failing one). */
export const _setAvatarProvider = (p: AvatarProvider | null): void => {
  provider = p;
};

const PURPOSES = ["avatar_model", "avatar_render"] as const;

const stored = (r: CardAvatarRec): StoredAvatar => ({
  athleteId: r.athleteId as Id<"athlete">,
  provider: r.provider,
  providerRef: r.providerRef,
  modelFileId: r.modelFileId as Id<"file">,
  renderFileId: r.renderFileId as Id<"file">,
});

type CallOpts = { authData: ReturnType<typeof authAs> } | undefined;

/**
 * Delete what an avatar left behind: its file slots and the provider copy. Every step is safe to
 * repeat (both deletes accept an already-gone target), so a redelivered withdrawal finishes.
 */
async function purge(a: StoredAvatar, opts: CallOpts): Promise<void> {
  for (const purpose of PURPOSES)
    await files.removeOwnedFiles({ ownerId: a.athleteId, purpose }, opts);
  const plan = avatarWithdrawal(a);
  const p = avatarProvider();
  if (p.key === plan.provider.key) await p.remove(plan.provider.ref);
  else warn("avatars: provider copy left behind", { provider: plan.provider.key });
}

/**
 * Photo consent withdrawn: remove the athlete's avatar. Purge first, then the row, so a failure
 * part-way is retried on redelivery instead of orphaning files.
 */
export async function withdrawCardAvatar(
  tenantId: string,
  athleteId: string,
  only?: { madeBefore: Date },
): Promise<boolean> {
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const row = await withTenant(orm, t, (em) =>
    em.findOne(CardAvatarRow, { athleteId: athleteId as never }),
  );
  if (!row) return false;
  // A purge still owed from an earlier withdrawal never takes an avatar made after it.
  if (only && row.createdAt > only.madeBefore) return false;
  const system = authAs({ tenantID: tenantId, name: "Player avatars" });
  await purge(stored(row), { authData: system });
  await withTenant(orm, t, (em) =>
    em.nativeDelete(CardAvatarRow, {
      athleteId: athleteId as never,
      ...(only ? { createdAt: { $lte: only.madeBefore } } : {}),
    }),
  );
  await recordAudit(system, tenantId, {
    action: "card_avatar.removed",
    scopePath: "",
    target: { type: "athlete", id: athleteId, label: "Photo consent withdrawn" },
    changes: [{ field: "avatar", before: true, after: false, class: "pii" }],
  });
  return true;
}

/**
 * Delete the avatar's source photo once the provider has had it (ACA-3979). Not when it is the
 * athlete's current card photo or cut-out: that one stays on the card under its own rule (a
 * photo consent withdrawal removes it). A failed delete is only logged: the file is attached to
 * the athlete and sealed, and the withdrawal sweep removes it; the provider's answer (or error)
 * stays the request's answer.
 */
async function dropSourcePhoto(
  a: { tenantID: string },
  athleteId: string,
  fileId: string,
): Promise<void> {
  try {
    const card = await withTenant(await getOrm(), a, (em) =>
      em.findOne(CardPhotoRow, { athleteId: athleteId as never }),
    );
    if (card && (card.photoUri === fileId || card.cutoutUri === fileId)) return;
    await files.removeOwnedFiles({ ownerId: athleteId, purpose: "card_photo", fileIds: [fileId] });
  } catch {
    warn("avatars: source photo left for the withdrawal sweep");
  }
}

interface CreateCardAvatarRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  /**
   * The consented photo, uploaded by the caller to platform/files (`card_photo`). Deleted right
   * after the provider call (unless it is the athlete's current card photo).
   */
  photoFileId: string;
}

export interface CardAvatarWire {
  athleteId: string;
  modelFileId: string;
  renderFileId: string;
  createdAt: string;
}

/**
 * Make (or remake) the athlete's stylised avatar. The athlete's guardians or assigned coaches, or
 * (write-only, ACA-3979) the academy's owner or admin, only while photo consent is granted — the
 * same rule as setting the card photo — and, for a child, once the family has given the first-use
 * consent (`development_family_consent_required` until then). The result is stylised only
 * (`checkAvatarResult`), so the owner / admin who made it still never sees a realistic likeness.
 * The photo must be the caller's own `card_photo` upload, not attached to another athlete; it is
 * deleted right after the provider call (`dropSourcePhoto`).
 */
export const createCardAvatar = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/athletes/:athleteId/card-avatar",
  },
  async (req: CreateCardAvatarRequest): Promise<CardAvatarWire> =>
    guard(async () => {
      const a = tenantCaller();
      try {
        fromPublicId("file", req.photoFileId);
      } catch {
        throw coded.invalidArgument(
          "development_photofileid_must_be_file_id",
          "photoFileId must be a file id",
        );
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createCardAvatar",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const pre = await withTenant(orm, a, async (em) => {
            const x = await access(em, a, req.athleteId);
            if (!x.writePhoto)
              throw coded.permissionDenied(
                "development_only_this_athlete_s_coaches_or_guardians",
                "Only this athlete's guardians and coaches, or the academy's owners and admins, can make the avatar",
              );
            const check = checkAvatarRequest({
              photoConsent: x.athlete.photoConsent,
              hasPhoto: true,
            });
            if (!check.ok)
              throw coded.failedPrecondition(
                "development_photo_consent_has_not_been_given",
                "Photo consent hasn't been given for this athlete",
              );
            const old = await em.findOne(CardAvatarRow, { athleteId: x.athlete.id });
            return {
              athleteId: x.athlete.id as Id<"athlete">,
              old: old ? stored(old) : null,
            };
          });

          // The photo is about to leave for the provider: the family consent first (after the
          // access check, so another family's child is still not_found).
          await requireFamilyConsent(a, pre.athleteId);

          // Only the caller's own clean upload (files checks the uploader), never a URL.
          const photo = await files
            .fileContent({ fileId: req.photoFileId, uploadedBy: a.userID })
            .catch(() => {
              throw coded.failedPrecondition(
                "development_photo_is_not_ready_yet",
                "The photo isn't ready yet",
              );
            });

          // Attached to the athlete first (a `card_photo`, not another athlete's: a miss): sealed
          // in files from here on, and the withdrawal sweep finds it if the delete below fails.
          await attachCardPhotos(pre.athleteId, [req.photoFileId]);

          const p = avatarProvider();
          const result = await (async () => {
            try {
              return await p.create({
                athleteId: pre.athleteId,
                photo: { mime: photo.mime, bytes: Buffer.from(photo.base64, "base64") },
              });
            } finally {
              // The provider has had the photo: it goes now, success or failure (minimisation).
              await dropSourcePhoto(a, pre.athleteId, req.photoFileId);
            }
          })();
          const ok = checkAvatarResult(result);
          if (!ok.ok) {
            await p.remove(result.providerRef);
            throw coded.failedPrecondition(
              "development_avatar_provider_returned_unusable_result",
              "The avatar provider returned an unusable result",
            );
          }

          // Remake: the old avatar goes first — at worst a failure below leaves no avatar.
          if (pre.old) {
            await purge(pre.old, undefined);
            await withTenant(orm, a, (em) =>
              em.nativeDelete(CardAvatarRow, { athleteId: pre.athleteId as never }),
            );
          }
          // A refused store (no virus scanner here, ACA-2223) or any other failure leaves no
          // provider copy and no half-stored file behind: both are made from a consented photo.
          const { model, render } = await (async () => {
            try {
              const m = await files.storeGenerated({
                purpose: "avatar_model",
                ownerId: pre.athleteId,
                name: "avatar.glb",
                mime: result.model.mime,
                base64: Buffer.from(result.model.bytes).toString("base64"),
              });
              const r = await files.storeGenerated({
                purpose: "avatar_render",
                ownerId: pre.athleteId,
                name: "avatar.png",
                mime: result.render.mime,
                base64: Buffer.from(result.render.bytes).toString("base64"),
              });
              return { model: m, render: r };
            } catch (e) {
              for (const purpose of PURPOSES)
                await files.removeOwnedFiles({ ownerId: pre.athleteId, purpose }).catch(() => {});
              await p.remove(result.providerRef).catch(() => {
                warn("avatars: provider copy left behind", { provider: p.key });
              });
              throw e;
            }
          })();
          const now = new Date();
          const avatar: StoredAvatar = {
            athleteId: pre.athleteId,
            provider: p.key,
            providerRef: result.providerRef,
            modelFileId: model.file.id as Id<"file">,
            renderFileId: render.file.id as Id<"file">,
          };

          // Consent may have been withdrawn while the provider worked: re-check with the write.
          if (!(await familyConsented(a, pre.athleteId))) {
            await purge(avatar, undefined);
            throw familyConsentRefusal();
          }
          const kept = await withTenant(orm, a, async (em) => {
            const athlete = await em.findOne(DevAthleteRow, { id: pre.athleteId as never });
            if (!athlete?.photoConsent) return false;
            em.create(CardAvatarRow, {
              athleteId: pre.athleteId as never,
              tenantId: a.tenantID as never,
              provider: avatar.provider,
              providerRef: avatar.providerRef,
              modelFileId: avatar.modelFileId as never,
              renderFileId: avatar.renderFileId as never,
              createdBy: a.userID as never,
              createdAt: now,
            });
            await em.flush();
            return true;
          });
          if (!kept) {
            await purge(avatar, undefined);
            throw coded.failedPrecondition(
              "development_photo_consent_has_not_been_given",
              "Photo consent hasn't been given for this athlete",
            );
          }

          // A child's likeness (PII): the audit records ids only (ACA-3979), that it changed and
          // by whom, never a file id or the child's name.
          await recordAudit(a, a.tenantID, {
            action: "card_avatar.created",
            scopePath: rootOf(a),
            target: { type: "athlete", id: req.athleteId, athleteId: req.athleteId },
            changes: [{ field: "avatar", before: pre.old !== null, after: true, class: "pii" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "player_card", req.athleteId, "update"),
            ),
          );
          return {
            athleteId: pre.athleteId,
            modelFileId: avatar.modelFileId,
            renderFileId: avatar.renderFileId,
            createdAt: now.toISOString(),
          };
        },
      );
    }),
);
