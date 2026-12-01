import { defaultCastId, shippedCastOf, type CastId, type PersonKind } from "@academorix/ui/person";

/*
 * The pure half of the phone's `PersonAvatar` (CTO ruling (a), 28 Nov; apps/academorix/help/src/internal/standards/ui.md "J
 * PersonAvatar"): which picture of a person is drawn, read from the same rules as the web part
 * (`@academorix/ui/person` `avatarSource`). A PERSON NEVER GETS INITIALS.
 */

/** A picture the app resolved itself: a Metro asset id (a bundled image is a number) or a URL. */
export type PictureSource = number | string;

export type PersonPicture =
  /** The person's consented, chosen photo. */
  | { kind: "photo"; source: string }
  /** A picked library character's picture (the brand pack's crop, `pictureUrl`). */
  | { kind: "picture"; source: PictureSource }
  /** A cast head the app ships: the pick's own when the cast has it, else the person's default. */
  | { kind: "cast"; id: CastId };

/**
 * What is drawn, first that applies and has not failed to load: the photo (never a guardian's),
 * else the picked character's picture from the brand pack (`pictureUrl`), else the pick's cast head
 * when the cast ships it, else the person's default cast head from their PUBLIC id. No pick, the
 * picker's "default" preview (null), a pack that is not in the app and a picture that fails all end
 * on a cast head, the same one on every screen; never letters.
 */
export function personPicture(input: {
  kind: PersonKind;
  /** The person's public id (`ath_…`, `usr_…`): picks their default cast character. Never a name. */
  publicId: string;
  /** A picked library character (`avatar.character`, "zayd"), or null for none. */
  character?: string | null;
  /** The picked character's picture the app resolved itself (the brand pack's crop). */
  pictureUrl?: PictureSource | null;
  /** A consented, chosen photo: an athlete's or a staff member's, never a guardian's. */
  photoUrl?: string | null;
  /** Sources that failed to load on this screen. */
  failed?: readonly PictureSource[];
}): PersonPicture {
  const failed = input.failed ?? [];
  const photo = input.kind === "guardian" ? null : input.photoUrl || null;
  if (photo !== null && !failed.includes(photo)) return { kind: "photo", source: photo };
  const picture = input.pictureUrl ?? null;
  if (picture !== null && picture !== "" && !failed.includes(picture))
    return { kind: "picture", source: picture };
  return { kind: "cast", id: shippedCastOf(input.character) ?? defaultCastId(input.publicId) };
}
