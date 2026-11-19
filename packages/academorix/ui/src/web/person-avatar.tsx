import { Check } from "@gravity-ui/icons";

import {
  avatarSource,
  initialsOf,
  PERSON_SIZES,
  type PersonKind,
  type PersonSize,
} from "./person-avatar-model";

/*
 * PersonAvatar (owner J, 19 Nov; ui.md "Avatars"): the one picture of a person on the web. An athlete
 * is the 3D head of the cast, a guardian a neutral initials chip, a staff member the approved
 * official photo or the chip until there is one. Round, one edge, five sizes (24 / 32 / 40 / 56 / 80).
 * The name is the accessible name (an image has it as `alt`, a chip as `aria-label`); the verified
 * mark carries the caller's own words. Nothing is drawn per person: there is no colour or avatar to
 * pick, and a photo is never guessed from a name. All of it is `parts.css`.
 */
export function PersonAvatar({
  kind,
  name,
  size = "md",
  castId,
  photoUrl,
  base,
  verified = false,
  verifiedLabel,
  className,
}: {
  kind: PersonKind;
  /** The person's name: the accessible name. */
  name: string;
  size?: PersonSize;
  /** An athlete's cast id (`char-zayd`). */
  castId?: string | null;
  /** A staff member's approved official photo (a signed URL the app was handed). */
  photoUrl?: string | null;
  /** Where the cast images are served from (default `/cast`). */
  base?: string;
  /** The official photo is approved: a small mark in the corner. Needs `verifiedLabel`. */
  verified?: boolean;
  /** The words for the mark ("Official photo, approved"). */
  verifiedLabel?: string;
  className?: string;
}) {
  const source = avatarSource({ kind, castId, photoUrl, base });
  const px = PERSON_SIZES[size];
  return (
    <span
      className={["person-avatar", className].filter(Boolean).join(" ")}
      data-kind={kind}
      data-size={size}
      style={{ inlineSize: px, blockSize: px }}
    >
      {source.type === "image" ? (
        <img
          alt={name}
          className="person-avatar__image"
          decoding="async"
          height={px}
          loading="lazy"
          src={source.src}
          width={px}
        />
      ) : (
        <span aria-label={name} className="person-avatar__chip" role="img">
          <span aria-hidden>{initialsOf(name)}</span>
        </span>
      )}
      {verified && verifiedLabel ? (
        <span className="person-avatar__verified" role="img" aria-label={verifiedLabel}>
          <Check aria-hidden className="person-avatar__verified-icon" />
        </span>
      ) : null}
    </span>
  );
}
