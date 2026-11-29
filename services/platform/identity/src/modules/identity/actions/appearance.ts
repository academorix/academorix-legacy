import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { settings } from "~encore/clients";

import { caller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { appearanceRules } from "../functions/settings";

/*
 * A member's Appearance Preference (spec 043, requirement 8): mode, colour preset and text
 * size. Personal — stored per user, not per academy (the academy's mode lock is applied when
 * the theme is computed). Every read and write is the caller's own: there is no user id in the
 * request. Saved server-side and on the device, so a new device inherits it on sign-in (8.7).
 * `GET /me/config` carries the same object as `appearance`.
 *
 *   GET   /identity/me/appearance   null until the member first saves one
 *   PATCH /identity/me/appearance   idempotent partial update
 *
 * Storage (spec 049): the user-scope settings keys `appearance.mode | .preset | .textSize`
 * (declared in ./settings.ts), written through `settings.putValue` as the caller. A member's
 * former `user_preferences` row is moved into those keys on their first read, then deleted —
 * the copy is idempotent (an equal value is left alone), so two racing reads move it once.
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

const FIELDS = ["mode", "preset", "textSize"] as const;
type Field = (typeof FIELDS)[number];
const KEY: Record<Field, string> = {
  mode: "appearance.mode",
  preset: "appearance.preset",
  textSize: "appearance.textSize",
};

/** Copy the caller's former `user_preferences` row into Setting Values, then drop it. */
async function moveLegacyRow(userId: string): Promise<void> {
  const uid = fromPublicId("user", userId);
  const row = await db.queryRow<{ mode: string; preset: string; text_size: string }>`
    SELECT mode, preset, text_size FROM user_preferences WHERE user_id = ${uid}`;
  if (!row) return;
  const values: Record<Field, string> = {
    mode: row.mode,
    preset: row.preset,
    textSize: row.text_size,
  };
  await settings.importLegacyOverrides({
    rows: FIELDS.map((f) => ({ layer: "user" as const, userId, key: KEY[f], value: values[f] })),
    actor: userId,
  });
  await db.exec`DELETE FROM user_preferences WHERE user_id = ${uid}`;
}

async function readAppearance(userId: string): Promise<UserAppearanceWire | null> {
  await moveLegacyRow(userId);
  const { entries } = await settings.userValuesInternal({ keys: FIELDS.map((f) => KEY[f]) });
  if (!entries.some((e) => e.stored)) return null;
  const at = (f: Field) => entries.find((e) => e.key === KEY[f])!;
  return {
    mode: String(at("mode").value),
    preset: String(at("preset").value),
    textSize: String(at("textSize").value),
    updatedAt: entries
      .map((e) => e.updatedAt ?? "")
      .sort()
      .at(-1)!,
  };
}

/** `GET /identity/me/appearance` */
export const myAppearance = api(
  { expose: true, auth: true, method: "GET", path: "/identity/me/appearance" },
  async (): Promise<MyAppearanceResponse> =>
    guard(async () => ({ appearance: await readAppearance(caller().userID) })),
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
      const changed = FIELDS.filter((f) => req[f] !== undefined);
      // All checked before any write, so a refusal changes nothing.
      for (const f of changed) {
        const why = appearanceRules[f](req[f]);
        if (why) throw coded.invalidArgument("identity_invalid_argument", why);
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `saveMyAppearance:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          await moveLegacyRow(a.userID);
          // settings dedupes per (author, key, scope, Idempotency-Key): a retry after a partial
          // failure replays the keys already written and writes the rest.
          for (const f of changed)
            await settings.putValue({
              idempotencyKey: req.idempotencyKey,
              scope: "user",
              key: KEY[f],
              value: req[f],
            });
          return { appearance: await readAppearance(a.userID) };
        },
      );
    }),
);
