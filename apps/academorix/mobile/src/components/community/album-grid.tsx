/*
 * A space's photo album (ACA-700, FA-12c). Presentational: the screen passes the pages from the
 * album read (`communityAlbum`, the feed's own rules on the server: reach, blocks, photo consent,
 * signed short-lived links) and what to do when a photo is pressed (open its post, which applies
 * its own rules for the caption, tags and comments).
 *
 * A photo carries no caption, author or tag here, so nothing in the grid names a person; its
 * spoken label is "Photo 3 of 24, from <space>" and the hint says it opens the post. Children's
 * pictures are never written to the disk cache (the link is short-lived; a cached copy would
 * outlive it). Three columns, square tiles, `start`-first so the grid mirrors right to left.
 */
import type { CommunityAlbumPhoto } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { ActivityIndicator, FlatList, View, useWindowDimensions } from "react-native";

import { PressableScale } from "@/src/components/ui/press";
import { Empty } from "@/src/components/ui/empty";
import { formatNumber } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { ImageSlot } from "./media";

const COLUMNS = 3;
const GAP = 2;

export function AlbumGrid({
  photos,
  spaceLabel,
  onOpenPost,
  onEndReached,
  loadingMore = false,
  refreshing = false,
  onRefresh,
}: {
  photos: readonly CommunityAlbumPhoto[];
  /** The space's name (a team or the academy), as the server labelled it. */
  spaceLabel: string;
  onOpenPost: (postId: Id<"communityPost">) => void;
  /** Load the next page (`fetchNextPage`) while one remains. */
  onEndReached?: () => void;
  loadingMore?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  const tile = Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS);
  const total = photos.length;

  if (total === 0)
    return (
      <Empty
        pictogram="programme-community"
        title={t("mobile.community.album.emptyTitle")}
        description={t("mobile.community.album.emptyBody", { space: spaceLabel })}
        testID="community.album.empty"
      />
    );

  return (
    <FlatList
      data={photos}
      numColumns={COLUMNS}
      keyExtractor={(p) => `${p.postId}:${p.index}`}
      columnWrapperStyle={{ gap: GAP }}
      contentContainerStyle={{ gap: GAP }}
      onEndReachedThreshold={0.5}
      {...(onEndReached ? { onEndReached } : {})}
      {...(onRefresh ? { onRefresh, refreshing } : {})}
      accessibilityLabel={t("mobile.community.album.title", { space: spaceLabel })}
      ListFooterComponent={
        loadingMore ? (
          <View className="items-center py-4">
            <ActivityIndicator accessibilityLabel={t("mobile.community.album.loadingMore")} />
          </View>
        ) : undefined
      }
      renderItem={({ item, index }) => {
        const label = t("mobile.community.album.photo", {
          n: formatNumber(index + 1),
          total: formatNumber(total),
          space: spaceLabel,
        });
        return (
          <PressableScale
            accessibilityRole="imagebutton"
            accessibilityLabel={label}
            accessibilityHint={t("mobile.community.album.openHint")}
            onPress={() => onOpenPost(item.postId)}
            style={{ width: tile, height: tile }}
            testID={`community.album.photo.${index}`}
          >
            <ImageSlot
              url={item.url}
              label={label}
              className="h-full w-full bg-surface-secondary"
              adaptive={false}
              noDiskCache
            />
          </PressableScale>
        );
      }}
    />
  );
}
