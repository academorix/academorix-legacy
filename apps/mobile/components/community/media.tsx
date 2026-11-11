import type { CommunityMedia } from "@academorix/api";
import { ImageOff } from "lucide-react-native";
import { useState } from "react";
import { FlatList, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { ClipPlayer } from "./clip-player";
import { Image } from "@/components/ui/styled";
import { useI18n } from "@/lib/i18n";

/**
 * One photo or clip slot. A file still being checked or prepared (`ready` false, no URL) shows a
 * "preparing" card. Clips are not played yet (ADR 0035: no video player until a provider is
 * chosen), so a clip shows a neutral card too. Alt text never names a person.
 */
export function MediaSlot({
  media,
  index,
  total,
  className,
  active = false,
}: {
  media: CommunityMedia;
  index: number;
  total: number;
  className: string;
  /** The visible page of the immersive feed: a clip autoplays (muted) only then. */
  active?: boolean;
}) {
  const { t } = useI18n();
  const label = t("mobile.community.media.photoOf", { n: index + 1, total });
  if (!media.ready || !media.url)
    return (
      <View
        className={`${className} items-center justify-center gap-2 bg-surface-secondary`}
        accessible
        accessibilityLabel={t("mobile.community.media.preparing")}
      >
        <Icon as={ImageOff} size={28} color="muted" />
        <Text className="px-6 text-center font-body text-sm text-muted">
          {t("mobile.community.media.preparing")}
        </Text>
      </View>
    );
  if (media.kind === "video")
    return <ClipPlayer url={media.url} active={active} className={className} />;
  return (
    <Image
      source={{ uri: media.url }}
      contentFit="cover"
      accessible
      accessibilityLabel={label}
      className={className}
    />
  );
}

/** Photos side by side, paged horizontally with a "1 / 3" counter (colour is not the only cue). */
export function MediaCarousel({
  media,
  fill = false,
  slotClass = "aspect-[4/3]",
  active = false,
}: {
  media: readonly CommunityMedia[];
  active?: boolean;
  /** Full-bleed in the immersive view: each slot fills the parent. */
  fill?: boolean;
  slotClass?: string;
}) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  if (!media.length) return null;
  const cls = fill ? "h-full w-full" : "w-full";
  if (media.length === 1)
    return (
      <View className={fill ? "h-full w-full" : slotClass}>
        <MediaSlot
          media={media[0]!}
          index={0}
          total={1}
          className="h-full w-full"
          active={active}
        />
      </View>
    );
  return (
    <View
      className={fill ? "h-full w-full" : slotClass}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {width > 0 ? (
        <FlatList
          data={media}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(_, i) => String(i)}
          onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          renderItem={({ item, index }) => (
            <View style={{ width }} className="h-full">
              <MediaSlot
                media={item}
                index={index}
                total={media.length}
                active={active && index === page}
                className={fill ? "h-full w-full" : cls}
              />
            </View>
          )}
        />
      ) : null}
      <View className="absolute end-3 top-3 rounded-full bg-black/55 px-2.5 py-1">
        <Text className="font-body-semibold text-xs text-white">
          {page + 1} / {media.length}
        </Text>
      </View>
    </View>
  );
}
