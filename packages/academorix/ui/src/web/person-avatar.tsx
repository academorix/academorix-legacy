import { Check } from "@gravity-ui/icons";
import { useState } from "react";

import {
  avatarSource,
  PERSON_SIZES,
  type PersonKind,
  type PersonSize,
} from "./person-avatar-model";

/*
 * PersonAvatar (owner J, 19 Nov; CTO, 27 Nov: a person never gets an initials tile; ui.md "J
 * PersonAvatar"): the one picture of a person on the web. A consented, chosen photo (an athlete's
 * where the screen may show it, a staff member's approved official photo), else the cast character
 * they picked, else their default cast character from their PUBLIC id (`../person`), the same on
 * every screen. Never initials: a picture that fails falls back to the default head, and if that
 * fails the plain ground shows. Round, one edge, five sizes (24 / 32 / 40 / 56 / 80), a size in
 * px, or `auto` (the box takes its size from `className`, `size-8`). The name is the accessible
 * name (`alt` on the image, `aria-label` on the ground); the verified mark carries the caller's own
 * words and shows only on the photo. Nothing is coloured per person. The look is
 * `person-avatar.css`.
 */
export function PersonAvatar({
  kind,
  name,
  publicId,
  size = "md",
  castId,
  pictureUrl,
  photoUrl,
  base,
  verified = false,
  verifiedLabel,
  decorative = false,
  onPhotoError,
  className,
}: {
  kind: PersonKind;
  /** The person's name: the accessible name. Never drawn, never hashed. */
  name: string;
  /** The person's public id (`ath_…`, `usr_…`): picks their default cast character. */
  publicId: string;
  /** A size step, the box in px where a row needs another one, or `auto` (sized by `className`). */
  size?: PersonSize | number | "auto";
  /** A picked cast character's file stem (`char-zayd`). */
  castId?: string | null;
  /** A picked character's picture the app resolved itself (the brand pack's crop). */
  pictureUrl?: string | null;
  /** A consented, chosen photo (an athlete's, or a staff member's approved official photo, a signed URL). */
  photoUrl?: string | null;
  /** Where the cast images are served from (default `/cast`). */
  base?: string;
  /** The official photo is approved: a small mark in the corner. Needs `verifiedLabel`. */
  verified?: boolean;
  /** The words for the mark ("Official photo, approved"). */
  verifiedLabel?: string;
  /** Hide it from assistive tech where the name is already beside it in a labelled control. */
  decorative?: boolean;
  /** The photo failed to load (the default head shows instead): a caller's own mark can go. */
  onPhotoError?: () => void;
  className?: string;
}) {
  const picture = avatarSource({ kind, publicId, castId, pictureUrl, photoUrl, base });
  const [failed, setFailed] = useState<readonly string[]>([]);
  const src = [picture.src, picture.fallback].find((s) => s && !failed.includes(s)) ?? null;
  const px = size === "auto" ? undefined : typeof size === "number" ? size : PERSON_SIZES[size];
  const marked = verified && verifiedLabel && picture.isPhoto && src === picture.src;
  return (
    <span
      aria-hidden={decorative || undefined}
      className={["person-avatar", className].filter(Boolean).join(" ")}
      data-kind={kind}
      data-size={typeof size === "number" || size === "auto" ? undefined : size}
      style={px === undefined ? undefined : { inlineSize: px, blockSize: px }}
    >
      {src ? (
        <img
          alt={decorative ? "" : name}
          className="person-avatar__image"
          decoding="async"
          height={px}
          loading="lazy"
          onError={() => {
            setFailed((f) => [...f, src]);
            if (src === picture.src && picture.isPhoto) onPhotoError?.();
          }}
          src={src}
          width={px}
        />
      ) : (
        <span
          aria-label={decorative ? undefined : name}
          className="person-avatar__ground"
          role={decorative ? undefined : "img"}
        />
      )}
      {marked ? (
        <span className="person-avatar__verified" role="img" aria-label={verifiedLabel}>
          <Check aria-hidden className="person-avatar__verified-icon" />
        </span>
      ) : null}
    </span>
  );
}
