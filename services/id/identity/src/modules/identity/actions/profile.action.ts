import { fromPublicId } from "@academorix/db";
import { avatarConfigWire, parseAvatarConfig, type AvatarConfigWire } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../infra/database";

/*
 * Profile completion (spec 057 V.35): the member's own preferred name. The caller's row only —
 * there is no user id in the request. The legal name and email are not written here, and the
 * phone is attached through the verified phone-code flow. Read back on `GET /identity/me` as
 * `user.preferredName`.
 *
 *   PATCH /identity/me/profile   idempotent; `preferredName: null` (or blank) clears it
 *   PATCH /identity/me/avatar    idempotent; `avatar: null` goes back to the default character
 *
 * The avatar is the member's character (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"): a small object of
 * preset ids checked by `parseAvatarConfig(…, "member")` in `@academorix/domain` before the write
 * (members choose look, face, skin, hair and the adult parts; never an outfit, a background or
 * free text). Read back on `GET /identity/me` as `user.avatar`. The first set's face id
 * (`avatarChoice`, migration 24) is cleared on the first save and read as parts until then.
 */

export const PREFERRED_NAME_MAX = 60;

// Control, zero-width and bidi-override characters: invisible, or they reorder what others see.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;

/** Trimmed, single-spaced; null when blank. Throws on hidden characters or an over-long name. */
export function cleanPreferredName(v: string | null): string | null {
  const raw = v ?? "";
  if (HIDDEN.test(raw.replace(/[\t\n\r]/g, " ")))
    throw coded.invalidArgument(
      "identity_preferred_name_has_characters_that_cannot",
      "Preferred name has characters that can't be shown",
    );
  const s = raw.replace(/\s+/g, " ").trim();
  if (!s) return null;
  if ([...s].length > PREFERRED_NAME_MAX)
    throw coded.invalidArgument(
      "identity_preferred_name_is_at_most_characters",
      `Preferred name is at most ${PREFERRED_NAME_MAX} characters`,
    );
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
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/identity/me/profile" },
  async (req: SaveMyProfileRequest): Promise<MyProfileResponse> =>
    guard(async () => {
      const a = caller();
      // Checked before any write, so a refusal changes nothing.
      const preferredName = cleanPreferredName(req.preferredName);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `saveMyProfile:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          await db.exec`
            UPDATE "user" SET "preferredName" = ${preferredName}, "updatedAt" = now()
            WHERE id = ${fromPublicId("user", a.userID)}`;
          return { preferredName };
        },
      );
    }),
);

/** The member's choices when every value is on the allow-list, null to clear. Throws otherwise. */
export function cleanAvatar(v: unknown): AvatarConfigWire | null {
  const parsed = parseAvatarConfig(v, "member");
  if (!parsed.ok) throw coded.invalidArgument("identity_invalid_argument", parsed.reason);
  return avatarConfigWire(parsed.config);
}

/** What a client may send: every key optional; the values are checked against the allow-list. */
export interface MemberAvatarInput {
  style?: string | null;
  head?: string | null;
  skin?: string | null;
  hair?: string | null;
  expression?: string | null;
  extras?: string[] | null;
}

export interface MemberAvatarWire {
  style: string | null;
  head: string | null;
  skin: string | null;
  hair: string | null;
  expression: string | null;
  background: string | null;
  extras: string[];
}

export interface SaveMyAvatarRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The member's choices; null goes back to the character picked from their id. */
  avatar: MemberAvatarInput | null;
}

export interface MyAvatarResponse {
  avatar: MemberAvatarWire | null;
}

/** `PATCH /identity/me/avatar` */
export const saveMyAvatar = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/identity/me/avatar" },
  async (req: SaveMyAvatarRequest): Promise<MyAvatarResponse> =>
    guard(async () => {
      const a = caller();
      // Checked before any write, so a refusal changes nothing.
      // The API keeps only the parts it knows, so a request made only of unknown fields (a
      // `photo`, a `name`) arrives as {}. That is refused, never read as a reset (null resets).
      if (req.avatar && typeof req.avatar === "object" && Object.keys(req.avatar).length === 0)
        throw coded.invalidArgument(
          "identity_choose_at_least_one_part_or_reset",
          "Choose at least one part, or reset the avatar",
        );
      const avatar = cleanAvatar(req.avatar);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `saveMyAvatar:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          // Bound as text and parsed by Postgres: a string bound straight to a jsonb parameter is
          // stored as a JSON string, which the column's shape check (an object) refuses.
          const json = avatar ? JSON.stringify(avatar) : null;
          await db.exec`
            UPDATE "user"
               SET "avatar" = ${json}::text::jsonb, "avatarChoice" = NULL, "updatedAt" = now()
             WHERE id = ${fromPublicId("user", a.userID)}`;
          return { avatar };
        },
      );
    }),
);
