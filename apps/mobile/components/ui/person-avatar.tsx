import { defaultCastId, shippedCastOf, type PersonKind } from "@academorix/ui/person";
import { useState } from "react";
import { View } from "react-native";

import { cachedImageSource } from "@/lib/image-cache";

import { CAST_HEADS } from "./cast-heads";
import { Image } from "./styled";

/**
 * PersonAvatar on the phone (CTO, 27 Nov; docs/standards/ui.md "J PersonAvatar"): the native twin
 * of `@academorix/ui/web`'s, reading the same rules (`@academorix/ui/person`). A PERSON NEVER GETS
 * INITIALS. A consented, chosen photo (an athlete's where the screen may show one, a staff member's
 * approved official photo) else the cast character they picked, else their default cast character
 * from their PUBLIC id, the same on every screen and after every reload. A photo that fails falls
 * back to the default head. Round, one edge; the person's name is the accessible name.
 */
export function PersonAvatar({
  kind,
  name,
  publicId,
  size,
  className,
  character,
  photoUrl,
  photoCachePolicy,
  decorative = false,
  onPhotoLoaded,
}: {
  kind: PersonKind;
  /** The person's name: the accessible name. Never drawn, never hashed. */
  name: string;
  /** The person's public id (`ath_…`, `usr_…`): picks their default cast character. */
  publicId: string;
  /** The box in points; or leave it out and size the box with `className` (`size-10`). */
  size?: number;
  /** Uniwind classes for the box (its size where `size` is not given). */
  className?: string;
  /** A picked library character (`avatar.character`, "zayd"): its head when the app ships it. */
  character?: string | null;
  /** A consented, chosen photo: an athlete's or a staff member's, never a guardian's. */
  photoUrl?: string | null;
  /** `memory` keeps the photo out of the disk cache (staff official photos, a child's photo). */
  photoCachePolicy?: "memory";
  /** Pass when it sits inside a labelled avatar or row. */
  decorative?: boolean;
  /** The photo has loaded (true) or failed (false): the verified mark follows it. */
  onPhotoLoaded?: (loaded: boolean) => void;
}) {
  const [photoFailed, setPhotoFailed] = useState<string | null>(null);
  const photo = kind !== "guardian" && photoUrl && photoUrl !== photoFailed ? photoUrl : null;
  const head = shippedCastOf(character) ?? defaultCastId(publicId);
  return (
    <View
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={decorative ? undefined : name}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
      className={`overflow-hidden rounded-full border border-border bg-surface-secondary ${className ?? ""}`}
      style={size === undefined ? undefined : { width: size, height: size }}
    >
      {photo ? (
        <Image
          className="size-full"
          contentFit="cover"
          source={cachedImageSource(photo)}
          cachePolicy={photoCachePolicy}
          onLoad={() => onPhotoLoaded?.(true)}
          onError={() => {
            setPhotoFailed(photo);
            onPhotoLoaded?.(false);
          }}
        />
      ) : (
        <Image className="size-full" contentFit="cover" source={CAST_HEADS[head]} />
      )}
    </View>
  );
}
