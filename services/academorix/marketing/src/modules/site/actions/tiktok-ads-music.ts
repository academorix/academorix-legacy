/**
 * @file The TikTok advert music rule (ACA-2923, CTO ruling 30 Nov): a TikTok advert's music comes
 * from TikTok's Commercial Music Library and from nowhere else.
 *
 * The TikTok connector sends a one-picture photo carousel with music, because the media library
 * holds pictures only. The music is the one part an academy could fill with something it has no
 * licence to advertise with (a trending sound, a song it uploaded, a link). This module is the only
 * place that writes TikTok's `music_id` into a creative payload, and it writes it only for a track
 * the server itself found in the Commercial Music Library. Anything else is refused.
 *
 * The TikTok channel stays off: it is listed as Coming in the console (ACA-2846) and has no send
 * path or flag yet. A sandbox check of the carousel format comes before any flag is turned on.
 *
 * Pure: no Encore runtime, no network. An endpoint maps a refusal to `invalid_argument` with the
 * refusal's code; it never sends the creative.
 */

/** The library value the server writes on a track it found in the Commercial Music Library. */
export type TikTokMusicLibrary = "commercial_music_library";

/** The one library a TikTok advert's music may come from. */
export const TIKTOK_MUSIC_LIBRARY: TikTokMusicLibrary = "commercial_music_library";

/**
 * A track picked for a TikTok advert, as the server's own Commercial Music Library lookup
 * returned it. A client's word is never enough: `library` is set by that lookup, never copied
 * from a request.
 */
export interface TikTokMusicChoice {
  /** TikTok's id for the track (digits only). */
  musicId: string;
  /** Where the server found the track. Only the Commercial Music Library is accepted. */
  library: string;
}

/** Why a track was refused. */
export type TikTokMusicRefusal =
  | "music_missing"
  | "music_not_commercial_library"
  | "music_id_malformed"
  | "music_extra_source";

/** The answer of {@link checkTikTokMusic}. */
export type TikTokMusicCheck =
  | { ok: true; musicId: string }
  | { ok: false; refusal: TikTokMusicRefusal };

/** The music part of a TikTok carousel creative: the track id only, never a file or a link. */
export interface TikTokCarouselMusic {
  music_id: string;
}

/** TikTok track ids are digits; 32 is far above any id TikTok has issued. */
const MUSIC_ID = /^[0-9]{1,32}$/;

/** The only keys a choice may carry. Any other key (a URL, a file, an upload id) is refused. */
const CHOICE_KEYS: readonly string[] = ["musicId", "library"];

/**
 * Checks a track for a TikTok advert. Accepts only a track from the Commercial Music Library with
 * a well-formed TikTok id, and nothing beside it.
 *
 * @param choice - The track as the server's lookup returned it; `null` or `undefined` when none.
 * @returns `ok` with the track id, or the refusal.
 */
export function checkTikTokMusic(choice: unknown): TikTokMusicCheck {
  if (choice === null || choice === undefined || typeof choice !== "object") {
    return { ok: false, refusal: "music_missing" };
  }
  const keys = Object.keys(choice);
  if (keys.some((k) => !CHOICE_KEYS.includes(k))) {
    return { ok: false, refusal: "music_extra_source" };
  }
  const { musicId, library } = choice as Partial<TikTokMusicChoice>;
  if (library !== TIKTOK_MUSIC_LIBRARY) {
    return { ok: false, refusal: "music_not_commercial_library" };
  }
  if (typeof musicId !== "string" || !MUSIC_ID.test(musicId)) {
    return { ok: false, refusal: "music_id_malformed" };
  }
  return { ok: true, musicId };
}

/** Thrown by {@link tiktokCarouselMusic} for a track that is not from the library. */
export class TikTokMusicRefused extends Error {
  /** The refusal, sent to the client as the `invalid_argument` code. */
  readonly refusal: TikTokMusicRefusal;

  /**
   * @param refusal - Why the track was refused.
   */
  constructor(refusal: TikTokMusicRefusal) {
    super(`TikTok adverts use music from TikTok's Commercial Music Library only (${refusal}).`);
    this.name = "TikTokMusicRefused";
    this.refusal = refusal;
  }
}

/**
 * Builds the music part of a TikTok carousel creative. The only writer of `music_id` in this
 * service (checked by `tiktok-ads-music.test.ts`).
 *
 * @param choice - The track as the server's Commercial Music Library lookup returned it.
 * @returns `{ music_id }` for the creative.
 * @throws {TikTokMusicRefused} When the track is missing, not from the library, malformed or
 *   carries any other source.
 */
export function tiktokCarouselMusic(choice: unknown): TikTokCarouselMusic {
  const check = checkTikTokMusic(choice);
  if (!check.ok) throw new TikTokMusicRefused(check.refusal);
  return { music_id: check.musicId };
}
