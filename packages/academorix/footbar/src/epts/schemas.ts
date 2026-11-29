/**
 * zod schemas for every Footbar response we read. The published spec is loose
 * (`run_count`, `stop_and_go` and `acceleration` are strings; numbers can be
 * null or missing), so these coerce where the meaning is unambiguous and
 * tolerate unknown keys. Parsed types are what the rest of the package uses —
 * the generated `components` types are the raw reference.
 */
import { z } from "zod";

import { FootbarParseError } from "../client/errors";

/** A number that may arrive as a numeric string, "", null or be missing → number | null. */
const looseNumber = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === null || v === undefined) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const t = v.trim();
    if (t === "") return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  });
const count = looseNumber.transform((v) => (v === null ? 0 : Math.max(0, Math.round(v))));

export const matchTypeSchema = z.enum(["11", "ss", "tr", "ru"]);
export type FootbarMatchType = z.infer<typeof matchTypeSchema>;

export const positionSchema = z.enum([
  "gk",
  "rb",
  "cb",
  "lb",
  "rwb",
  "lwb",
  "cdm",
  "cm",
  "cam",
  "rm",
  "lm",
  "rw",
  "lw",
  "cf",
  "st",
]);

const location = z
  .object({ type: z.string().optional(), coordinates: z.array(z.number()).optional() })
  .passthrough()
  .nullable()
  .optional();

const tracker = z
  .object({
    tracker_mac: z.union([z.number(), z.string()]).nullable().optional(),
    tracker_name: z.string().nullable().optional(),
  })
  .passthrough()
  .nullable()
  .optional();

// --- OAuth --------------------------------------------------------------------------

export const tokenResponseSchema = z
  .object({
    access_token: z.string().min(1),
    refresh_token: z.string().min(1),
    expires_in: z.coerce.number().int().positive(),
    token_type: z.string(),
    scope: z.string(),
    user: z.object({ id: z.coerce.number().int() }).passthrough(),
  })
  .passthrough();
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

export const oauthErrorSchema = z
  .object({ error: z.string(), error_description: z.string().optional() })
  .passthrough();

// --- profile ------------------------------------------------------------------------

/**
 * Profile. We read only what we need to confirm the link (id, nickname, position,
 * foot); DOB / height / weight are deliberately dropped (data minimisation).
 */
export const profileSchema = z
  .object({
    user_id: z.number().int().nullable(),
    nickname: z.string().nullable().optional(),
    fav_foot: z.enum(["r", "l", "b", "n"]).nullable().optional(),
    fav_position: z.string().nullable().optional(),
    first_name: z.string().nullable().optional(),
    last_name: z.string().nullable().optional(),
  })
  .passthrough()
  .transform(({ user_id, nickname, fav_foot, fav_position, first_name, last_name }) => ({
    userId: user_id,
    nickname: nickname ?? null,
    favFoot: fav_foot ?? null,
    favPosition: fav_position ?? null,
    firstName: first_name ?? null,
    lastName: last_name ?? null,
  }));
export type FootbarProfile = z.infer<typeof profileSchema>;

// --- sessions -----------------------------------------------------------------------

const sessionBase = {
  id: z.number().int(),
  start_date: z.string(),
  stop_date: z.string(),
  title: z.string().default(""),
  location,
  match_type: matchTypeSchema.nullable().optional(),
  position: positionSchema.nullable().optional().catch(null),
  score_stars: looseNumber,
  tracker_data: tracker,
};

export const sessionListItemSchema = z.object(sessionBase).passthrough();
export type FootbarSessionListItem = z.infer<typeof sessionListItemSchema>;

export const sessionListPageSchema = z
  .object({
    count: z.number().int(),
    next: z.string().nullable(),
    previous: z.string().nullable(),
    results: z.array(sessionListItemSchema),
  })
  .passthrough();
export type FootbarSessionListPage = z.infer<typeof sessionListPageSchema>;

export const distanceSliceSchema = z
  .object({ index: z.string(), low: count, normal: count, high: count })
  .passthrough();

export const sessionDetailSchema = z
  .object({
    ...sessionBase,
    playing_time: looseNumber,
    distance: looseNumber,
    pass_count: count,
    shot_count: count,
    shot_speed: looseNumber,
    avg_shot_speed: looseNumber,
    dribble_count: count,
    time_with_ball: looseNumber,
    activity: looseNumber,
    time_running: looseNumber,
    /** String in the spec. */
    run_count: looseNumber,
    sprint_count: count,
    avg_sprint_speed: looseNumber,
    sprint_speed: looseNumber,
    hsr_plus: looseNumber,
    /** String in the spec. */
    stop_and_go: looseNumber,
    /** String in the spec: standardised time to 18 km/h (s). */
    acceleration: looseNumber,
    distance_5min: z.array(distanceSliceSchema).default([]),
  })
  .passthrough();
export type FootbarSessionDetail = z.infer<typeof sessionDetailSchema>;

// --- webhooks -----------------------------------------------------------------------

export const webhookBodySchema = z
  .object({
    object_type: z.enum(["user", "session"]),
    object_id: z.coerce.number().int(),
    aspect_type: z.enum(["create", "update", "destroy"]),
    updates: z.record(z.string(), z.unknown()).nullable().optional(),
    user_id: z.coerce.number().int(),
    event_time: z.string().min(1),
  })
  .passthrough();

// --- helpers ------------------------------------------------------------------------

/** Parse or throw a {@link FootbarParseError} naming what was being read. */
export function parseWith<S extends z.ZodType>(
  schema: S,
  value: unknown,
  what: string,
): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success)
    throw new FootbarParseError(
      what,
      r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    );
  return r.data;
}
