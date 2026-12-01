import {
  DRAWN_CHARACTER_KEYS,
  characterIndex,
  type PersonPicture,
} from "@academorix/oversight-api";
import { BadgeCheck } from "lucide-react-native";
import { useThemeColor } from "heroui-native";
import { useState } from "react";
import { Image, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { PEOPLE_ART } from "@/src/functions/people-art.function";

/*
 * The one avatar of a person in this app, the web app's rule (apps/academorix/help/src/internal/standards/ui.md 5h): the approved
 * official photo with the small verified mark, otherwise the drawn character their stable `seed`
 * gives, the same face as on the web. Never initials, never a grey circle. Never used for a child.
 * Decorative: the name beside it is what a screen reader hears.
 */

const SIZE = { sm: 32, md: 44, lg: 64 } as const;

export function PersonAvatar({
  seed,
  picture,
  size = "md",
}: {
  /** The person's stable id. */
  seed: string;
  picture?: PersonPicture;
  size?: keyof typeof SIZE;
}) {
  const px = SIZE[size];
  const accent = useThemeColor("accent");
  const [photoFailed, setPhotoFailed] = useState(false);
  const photo = picture?.kind === "photo" && !photoFailed ? picture : null;
  const key = DRAWN_CHARACTER_KEYS[characterIndex(picture?.seed ?? seed)];
  const art = key ? PEOPLE_ART[key] : undefined;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: px, height: px }}
    >
      <View className="size-full overflow-hidden rounded-full bg-surface-secondary">
        {photo ? (
          <Image
            source={{ uri: photo.src }}
            style={{ width: px, height: px }}
            onError={() => setPhotoFailed(true)}
          />
        ) : art ? (
          <SvgXml height={px} width={px} xml={art} />
        ) : null}
      </View>
      {photo?.verified ? (
        <View className="absolute -bottom-0.5 -end-0.5 rounded-full bg-background">
          <BadgeCheck color={accent} size={Math.max(12, Math.round(px * 0.32))} />
        </View>
      ) : null}
    </View>
  );
}
