import { fromPublicId } from "@academorix/db";
import { DEFAULT_APPEARANCE, MODE_PREFERENCES, TEXT_SIZES } from "@academorix/theming";
import { VENDORED_PRESETS } from "@academorix/theming/presets";
import { api, APIError, type Header } from "encore.dev/api";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { db } from "./db";

/*
 * A member's Appearance Preference (spec 043, requirement 8): mode, colour preset and text
 * size. Personal — stored per user, not per academy (the academy's mode lock is applied when
 * the theme is computed). Every read and write is the caller's own row: there is no user id
 * in the request. Saved here and on the device, so a new device inherits it on sign-in (8.7).
 *
 *   GET   /identity/me/appearance   null until the member first saves one
 *   PATCH /identity/me/appearance   idempotent upsert
 *
 * INTEGRATION(049): becomes the user-scope settings keys appearance.mode / .preset / .textSize.
 * INTEGRATION(042): `GET /me/config` carries the same object as `appearance`.
 */

export interface UserAppearanceWire {
  /** light | dark | system */
  mode: string;
  /** `academy` or a Colour Preset's Product Name */
  preset: string;
  /** sm | md | lg | xl */
  textSize: string;
  updatedAt: string;
}

export interface MyAppearanceResponse {
  appearance: UserAppearanceWire | null;
}

const PRESETS = new Set(["academy", ...VENDORED_PRESETS.map((p) => p.id)]);

type Row = { mode: string; preset: string; text_size: string; updated_at: Date };
const toWire = (r: Row): UserAppearanceWire => ({
  mode: r.mode,
  preset: r.preset,
  textSize: r.text_size,
  updatedAt: r.updated_at.toISOString(),
});

/** `GET /identity/me/appearance` */
export const myAppearance = api(
  { expose: true, auth: true, method: "GET", path: "/identity/me/appearance" },
  async (): Promise<MyAppearanceResponse> =>
    guard(async () => {
      const a = caller();
      const row = await db.queryRow<Row>`
        SELECT mode, preset, text_size, updated_at FROM user_preferences
         WHERE user_id = ${fromPublicId("user", a.userID)}`;
      return { appearance: row ? toWire(row) : null };
    }),
);

export interface SaveAppearanceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  mode?: string;
  preset?: string;
  textSize?: string;
}

/** `PATCH /identity/me/appearance` — partial update; missing fields keep their stored value. */
export const saveMyAppearance = api(
  { expose: true, auth: true, method: "PATCH", path: "/identity/me/appearance" },
  async (req: SaveAppearanceRequest): Promise<MyAppearanceResponse> =>
    guard(async () => {
      const a = caller();
      if (req.mode !== undefined && !(MODE_PREFERENCES as readonly string[]).includes(req.mode))
        throw APIError.invalidArgument("mode is light | dark | system");
      if (req.preset !== undefined && !PRESETS.has(req.preset))
        throw APIError.invalidArgument("unknown colour preset");
      if (req.textSize !== undefined && !(TEXT_SIZES as readonly string[]).includes(req.textSize))
        throw APIError.invalidArgument("textSize is sm | md | lg | xl");
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `saveMyAppearance:${a.userID}`, key: req.idempotencyKey },
        async () => {
          const uid = fromPublicId("user", a.userID);
          const row = await db.queryRow<Row>`
            INSERT INTO user_preferences (user_id, mode, preset, text_size, updated_at)
            VALUES (${uid}, ${req.mode ?? DEFAULT_APPEARANCE.mode}, ${req.preset ?? DEFAULT_APPEARANCE.preset},
                    ${req.textSize ?? DEFAULT_APPEARANCE.textSize}, now())
            ON CONFLICT (user_id) DO UPDATE SET
              mode = COALESCE(${req.mode ?? null}, user_preferences.mode),
              preset = COALESCE(${req.preset ?? null}, user_preferences.preset),
              text_size = COALESCE(${req.textSize ?? null}, user_preferences.text_size),
              updated_at = now()
            RETURNING mode, preset, text_size, updated_at`;
          return { appearance: row ? toWire(row) : null };
        },
      );
    }),
);
