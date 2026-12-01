import { validateReaction } from "../messaging/chat";

/*
 * The academy's crest as a reaction (L4, ACA-1840). Next to the emoji, a member may react with
 * their own academy's crest in its Community (posts, comments, live sessions) and under a message,
 * the way a Slack workspace adds its logo as a custom emoji.
 *
 * The crest is the logo the academy already set in its brand settings (the theme's light logo,
 * else its dark one). Only an uploaded logo (`fil_…`, a `brand_logo` file attached to the academy)
 * counts: an https logo from a brand import has no file in the private bucket and is never handed
 * out by its outside address. There is no new upload path.
 *
 * A reaction row stores the token `:crest:`, never an image or an address. Which crest it shows is
 * decided when it is read: the reader's own academy (the session's tenant), whose logo is signed
 * from the private `care-files` bucket as its derived 256 px copy for five minutes. A row can
 * never name another academy's crest, so no academy's logo appears in another's community.
 *
 * Behind the capability flag `comms.crestReaction` (off everywhere). The server stays the
 * authority: it accepts `:crest:` only while the flag is on and the academy has a crest; taking a
 * crest reaction back always works. This module holds the rule the services and clients share.
 */

/** The token a crest reaction is stored and sent as (in place of an emoji). */
export const CREST_REACTION = ":crest:";

/** Where the crest reaction shows. */
export type CrestReactionSurface = "community" | "messaging";

/** The refusal when the academy has no crest to react with (no uploaded logo, or not ready yet). */
export const CREST_REACTION_UNAVAILABLE =
  "Your academy's crest isn't available as a reaction yet. Add an uploaded logo in the brand settings first.";

/** Whether `v` is the crest token (surrounding spaces ignored, as a reaction is trimmed). */
export const isCrestReaction = (v: unknown): boolean =>
  typeof v === "string" && v.trim() === CREST_REACTION;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isFileRef = (v: unknown): v is string =>
  typeof v === "string" && /^fil_[A-Za-z0-9_-]+$/.test(v);

/**
 * The crest's file ref in a stored academy theme: the light logo, else the dark one, and only an
 * uploaded file (`fil_…`). An https logo, no logo or no theme: null (pure).
 */
export function crestFileRef(theme: unknown): string | null {
  if (!isRecord(theme)) return null;
  const logo = theme["logo"];
  if (!isRecord(logo)) return null;
  const light = logo["light"];
  const dark = logo["dark"];
  // The light logo is the crest when there is one at all, as the shell shows it first; a dark
  // logo stands in only when no light logo is set.
  const pick = typeof light === "string" && light !== "" ? light : dark;
  return isFileRef(pick) ? pick : null;
}

/** The crest image a member's client draws: a signed, short-lived address, never a public one. */
export interface AcademyCrestImage {
  /** The brand logo's file id (`fil_…`). */
  fileId: string;
  /** A signed URL to the logo's derived 256 px copy in the private bucket. */
  url: string;
  /** When `url` stops working (ISO); read the view again after it. */
  expiresAt: string;
}

/** `GET /community/crest-reaction` and `GET /messages/crest-reaction`. */
export interface CrestReactionView {
  surface: CrestReactionSurface;
  /** The token to send as the reaction's emoji, and to recognise in reaction summaries. */
  token: string;
  /** The academy has a crest to react with now. */
  available: boolean;
  /** The crest image while available, else null. */
  crest: AcademyCrestImage | null;
}

/** The view for the caller's academy (pure). */
export function crestReactionView(
  surface: CrestReactionSurface,
  crest: AcademyCrestImage | null,
): CrestReactionView {
  return { surface, token: CREST_REACTION, available: crest !== null, crest };
}

/**
 * Why `emoji` can't be added as a reaction, or null: the crest token only while the academy's
 * crest is available, anything else one emoji as before (pure).
 */
export function reactionAddError(emoji: string, crestAvailable: boolean): string | null {
  if (isCrestReaction(emoji)) return crestAvailable ? null : CREST_REACTION_UNAVAILABLE;
  return validateReaction(emoji);
}

/**
 * The reaction summaries a client shows: a crest summary only while the academy's crest is
 * available to draw it, every emoji summary as it came (pure).
 */
export function crestShownReactions<T extends { emoji: string }>(
  summaries: readonly T[],
  crestAvailable: boolean,
): T[] {
  return summaries.filter((s) => crestAvailable || !isCrestReaction(s.emoji));
}

/** What resolving the crest needs; each service passes its own reads for the session's academy. */
export interface AcademyCrestReads {
  /** The session academy's stored theme (null when it has none). */
  themeOf: () => Promise<unknown>;
  /** A signed crest image for the academy's own `brand_logo` file, or null when it isn't one. */
  sign: (fileId: string) => Promise<AcademyCrestImage | null>;
}

/**
 * The session academy's crest image, or null: its theme names an uploaded logo and the files
 * service signs that very file as the academy's own clean logo. An answer for any other file is
 * not the crest and is dropped.
 */
export async function resolveAcademyCrest(
  reads: AcademyCrestReads,
): Promise<AcademyCrestImage | null> {
  const ref = crestFileRef(await reads.themeOf());
  if (ref === null) return null;
  const crest = await reads.sign(ref);
  return crest !== null && crest.fileId === ref ? crest : null;
}
