import { fromPublicId } from "@academorix/db";
import { isAvatarFaceId, type AvatarFaceId } from "@academorix/domain";
import { api, APIError, type Header } from "encore.dev/api";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { db } from "./db";

/*
 * Profile completion (spec 057 V.35): the member's own preferred name. The caller's row only —
 * there is no user id in the request. The legal name and email are not written here, and the
 * phone is attached through the verified phone-code flow. Read back on `GET /identity/me` as
 * `user.preferredName`.
 *
 *   PATCH /identity/me/profile   idempotent; `preferredName: null` (or blank) clears it
 *   PATCH /identity/me/avatar    idempotent; `avatarChoice: null` goes back to the default face
 *
 * The avatar choice is the face of the member's character avatar (docs/standards/ui.md,
 * "Avatars"): a short id from the allow-list in `@academorix/domain`, nothing else is stored.
 * Read back on `GET /identity/me` as `user.avatarChoice`.
 */

export const PREFERRED_NAME_MAX = 60;

// Control, zero-width and bidi-override characters: invisible, or they reorder what others see.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;

/** Trimmed, single-spaced; null when blank. Throws on hidden characters or an over-long name. */
export function cleanPreferredName(v: string | null): string | null {
  const raw = v ?? "";
  if (HIDDEN.test(raw.replace(/[\t\n\r]/g, " ")))
    throw APIError.invalidArgument("Preferred name has characters that can't be shown");
  const s = raw.replace(/\s+/g, " ").trim();
  if (!s) return null;
  if ([...s].length > PREFERRED_NAME_MAX)
    throw APIError.invalidArgument(`Preferred name is at most ${PREFERRED_NAME_MAX} characters`);
  return s;
}

export interface SaveMyProfileRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  preferredName: string | null;
}

export interface MyProfileResponse {
  preferredName: string | null;
}

/** `PATCH /identity/me/profile` */
export const saveMyProfile = api(
  { expose: true, auth: true, method: "PATCH", path: "/identity/me/profile" },
  async (req: SaveMyProfileRequest): Promise<MyProfileResponse> =>
    guard(async () => {
      const a = caller();
      // Checked before any write, so a refusal changes nothing.
      const preferredName = cleanPreferredName(req.preferredName);
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `saveMyProfile:${a.userID}`, key: req.idempotencyKey },
        async () => {
          await db.exec`
            UPDATE "user" SET "preferredName" = ${preferredName}, "updatedAt" = now()
            WHERE id = ${fromPublicId("user", a.userID)}`;
          return { preferredName };
        },
      );
    }),
);

/** The face id when it is on the allow-list, null to clear. Throws on anything else. */
export function cleanAvatarChoice(v: string | null): AvatarFaceId | null {
  if (v === null) return null;
  if (!isAvatarFaceId(v)) throw APIError.invalidArgument("That avatar is not one of the choices");
  return v;
}

export interface SaveMyAvatarRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** A face id from `avatarChoices()`; null goes back to the face picked from the member's id. */
  avatarChoice: string | null;
}

export interface MyAvatarResponse {
  avatarChoice: string | null;
}

/** `PATCH /identity/me/avatar` */
export const saveMyAvatar = api(
  { expose: true, auth: true, method: "PATCH", path: "/identity/me/avatar" },
  async (req: SaveMyAvatarRequest): Promise<MyAvatarResponse> =>
    guard(async () => {
      const a = caller();
      // Checked before any write, so a refusal changes nothing.
      const avatarChoice = cleanAvatarChoice(req.avatarChoice);
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `saveMyAvatar:${a.userID}`, key: req.idempotencyKey },
        async () => {
          await db.exec`
            UPDATE "user" SET "avatarChoice" = ${avatarChoice}, "updatedAt" = now()
            WHERE id = ${fromPublicId("user", a.userID)}`;
          return { avatarChoice };
        },
      );
    }),
);
