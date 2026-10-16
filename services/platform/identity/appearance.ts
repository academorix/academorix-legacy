import { fromPublicId } from "@academorix/db";
import { DEFAULT_APPEARANCE, MODE_PREFERENCES, TEXT_SIZES } from "@academorix/theming";
import { VENDORED_PRESETS } from "@academorix/theming/presets";
import { api, APIError, type Header } from "encore.dev/api";
import { settings } from "~encore/clients";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { db } from "./db";

/*
 * A member's Appearance Preference (spec 043, requirement 8): mode, colour preset and text
 * size. Personal — stored per user, not per academy (the academy's mode lock is applied when
 * the theme is computed). Every read and write is the caller's own: there is no user id in the
 * request. Saved here and on the device, so a new device inherits it on sign-in (8.7).
 *
 *   GET   /identity/me/appearance   null until the member first saves one
 *   PATCH /identity/me/appearance   idempotent, partial update
 *
 * Storage (spec 049, task 9): the user-scope keys `appearance.mode`, `appearance.preset` and
 * `appearance.textSize` of the Settings Service (./settings.ts). Reads and writes run as the
 * member (their AuthData travels with each call), so the framework's own rules apply: only the
 * caller's value, one history row, one audit event, `settings-changed`. The pre-049
 * `user_preferences` row is copied into the keys on the member's first read and deleted.
 * `GET /me/config` carries the same object as `appearance`.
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

const FIELDS = ["mode", "preset", "textSize"] as const;
type Field = (typeof FIELDS)[number];
const keyOf = (f: Field) => `appearance.${f}`;

/** The pre-049 row: copy what the Settings Service does not hold yet, then delete it. */
async function moveLegacyRow(userId: string, stored: ReadonlySet<Field>): Promise<boolean> {
  const uid = fromPublicId("user", userId);
  const row = await db.queryRow<{ mode: string; preset: string; text_size: string }>`
    SELECT mode, preset, text_size FROM user_preferences WHERE user_id = ${uid}`;
  if (!row) return false;
  const legacy: Record<Field, string> = {
    mode: row.mode,
    preset: row.preset,
    textSize: row.text_size,
  };
  const rows = FIELDS.filter((f) => !stored.has(f)).map((f) => ({
    layer: "user" as const,
    userId,
    key: keyOf(f),
    value: legacy[f],
  }));
  if (rows.length) await settings.importLegacyOverrides({ rows, actor: userId });
  await db.exec`DELETE FROM user_preferences WHERE user_id = ${uid}`;
  return true;
}

/** The caller's saved appearance (null when they never saved one). */
async function current(userId: string): Promise<UserAppearanceWire | null> {
  let { entries } = await settings.userValuesInternal({ prefix: "appearance." });
  const has = new Set(FIELDS.filter((f) => entries.some((e) => e.key === keyOf(f))));
  if (await moveLegacyRow(userId, has))
    entries = (await settings.userValuesInternal({ prefix: "appearance." })).entries;
  const stored = FIELDS.map((f) => entries.find((e) => e.key === keyOf(f)));
  if (stored.every((e) => !e)) return null;
  const pick = (f: Field, fallback: string) => {
    const v = stored[FIELDS.indexOf(f)]?.value;
    return typeof v === "string" ? v : fallback;
  };
  return {
    mode: pick("mode", DEFAULT_APPEARANCE.mode),
    preset: pick("preset", DEFAULT_APPEARANCE.preset),
    textSize: pick("textSize", DEFAULT_APPEARANCE.textSize),
    updatedAt: stored.flatMap((e) => (e ? [e.updatedAt] : [])).reduce((a, b) => (a > b ? a : b)),
  };
}

/** `GET /identity/me/appearance` */
export const myAppearance = api(
  { expose: true, auth: true, method: "GET", path: "/identity/me/appearance" },
  async (): Promise<MyAppearanceResponse> =>
    guard(async () => ({ appearance: await current(caller().userID) })),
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
          // Reading first brings a pre-049 row across, so a partial save never hides it.
          const saved = await current(a.userID);
          // A first save writes every field, so "saved" always means a complete appearance.
          const next: Record<Field, string> = {
            mode: req.mode ?? saved?.mode ?? DEFAULT_APPEARANCE.mode,
            preset: req.preset ?? saved?.preset ?? DEFAULT_APPEARANCE.preset,
            textSize: req.textSize ?? saved?.textSize ?? DEFAULT_APPEARANCE.textSize,
          };
          const asked: Record<Field, string | undefined> = {
            mode: req.mode,
            preset: req.preset,
            textSize: req.textSize,
          };
          for (const f of FIELDS) {
            if (saved && asked[f] === undefined) continue;
            await settings.putValue({
              idempotencyKey: `${req.idempotencyKey}:${f}`,
              scope: "user",
              key: keyOf(f),
              value: next[f],
            });
          }
          return { appearance: await current(a.userID) };
        },
      );
    }),
);
