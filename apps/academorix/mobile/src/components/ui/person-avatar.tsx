import type { PersonKind } from "@academorix/ui/person";
import { useState } from "react";
import { View } from "react-native";

import { cachedImageSource } from "@/src/functions/image-cache.function";
import { personPicture, type PictureSource } from "@/src/functions/person-picture.function";

import { CAST_HEADS } from "./cast-heads";
import { Image } from "./styled";

/**
 * PersonAvatar on the phone (CTO, 27 Nov; CTO ruling (a), 28 Nov; apps/academorix/docs/src/internal/standards/ui.md "J
 * PersonAvatar"): the native twin of `@academorix/ui/web`'s, reading the same rules
 * (`@academorix/ui/person`, here through `src/functions/person-picture.function.ts`). A PERSON NEVER GETS INITIALS. A
 * consented, chosen photo (an athlete's where the screen may show one, a staff member's approved
 * official photo), else the library character they picked, drawn from the brand pack's picture
 * (`pictureUrl`), else that pick's cast head when the cast ships it, else their default cast
 * character from their PUBLIC id, the same on every screen and after every reload. A picture that
 * fails falls to the next one, down to the default head. Round, one edge; the person's name is the
 * accessible name.
 */
export function PersonAvatar({
  kind,
  name,
  publicId,
  size,
  className,
  character,
  pictureUrl,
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
  /** A picked library character (`avatar.character`, "zayd"): its cast head when the app ships it. */
  character?: string | null;
  /**
   * The picked character's picture the app resolved itself: the brand pack's crop
   * (`characterImage`, a Metro asset id), as the shared model's `pictureUrl`. Null without a pick
   * or while the pack is not in the app.
   */
  pictureUrl?: PictureSource | null;
  /** A consented, chosen photo: an athlete's or a staff member's, never a guardian's. */
  photoUrl?: string | null;
  /** `memory` keeps the photo out of the disk cache (staff official photos, a child's photo). */
  photoCachePolicy?: "memory";
  /** Pass when it sits inside a labelled avatar or row. */
  decorative?: boolean;
  /** The photo has loaded (true) or failed (false): the verified mark follows it. */
  onPhotoLoaded?: (loaded: boolean) => void;
}) {
  const [failed, setFailed] = useState<readonly PictureSource[]>([]);
  const picture = personPicture({ kind, publicId, character, pictureUrl, photoUrl, failed });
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
      {picture.kind === "photo" ? (
        <Image
          key="photo"
          className="size-full"
          contentFit="cover"
          source={cachedImageSource(picture.source)}
          cachePolicy={photoCachePolicy}
          onLoad={() => onPhotoLoaded?.(true)}
          onError={() => {
            setFailed((f) => [...f, picture.source]);
            onPhotoLoaded?.(false);
          }}
        />
      ) : picture.kind === "picture" ? (
        <Image
          key="picture"
          className="size-full"
          contentFit="cover"
          contentPosition="bottom"
          source={typeof picture.source === "number" ? picture.source : { uri: picture.source }}
          onError={() => setFailed((f) => [...f, picture.source])}
        />
      ) : (
        <Image
          key="cast"
          className="size-full"
          contentFit="cover"
          source={CAST_HEADS[picture.id]}
        />
      )}
    </View>
  );
}
