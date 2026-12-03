import {
  ageOn,
  cardNumbersHidden,
  cardPortrait,
  SPECIAL_CARD_LABEL,
  validateCardSettings,
  validateSpecialCard,
  type SpecialCardKind,
} from "@academorix/domain";
import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { authAs } from "#lib/synthetic-auth";
import { rootOf } from "./api-pathways.action";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CardAvatarRow,
  CardPhotoRow,
  SpecialCardRow,
  type DevAthlete,
  type SpecialCardRec,
} from "../../../database/entities/entities";
import { devSettings } from "../services/goals.service";
import { saveHideNumbersUnderAge } from "./settings-read.action";
import {
  activeEnrollments,
  athleteOr404,
  canOnTeam,
  canSeeAthlete,
  coachesTeam,
  loadViewer,
  managesCardPhoto,
  mayHave,
  teamsById,
  type Caller,
  type Em,
  type Viewer,
} from "../functions/model.function";
import { seasonStatsOf } from "../listeners/match-stats.listener";
import { getOrm } from "../../../database/orm";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type {
  CardSettingsViewWire,
  CardSettingsWire,
  PlayerCardExtrasWire,
  SpecialCardViewWire,
} from "../functions/wire.function";
import { callerName } from "./caller-name";

/*
 * Player card extras (`PlayerCardApi`): the academy's card settings, coach-awarded special
 * cards and the card photo. The card itself is built on the client; this decides what the
 * card needs beyond assessments — whether numbers are hidden for this athlete's age (never
 * recomputed on a screen) and which portrait consent allows.
 *
 *  - settings: read by any member (the card needs them), changed with `settings.tenant.edit`;
 *  - special cards: the athlete's coaches or staff with `awards.issue` (own-teams relation);
 *  - photo (ACA-3979, CTO 3 Dec): the realistic photo and cut-out are READ only by the athlete
 *    themself (an adult, or 13+ with their own login), their guardians and their coaches. A coach
 *    is a team assignment only (`coachesTeam`: a coach / head-coach grant on one of the athlete's
 *    team nodes); a branch or root coach grant, owner / admin through `*` and an "admin, own
 *    teams" grant are not. The photo is WRITTEN (set, removed, stylised avatar made) by the
 *    guardians, the coaches and, write-only, the academy's owners and admins
 *    (`managesCardPhoto`): they may set it and make the avatar, but their reads stay null and they
 *    see the stylised render. Every other viewer `canSeeAthlete` admits (branch staff, front
 *    desk) gets no photo ref and the card falls back to the stylised avatar or initials. Both are
 *    decided only while photo consent is granted: without it a new photo is refused and the
 *    portrait is the silhouette for everyone. An uploaded photo / cut-out (`card_photo` file) is
 *    signed only here, per read, through files' `ownedFileUrl`: once attached to the athlete,
 *    files seals it on its own download route, its uploader included, so an owner / admin who
 *    set it or a coach who has left the team can't read it back there. A withdrawn photo consent
 *    removes the stored photo, its cut-out and their files (`withdrawCardPhoto`, with the
 *    avatar). A card photo belongs to one athlete for good: one attached to another athlete is
 *    refused as a miss (`attachCardPhotos`), and files refuses the move too. A photo replaced or
 *    removed is deleted, not kept: the previous photo / cut-out files go right after the change
 *    (`dropReplacedPhotos`), so a child's photo the family or coach took off the card does not
 *    stay in storage. A photo change is audited by ids only (never a ref, a file id or a name).
 */

const MAX_URI = 2048;

const settingsView = (a: Caller, s: CardSettingsWire): CardSettingsViewWire => ({
  settings: { hideNumbersUnderAge: s.hideNumbersUnderAge },
  canManage: mayHave(a, "settings.tenant.edit"),
});

const specialView = (s: SpecialCardRec): SpecialCardViewWire => ({
  id: s.id as string,
  kind: s.kind,
  athleteId: s.athleteId as string,
  sportKey: s.sportKey,
  title: s.title ?? null,
  awardedOn: s.awardedOn,
  awardedBy: s.awardedBy as string,
  createdAt: s.createdAt.toISOString(),
  label: SPECIAL_CARD_LABEL[s.kind as SpecialCardKind] ?? s.kind,
  awardedByName: s.awardedByName,
});

interface AthleteAccess {
  v: Viewer;
  athlete: DevAthlete;
  /** The caller may award a special card (a coach of one of the athlete's teams, or staff). */
  award: boolean;
  /**
   * Consent aside, the caller is served the realistic photo and cut-out (ACA-3979): the athlete
   * themself (own login, `loadViewer` already drops one under 13), a guardian, or a coach
   * assigned to one of the athlete's teams (`coachesTeam`).
   */
  readPhoto: boolean;
  /**
   * Consent aside, the caller may set the card photo and make the stylised avatar: a guardian, an
   * assigned coach, or the academy's owner / admin (`managesCardPhoto`, write-only: they never
   * read the realistic photo). The athlete themself does not set it.
   */
  writePhoto: boolean;
}

/** Someone else's athlete is a miss, not a denial (no existence leak). */
export async function access(em: Em, a: Caller, athleteId: string): Promise<AthleteAccess> {
  const v = await loadViewer(em, a);
  const athlete = await athleteOr404(em, athleteId);
  const ens = await activeEnrollments(em, [athlete.id]);
  if (!canSeeAthlete(v, athlete.id, ens))
    throw coded.notFound("development_athlete_not_found", "athlete not found");
  const teams = [
    ...(
      await teamsById(
        em,
        ens.map((e) => e.teamId),
      )
    ).values(),
  ];
  const guardian = v.childIds.has(athlete.id);
  const coach = v.staff && teams.some((t) => coachesTeam(a, t));
  return {
    v,
    athlete,
    award: v.staff && teams.some((t) => canOnTeam(a, "awards.issue", t)),
    readPhoto: guardian || coach || v.selfAthleteId === athlete.id,
    writePhoto: guardian || coach || (v.staff && managesCardPhoto(a, athlete.id, teams)),
  };
}

/** An uploaded card photo (`fil_…`) as a short-lived signed URL; a device ref as it is. */
async function servedRef(
  athleteId: string,
  ref: string | null | undefined,
): Promise<string | null> {
  if (!ref || !tryFromPublicId("file", ref)) return ref ?? null;
  try {
    return (await files.ownedFileUrl({ fileId: ref, ownerId: athleteId, purpose: "card_photo" }))
      .url;
  } catch {
    return null; // not scanned clean (yet): the card shows the silhouette meanwhile
  }
}

/**
 * Uploaded refs must be the caller's own `card_photo` files; they're attached to the athlete. A
 * file already attached to another record (another athlete's card photo) is refused as a miss,
 * before anything else is said about it (ACA-3979): a coach who left that child's team but
 * coaches this one can't move the photo they once uploaded onto this card and read it again, and
 * the answer says nothing about the other athlete. Files refuses the same move on its own
 * (`card_photo` is one-owner there).
 */
export async function attachCardPhotos(athleteId: string, refs: (string | null)[]): Promise<void> {
  const fileIds = fileRefs(refs);
  if (!fileIds.length) return;
  const { owners } = await files.fileOwners({ fileIds });
  if (owners.some((o) => o.ownerId !== null && o.ownerId !== athleteId))
    throw coded.notFound("development_that_photo_was_not_found", "That photo wasn't found");
  const { files: found } = await files.fileInfo({ fileIds });
  if (found.length !== fileIds.length || found.some((f) => f.purpose !== "card_photo"))
    throw coded.invalidArgument(
      "development_card_photo_must_be_uploaded",
      "A card photo must be uploaded as a card photo",
    );
  await files.attachFiles({ fileIds, ownerId: athleteId, readers: [] });
}

const fileRefs = (refs: (string | null | undefined)[]): string[] =>
  refs.filter((r): r is string => !!r && !!tryFromPublicId("file", r));

/**
 * Photo consent withdrawn (ACA-3979): the realistic card photo and cut-out leave the card for
 * good, like the stylised avatar. Every `card_photo` file attached to the athlete is removed
 * (objects and rows, so files signs it for nobody) and then the `card_photos` row, so no stored
 * ref outlives the consent. That includes a stylised avatar's source photo or a replaced photo
 * still there because its delete failed (`createCardAvatar` attaches the source to the athlete
 * first, so this sweep finds it). Files first: a failure part-way throws and the caller's owed
 * purge is retried by the redelivery; both steps are safe to repeat. With `only` (a purge still
 * owed after a re-grant), a photo set after the withdrawal stays with its files; every other
 * `card_photo` file the athlete had at the withdrawal (uploaded no later than it: the old row's
 * photo and cut-out and any leftover source or replaced photo) goes, and a file uploaded after
 * it (a photo being set or an avatar being made now) is left to its own request. Audited by ids
 * only, as the system.
 */
export async function withdrawCardPhoto(
  tenantId: string,
  athleteId: string,
  only?: { madeBefore: Date },
): Promise<boolean> {
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const row = await withTenant(orm, t, (em) =>
    em.findOne(CardPhotoRow, { athleteId: athleteId as never }),
  );
  // A photo set after the withdrawal (consent given again) is not part of the owed purge.
  const newer = only && row && row.updatedAt > only.madeBefore ? row : null;
  const system = authAs({ tenantID: tenantId, name: "Player card photos" });
  await files.removeOwnedFiles(
    {
      ownerId: athleteId,
      purpose: "card_photo",
      ...(only ? { createdBefore: only.madeBefore.toISOString() } : {}),
      ...(newer ? { keepFileIds: fileRefs([newer.photoUri, newer.cutoutUri]) } : {}),
    },
    { authData: system },
  );
  if (!row || newer) return false;
  await withTenant(orm, t, (em) =>
    em.nativeDelete(CardPhotoRow, {
      athleteId: athleteId as never,
      ...(only ? { updatedAt: { $lte: only.madeBefore } } : {}),
    }),
  );
  await recordAudit(system, tenantId, {
    action: "card_photo.removed",
    scopePath: "",
    target: { type: "athlete", id: athleteId, athleteId },
    changes: [{ field: "photo", before: true, after: false, class: "pii" }],
  });
  return true;
}

async function extras(em: Em, a: Caller, athleteId: string): Promise<PlayerCardExtrasWire> {
  const x = await access(em, a, athleteId);
  const settings = await devSettings(em);
  const consent = x.athlete.photoConsent;
  // ACA-3979: the realistic photo and cut-out go only to the athlete themself, their guardians
  // and their assigned coaches (`x.readPhoto`), and only while consent stands. Anyone else who
  // may see the athlete, owner and admin included, gets no ref at all (the row isn't even read),
  // so the card shows the stylised avatar / initials.
  const servePhoto = consent && x.readPhoto;
  const photo = servePhoto ? await em.findOne(CardPhotoRow, { athleteId: x.athlete.id }) : null;
  // The render id only while consent stands (a withdrawal deletes the row anyway); the client
  // signs it through platform/files, which lets any member read an attached avatar_render.
  const avatar = consent ? await em.findOne(CardAvatarRow, { athleteId: x.athlete.id }) : null;
  const hidden = cardNumbersHidden(settings, ageOn(x.athlete.dateOfBirth as never, new Date()));
  const specials = await em.find(
    SpecialCardRow,
    { athleteId: x.athlete.id },
    { orderBy: { awardedOn: "desc", createdAt: "desc" } },
  );
  return {
    athleteId: x.athlete.id as string,
    numbersHidden: hidden,
    hideNumbersUnderAge: hidden ? settings.hideNumbersUnderAge : null,
    specials: specials.map(specialView),
    // Signed only for the athlete, their guardians and assigned coaches while consent stands, so
    // a withdrawn photo is never served and no other viewer ever receives one.
    portrait: cardPortrait({
      photoConsent: consent,
      photoUri: servePhoto ? await servedRef(x.athlete.id, photo?.photoUri) : null,
      cutoutUri: servePhoto ? await servedRef(x.athlete.id, photo?.cutoutUri) : null,
    }),
    photoConsent: consent,
    avatarFileId: (avatar?.renderFileId as string | undefined) ?? null,
    season: await seasonStatsOf(em, x.athlete.id as string),
    can: {
      awardSpecial: x.award,
      setPhoto: consent && x.writePhoto,
      makeAvatar: consent && x.writePhoto,
    },
  };
}

// --- settings --------------------------------------------------------------------------------------

export const playerCardSettings = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/development/player-card/settings",
  },
  async (): Promise<CardSettingsViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const s = await withTenant(orm, a, (em) => devSettings(em));
      return settingsView(a, s);
    }),
);

interface SaveCardSettingsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  settings: CardSettingsWire;
}

/** Owners and admins (`settings.tenant.edit`). Goals' junior privacy reads the same value. */
export const savePlayerCardSettings = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/player-card/settings",
  },
  async (req: SaveCardSettingsRequest): Promise<CardSettingsViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const errors = Object.entries(validateCardSettings(req.settings));
      if (errors[0])
        throw coded.invalidArgument("development_api_player_card_invalid_input", errors[0][1]);
      const next = req.settings.hideNumbersUnderAge;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "savePlayerCardSettings",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const before = (await withTenant(orm, a, (em) => devSettings(em))).hideNumbersUnderAge;
          await saveHideNumbersUnderAge(a.tenantID, a.userID, next);
          await recordAudit(a, a.tenantID, {
            action: "card_settings.updated",
            scopePath: rootOf(a),
            target: { type: "settings", id: "player_card", label: "Player card" },
            changes: [{ field: "hideNumbersUnderAge", before, after: next, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return settingsView(a, { hideNumbersUnderAge: next });
        },
      );
    }),
);

// --- the athlete's card extras ----------------------------------------------------------------------

export const playerCardExtras = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/development/athletes/:athleteId/card-extras",
  },
  async ({ athleteId }: { athleteId: string }): Promise<PlayerCardExtrasWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, (em) => extras(em, a, athleteId));
    }),
);

interface AwardSpecialRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  sportKey: string;
  kind: string;
  title: string | null;
}

/** The athlete's coaches or staff with `awards.issue`. */
export const awardSpecialCard = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/athletes/:athleteId/card-specials",
  },
  async (req: AwardSpecialRequest): Promise<SpecialCardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const errors = Object.entries(validateSpecialCard(req));
      if (errors[0])
        throw coded.invalidArgument("development_api_player_card_invalid_input", errors[0][1]);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "awardSpecialCard",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const x = await access(em, a, req.athleteId);
            if (!x.award)
              throw coded.permissionDenied(
                "development_only_this_athlete_s_coaches_can_award",
                "Only this athlete's coaches can award cards",
              );
            const now = new Date();
            const row = em.create(SpecialCardRow, {
              id: newPublicId("specialCard"),
              tenantId: a.tenantID as never,
              athleteId: x.athlete.id,
              sportKey: req.sportKey,
              kind: req.kind,
              title: req.title?.trim() || null,
              awardedOn: now.toISOString().slice(0, 10),
              awardedBy: a.userID as never,
              awardedByName: await callerName(a),
              createdAt: now,
            });
            await em.flush();
            return { view: specialView(row), name: `${x.athlete.firstName} ${x.athlete.lastName}` };
          });
          await recordAudit(a, a.tenantID, {
            action: "special_card.awarded",
            scopePath: rootOf(a),
            target: { type: "athlete", id: req.athleteId, label: out.name },
            changes: [{ field: "kind", before: null, after: req.kind, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "player_card", req.athleteId, "update"),
            ),
          );
          return out.view;
        },
      );
    }),
);

interface SetCardPhotoRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  photoUri: string | null;
  cutoutUri: string | null;
}

/**
 * Delete the card photo / cut-out files a change took off the card (ACA-3979, minimisation), once
 * the new refs are stored: a replaced or removed photo of a child is not kept in storage. A failed
 * delete is only logged (no ids): the file stays attached to the athlete and sealed (signed for
 * nobody, the card no longer names it), and the photo consent withdrawal sweep removes it.
 */
async function dropReplacedPhotos(athleteId: string, fileIds: string[]): Promise<void> {
  if (!fileIds.length) return;
  try {
    await files.removeOwnedFiles({ ownerId: athleteId, purpose: "card_photo", fileIds });
  } catch {
    warn("player card: replaced photo left for the withdrawal sweep");
  }
}

/**
 * A child's photo stays on the device or in our private storage: a device URI (`file:`,
 * `content:`, `ph:`, `blob:`) or a storage key with no scheme. Never a web or data URL.
 */
const isStoredRef = (v: string): boolean => {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v)?.[1]?.toLowerCase();
  return scheme === undefined || ["file", "content", "ph", "blob"].includes(scheme);
};

/**
 * The picked photo and, when the device could lift the subject, its cut-out; `null` for both
 * removes the photo. The athlete's guardians or assigned coaches, or (write-only, ACA-3979) the
 * academy's owner or admin, only while photo consent is granted. The reply is the caller's own
 * card extras, so an owner or admin gets no photo ref back.
 */
export const setCardPhoto = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/athletes/:athleteId/card-photo",
  },
  async (req: SetCardPhotoRequest): Promise<PlayerCardExtrasWire> =>
    guard(async () => {
      const a = tenantCaller();
      for (const [field, v] of [
        ["photoUri", req.photoUri],
        ["cutoutUri", req.cutoutUri],
      ] as const)
        if (v !== null && (v.length === 0 || v.length > MAX_URI || !isStoredRef(v)))
          throw coded.invalidArgument(
            "development_api_player_card_invalid_input",
            `${field} must be a stored file reference`,
          );
      if (req.photoUri === null && req.cutoutUri !== null)
        throw coded.invalidArgument(
          "development_cut_out_needs_its_photo",
          "A cut-out needs its photo",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setCardPhoto",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const x = await access(em, a, req.athleteId);
            if (!x.writePhoto)
              throw coded.permissionDenied(
                "development_only_this_athlete_s_coaches_or_guardians_2",
                "Only this athlete's guardians and coaches, or the academy's owners and admins, can set the card photo",
              );
            if (!x.athlete.photoConsent && req.photoUri !== null)
              throw coded.failedPrecondition(
                "development_photo_consent_has_not_been_given",
                "Photo consent hasn't been given for this athlete",
              );
            await attachCardPhotos(x.athlete.id, [req.photoUri, req.cutoutUri]);
            // Locked, so of two changes at once the second sees the files the first stored.
            const row = await em.findOne(
              CardPhotoRow,
              { athleteId: x.athlete.id },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            const had = Boolean(row?.photoUri);
            // The uploaded files this change takes off the card (replaced or removed).
            const kept = [req.photoUri, req.cutoutUri];
            const dropped = fileRefs(
              [row?.photoUri, row?.cutoutUri].filter((r) => !kept.includes(r ?? null)),
            );
            if (row) {
              row.photoUri = req.photoUri;
              row.cutoutUri = req.cutoutUri;
              row.updatedBy = a.userID as never;
              row.updatedAt = new Date();
            } else
              em.create(CardPhotoRow, {
                athleteId: x.athlete.id,
                tenantId: a.tenantID as never,
                photoUri: req.photoUri,
                cutoutUri: req.cutoutUri,
                updatedBy: a.userID as never,
                updatedAt: new Date(),
              });
            await em.flush();
            return { had, athleteId: x.athlete.id as string, dropped };
          });
          await dropReplacedPhotos(out.athleteId, out.dropped);
          // The refs are a child's photo (PII): the audit records ids only (ACA-3979), that it
          // changed and by whom, never the ref, a file id or the child's name.
          await recordAudit(a, a.tenantID, {
            action: req.photoUri ? "card_photo.set" : "card_photo.removed",
            scopePath: rootOf(a),
            target: { type: "athlete", id: req.athleteId, athleteId: req.athleteId },
            changes: [
              { field: "photo", before: out.had, after: req.photoUri !== null, class: "pii" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "player_card", req.athleteId, "update"),
            ),
          );
          return withTenant(orm, a, (em) => extras(em, a, req.athleteId));
        },
      );
    }),
);
