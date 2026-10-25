import type { TierFrameColors } from "@academorix/brand/card-frames";
import type { CardPortrait as Portrait } from "@academorix/domain";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useT } from "@/lib/i18n";
import { cachedImageSource } from "@/lib/image-cache";
import { useT } from "@/lib/i18n";

/**
 * The card's portrait slot, over the tier ground:
 * - avatar: the stylised full-body render (transparent PNG), drawn like a cut-out;
 * - cut-out: the subject lifted on device (transparent PNG), standing on the card's floor;
 * - photo: the original, faded into the tier ground with a gradient (the fallback where the
 *   device can't lift subjects — Android today);
 * - silhouette: no photo, or no photo consent (the domain's `cardPortrait` already decided).
 */
export function CardPortrait({
  portrait,
  c,
  large = false,
}: {
  portrait: Portrait;
  c: TierFrameColors;
  large?: boolean;
}) {
  const t = useT();
  const w = large ? 150 : 108;
  const h = large ? 176 : 128;
  const label =
    portrait.kind === "silhouette"
      ? portrait.reason === "no_consent"
        ? t("mobile.playerCard.portrait.noConsent")
        : t("mobile.playerCard.portrait.none")
      : portrait.kind === "avatar"
        ? t("mobile.playerCard.portrait.avatar")
        : t("mobile.playerCard.portrait.photo");

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ width: w, height: h }}
      className="items-center justify-end overflow-hidden"
    >
      {portrait.kind === "cutout" || portrait.kind === "avatar" ? (
        <Image
          source={cachedImageSource(portrait.uri)}
          style={{ width: w, height: h }}
          contentFit="contain"
          contentPosition="bottom"
        />
      ) : portrait.kind === "photo" ? (
        <View className="overflow-hidden rounded-sm" style={{ width: w, height: h }}>
          <Image
            source={cachedImageSource(portrait.uri)}
            style={{ width: w, height: h }}
            contentFit="cover"
            contentPosition="top"
          />
          {/* The mask: fade the edges into the tier ground so the photo sits "in" the card. */}
          <LinearGradient
            colors={[`${c.ground}00`, `${c.ground}00`, c.ground]}
            locations={[0, 0.55, 1]}
            style={{ position: "absolute", inset: 0 }}
          />
          <LinearGradient
            colors={[c.ground, `${c.ground}00`, `${c.ground}00`, c.ground]}
            locations={[0, 0.18, 0.82, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", inset: 0 }}
          />
        </View>
      ) : (
        <Silhouette color={c.ink} w={w} h={h} />
      )}
    </View>
  );
}

function Silhouette({ color, w, h }: { color: string; w: number; h: number }) {
  return (
    <Svg width={w} height={h} viewBox="0 0 108 128" opacity={0.18}>
      <Circle cx={54} cy={40} r={22} fill={color} />
      <Path d="M10 128 C10 92 30 72 54 72 C78 72 98 92 98 128 Z" fill={color} />
    </Svg>
  );
}
